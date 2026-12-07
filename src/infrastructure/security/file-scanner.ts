import net from "node:net";

export const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024; // 15 Mo (Product Book p. 13)
export const MAX_ATTACHMENTS_PER_CLAIM = 10; // 10 files per claim (Product Book p. 13)

export const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
]);

const EICAR_SIGNATURE =
  "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";

export interface FileScanResult {
  status: "CLEAN" | "REJECTED";
  detectedMimeType: string | null;
  detail: string;
}

export function detectRealMimeType(buffer: Buffer): string | null {
  if (buffer.length < 4) return null;

  if (
    buffer.length >= 5 &&
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46 &&
    buffer[4] === 0x2d
  ) {
    return "application/pdf";
  }

  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }

  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "image/png";
  }

  return null;
}

function containsDangerousSignature(buffer: Buffer, detectedMimeType: string | null): string | null {
  if (buffer.length >= 2 && buffer[0] === 0x4d && buffer[1] === 0x5a) {
    return "Exécutable PE (MZ) interdit";
  }
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x7f &&
    buffer[1] === 0x45 &&
    buffer[2] === 0x4c &&
    buffer[3] === 0x46
  ) {
    return "Exécutable ELF interdit";
  }
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    buffer[2] === 0x03 &&
    buffer[3] === 0x04
  ) {
    return "Archive ZIP/Office active interdite";
  }

  // Full-buffer scan (bounded by MAX_ATTACHMENT_BYTES = 15 MB) so post-4KB payloads cannot evade detection
  const fullText = buffer.toString("latin1");
  if (fullText.includes(EICAR_SIGNATURE)) {
    return "Signature antimalware EICAR détectée";
  }
  if (/<script[\s>]|<svg[\s>]|<!doctype\s+html|<html[\s>]/i.test(fullText)) {
    return "Contenu actif HTML/SVG/Script interdit";
  }
  if (
    detectedMimeType === "application/pdf" &&
    /\/(JavaScript|JS|OpenAction|Launch|EmbeddedFile)\b/.test(fullText)
  ) {
    return "Contenu actif PDF (JavaScript/OpenAction/Launch/EmbeddedFile) interdit";
  }

  return null;
}

async function scanWithClamAvIfConfigured(buffer: Buffer): Promise<string | null> {
  const host = process.env.CLAMD_HOST;
  if (!host) return null;
  const port = Number.parseInt(process.env.CLAMD_PORT ?? "3310", 10);

  return new Promise((resolve) => {
    let settled = false;
    const finish = (finding: string | null) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(finding);
    };

    const socket = net.createConnection({ host, port });
    socket.setTimeout(10_000);
    let response = "";

    socket.on("connect", () => {
      socket.write("zINSTREAM\0");
      const chunkSize = 8192;
      for (let offset = 0; offset < buffer.length; offset += chunkSize) {
        const chunk = buffer.subarray(offset, offset + chunkSize);
        const lenBuf = Buffer.alloc(4);
        lenBuf.writeUInt32BE(chunk.length, 0);
        socket.write(lenBuf);
        socket.write(chunk);
      }
      const zero = Buffer.alloc(4);
      zero.writeUInt32BE(0, 0);
      socket.write(zero);
    });

    socket.on("data", (d) => {
      response += d.toString("utf8");
    });

    socket.on("end", () => {
      if (response.includes("FOUND")) {
        finish(`ClamAV malware détecté : ${response.trim()}`);
      } else if (response.includes("OK")) {
        finish(null);
      } else {
        // Fail closed on unexpected/empty ClamAV reply
        finish("Analyse ClamAV incomplète — fichier refusé par précaution.");
      }
    });

    socket.on("timeout", () => {
      finish("Délai dépassé lors de l'analyse ClamAV — fichier refusé par précaution.");
    });

    socket.on("error", (err) => {
      // Fail closed when ClamAV is configured but unreachable
      finish(`Scanner ClamAV indisponible (${err.message}) — fichier bloqué en quarantaine.`);
    });
  });
}

export async function scanAttachmentBuffer(
  buffer: Buffer,
  declaredMimeType: string
): Promise<FileScanResult> {
  if (buffer.length === 0) {
    return { status: "REJECTED", detectedMimeType: null, detail: "Fichier vide refusé." };
  }
  if (buffer.length > MAX_ATTACHMENT_BYTES) {
    return {
      status: "REJECTED",
      detectedMimeType: null,
      detail: "Fichier supérieur à la limite de 15 Mo.",
    };
  }

  const detectedMimeType = detectRealMimeType(buffer);
  const dangerous = containsDangerousSignature(buffer, detectedMimeType);
  if (dangerous) {
    return { status: "REJECTED", detectedMimeType: null, detail: dangerous };
  }

  if (!detectedMimeType || !ALLOWED_MIME_TYPES.has(detectedMimeType)) {
    return {
      status: "REJECTED",
      detectedMimeType,
      detail: "Format réel non autorisé (seuls PDF, JPEG et PNG vérifiés sont acceptés).",
    };
  }

  // Reject any non-empty declared MIME type that disagrees with real detected type (except generic octet-stream)
  const normalizedDeclared = declaredMimeType.trim().toLowerCase();
  if (
    normalizedDeclared &&
    normalizedDeclared !== "application/octet-stream" &&
    normalizedDeclared !== detectedMimeType
  ) {
    return {
      status: "REJECTED",
      detectedMimeType,
      detail: `Incohérence MIME : déclaré ${normalizedDeclared}, détecté ${detectedMimeType}.`,
    };
  }

  const clamFinding = await scanWithClamAvIfConfigured(buffer);
  if (clamFinding) {
    return { status: "REJECTED", detectedMimeType, detail: clamFinding };
  }

  return {
    status: "CLEAN",
    detectedMimeType,
    detail: `Scanné sain (${detectedMimeType})`,
  };
}

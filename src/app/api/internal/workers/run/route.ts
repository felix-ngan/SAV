import { NextRequest, NextResponse } from "next/server";
import {
  processOutboxBatch,
  processQuarantinedAttachments,
} from "@/infrastructure/workers/outbox-worker";

export async function POST(req: NextRequest) {
  const configuredSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get("authorization");
  if (configuredSecret && authHeader !== `Bearer ${configuredSecret}`) {
    return NextResponse.json({ error: "Unauthorized worker call." }, { status: 401 });
  }

  const [outbox, scannedAttachments] = await Promise.all([
    processOutboxBatch(50),
    processQuarantinedAttachments(50),
  ]);

  return NextResponse.json({
    ok: true,
    outbox,
    scannedAttachments,
    ranAt: new Date().toISOString(),
  });
}

export async function GET(req: NextRequest) {
  return POST(req);
}

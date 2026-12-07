import { NextRequest, NextResponse } from "next/server";
import {
  processOutboxBatch,
  processQuarantinedAttachments,
} from "@/infrastructure/workers/outbox-worker";

export async function POST(req: NextRequest) {
  const configuredSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get("authorization");

  // Fail closed in production when CRON_SECRET is missing or mismatched
  if (process.env.NODE_ENV === "production" && !configuredSecret) {
    return NextResponse.json(
      { error: "CRON_SECRET non configuré en production." },
      { status: 503 }
    );
  }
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

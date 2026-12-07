import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requestOrderVerificationOtp } from "@/infrastructure/auth/portal-auth";
import { checkRateLimit } from "@/infrastructure/security/rate-limit";
import { handleApiError } from "../../../../_helpers";

const requestOtpSchema = z.object({
  orderNumber: z.string().min(2).max(80),
  email: z.string().email(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ orgSlug: string }> }
) {
  try {
    const { orgSlug } = await context.params;
    const ip = req.headers.get("x-forwarded-for") ?? "local";
    const limit = checkRateLimit(`otp:${orgSlug}:${ip}`, 10, 60_000);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: "Trop de demandes de vérification. Veuillez patienter." },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
      );
    }

    const body = requestOtpSchema.parse(await req.json());
    const result = await requestOrderVerificationOtp({
      orgSlug,
      orderNumber: body.orderNumber,
      email: body.email,
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}

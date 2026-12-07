import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  authenticateStaffUser,
  SESSION_COOKIE_NAME,
} from "@/infrastructure/auth/session";
import { checkRateLimit } from "@/infrastructure/security/rate-limit";
import { handleApiError } from "../../_helpers";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function POST(req: NextRequest) {
  try {
    const ip = req.headers.get("x-forwarded-for") ?? "local";
    const limit = checkRateLimit(`login:${ip}`, 15, 60_000);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: "Trop de tentatives. Réessayez dans quelques instants." },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
      );
    }

    const body = loginSchema.parse(await req.json());
    const auth = await authenticateStaffUser(body.email, body.password);
    if (!auth) {
      return NextResponse.json(
        { error: "Identifiants invalides." },
        { status: 401 }
      );
    }

    const res = NextResponse.json({
      user: {
        id: auth.session.userId,
        email: auth.session.email,
        fullName: auth.session.fullName,
        role: auth.session.role,
        organizationName: auth.session.organizationName,
        organizationSlug: auth.session.organizationSlug,
      },
    });

    res.cookies.set(SESSION_COOKIE_NAME, auth.token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 7 * 24 * 60 * 60,
    });

    return res;
  } catch (err) {
    return handleApiError(err);
  }
}

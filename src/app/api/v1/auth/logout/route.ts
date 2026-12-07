import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { revokeSessionByToken, SESSION_COOKIE_NAME } from "@/infrastructure/auth/session";

export async function POST() {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  await revokeSessionByToken(rawToken);
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(SESSION_COOKIE_NAME);
  return res;
}

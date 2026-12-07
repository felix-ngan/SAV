import { NextResponse } from "next/server";
import { getCurrentStaffSession } from "@/infrastructure/auth/session";

export async function GET() {
  const session = await getCurrentStaffSession();
  if (!session) {
    return NextResponse.json({ user: null }, { status: 401 });
  }
  return NextResponse.json({ user: session });
}

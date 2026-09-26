import { NextResponse } from "next/server";
import { createAdminSessionClearCookie } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";

/** Clears the signed admin session cookie set by /api/admin/validate. */
export async function POST() {
  const response = NextResponse.json({ success: true });
  response.headers.append("set-cookie", createAdminSessionClearCookie());
  return response;
}

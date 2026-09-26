import { NextResponse } from "next/server";
import {
  createAdminSessionCookie,
  getAdminKey,
  isValidAdminKey,
} from "@/lib/admin-auth";

export const dynamic = "force-dynamic";

/**
 * The login handshake is the only place a raw ADMIN_KEY is accepted, so failed
 * attempts are rate limited per client IP to blunt online guessing.
 */
const failedLogins = new Map<string, { count: number; firstAt: number }>();
const MAX_FAILED_LOGINS = 10;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

function clientKey(req: Request): string {
  return (
    req.headers.get("x-nf-client-connection-ip") ||
    req.headers.get("x-vercel-forwarded-for") ||
    req.headers.get("cf-connecting-ip") ||
    "unknown"
  );
}

export async function POST(req: Request) {
  const key = clientKey(req);
  const now = Date.now();
  const record = failedLogins.get(key);

  if (record && now - record.firstAt < LOGIN_WINDOW_MS && record.count >= MAX_FAILED_LOGINS) {
    const retryAfter = Math.ceil((LOGIN_WINDOW_MS - (now - record.firstAt)) / 1000);
    return NextResponse.json(
      { valid: false, error: "Too many attempts" },
      { status: 429, headers: { "Retry-After": String(retryAfter) } },
    );
  }

  try {
    const { key: candidate } = await req.json();

    if (isValidAdminKey(candidate)) {
      failedLogins.delete(key);
      const response = NextResponse.json({ valid: true });
      response.headers.append("set-cookie", createAdminSessionCookie());
      return response;
    }

    if (record && now - record.firstAt < LOGIN_WINDOW_MS) {
      record.count += 1;
    } else {
      failedLogins.set(key, { count: 1, firstAt: now });
    }

    return NextResponse.json({ valid: false }, { status: 401 });
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
}

/** Lets the admin console probe whether a key is configured at all. */
export async function GET() {
  return NextResponse.json(
    { configured: getAdminKey().length > 0 },
    { headers: { "Cache-Control": "no-store" } },
  );
}

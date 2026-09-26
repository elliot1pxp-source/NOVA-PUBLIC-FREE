import { createHmac, timingSafeEqual } from "crypto";

export const ADMIN_SESSION_COOKIE = process.env.NODE_ENV === "production"
  ? "__Host-nova_admin_session"
  : "nova_admin_session";

const ADMIN_SESSION_MAX_AGE_SECONDS = 60 * 60 * 12; // 12 hours

export function getAdminKey(): string {
  return process.env.ADMIN_KEY?.trim() ?? "";
}

/**
 * Constant-time string comparison. `timingSafeEqual` throws when the two
 * buffers differ in length, so hash both sides to a fixed width first. That
 * keeps the comparison constant-time without leaking the key's length.
 */
function safeEquals(a: string, b: string): boolean {
  const key = getAdminKey();
  if (!key) return false;
  const digest = (value: string) =>
    createHmac("sha256", key).update(value).digest();
  return timingSafeEqual(digest(a), digest(b));
}

function sign(value: string): string {
  return createHmac("sha256", getAdminKey()).update(value).digest("base64url");
}

function readCookie(headers: Headers, name: string): string | undefined {
  const cookieHeader = headers.get("cookie");
  if (!cookieHeader) return undefined;
  for (const entry of cookieHeader.split(";")) {
    const [rawName, ...rawValue] = entry.trim().split("=");
    if (rawName === name) return rawValue.join("=");
  }
  return undefined;
}

/**
 * Verifies the signed session cookie issued by /api/admin/validate. The
 * bearer token is no longer required, so the raw ADMIN_KEY never has to be
 * stored in the browser (it previously lived in sessionStorage, where any XSS
 * could read it).
 */
function hasValidSessionCookie(headers: Headers): boolean {
  const adminKey = getAdminKey();
  if (!adminKey) return false;

  const value = readCookie(headers, ADMIN_SESSION_COOKIE);
  if (!value) return false;

  const separator = value.lastIndexOf(".");
  if (separator < 1) return false;
  const issuedAt = Number(value.slice(0, separator));
  const signature = value.slice(separator + 1);
  if (!Number.isFinite(issuedAt)) return false;

  const maxAgeMs = ADMIN_SESSION_MAX_AGE_SECONDS * 1000;
  const now = Date.now();
  if (now - issuedAt > maxAgeMs || issuedAt - now > 60_000) return false;

  const expected = sign(`${issuedAt}`);
  const provided = Buffer.from(signature);
  const expectedBytes = Buffer.from(expected);
  if (provided.length !== expectedBytes.length) return false;
  return timingSafeEqual(provided, expectedBytes);
}

/** Core check. Works for both route handlers and server components. */
export function isAdminAuthorizedFromHeaders(headers: Headers): boolean {
  if (!getAdminKey()) return false;

  const authHeader = headers.get("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    if (safeEquals(authHeader.slice("Bearer ".length).trim(), getAdminKey())) {
      return true;
    }
  }

  return hasValidSessionCookie(headers);
}

export function isAdminAuthorized(req: Request): boolean {
  return isAdminAuthorizedFromHeaders(req.headers);
}

/** Builds the Set-Cookie value that grants an admin session. */
export function createAdminSessionCookie(): string {
  const issuedAt = Date.now();
  const attributes = [
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    `Max-Age=${ADMIN_SESSION_MAX_AGE_SECONDS}`,
  ];
  if (process.env.NODE_ENV === "production") attributes.push("Secure");
  return `${ADMIN_SESSION_COOKIE}=${issuedAt}.${sign(`${issuedAt}`)}; ${attributes.join("; ")}`;
}

export function createAdminSessionClearCookie(): string {
  const attributes = ["Path=/", "HttpOnly", "SameSite=Strict", "Max-Age=0"];
  if (process.env.NODE_ENV === "production") attributes.push("Secure");
  return `${ADMIN_SESSION_COOKIE}=; ${attributes.join("; ")}`;
}

/** Constant-time check used by /api/admin/validate for the login handshake. */
export function isValidAdminKey(candidate: string): boolean {
  if (typeof candidate !== "string" || !candidate.trim()) return false;
  return safeEquals(candidate.trim(), getAdminKey());
}

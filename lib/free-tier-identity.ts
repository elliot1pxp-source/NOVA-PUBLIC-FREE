import { createHmac, randomBytes, timingSafeEqual } from "crypto";

const COOKIE_NAME = process.env.NODE_ENV === "production"
  ? "__Host-nova-free-tier"
  : "nova_free_tier";
const COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;
const EPHEMERAL_DEVELOPMENT_SECRET = randomBytes(32).toString("base64url");
const ID_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;

export class FreeTierIdentityError extends Error {}

export type FreeTierIdentity = {
  subject: string;
  networkSubject?: string;
  setCookie?: string;
};

/**
 * Stable, non-forgeable per-browser identifier used to bind paid-code
 * redemptions.
 *
 * The signed cookie is the only identity the server can actually trust: a
 * client-supplied `clientId` in a request body is fully attacker-controlled
 * (it can be a fresh UUID per request), so using it for redemption let a single
 * use-once code be redeemed unlimited times.
 *
 * `subject` is `device:<id>` - already unique per browser and already verified
 * against the HMAC, so it needs no separate derivation.
 */
export function getDeviceScopedId(identity: FreeTierIdentity): string {
  return identity.subject;
}

function signingSecret(): string {
  const configured =
    process.env.FREE_TIER_SIGNING_SECRET?.trim() || process.env.ADMIN_KEY?.trim();
  if (configured) return configured;

  if (process.env.NODE_ENV === "production") {
    throw new FreeTierIdentityError(
      "Free-tier protection is not configured. Set FREE_TIER_SIGNING_SECRET (or ADMIN_KEY)."
    );
  }

  return EPHEMERAL_DEVELOPMENT_SECRET;
}

function sign(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

function readCookie(req: Request, name: string): string | undefined {
  const cookieHeader = req.headers.get("cookie");
  if (!cookieHeader) return undefined;

  for (const entry of cookieHeader.split(";")) {
    const [rawName, ...rawValue] = entry.trim().split("=");
    if (rawName === name) return rawValue.join("=");
  }
  return undefined;
}

function verifiedCookieSubject(req: Request, secret: string): string | undefined {
  const value = readCookie(req, COOKIE_NAME);
  if (!value) return undefined;

  const separator = value.lastIndexOf(".");
  if (separator < 1) return undefined;
  const id = value.slice(0, separator);
  const signature = value.slice(separator + 1);
  if (!ID_PATTERN.test(id) || !/^[A-Za-z0-9_-]{32,128}$/.test(signature)) {
    return undefined;
  }

  const expected = sign(id, secret);
  const signatureBytes = Buffer.from(signature);
  const expectedBytes = Buffer.from(expected);
  if (
    signatureBytes.length !== expectedBytes.length ||
    !timingSafeEqual(signatureBytes, expectedBytes)
  ) {
    return undefined;
  }

  return `device:${id}`;
}

function createCookie(id: string, secret: string): string {
  const value = `${id}.${sign(id, secret)}`;
  const attributes = [
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${COOKIE_MAX_AGE_SECONDS}`,
  ];
  if (process.env.NODE_ENV === "production") attributes.push("Secure");
  return `${COOKIE_NAME}=${value}; ${attributes.join("; ")}`;
}

function trustedClientIp(req: Request): string | undefined {
  // These headers are inserted by the listed hosting providers. Do not accept a
  // generic X-Forwarded-For header: a direct client can forge it.
  const candidates = [
    req.headers.get("x-nf-client-connection-ip"), // Netlify
    req.headers.get("x-vercel-forwarded-for"), // Vercel
    req.headers.get("cf-connecting-ip"), // Cloudflare
  ];
  const ip = candidates.find((candidate) => candidate && candidate.trim());
  if (!ip) return undefined;
  const normalized = ip.trim();
  if (normalized.length > 128 || /[\s,]/.test(normalized)) return undefined;
  return normalized;
}

export function getFreeTierIdentity(req: Request): FreeTierIdentity {
  const secret = signingSecret();
  const existing = verifiedCookieSubject(req, secret);
  const id = existing?.slice("device:".length) ?? randomBytes(24).toString("base64url");
  const ip = trustedClientIp(req);

  return {
    subject: existing ?? `device:${id}`,
    // Hash the IP before storage. This acts as a second abuse boundary when a
    // visitor clears their browser cookie, without retaining the raw address.
    networkSubject: ip ? `network:${sign(`ip:${ip}`, secret)}` : undefined,
    setCookie: existing ? undefined : createCookie(id, secret),
  };
}

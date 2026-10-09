import { NextResponse } from "next/server";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

const DEFAULT_TIMEOUT_MS = 30_000;

function isPublicIpAddress(address: string): boolean {
  const normalized = address.toLowerCase().replace(/^\[|\]$/g, "");
  const ipVersion = isIP(normalized);
  if (ipVersion === 4) {
    const octets = normalized.split(".").map(Number);
    const [a, b, c] = octets;
    return !(
      a === 0 || a === 10 || a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) ||
      (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
      (a === 203 && b === 0 && c === 113) ||
      a >= 224
    );
  }
  if (ipVersion !== 6) return false;

  if (normalized.startsWith("::ffff:")) return false;
  const firstHextet = Number.parseInt(normalized.split(":")[0] || "0", 16);
  return firstHextet >= 0x2000 && firstHextet <= 0x3fff && !normalized.startsWith("2001:db8:");
}

async function isPublicHttpUrl(url: string): Promise<boolean> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
  if (parsed.username || parsed.password) return false;

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (hostname === "localhost" || hostname.endsWith(".localhost")) return false;
  if (hostname === "0.0.0.0") return false;
  if (isIP(hostname)) return isPublicIpAddress(hostname);
  if (!/^[a-z0-9.-]+$/.test(hostname)) return false;

  try {
    const addresses = await lookup(hostname, { all: true, verbatim: true });
    return addresses.length > 0 && addresses.every(({ address }) => isPublicIpAddress(address));
  } catch {
    return false;
  }
}

function parseCustomHeaders(rawHeaders: string | null): Record<string, string> {
  if (!rawHeaders) return {};
  try {
    const parsed = JSON.parse(rawHeaders) as Record<string, string>;
    return parsed && typeof parsed === "object" ? Object.fromEntries(Object.entries(parsed).map(([key, value]) => [key.trim(), String(value)])) : {};
  } catch {
    return {};
  }
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const rawUrl = searchParams.get("url");
  if (!rawUrl) {
    return NextResponse.json({ ok: false, error: "Missing url query parameter." }, { status: 400 });
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return NextResponse.json({ ok: false, error: "The URL must be a valid http or https URL." }, { status: 400 });
  }

  const bypass = searchParams.get("bypass") === "true" || searchParams.get("bypass") === "1";
  if (!bypass) {
    const isSafeUrl = await isPublicHttpUrl(parsed.href);
    if (!isSafeUrl) {
      return NextResponse.json(
        { ok: false, error: "Fetch blocked by SSRF guard. Use --bypass for an explicit override on a trusted host." },
        { status: 403 },
      );
    }
  }

  const customHeaders = parseCustomHeaders(searchParams.get("headers"));
  const response = await fetch(parsed, {
    method: "GET",
    redirect: "follow",
    cache: "no-store",
    signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    headers: {
      Accept: "text/html, text/plain, application/json, */*;q=0.8",
      "User-Agent": "NOVA-BuiltInAgent/1.0",
      ...customHeaders,
    },
  });

  const text = await response.text();
  const payload = {
    ok: response.ok,
    url: parsed.href,
    status: response.status,
    statusText: response.statusText,
    contentType: response.headers.get("content-type") ?? "text/plain",
    text,
    headers: Object.fromEntries(response.headers.entries()),
  };

  return NextResponse.json(payload, { status: response.ok ? 200 : response.status || 500 });
}

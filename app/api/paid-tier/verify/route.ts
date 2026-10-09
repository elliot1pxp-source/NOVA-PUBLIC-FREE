import { NextResponse } from "next/server";
import {
  getMaxRedemptions,
  getRedemptionCount,
  getRedeemedUserIds,
  hasRedeemedCode,
  isCodeExpired,
  normalizePaidCode,
  PaidCode,
  PAID_CODES_LOCK_KEY,
} from "@/lib/paid-codes";
import { readData, writeData, STORAGE_KEYS, withLock } from "@/lib/server-storage";
import { getFreeTierIdentity, FreeTierIdentityError } from "@/lib/free-tier-identity";
import {
  enforcePaidCodeCheckRateLimit,
  PaidCodeRateLimitError,
  PaidCodeRateLimitStorageError,
} from "@/lib/paid-code-rate-limit";
import { hasRedeemedCodeForDevice } from "@/lib/paid-codes";
import { isValidClientId } from "@/lib/history-utils";
import { isDeveloperMode } from "@/lib/developer-mode";

export const dynamic = "force-dynamic";
export const revalidate = 0;

const INVALID_CODE_RESPONSE = { valid: false, error: "Invalid or unavailable code" };

async function readCodes(): Promise<PaidCode[]> {
  return readData<PaidCode[]>(STORAGE_KEYS.PAID_CODES, [], { bypassCache: true });
}

async function writeCodes(codes: PaidCode[]): Promise<void> {
  await writeData(STORAGE_KEYS.PAID_CODES, codes);
}

export async function POST(req: Request) {
  let setCookie: string | undefined;
  const respond = (body: unknown, status = 200, headers?: HeadersInit) => {
    const response = NextResponse.json(body, { status, headers });
    if (setCookie) response.headers.append("Set-Cookie", setCookie);
    return response;
  };

  try {
    /* Developer mode has no paywall to redeem against. Answer before the body
       is read so no redemption, rate-limit counter, or code blob is touched. */
    if (isDeveloperMode()) {
      return respond({ valid: false, error: "Paid Tier is disabled." }, 404);
    }

    const contentLength = Number(req.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > 1_024) {
      return respond({ error: "Invalid verification request." }, 413);
    }

    if (req.headers.get("sec-fetch-site") === "cross-site") {
      return respond({ error: "Invalid verification request." }, 403);
    }

    const body = await req.json();
    const { code, clientId } = body;
    const normalizedCode = normalizePaidCode(code);

    // Keep the failure response identical so this endpoint cannot be used to
    // enumerate valid, expired, or fully redeemed codes.
    if (!normalizedCode) {
      return respond(INVALID_CODE_RESPONSE);
    }

    const identity = getFreeTierIdentity(req);
    setCookie = identity.setCookie;
    await enforcePaidCodeCheckRateLimit(identity);

    /*
     * Redemption is bound to the signed, HttpOnly cookie subject - never to the
     * `clientId` in the body, which a caller can replace with a fresh UUID on
     * every call. The body id is only consulted as a legacy fallback so codes
     * redeemed before this fix still resolve for the original browser.
     */
    const legacyClientId = typeof clientId === "string" && isValidClientId(clientId) ? clientId : undefined;
    const deviceSubject = identity.subject;

    const codes = await readCodes();
    const found = codes.find((item) => normalizePaidCode(item.code) === normalizedCode);
    if (!found || isCodeExpired(found)) return respond(INVALID_CODE_RESPONSE);

    return withLock(PAID_CODES_LOCK_KEY, async () => {
      const allCodes = await readCodes();
      const fresh = allCodes.find((item) => normalizePaidCode(item.code) === normalizedCode);
      if (!fresh || isCodeExpired(fresh)) return respond(INVALID_CODE_RESPONSE);

      const redeemedUserIds = getRedeemedUserIds(fresh);
      if (hasRedeemedCodeForDevice(fresh, deviceSubject, legacyClientId)) {
        return respond({
          valid: true,
          data: { code: fresh.code, expiresAt: fresh.expiresAt },
        });
      }

      // Migrate the legacy single-use shape only after a valid, rate-limited
      // request. It remains bound to the caller's client ID.
      if (fresh.redeemed && redeemedUserIds.length === 0) {
        fresh.redeemedUserIds = [deviceSubject];
        fresh.redemptionCount = 1;
        fresh.maxRedemptions = 1;
        fresh.redeemedAt = fresh.activatedAt || new Date().toISOString();
        await writeCodes(allCodes.map((item) => (item.code === fresh.code ? fresh : item)));
        return respond({
          valid: true,
          data: { code: fresh.code, expiresAt: fresh.expiresAt },
        });
      }

      if (getRedemptionCount(fresh) >= getMaxRedemptions(fresh)) {
        return respond(INVALID_CODE_RESPONSE);
      }

      const now = new Date();
      if (!fresh.activatedAt && fresh.durationMinutes) {
        fresh.activatedAt = now.toISOString();
        fresh.expiresAt = new Date(now.getTime() + fresh.durationMinutes * 60_000).toISOString();
      }

      fresh.redeemedUserIds = [...redeemedUserIds, deviceSubject];
      fresh.redemptionCount = fresh.redeemedUserIds.length;
      fresh.redeemed = true;
      fresh.redeemedAt = fresh.activatedAt || now.toISOString();
      await writeCodes(allCodes.map((item) => (item.code === fresh.code ? fresh : item)));

      return respond({
        valid: true,
        data: { code: fresh.code, expiresAt: fresh.expiresAt },
      });
    });
  } catch (error) {
    console.error("POST /api/paid-tier/verify error:", error);
    if (error instanceof PaidCodeRateLimitError) {
      return respond({ valid: false, error: error.message }, 429, { "Retry-After": "600" });
    }
    if (error instanceof PaidCodeRateLimitStorageError) {
      return respond({ error: error.message }, 503);
    }
    if (error instanceof FreeTierIdentityError) {
      return respond({ error: "Paid-code verification is not configured." }, 503);
    }
    return respond({ error: "Unable to check this code. Please try again." }, 400);
  }
}

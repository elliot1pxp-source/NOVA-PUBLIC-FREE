import { NextResponse } from "next/server";
import { hasRedeemedCodeForDevice, normalizePaidCode, PaidCode, PAID_CODES_LOCK_KEY } from "@/lib/paid-codes";
import { readData, STORAGE_KEYS, withLock, writeData } from "@/lib/server-storage";
import { getFreeTierIdentity } from "@/lib/free-tier-identity";
import { isValidClientId } from "@/lib/history-utils";
import { isDeveloperMode } from "@/lib/developer-mode";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function POST(req: Request) {
  let setCookie: string | undefined;
  const respond = (body: unknown, status = 200) => {
    const response = NextResponse.json(body, { status });
    if (setCookie) response.headers.append("Set-Cookie", setCookie);
    return response;
  };
  try {
    /* Nothing to revoke when there is no paywall. Answer before the body is
       read so the code blob is never locked or rewritten. */
    if (isDeveloperMode()) {
      return respond({ error: "Paid Tier is disabled." }, 404);
    }

    const body = await req.json();
    const normalizedCode = normalizePaidCode(body?.code);
    const clientId = body?.clientId;

    if (!normalizedCode) {
      return respond({ error: "Invalid code or client identity." }, 400);
    }

    /*
     * Deletion rights are checked against the signed, HttpOnly cookie subject so
     * a caller cannot rotate `clientId` to delete someone else's code. The body
     * id remains only as a legacy fallback for pre-fix redemptions.
     */
    const identity = getFreeTierIdentity(req);
    setCookie = identity.setCookie;
    const legacyClientId = typeof clientId === "string" && isValidClientId(clientId) ? clientId : undefined;

    const result = await withLock(PAID_CODES_LOCK_KEY, async () => {
      const codes = await readData<PaidCode[]>(STORAGE_KEYS.PAID_CODES, [], { bypassCache: true });
      const index = codes.findIndex((item) => normalizePaidCode(item.code) === normalizedCode);
      if (index === -1) {
        return respond({ error: "Code not found." }, 404);
      }

      if (!hasRedeemedCodeForDevice(codes[index], identity.subject, legacyClientId)) {
        return respond({ error: "This device is not authorized to delete this code." }, 403);
      }

      codes.splice(index, 1);
      await writeData(STORAGE_KEYS.PAID_CODES, codes);
      return respond({ success: true });
    });
    return result;
  } catch (error) {
    console.error("POST /api/paid-tier/delete error:", error);
    return respond({ error: "Unable to delete this code. Please try again." }, 500);
  }
}

import { NextResponse } from "next/server";
import { hasRedeemedCodeForDevice, isCodeExpired, PaidCode } from "@/lib/paid-codes";
import { readData, STORAGE_KEYS } from "@/lib/server-storage";
import { getFreeTierIdentity, type FreeTierIdentity } from "@/lib/free-tier-identity";
import { isValidClientId } from "@/lib/history-utils";
import { isDeveloperMode } from "@/lib/developer-mode";

async function readCodes(): Promise<PaidCode[]> {
  try {
    return await readData<PaidCode[]>(STORAGE_KEYS.PAID_CODES, []);
  } catch (err) {
    console.error("readCodes error:", err);
    return [];
  }
}

export async function POST(req: Request) {
  let setCookie: string | undefined;
  try {
    /* Nothing to report when there is no paywall; answer before the identity
       cookie is minted and before the code blob is read. */
    if (isDeveloperMode()) {
      return NextResponse.json({ valid: false, error: "Paid Tier is disabled." }, { status: 404 });
    }

    const body = await req.json();
    const { code, clientId } = body;

    if (!code || typeof code !== "string") {
      return NextResponse.json({ error: "Code and client ID are required" }, { status: 400 });
    }

    /*
     * Ownership is decided by the signed, HttpOnly cookie subject. The body
     * `clientId` is attacker-controlled and is only used as a legacy fallback
     * for codes redeemed before redemption was bound to the device subject.
     */
    const identity: FreeTierIdentity = getFreeTierIdentity(req);
    setCookie = identity.setCookie;
    const legacyClientId = typeof clientId === "string" && isValidClientId(clientId) ? clientId : undefined;

    const codes = await readCodes();
    const found = codes.find((c) => c.code === code);

    if (!found) {
      return NextResponse.json({ valid: false, error: "Code not found" }, { status: 200 });
    }

    
    if (!hasRedeemedCodeForDevice(found, identity.subject, legacyClientId)) {
      return NextResponse.json({
        valid: false,
        expired: true,
        error: "Paid access has been reset. Please redeem the code again.",
      }, { status: 200 });
    }

    
    if (isCodeExpired(found)) {
      return NextResponse.json({ valid: false, expired: true, error: "Code has expired" }, { status: 200 });
    }

    const response = NextResponse.json({
      valid: true,
      data: {
        code: found.code,
        expiresAt: found.expiresAt,
      },
    });
    if (setCookie) response.headers.append("Set-Cookie", setCookie);
    return response;
  } catch (err) {
    console.error("POST /api/paid-tier/status error:", err);
    return NextResponse.json({ error: `Invalid request: ${err instanceof Error ? err.message : "Unknown error"}` }, { status: 400 });
  }
}

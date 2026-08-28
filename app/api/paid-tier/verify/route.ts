import { NextResponse } from "next/server";
import { getMaxRedemptions, getRedemptionCount, getRedeemedUserIds, hasRedeemedCode, isCodeExpired, PaidCode } from "@/lib/paid-codes";
import { readData, writeData, STORAGE_KEYS, withLock } from "@/lib/server-storage";

async function readCodes(): Promise<PaidCode[]> {
  try {
    return await readData<PaidCode[]>(STORAGE_KEYS.PAID_CODES, []);
  } catch (err) {
    console.error("readCodes error:", err);
    return [];
  }
}

async function writeCodes(codes: PaidCode[]): Promise<void> {
  try {
    await writeData(STORAGE_KEYS.PAID_CODES, codes);
  } catch (err) {
    console.error("writeCodes error:", err);
    throw err;
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { code, clientId } = body;

    if (!code || typeof code !== "string" || !clientId || typeof clientId !== "string") {
      return NextResponse.json({ error: "Code and client ID are required" }, { status: 400 });
    }

    const codes = await readCodes();
    const found = codes.find((c) => c.code === code);

    if (!found) {
      return NextResponse.json({ valid: false, error: "Invalid code" }, { status: 200 });
    }

    // Check expiry
    if (isCodeExpired(found)) {
      return NextResponse.json({ valid: false, error: "Code has expired" }, { status: 200 });
    }

    // Serialize the read-modify-write for this code so two concurrent
    // redemption requests can't both pass the limit check and over-redeem.
    // Also migrates legacy single-user codes (redeemed=true with no
    // per-user record) so a second, DIFFERENT clientId can't reuse them.
    return withLock(`paid-code:${found.code}`, async () => {
      // Re-read inside the lock so we operate on the latest persisted state
      // (the outer `codes` may be stale if two requests raced to here).
      const allCodes = await readCodes();
      const fresh = allCodes.find((c) => c.code === code);
      if (!fresh) {
        return NextResponse.json({ valid: false, error: "Invalid code" }, { status: 200 });
      }
      if (isCodeExpired(fresh)) {
        return NextResponse.json({ valid: false, error: "Code has expired" }, { status: 200 });
      }

      const redeemedUserIds = getRedeemedUserIds(fresh);

      // Per-user record present: only the recorded user is granted access.
      if (hasRedeemedCode(fresh, clientId)) {
        return NextResponse.json({
          valid: true,
          data: {
            code: fresh.code,
            expiresAt: fresh.expiresAt,
            tokens: fresh.tokens,
          },
        });
      }

      // Legacy single-user code: `redeemed=true` with no per-user record
      // (created before multi-user support). The FIRST clientId to re-verify
      // claims it, binding it to that user; any other clientId is denied. This
      // closes the old hole where ANY clientId could reuse the code. Once
      // claimed, the code is pinned to a single redemption so a second client
      // is rejected by the limit check below.
      if (fresh.redeemed && redeemedUserIds.length === 0) {
        fresh.redeemedUserIds = [clientId];
        fresh.redemptionCount = 1;
        fresh.maxRedemptions = 1;
        fresh.redeemedAt = fresh.activatedAt || new Date().toISOString();
        await writeCodes(allCodes.map((c) => (c.code === fresh.code ? fresh : c)));
        return NextResponse.json({
          valid: true,
          data: {
            code: fresh.code,
            expiresAt: fresh.expiresAt,
            tokens: fresh.tokens,
          },
        });
      }

      if (getRedemptionCount(fresh) >= getMaxRedemptions(fresh)) {
        return NextResponse.json({ valid: false, error: "Code has reached its redemption limit" }, { status: 200 });
      }

      const now = new Date();
      if (!fresh.activatedAt && fresh.durationMinutes) {
        fresh.activatedAt = now.toISOString();
        fresh.expiresAt = new Date(now.getTime() + fresh.durationMinutes * 60_000).toISOString();
      }

      // Add this user without restarting the shared activation timer.
      fresh.redeemedUserIds = [...redeemedUserIds, clientId];
      fresh.redemptionCount = fresh.redeemedUserIds.length;
      fresh.redeemed = true;
      fresh.redeemedAt = fresh.activatedAt || now.toISOString();
      await writeCodes(allCodes.map((c) => (c.code === fresh.code ? fresh : c)));

      return NextResponse.json({
        valid: true,
        data: {
          code: fresh.code,
          expiresAt: fresh.expiresAt,
          tokens: fresh.tokens,
        },
      });
    });
  } catch (err) {
    console.error("POST /api/paid-tier/verify error:", err);
    return NextResponse.json({ error: `Invalid request: ${err instanceof Error ? err.message : "Unknown error"}` }, { status: 400 });
  }
}

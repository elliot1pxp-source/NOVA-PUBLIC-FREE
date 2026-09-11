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

    
    if (isCodeExpired(found)) {
      return NextResponse.json({ valid: false, error: "Code has expired" }, { status: 200 });
    }

    
    
    
    
    return withLock(`paid-code:${found.code}`, async () => {
      
      
      const allCodes = await readCodes();
      const fresh = allCodes.find((c) => c.code === code);
      if (!fresh) {
        return NextResponse.json({ valid: false, error: "Invalid code" }, { status: 200 });
      }
      if (isCodeExpired(fresh)) {
        return NextResponse.json({ valid: false, error: "Code has expired" }, { status: 200 });
      }

      const redeemedUserIds = getRedeemedUserIds(fresh);

      
      if (hasRedeemedCode(fresh, clientId)) {
        return NextResponse.json({
          valid: true,
          data: {
            code: fresh.code,
            expiresAt: fresh.expiresAt,
          },
        });
      }

      
      
      
      
      
      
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
        },
      });
    });
  } catch (err) {
    console.error("POST /api/paid-tier/verify error:", err);
    return NextResponse.json({ error: `Invalid request: ${err instanceof Error ? err.message : "Unknown error"}` }, { status: 400 });
  }
}

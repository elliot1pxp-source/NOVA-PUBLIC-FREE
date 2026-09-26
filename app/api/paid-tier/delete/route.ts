import { NextResponse } from "next/server";
import { hasRedeemedCode, normalizePaidCode, PaidCode, PAID_CODES_LOCK_KEY } from "@/lib/paid-codes";
import { readData, STORAGE_KEYS, withLock, writeData } from "@/lib/server-storage";
import { isValidClientId } from "@/lib/history-utils";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const normalizedCode = normalizePaidCode(body?.code);
    const clientId = body?.clientId;

    if (!normalizedCode || typeof clientId !== "string" || !isValidClientId(clientId)) {
      return NextResponse.json({ error: "Invalid code or client identity." }, { status: 400 });
    }

    return withLock(PAID_CODES_LOCK_KEY, async () => {
      const codes = await readData<PaidCode[]>(STORAGE_KEYS.PAID_CODES, [], { bypassCache: true });
      const index = codes.findIndex((item) => normalizePaidCode(item.code) === normalizedCode);
      if (index === -1) {
        return NextResponse.json({ error: "Code not found." }, { status: 404 });
      }

      if (!hasRedeemedCode(codes[index], clientId)) {
        return NextResponse.json({ error: "This device is not authorized to delete this code." }, { status: 403 });
      }

      codes.splice(index, 1);
      await writeData(STORAGE_KEYS.PAID_CODES, codes);
      return NextResponse.json({ success: true });
    });
  } catch (error) {
    console.error("POST /api/paid-tier/delete error:", error);
    return NextResponse.json({ error: "Unable to delete this code. Please try again." }, { status: 500 });
  }
}

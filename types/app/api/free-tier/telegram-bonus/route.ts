import { NextResponse } from "next/server";
import { grantTelegramBonus } from "@/lib/free-tier";
import { getFreeTierIdentity } from "@/lib/free-tier-identity";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const identity = getFreeTierIdentity(req);
    await grantTelegramBonus(identity.subject);
    const response = NextResponse.json({ success: true });
    if (identity.setCookie) response.headers.append("Set-Cookie", identity.setCookie);
    return response;
  } catch (error) {
    console.error("POST /api/free-tier/telegram-bonus error:", error);
    return NextResponse.json({ error: "Unable to unlock the Telegram bonus." }, { status: 500 });
  }
}

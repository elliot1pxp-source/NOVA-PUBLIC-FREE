import { NextResponse } from "next/server";
import { grantTelegramBonus, scopeFreeTierSubjects } from "@/lib/free-tier";
import { getFreeTierIdentity } from "@/lib/free-tier-identity";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const chatId = typeof body?.chatId === "string" ? body.chatId.trim() : "";
    if (!chatId || chatId.length > 256) {
      return NextResponse.json({ error: "A valid chat ID is required." }, { status: 400 });
    }
    const identity = getFreeTierIdentity(req);
    const scopedIdentity = scopeFreeTierSubjects(identity, chatId);
    await grantTelegramBonus(scopedIdentity.subject, chatId);
    const response = NextResponse.json({ success: true });
    if (identity.setCookie) response.headers.append("Set-Cookie", identity.setCookie);
    return response;
  } catch (error) {
    console.error("POST /api/free-tier/telegram-bonus error:", error);
    return NextResponse.json({ error: "Unable to unlock the Telegram bonus." }, { status: 500 });
  }
}

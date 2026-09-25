import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export const maxDuration = 20;






export async function POST() {
  
  return NextResponse.json({ ok: true, ignored: true });
}

export async function GET() {
  
  return NextResponse.json({ chats: [], lastChatId: null, messages: {} });
}

export async function DELETE() {
  
  return NextResponse.json({ ok: true, ignored: true });
}

import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export const maxDuration = 20;

// Chat history is now browser-only (localStorage). These endpoints are kept as
// no-ops so the database never stores per-user conversation history. The client
// (lib/history-backup.ts) no longer calls them, but they still accept requests
// gracefully and never write to storage.

export async function POST() {
  // Intentionally does NOT persist anything. History lives only in the browser.
  return NextResponse.json({ ok: true, ignored: true });
}

export async function GET() {
  // No server-side history exists anymore.
  return NextResponse.json({ chats: [], lastChatId: null, messages: {} });
}

export async function DELETE() {
  // Nothing to clear server-side.
  return NextResponse.json({ ok: true, ignored: true });
}

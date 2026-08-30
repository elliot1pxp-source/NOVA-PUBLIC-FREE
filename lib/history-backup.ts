"use client";

// Chat history now lives ONLY in the browser (localStorage). We deliberately
// do NOT back it up to the server anymore, so the database never accumulates
// per-user conversation history. Every function below is a no-op stub that
// keeps the same exported signature used by app/page.tsx and chat-view.tsx,
// but performs no network I/O. `restoreFromServer` returns null, meaning the
// app relies solely on the local store (which already restores on refresh).

export type RestoredHistory = {
  chats: unknown[];
  lastChatId: string | null;
  messages: Record<string, unknown[]>;
};

/**
 * Debounced push of the current chat list + messages to the server backup.
 * Disabled: history is browser-only now.
 */
export function backupNow(_options?: { messages?: Record<string, unknown[]> }): void {
  // Intentionally does nothing — history is stored only in the browser.
}

/**
 * Immediate flush (used on pagehide/visibilitychange). Disabled.
 */
export function flushBackup(_options?: { messages?: Record<string, unknown[]> }): void {
  // Intentionally does nothing — history is stored only in the browser.
}

/**
 * Remove the server-side backup. Disabled (nothing is ever stored server-side).
 */
export function clearBackup(_chatId?: string): void {
  // Intentionally does nothing — history is stored only in the browser.
}

/**
 * Pull the server backup. Always returns null now, so the app only ever uses
 * the browser-local history.
 */
export async function restoreFromServer(): Promise<RestoredHistory | null> {
  return null;
}

/** Re-exported so callers don't need to import storage directly. */
export { getClientId } from "@/lib/storage";

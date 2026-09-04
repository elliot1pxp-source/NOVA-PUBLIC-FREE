"use client";

// Chat history backup to KV server has been removed.
// All history is stored exclusively in the browser (localStorage).

/**
 * No-op: Chat history is not backed up to server.
 */
export function backupNow(): void {
  // Intentionally does nothing — history is stored only in the browser.
}

/**
 * No-op: Chat history is not backed up to server.
 */
export function flushBackup(): void {
  // Intentionally does nothing — history is stored only in the browser.
}

/**
 * No-op: Chat history is not backed up to server.
 */
export function clearBackup(): void {
  // Intentionally does nothing — history is stored only in the browser.
}

/**
 * Always returns null - no server backup exists.
 */
export async function restoreFromServer(): Promise<null> {
  return null;
}

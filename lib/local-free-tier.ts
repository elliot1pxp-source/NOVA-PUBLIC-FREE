"use client";

const LOCAL_USAGE_PREFIX = "nova_local_free_tier_v1:";
const WINDOW_MS = 24 * 60 * 60 * 1000;
const BLOCK_MS = 3 * 60 * 60 * 1000;
export const TELEGRAM_BONUS_MESSAGES = 20;

export type LocalFreeTierStatus = {
  count: number;
  limit: number;
  remaining: number;
  blocked: boolean;
  blockedUntil?: string;
};

type StoredUsage = {
  count: number;
  windowStart: number;
  blockedUntil?: number;
};

function usageKey(clientId: string, chatId: string): string {
  return `${LOCAL_USAGE_PREFIX}${clientId}:${chatId}`;
}

function bonusKey(clientId: string, chatId: string): string {
  return `${LOCAL_USAGE_PREFIX}telegram-bonus:${clientId}:${chatId}`;
}

export function hasLocalTelegramBonus(clientId: string, chatId: string): boolean {
  try {
    return window.localStorage.getItem(bonusKey(clientId, chatId)) === "1";
  } catch {
    return false;
  }
}

export function grantLocalTelegramBonus(clientId: string, chatId: string): void {
  try {
    window.localStorage.setItem(bonusKey(clientId, chatId), "1");
  } catch {
    // Server-side quota enforcement remains authoritative if storage is unavailable.
  }
}

function readUsage(clientId: string, chatId: string): StoredUsage {
  try {
    const key = usageKey(clientId, chatId);
    const raw = window.localStorage.getItem(key);
    if (!raw) return { count: 0, windowStart: Date.now() };
    const parsed = JSON.parse(raw) as Partial<StoredUsage>;
    const now = Date.now();
    const windowStart = Number(parsed.windowStart);
    if (!Number.isFinite(windowStart) || now - windowStart >= WINDOW_MS) {
      window.localStorage.removeItem(key);
      return { count: 0, windowStart: now };
    }
    return {
      count: Number.isFinite(parsed.count) && Number(parsed.count) >= 0 ? Math.floor(Number(parsed.count)) : 0,
      windowStart,
      blockedUntil: Number.isFinite(parsed.blockedUntil) ? Number(parsed.blockedUntil) : undefined,
    };
  } catch {
    return { count: 0, windowStart: Date.now() };
  }
}

export function readLocalFreeTierStatus(clientId: string, chatId: string, limit = 20): LocalFreeTierStatus {
  const usage = readUsage(clientId, chatId);
  const now = Date.now();
  const baseLimit = Number.isFinite(limit) && limit >= 0 ? Math.floor(limit) : 20;
  const normalizedLimit = hasLocalTelegramBonus(clientId, chatId) && baseLimit > 0
    ? baseLimit + TELEGRAM_BONUS_MESSAGES
    : baseLimit;
  const blocked = normalizedLimit > 0 && Boolean(usage.blockedUntil && usage.blockedUntil > now);
  return {
    count: usage.count,
    limit: normalizedLimit,
    remaining: normalizedLimit === 0 ? -1 : Math.max(normalizedLimit - usage.count, 0),
    blocked,
    blockedUntil: blocked ? new Date(usage.blockedUntil!).toISOString() : undefined,
  };
}

export function syncLocalFreeTierMessageCount(clientId: string, chatId: string, count: number, limit = 20): LocalFreeTierStatus {
  const usage = readUsage(clientId, chatId);
  const normalizedLimit = Number.isFinite(limit) && limit >= 0 ? Math.floor(limit) : 20;
  const now = Date.now();
  const normalizedCount = Math.max(0, Math.floor(count));
  const blockedUntil = normalizedLimit > 0 && normalizedCount >= normalizedLimit
    ? usage.blockedUntil && usage.blockedUntil > now
      ? usage.blockedUntil
      : now + BLOCK_MS
    : undefined;
  const next: StoredUsage = { count: normalizedCount, windowStart: usage.windowStart, blockedUntil };
  try {
    window.localStorage.setItem(usageKey(clientId, chatId), JSON.stringify(next));
  } catch {
    // The server still enforces the quota when browser storage is unavailable.
  }
  return readLocalFreeTierStatus(clientId, chatId, normalizedLimit);
}

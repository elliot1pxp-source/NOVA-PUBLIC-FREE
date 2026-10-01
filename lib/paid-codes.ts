export type PaidCodeTokens = {
  MAIN_BASED_URL_KEY?: string;
  FALLBACK_API_KEY?: string;
  MAIN_BASED_URL?: string;
  FALLBACK_BASED_URL?: string;
};

export const PAID_CODE_MIN_LENGTH = 8;
export const PAID_CODE_MAX_LENGTH = 64;
const PAID_CODE_PATTERN = /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/;

/** Normalizes user-entered codes and rejects ambiguous or unsafe formats. */
export function normalizePaidCode(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toUpperCase();
  if (
    normalized.length < PAID_CODE_MIN_LENGTH ||
    normalized.length > PAID_CODE_MAX_LENGTH ||
    !PAID_CODE_PATTERN.test(normalized)
  ) {
    return null;
  }
  return normalized;
}

export type PaidCode = {
  code: string;
  expiresAt?: string | null;
  durationMinutes?: number;
  maxRedemptions?: number;
  redemptionCount?: number;
  redeemedUserIds?: string[];
  activatedAt?: string | null;
  tokens: PaidCodeTokens;
  redeemed: boolean;
  redeemedBy?: string | null;
  redeemedAt?: string | null;
};

export function getMaxRedemptions(code: PaidCode): number {
  const maxRedemptions = Number(code.maxRedemptions);
  return Number.isInteger(maxRedemptions) && maxRedemptions > 0 ? maxRedemptions : 1;
}

export function getRedeemedUserIds(code: PaidCode): string[] {
  return Array.isArray(code.redeemedUserIds) ? code.redeemedUserIds : [];
}

export function getRedemptionCount(code: PaidCode): number {
  const storedCount = Number(code.redemptionCount);
  if (Number.isInteger(storedCount) && storedCount >= 0) return storedCount;

  const userIds = getRedeemedUserIds(code);
  return userIds.length > 0 ? userIds.length : Number(code.redeemed);
}

export function hasRedeemedCode(code: PaidCode, userId: string): boolean {
  const userIds = getRedeemedUserIds(code);
  return userIds.includes(userId);
}

/**
 * True when the browser owns a redemption recorded under either the
 * server-verified device subject or the legacy client-supplied id.
 *
 * The legacy id is still accepted so codes redeemed before the fix keep working
 * for the browser that redeemed them; new redemptions only ever store the
 * device subject.
 */
export function hasRedeemedCodeForDevice(code: PaidCode, deviceSubject: string, legacyClientId?: string): boolean {
  if (hasRedeemedCode(code, deviceSubject)) return true;
  if (legacyClientId && hasRedeemedCode(code, legacyClientId)) return true;
  return false;
}

export function isCodeExpired(code: PaidCode, now = new Date()): boolean {
  return Boolean(code.expiresAt && new Date(code.expiresAt) <= now);
}

/**
 * Lock key guarding every read-modify-write of the nova:paid-codes blob.
 *
 * This MUST be a single shared key rather than a per-code key. Paid codes are
 * stored as one JSON array, so a writer that touches a different code (or the
 * whole list, as the admin routes do) still races with every other writer.
 * Per-code locks therefore give no protection at all once an admin edit or a
 * second redemption of a different code is in flight.
 */
export const PAID_CODES_LOCK_KEY = "paid-codes";

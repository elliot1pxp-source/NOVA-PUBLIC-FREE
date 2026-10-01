import {
  hasPersistentStorage,
  isProductionRuntime,
  readData,
  runAtomicStorageScript,
  STORAGE_KEYS,
  withLock,
  writeData,
} from "@/lib/server-storage";
import { createHash } from "crypto";

export type FreeTierUsage = {
  count: number;
  windowStart: string;
  blockedUntil?: string;
};

export type FreeTierSubjects = {
  subject: string;
  networkSubject?: string;
};

function telegramBonusKey(subject: string): string {
  return `${STORAGE_KEYS.FREE_TIER_USAGE_V2}:telegram-bonus:${createHash("sha256").update(subject).digest("base64url")}`;
}

export async function grantTelegramBonus(subject: string): Promise<void> {
  await writeData(telegramBonusKey(subject), { grantedAt: new Date().toISOString() });
}

export async function hasTelegramBonus(subject: string): Promise<boolean> {
  const value = await readData<{ grantedAt?: string } | null>(telegramBonusKey(subject), null, { bypassCache: true });
  return Boolean(value?.grantedAt);
}

export class FreeTierLimitError extends Error {}
export class FreeTierStorageError extends Error {}

export const FREE_TIER_MESSAGE_LIMIT = 20;
export const FREE_TIER_BLOCK_DURATION_MS = 3 * 60 * 60 * 1000;
export const FREE_TIER_USAGE_WINDOW_MS = 24 * 60 * 60 * 1000;
export const TELEGRAM_BONUS_MESSAGES = 20;

const USAGE_KEY_PREFIX = `${STORAGE_KEYS.FREE_TIER_USAGE_V2}:`;
const USAGE_TTL_MS = FREE_TIER_USAGE_WINDOW_MS * 2;

const CONSUME_QUOTA_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
local record = nil
if raw then
  local ok, decoded = pcall(cjson.decode, raw)
  if ok and type(decoded) == 'table' then record = decoded end
end
if not record then record = { count = 0, windowStart = ARGV[1] } end

local now = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
local windowMs = tonumber(ARGV[3])
local blockMs = tonumber(ARGV[4])
local ttlMs = tonumber(ARGV[5])
local windowStart = tonumber(record.windowStart) or now
local blockedUntil = tonumber(record.blockedUntil) or 0

if (blockedUntil > 0 and blockedUntil <= now) or now - windowStart >= windowMs then
  record.count = 0
  record.windowStart = now
  record.blockedUntil = nil
  blockedUntil = 0
end

if blockedUntil > now and (tonumber(record.count) or 0) >= limit then
  return { 0, cjson.encode(record) }
end

if (tonumber(record.count) or 0) >= limit then
  record.blockedUntil = now + blockMs
  redis.call('SET', KEYS[1], cjson.encode(record), 'PX', ttlMs)
  return { 0, cjson.encode(record) }
end

record.count = (tonumber(record.count) or 0) + 1
if record.count >= limit then record.blockedUntil = now + blockMs end
redis.call('SET', KEYS[1], cjson.encode(record), 'PX', ttlMs)
return { 1, cjson.encode(record) }
`;

export async function getFreeTierMessageLimit(): Promise<number> {
  try {
    const settings = await readData<{ freeTierMessageLimit?: number }>(
      STORAGE_KEYS.GLOBAL_SETTINGS,
      {}
    );
    const raw = settings?.freeTierMessageLimit;
    const n = typeof raw === "number" ? raw : Number(raw);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : FREE_TIER_MESSAGE_LIMIT;
  } catch {
    return FREE_TIER_MESSAGE_LIMIT;
  }
}

function usageKey(subject: string): string {
  if (!/^(device|network):[A-Za-z0-9_-]{32,128}$/.test(subject)) {
    throw new FreeTierStorageError("Invalid free-tier subject.");
  }
  return `${USAGE_KEY_PREFIX}${subject}`;
}

function fromStoredUsage(value: unknown, now = Date.now()): FreeTierUsage {
  const record = value as Partial<FreeTierUsage> | null;
  const count = Number.isFinite(record?.count) && Number(record?.count) >= 0
    ? Math.floor(Number(record?.count))
    : 0;
  const windowStart = typeof record?.windowStart === "string"
    ? record.windowStart
    : new Date(now).toISOString();
  return {
    count,
    windowStart,
    blockedUntil: typeof record?.blockedUntil === "string" ? record.blockedUntil : undefined,
  };
}

function fromAtomicUsage(value: unknown, now = Date.now()): FreeTierUsage {
  if (typeof value !== "string") return fromStoredUsage(null, now);
  try {
    const record = JSON.parse(value) as { count?: unknown; windowStart?: unknown; blockedUntil?: unknown };
    const windowStart = Number(record.windowStart);
    const blockedUntil = Number(record.blockedUntil);
    return {
      count: Number.isFinite(record.count) && Number(record.count) >= 0 ? Math.floor(Number(record.count)) : 0,
      windowStart: Number.isFinite(windowStart)
        ? new Date(windowStart).toISOString()
        : new Date(now).toISOString(),
      blockedUntil: Number.isFinite(blockedUntil) && blockedUntil > 0
        ? new Date(blockedUntil).toISOString()
        : undefined,
    };
  } catch {
    return fromStoredUsage(null, now);
  }
}

function resetUsageIfNeeded(record: FreeTierUsage, now: number): FreeTierUsage {
  const windowStart = new Date(record.windowStart).getTime();
  const blockedUntil = record.blockedUntil ? new Date(record.blockedUntil).getTime() : 0;
  if (
    (blockedUntil > 0 && blockedUntil <= now) ||
    !Number.isFinite(windowStart) ||
    now - windowStart >= FREE_TIER_USAGE_WINDOW_MS
  ) {
    return { count: 0, windowStart: new Date(now).toISOString() };
  }
  return record;
}

async function consumeInDevelopment(subject: string, limit: number): Promise<{ allowed: boolean; usage: FreeTierUsage }> {
  const key = usageKey(subject);
  return withLock(`free-tier:${subject}`, async () => {
    const now = Date.now();
    const current = resetUsageIfNeeded(
      fromStoredUsage(
        await readData<Partial<FreeTierUsage> | null>(key, null, { bypassCache: true }),
        now
      ),
      now
    );
    const blockedUntil = current.blockedUntil ? new Date(current.blockedUntil).getTime() : 0;
    if (blockedUntil > now && current.count >= limit) return { allowed: false, usage: current };

    if (current.count >= limit) {
      const usage = { ...current, blockedUntil: new Date(now + FREE_TIER_BLOCK_DURATION_MS).toISOString() };
      await writeData(key, usage);
      return { allowed: false, usage };
    }

    const usage: FreeTierUsage = { ...current, count: current.count + 1 };
    if (usage.count >= limit) usage.blockedUntil = new Date(now + FREE_TIER_BLOCK_DURATION_MS).toISOString();
    await writeData(key, usage);
    return { allowed: true, usage };
  });
}

async function consumeSubject(subject: string, limit: number): Promise<{ allowed: boolean; usage: FreeTierUsage }> {
  if (!hasPersistentStorage()) {
    if (isProductionRuntime()) {
      throw new FreeTierStorageError(
        "Free-tier protection requires Redis or Vercel KV in production."
      );
    }
    return consumeInDevelopment(subject, limit);
  }

  const now = Date.now();
  try {
    const result = await runAtomicStorageScript(usageKey(subject), CONSUME_QUOTA_SCRIPT, [
      String(now),
      String(limit),
      String(FREE_TIER_USAGE_WINDOW_MS),
      String(FREE_TIER_BLOCK_DURATION_MS),
      String(USAGE_TTL_MS),
    ]);
    if (!Array.isArray(result) || result.length < 2) {
      throw new Error("Unexpected quota storage response.");
    }
    return { allowed: Number(result[0]) === 1, usage: fromAtomicUsage(result[1], now) };
  } catch (error) {
    console.error("[free-tier] atomic quota update failed", error);
    throw new FreeTierStorageError("Free-tier protection is temporarily unavailable.");
  }
}

function uniqueSubjects({ subject, networkSubject }: FreeTierSubjects, chatId?: string): string[] {
  const baseSubjects = [subject, networkSubject].filter((value): value is string => Boolean(value));
  if (!chatId || !chatId.trim()) {
    return Array.from(new Set(baseSubjects));
  }

  const suffix = createHash("sha256").update(chatId.trim()).digest("base64url");
  return Array.from(
    new Set(
      baseSubjects.map((value) =>
        value.includes(":")
          ? `${value.split(":", 1)[0]}:${suffix}`
          : `${value}:${suffix}`
      )
    )
  );
}

/**
 * Identity-wide subjects, with no chat scoping.
 *
 * These are charged IN ADDITION to the per-chat subjects. Scoping the counter
 * to a hash of `chatId` alone meant every new chat started a fresh allowance,
 * so a single browser could send unlimited messages simply by starting a new
 * chat - which is exactly what the per-chat key was meant to avoid.
 */
function deviceWideSubjects({ subject, networkSubject }: FreeTierSubjects): string[] {
  return Array.from(new Set([subject, networkSubject].filter((value): value is string => Boolean(value))));
}

/**
 * Raises the stored count to at least `minimum` for every subject in scope.
 *
 * The authoritative count is still incremented once per accepted request by
 * `enforceFreeTierLimit`. This only ever moves it UPWARD, so it cannot be used
 * to buy extra messages - the purpose is the opposite: a client that resets its
 * own local counter (or loses it) must not end up displaying a lower number
 * than the messages it has already sent. Reconciliation is one-way by design.
 */
export async function reconcileFreeTierUsage(
  subjects: FreeTierSubjects,
  chatId: string | undefined,
  minimum: number
): Promise<void> {
  if (!Number.isFinite(minimum) || minimum <= 0) return;
  const target = Math.floor(minimum);
  const limit = await getFreeTierMessageLimit();
  if (limit === 0) return;

  for (const subject of Array.from(new Set([...deviceWideSubjects(subjects), ...uniqueSubjects(subjects, chatId)]))) {
    const key = usageKey(subject);
    await withLock(`free-tier:${subject}`, async () => {
      const now = Date.now();
      const current = resetUsageIfNeeded(
        fromStoredUsage(await readData<Partial<FreeTierUsage> | null>(key, null, { bypassCache: true }), now),
        now
      );
      if (current.count >= target) return;
      const usage: FreeTierUsage = { ...current, count: target };
      // Reaching the limit this way must block, exactly as normal consumption does.
      const effectiveLimit = await hasTelegramBonus(subjects.subject)
        ? limit + TELEGRAM_BONUS_MESSAGES
        : limit;
      if (usage.count >= effectiveLimit) {
        usage.blockedUntil = new Date(now + FREE_TIER_BLOCK_DURATION_MS).toISOString();
      }
      await writeData(key, usage);
    });
  }
}

export async function enforceFreeTierLimit(
  subjects: FreeTierSubjects,
  bonusSubject?: string,
  chatId?: string
): Promise<void> {
  const limit = await getFreeTierMessageLimit();
  if (limit === 0) return; // An administrator can explicitly configure an unlimited tier.
  const effectiveLimit = await hasTelegramBonus(bonusSubject ?? subjects.subject)
    ? limit + TELEGRAM_BONUS_MESSAGES
    : limit;

  /*
   * Charge the identity-wide counter and the per-chat counter together. The
   * per-chat key alone let a new chat reset the allowance, so the device-wide
   * subject is what actually caps a single visitor.
   */
  for (const subject of deviceWideSubjects(subjects)) {
    const result = await consumeSubject(subject, effectiveLimit);
    if (!result.allowed) {
      throw new FreeTierLimitError(`Free tier message limit reached: ${effectiveLimit} messages. Please wait 3 hours for the reset.`);
    }
  }

  for (const subject of uniqueSubjects(subjects, chatId)) {
    const result = await consumeSubject(subject, effectiveLimit);
    if (!result.allowed) {
      throw new FreeTierLimitError(`Free tier message limit reached: ${effectiveLimit} messages. Please wait 3 hours for the reset.`);
    }
  }
}

async function readSubjectUsage(subject: string): Promise<FreeTierUsage> {
  const key = usageKey(subject);
  return resetUsageIfNeeded(
    fromStoredUsage(
      await readData<Partial<FreeTierUsage> | null>(key, null, { bypassCache: true })
    ),
    Date.now()
  );
}

export async function getFreeTierStatus(subjects: FreeTierSubjects, chatId?: string) {
  const limit = await getFreeTierMessageLimit();
  if (limit === 0) {
    return { count: 0, limit: 0, remaining: -1, unlimited: true, blocked: false, blockedUntil: undefined };
  }

  if (!hasPersistentStorage() && isProductionRuntime()) {
    throw new FreeTierStorageError("Free-tier protection requires Redis or Vercel KV in production.");
  }

  /*
   * Report the identity-wide count as well as the per-chat one, so the number
   * the UI shows matches what actually gates the next request. Reading only the
   * per-chat key made a brand-new chat display a fresh 0/20.
   */
  const scopedSubjects = Array.from(
    new Set([...deviceWideSubjects(subjects), ...uniqueSubjects(subjects, chatId)])
  );
  const usages = await Promise.all(scopedSubjects.map(readSubjectUsage));
  const effectiveLimit = await hasTelegramBonus(subjects.subject)
    ? limit + TELEGRAM_BONUS_MESSAGES
    : limit;
  const now = Date.now();
  const count = Math.max(0, ...usages.map((usage) => usage.count));
  const blockedUntil = usages
    .map((usage) => usage.blockedUntil)
    .filter((value): value is string => Boolean(value && new Date(value).getTime() > now))
    .sort()
    .at(-1);

  return {
    count,
    limit: effectiveLimit,
    remaining: Math.max(effectiveLimit - count, 0),
    blocked: Boolean(blockedUntil),
    blockedUntil,
  };
}

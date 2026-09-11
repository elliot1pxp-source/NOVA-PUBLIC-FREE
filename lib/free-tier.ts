import { readData, writeData, STORAGE_KEYS, withLock } from "@/lib/server-storage";

export type FreeTierUsage = {
  count: number;
  windowStart: string;
  blockedUntil?: string;
  
  
  lastMessageId?: string;
};

export const FREE_TIER_MESSAGE_LIMIT = 20;
export const FREE_TIER_BLOCK_DURATION_MS = 3 * 60 * 60 * 1000;
export const FREE_TIER_USAGE_WINDOW_MS = 24 * 60 * 60 * 1000;
export const TELEGRAM_BONUS_MESSAGES = 20;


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

function effectiveLimit(limit: number, telegramBonusGranted: boolean): number {
  return limit === 0 || !telegramBonusGranted
    ? limit
    : limit + TELEGRAM_BONUS_MESSAGES;
}

function createEmptyUsage(): FreeTierUsage {
  return {
    count: 0,
    windowStart: new Date(0).toISOString(),
  };
}

export async function getFreeTierUsage(clientId: string, chatId: string): Promise<FreeTierUsage> {
  const usage = await readData<Record<string, Record<string, FreeTierUsage>>>(STORAGE_KEYS.FREE_TIER_USAGE, {});
  const clientUsage = usage[clientId] ?? {};
  return clientUsage[chatId] ?? createEmptyUsage();
}

export async function saveFreeTierUsage(clientId: string, chatId: string, usageRecord: FreeTierUsage) {
  const usage = await readData<Record<string, Record<string, FreeTierUsage>>>(STORAGE_KEYS.FREE_TIER_USAGE, {});
  const clientUsage = usage[clientId] ?? {};
  usage[clientId] = {
    ...clientUsage,
    [chatId]: usageRecord,
  };
  await writeData(STORAGE_KEYS.FREE_TIER_USAGE, usage);
}

export function formatBlockedUntil(blockedUntil?: string): string | null {
  if (!blockedUntil) return null;
  const blockedDate = new Date(blockedUntil);
  return Number.isNaN(blockedDate.getTime()) ? null : blockedDate.toISOString();
}

export async function enforceFreeTierLimit(
  clientId: string,
  chatId: string,
  lastUserMessageId?: string,
  telegramBonusGranted = false
) {
  
  
  
  return withLock(`free-tier:${clientId}:${chatId}`, async () => {
    const now = Date.now();
    const limit = await getFreeTierMessageLimit();
    
    
    if (limit === 0) {
      const usageRecord = await getFreeTierUsage(clientId, chatId);
      if (usageRecord.blockedUntil) {
        usageRecord.count = 0;
        usageRecord.blockedUntil = undefined;
        usageRecord.lastMessageId = undefined;
        usageRecord.windowStart = new Date(now).toISOString();
        await saveFreeTierUsage(clientId, chatId, usageRecord);
      }
      return;
    }
    const usageRecord = await getFreeTierUsage(clientId, chatId);
    const effectiveMessageLimit = effectiveLimit(limit, telegramBonusGranted);
    const currentWindowStart = new Date(usageRecord.windowStart).getTime();
    const blockedUntil = usageRecord.blockedUntil ? new Date(usageRecord.blockedUntil).getTime() : 0;

    if (blockedUntil > now && usageRecord.count >= effectiveMessageLimit) {
      throw new Error(`Free tier message limit reached: ${effectiveMessageLimit} messages. Please wait 3 hours for the reset or start a new chat.`);
    }

    
    
    if (lastUserMessageId && usageRecord.lastMessageId === lastUserMessageId) {
      return;
    }

    if (usageRecord.blockedUntil && blockedUntil <= now) {
      usageRecord.count = 0;
      usageRecord.blockedUntil = undefined;
      usageRecord.lastMessageId = undefined;
      usageRecord.windowStart = new Date(now).toISOString();
    } else if (now - currentWindowStart >= FREE_TIER_USAGE_WINDOW_MS) {
      usageRecord.count = 0;
      usageRecord.blockedUntil = undefined;
      usageRecord.lastMessageId = undefined;
      usageRecord.windowStart = new Date(now).toISOString();
    }

    if (usageRecord.count >= effectiveMessageLimit) {
      usageRecord.blockedUntil = new Date(now + FREE_TIER_BLOCK_DURATION_MS).toISOString();
      await saveFreeTierUsage(clientId, chatId, usageRecord);
      throw new Error(`Free tier message limit reached: ${effectiveMessageLimit} messages. Please wait 3 hours for the reset or start a new chat.`);
    }

    usageRecord.count += 1;
    usageRecord.lastMessageId = lastUserMessageId ?? usageRecord.lastMessageId;
    if (usageRecord.count >= effectiveMessageLimit) {
      usageRecord.blockedUntil = new Date(now + FREE_TIER_BLOCK_DURATION_MS).toISOString();
    }

    await saveFreeTierUsage(clientId, chatId, usageRecord);
  });
}

export async function getFreeTierStatus(clientId: string, chatId: string) {
  const now = Date.now();
  const limit = await getFreeTierMessageLimit();
  const usageRecord = await getFreeTierUsage(clientId, chatId);
  
  if (limit === 0) {
    return {
      count: usageRecord.count,
      limit: 0,
      remaining: -1,
      unlimited: true,
      blocked: false,
      blockedUntil: undefined,
    };
  }
  const blockedUntil = usageRecord.blockedUntil ? new Date(usageRecord.blockedUntil).getTime() : 0;
  const isBlocked = blockedUntil > now;
  const remaining = Math.max(limit - usageRecord.count, 0);
  const blockedUntilIso = isBlocked ? new Date(blockedUntil).toISOString() : undefined;

  return {
    count: usageRecord.count,
    limit,
    remaining,
    blocked: isBlocked,
    blockedUntil: blockedUntilIso,
  };
}

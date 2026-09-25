import {
  hasPersistentStorage,
  isProductionRuntime,
  readData,
  runAtomicStorageScript,
  withLock,
  writeData,
} from "@/lib/server-storage";
import type { FreeTierSubjects } from "@/lib/free-tier";

const MAX_CHECKS = 8;
const WINDOW_MS = 10 * 60 * 1000;
const KEY_PREFIX = "nova:paid-code-checks:";

const INCREMENT_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
local ttl = redis.call('PTTL', KEYS[1])
return { count, ttl }
`;

export class PaidCodeRateLimitError extends Error {}
export class PaidCodeRateLimitStorageError extends Error {}

type LocalAttemptRecord = { count: number; resetAt: number };

function keyFor(subject: string): string {
  if (!/^(device|network):[A-Za-z0-9_-]{32,128}$/.test(subject)) {
    throw new PaidCodeRateLimitError("Invalid verification identity.");
  }
  return `${KEY_PREFIX}${subject}`;
}

function subjects({ subject, networkSubject }: FreeTierSubjects): string[] {
  return Array.from(new Set([subject, networkSubject].filter((item): item is string => Boolean(item))));
}

async function incrementLocally(subject: string): Promise<{ count: number; retryAfterSeconds: number }> {
  const key = keyFor(subject);
  return withLock(`paid-code-check:${subject}`, async () => {
    const now = Date.now();
    const stored = await readData<LocalAttemptRecord | null>(key, null, { bypassCache: true });
    const current = stored && stored.resetAt > now
      ? stored
      : { count: 0, resetAt: now + WINDOW_MS };
    current.count += 1;
    await writeData(key, current);
    return {
      count: current.count,
      retryAfterSeconds: Math.max(1, Math.ceil((current.resetAt - now) / 1000)),
    };
  });
}

async function increment(subject: string): Promise<{ count: number; retryAfterSeconds: number }> {
  if (!hasPersistentStorage()) {
    if (isProductionRuntime()) {
      throw new PaidCodeRateLimitStorageError(
        "Paid-code verification requires Redis or Vercel KV in production."
      );
    }
    return incrementLocally(subject);
  }

  try {
    const result = await runAtomicStorageScript(keyFor(subject), INCREMENT_SCRIPT, [String(WINDOW_MS)]);
    if (!Array.isArray(result) || result.length < 2) throw new Error("Unexpected rate-limit response.");
    return {
      count: Number(result[0]),
      retryAfterSeconds: Math.max(1, Math.ceil(Number(result[1]) / 1000)),
    };
  } catch (error) {
    console.error("[paid-code] rate-limit update failed", error);
    throw new PaidCodeRateLimitStorageError("Paid-code verification is temporarily unavailable.");
  }
}

export async function enforcePaidCodeCheckRateLimit(identity: FreeTierSubjects): Promise<void> {
  for (const subject of subjects(identity)) {
    const result = await increment(subject);
    if (result.count > MAX_CHECKS) {
      throw new PaidCodeRateLimitError(
        `Too many code checks. Please wait ${result.retryAfterSeconds} seconds and try again.`
      );
    }
  }
}

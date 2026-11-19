

import { promises as fs } from "fs";
import path from "path";
import os from "os";
import {
  decryptStorageValue,
  encryptStorageValue,
  isEncryptedStorageKey,
  StorageDecryptionError,
} from "@/lib/storage-encryption";




const isLocalMode = process.env.local === "true" || process.env.LOCAL === "true";



const LOCAL_DATA_DIR = path.join(os.homedir(), ".nova-data");
const LOCAL_DATA_FILE = path.join(LOCAL_DATA_DIR, "local-storage.json");


let localWriteTimer: ReturnType<typeof setTimeout> | null = null;
let localWritePending = false;

async function ensureLocalDataDir(): Promise<void> {
  try {
    await fs.mkdir(LOCAL_DATA_DIR, { recursive: true, mode: 0o700 });
    await fs.chmod(LOCAL_DATA_DIR, 0o700);
  } catch {
    
  }
}

async function loadLocalData(): Promise<Record<string, string>> {
  try {
    await ensureLocalDataDir();
    const raw = await fs.readFile(LOCAL_DATA_FILE, "utf-8");
    await fs.chmod(LOCAL_DATA_FILE, 0o600);
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      return parsed as Record<string, string>;
    }
  } catch {
    
  }
  return {};
}

async function flushLocalData(data: Record<string, string>): Promise<void> {
  try {
    await ensureLocalDataDir();
    
    const tmpFile = `${LOCAL_DATA_FILE}.tmp`;
    await fs.writeFile(tmpFile, JSON.stringify(data), { encoding: "utf-8", mode: 0o600 });
    await fs.chmod(tmpFile, 0o600);
    await fs.rename(tmpFile, LOCAL_DATA_FILE);
    await fs.chmod(LOCAL_DATA_FILE, 0o600);
  } catch {
    
  }
}

function scheduleLocalFlush(): void {
  if (localWriteTimer) {
    clearTimeout(localWriteTimer);
  }
  localWritePending = true;
  localWriteTimer = setTimeout(() => {
    localWriteTimer = null;
    if (localWritePending) {
      localWritePending = false;
      void flushLocalData(memoryStore);
    }
  }, 200);
}



function registerGracefulShutdown(): void {
  if (!isLocalMode) return;
  let shutdownInProgress = false;
  const onSignal = (signal: string) => {
    if (shutdownInProgress) return;
    shutdownInProgress = true;
    console.log(`[storage] received ${signal} — flushing local data to disk...`);
    if (localWriteTimer) {
      clearTimeout(localWriteTimer);
      localWriteTimer = null;
    }
    if (localWritePending) {
      localWritePending = false;
      void flushLocalData(memoryStore).then(() => {
        console.log("[storage] local data flushed successfully.");
      });
    }
  };
  try { process.on("SIGTERM", () => onSignal("SIGTERM")); } catch {}
  try { process.on("SIGINT", () => onSignal("SIGINT")); } catch {}
}
registerGracefulShutdown();


let localDataLoaded = false;
async function ensureLocalDataLoaded(): Promise<void> {
  if (localDataLoaded || !isLocalMode) return;
  localDataLoaded = true;
  const data = await loadLocalData();
  Object.assign(memoryStore, data);
}


let redisClient: any = null;


let kv: any = null;


function isCloudflareWorkers(): boolean {
  try {
    const ua = (globalThis as any).navigator?.userAgent;
    return typeof ua === "string" && ua.includes("Cloudflare");
  } catch {
    return false;
  }
}

function getRedisConfig() {
  
  if (isLocalMode) return null;
  
  
  
  if (isCloudflareWorkers()) return null;
  
  if (process.env.REDIS_URL) {
    return { type: "tcp" as const, url: process.env.REDIS_URL };
  }
  return null;
}






function getKvConfig() {
  
  if (isLocalMode) return null;

  if (process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN) {
    return { url: process.env.KV_REST_API_URL, token: process.env.KV_REST_API_TOKEN };
  }

  if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
    return { url: process.env.UPSTASH_REDIS_REST_URL, token: process.env.UPSTASH_REDIS_REST_TOKEN };
  }

  return null;
}

async function getRedis(): Promise<any> {
  if (redisClient) return redisClient;
  const config = getRedisConfig();
  if (!config) throw new Error("Redis is not configured (REDIS_URL missing)");
  const { Redis } = await import("ioredis");
  
  
  
  
  redisClient = new Redis(config.url, {
    lazyConnect: true,
    
    connectTimeout: 3000,
    maxRetriesPerRequest: 2,
    enableOfflineQueue: true,
  });
  redisClient.on("error", (err: Error) => {
    console.error("[storage] redis connection error:", err.message);
  });
  return redisClient;
}

async function getKv() {
  if (kv) return kv;

  const config = getKvConfig();
  if (!config) {
    throw new Error("Redis (REST) is not configured");
  }

  const { createClient } = await import("@vercel/kv");
  kv = createClient({ ...config, cache: "no-store" });
  return kv;
}

function isVercelProduction(): boolean {
  return process.env.VERCEL === "1" || process.env.VERCEL_ENV === "production";
}

export function isProductionRuntime(): boolean {
  return process.env.NODE_ENV === "production";
}


function hasRedisConfig(): boolean {
  return getRedisConfig() !== null || getKvConfig() !== null;
}

export function hasPersistentStorage(): boolean {
  return hasRedisConfig() && !storageDegraded;
}


async function getStore(): Promise<{ get: (k: string) => Promise<any>; set: (k: string, v: any) => Promise<void> }> {
  if (getRedisConfig()) {
    const r = await getRedis();
    return {
      get: async (k: string) => {
        const raw = await r.get(k);
        if (raw === null || raw === undefined) return raw;
        try {
          return JSON.parse(raw);
        } catch {
          
          return raw;
        }
      },
      set: (k: string, v: any) => r.set(k, JSON.stringify(v)),
    };
  }
  if (getKvConfig()) {
    const k = await getKv();
    return {
      get: (key: string) => k.get(key),
      set: (key: string, v: any) => k.set(key, v),
    };
  }
  throw new Error("No persistent store configured");
}

/** Executes a Redis Lua script against one key on either supported persistent store. */
export async function runAtomicStorageScript(
  key: string,
  script: string,
  args: string[]
): Promise<unknown> {
  if (storageDegraded) throw new Error("Persistent storage is degraded");
  try {
    let result: unknown;
    if (getRedisConfig()) {
      const redis = await getRedis();
      result = await withStorageTimeout(
        redis.eval(script, 1, key, ...args),
        `eval ${key}`
      );
    } else if (getKvConfig()) {
      const client = await getKv();
      result = await withStorageTimeout(
        client.eval(script, [key], args),
        `eval ${key}`
      );
    } else {
      throw new Error("Persistent storage is not configured");
    }
    readCache.delete(key);
    return result;
  } catch (error) {
    if (isKvQuotaError(error)) {
      markStorageDegraded(error instanceof Error ? error.message : String(error));
    }
    throw error;
  }
}



const memoryStore: Record<string, string> = {};


const STORAGE_TIMEOUT_MS = 3000;

async function withStorageTimeout<T>(
  promise: Promise<T>,
  label: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`Storage ${label} timed out after ${STORAGE_TIMEOUT_MS}ms`)),
      STORAGE_TIMEOUT_MS
    );
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}


const READ_CACHE_TTL_MS = 5_000;
const READ_CACHE_MAX = 200;
type CacheEntry = { value: string; expires: number };
const readCache = new Map<string, CacheEntry>();
const CACHE_MISS = "__miss__";

function cacheSet(key: string, value: string) {
  if (readCache.size >= READ_CACHE_MAX) {
    
    const first = readCache.keys().next().value as string | undefined;
    if (first !== undefined) readCache.delete(first);
  }
  readCache.set(key, { value, expires: Date.now() + READ_CACHE_TTL_MS });
}


let storageDegraded = false;
let storageDegradedReason: string | null = null;

function markStorageDegraded(reason: string) {
  if (!storageDegraded) {
    storageDegraded = true;
    storageDegradedReason = reason;
    console.error(
      `[storage] KV unavailable — degrading to in-memory for this process. Reason: ${reason}`
    );
  }
}

export function isStorageDegraded(): boolean {
  return storageDegraded;
}

export function getStorageDegradedReason(): string | null {
  return storageDegradedReason;
}


export function getStorageMode(): {
  mode: "redis-tcp" | "redis-rest" | "memory" | "local";
  configured: boolean;
  degraded: boolean;
} {
  if (isLocalMode) {
    return { mode: "local", configured: false, degraded: false };
  }
  let mode: "redis-tcp" | "redis-rest" | "memory" = "memory";
  if (getRedisConfig()) {
    mode = "redis-tcp";
  } else if (getKvConfig()) {
    mode = "redis-rest";
  }
  return {
    mode,
    configured: mode !== "memory",
    degraded: storageDegraded,
  };
}


function isKvQuotaError(err: unknown): boolean {
  if (!err) return false;
  const msg = err instanceof Error ? err.message : String(err);
  return /max requests limit exceeded|ERR max requests|quota|429/i.test(msg);
}

function decodeStoredValue<T>(key: string, value: unknown): T {
  const serialized = typeof value === "string" ? value : JSON.stringify(value ?? null);
  return JSON.parse(decryptStorageValue(key, serialized)) as T;
}

export async function readData<T = any>(
  key: string,
  defaultValue: T,
  opts?: { bypassCache?: boolean }
): Promise<T> {
  
  if (isLocalMode) {
    
    await ensureLocalDataLoaded();
    if (memoryStore[key] === undefined) return defaultValue;
    const serialized = decryptStorageValue(key, memoryStore[key]);
    try { return JSON.parse(serialized) as T; } catch { return defaultValue; }
  }

  
  
  
  
  if (!opts?.bypassCache) {
    const cached = readCache.get(key);
    if (cached && cached.expires > Date.now()) {
      if (cached.value === CACHE_MISS) return defaultValue;
      try {
        return JSON.parse(cached.value) as T;
      } catch {
        
      }
    }
  }

  if (hasRedisConfig() && !storageDegraded) {
    try {
      const store = await getStore();
      const data = await withStorageTimeout(store.get(key), `get ${key}`);
      if (data === null || data === undefined) {
        cacheSet(key, CACHE_MISS);
        return defaultValue;
      }
      
      
      
      
      
      if (typeof data === "string") {
        try {
          const reparsed = decodeStoredValue<T>(key, data);
          if (reparsed !== null && typeof reparsed === "object") {
            const serialized = JSON.stringify(reparsed);
            cacheSet(key, serialized);
            return reparsed;
          }
        } catch (err) {
          if (err instanceof StorageDecryptionError) throw err;
        }
        cacheSet(key, CACHE_MISS);
        return defaultValue;
      }
      const decoded = decodeStoredValue<T>(key, data);
      const serialized = JSON.stringify(decoded);
      cacheSet(key, serialized);
      return decoded;
    } catch (err) {
      
      
      
      
      
      
      
      if (err instanceof StorageDecryptionError) throw err;
      if (isKvQuotaError(err)) {
        markStorageDegraded(err instanceof Error ? err.message : String(err));
      } else {
        console.error(`Storage read error for ${key}:`, err);
      }
      
    }
  }

  if (isVercelProduction() && hasRedisConfig()) {
    
  } else if (isVercelProduction()) {
    throw new Error("Redis is not configured. Set REDIS_URL (Railway) or KV_REST_API_URL/KV_REST_API_TOKEN or UPSTASH_REDIS_REST_URL/UPSTASH_REDIS_REST_TOKEN for persistent storage.");
  }

  
  if (memoryStore[key] === undefined) return defaultValue;
  const serialized = decryptStorageValue(key, memoryStore[key]);
  try { return JSON.parse(serialized) as T; } catch { return defaultValue; }
}

export async function writeData<T = any>(key: string, data: T): Promise<void> {
  const serialized = JSON.stringify(data);
  const persistedValue = encryptStorageValue(key, serialized);

  
  if (isLocalMode) {
    
    
    
    await ensureLocalDataLoaded();
    memoryStore[key] = persistedValue;
    
    scheduleLocalFlush();
    return;
  }

  
  
  cacheSet(key, serialized);

  if (hasRedisConfig() && !storageDegraded) {
    try {
      const store = await getStore();
      await withStorageTimeout(
        store.set(key, isEncryptedStorageKey(key) ? persistedValue : data),
        `set ${key}`
      );
      return;
    } catch (err) {
      
      
      
      
      
      
      if (isKvQuotaError(err)) {
        markStorageDegraded(err instanceof Error ? err.message : String(err));
      } else {
        console.error(`Storage write error for ${key}:`, err);
      }
      
    }
  }

  if (isVercelProduction() && hasRedisConfig()) {
    
  } else if (isVercelProduction()) {
    throw new Error("Redis is not configured. Set KV_REST_API_URL/KV_REST_API_TOKEN or UPSTASH_REDIS_REST_URL/UPSTASH_REDIS_REST_TOKEN for persistent storage.");
  }

  
  memoryStore[key] = persistedValue;
}


export const STORAGE_KEYS = {
  PAID_CODES: "nova:paid-codes",
  GLOBAL_SETTINGS: "nova:global-settings",
  GLOBAL_SETTINGS_HISTORY: "nova:global-settings-history",
  FREE_TIER_USAGE: "nova:free-tier-usage",
  FREE_TIER_USAGE_V2: "nova:free-tier-usage-v2",
  SETTINGS_VERSION: "nova:settings-version",
} as const;




const lockReleases = new Map<string, Promise<void>>();


const LOCK_PREFIX = "nova:__lock__:";
const LOCK_TTL_MS = 10_000;
const LOCK_RENEW_INTERVAL_MS = 3_000;
const LOCK_WAIT_TIMEOUT_MS = 8_000;
const LOCK_POLL_MIN_MS = 25;
const LOCK_POLL_MAX_MS = 250;


/**
 * Releases a lock only if we still own it. Without the token check a lock that
 * had already expired (and been re-acquired by another instance) would be
 * deleted out from under its new owner.
 */
const RELEASE_LOCK_SCRIPT = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
end
return 0
`;

/** Extends the TTL only while we still hold the lock. */
const RENEW_LOCK_SCRIPT = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("pexpire", KEYS[1], ARGV[2])
end
return 0
`;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomLockToken(): string {
  const globalCrypto = globalThis.crypto;
  if (globalCrypto?.randomUUID) return globalCrypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Whether a cross-instance lock is possible. Requires the TCP Redis client:
 * SET NX PX plus EVAL are needed, and the REST/KV backend's `eval` support is
 * not dependable enough to build a mutex on.
 */
function supportsDistributedLock(): boolean {
  return !isLocalMode && !storageDegraded && getRedisConfig() !== null;
}

/**
 * Redis-backed mutex shared across every server instance.
 *
 * The previous implementation was a per-process promise chain, so on Netlify —
 * where each lambda runs in its own isolate — two concurrent requests could
 * both read the paid-code list, mutate it, and write it back, silently losing
 * one of the writes. This uses SET NX PX for mutual exclusion plus a Lua
 * compare-and-delete for release, and renews the TTL while the work runs so a
 * slow request cannot have its lock expire underneath it.
 */
async function withDistributedLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const lockKey = `${LOCK_PREFIX}${key}`;
  const token = randomLockToken();
  const redis = await getRedis();

  const deadline = Date.now() + LOCK_WAIT_TIMEOUT_MS;
  let delay = LOCK_POLL_MIN_MS;
  let acquired = false;

  while (Date.now() < deadline) {
    const result = await redis.set(lockKey, token, "PX", LOCK_TTL_MS, "NX");
    if (result === "OK" || result === true) {
      acquired = true;
      break;
    }
    await sleep(delay);
    delay = Math.min(LOCK_POLL_MAX_MS, Math.floor(delay * 1.6));
  }

  if (!acquired) {
    throw new Error(`Timed out waiting for lock "${key}"`);
  }

  // Hold the TTL open for as long as the critical section runs. If renewal
  // ever fails the lock will expire and another instance may proceed; we log
  // rather than throw because the work itself might still succeed.
  const renewTimer = setInterval(() => {
    void redis
      .eval(RENEW_LOCK_SCRIPT, 1, lockKey, token, String(LOCK_TTL_MS))
      .catch((err: unknown) => {
        console.error(`Lock renewal failed for "${key}":`, err);
      });
  }, LOCK_RENEW_INTERVAL_MS);

  if (typeof renewTimer.unref === "function") renewTimer.unref();

  try {
    return await fn();
  } finally {
    clearInterval(renewTimer);
    try {
      await redis.eval(RELEASE_LOCK_SCRIPT, 1, lockKey, token);
    } catch (err) {
      console.error(`Lock release failed for "${key}":`, err);
    }
  }
}

/**
 * Serializes read-modify-write sequences for `key`.
 *
 * Uses a cross-instance Redis lock when one is available, and always composes
 * with the in-process chain so concurrent requests landing on the same isolate
 * queue up immediately instead of polling.
 */
export function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prevRelease = lockReleases.get(key);
  let release!: () => void;
  const myRelease = new Promise<void>((resolve) => {
    release = resolve;
  });

  lockReleases.set(key, myRelease);

  const run = async (): Promise<T> => {
    try {
      if (prevRelease) await prevRelease;

      if (supportsDistributedLock()) {
        try {
          return await withDistributedLock(key, fn);
        } catch (err) {
          if (err instanceof Error && err.message.startsWith("Timed out waiting for lock")) {
            throw err;
          }
          console.error(`Distributed lock unavailable for "${key}", proceeding unlocked:`, err);
        }
      }

      return await fn();
    } finally {
      release();

      if (lockReleases.get(key) === myRelease) {
        lockReleases.delete(key);
      }
    }
  };

  return run();
}



import { promises as fs } from "fs";
import path from "path";
import os from "os";




const isLocalMode = process.env.local === "true" || process.env.LOCAL === "true";



const LOCAL_DATA_DIR = path.join(os.homedir(), ".nova-data");
const LOCAL_DATA_FILE = path.join(LOCAL_DATA_DIR, "local-storage.json");


let localWriteTimer: ReturnType<typeof setTimeout> | null = null;
let localWritePending = false;

async function ensureLocalDataDir(): Promise<void> {
  try {
    await fs.mkdir(LOCAL_DATA_DIR, { recursive: true });
  } catch {
    
  }
}

async function loadLocalData(): Promise<Record<string, string>> {
  try {
    await ensureLocalDataDir();
    const raw = await fs.readFile(LOCAL_DATA_FILE, "utf-8");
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
    await fs.writeFile(tmpFile, JSON.stringify(data), "utf-8");
    await fs.rename(tmpFile, LOCAL_DATA_FILE);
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

export async function readData<T = any>(
  key: string,
  defaultValue: T,
  opts?: { bypassCache?: boolean }
): Promise<T> {
  
  if (isLocalMode) {
    
    await ensureLocalDataLoaded();
    if (memoryStore[key] === undefined) return defaultValue;
    try {
      return JSON.parse(memoryStore[key]) as T;
    } catch {
      return defaultValue;
    }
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
          const reparsed = JSON.parse(data);
          if (reparsed !== null && typeof reparsed === "object") {
            const serialized = JSON.stringify(reparsed);
            cacheSet(key, serialized);
            return reparsed as T;
          }
        } catch {
          
        }
        cacheSet(key, CACHE_MISS);
        return defaultValue;
      }
      const serialized = JSON.stringify(data);
      cacheSet(key, serialized);
      return data as T;
    } catch (err) {
      
      
      
      
      
      
      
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
  try {
    return JSON.parse(memoryStore[key]) as T;
  } catch {
    return defaultValue;
  }
}

export async function writeData<T = any>(key: string, data: T): Promise<void> {
  const serialized = JSON.stringify(data);

  
  if (isLocalMode) {
    
    
    
    await ensureLocalDataLoaded();
    memoryStore[key] = serialized;
    
    scheduleLocalFlush();
    return;
  }

  
  
  cacheSet(key, serialized);

  if (hasRedisConfig() && !storageDegraded) {
    try {
      const store = await getStore();
      await withStorageTimeout(store.set(key, data), `set ${key}`);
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

  
  memoryStore[key] = serialized;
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

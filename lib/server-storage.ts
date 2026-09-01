/**
 * Server-side storage abstraction.
 *
 * PRIMARY STORE: a TCP Redis instance, configured via REDIS_URL (e.g. Railway's
 * managed Redis: `redis://default:<pw>@<host>.railway.app:<port>`). This is the
 * recommended production backend — it is a real, persistent Redis so admin
 * edits (API keys, models, free-tier limit, maintenance) survive across
 * requests and never "revert after a few seconds" the way an unconfigured or
 * quota-exhausted KV store did.
 *
 * SECONDARY: @vercel/kv / Upstash REST (KV_REST_API_URL+TOKEN or
 * UPSTASH_REDIS_REST_URL+TOKEN) is still supported for legacy Vercel KV setups.
 *
 * LOCAL MODE: when `local=true` is set in the environment, NO external database
 * is used. Data persists to a local JSON file so it survives server restarts.
 * Perfect for home projects, local development, or when you don't want to
 * depend on any cloud service.
 *
 * FALLBACK: an in-memory store (per serverless instance) is used in local dev
 * and when no Redis is configured, or when a store is unreachable (degraded
 * mode). It does NOT persist across instances.
 */

import { promises as fs } from "fs";
import path from "path";
import os from "os";

// --- LOCAL MODE ---
// When `local=true` is set, skip ALL external databases (Redis, Upstash, etc.)
// and use file-backed in-memory storage. This is a home-project mode.
const isLocalMode = process.env.local === "true" || process.env.LOCAL === "true";

// File-based persistence for local mode — data survives server restarts
// Store in user's home directory to avoid being cleared by build tools
const LOCAL_DATA_DIR = path.join(os.homedir(), ".nova-data");
const LOCAL_DATA_FILE = path.join(LOCAL_DATA_DIR, "local-storage.json");

// Debounced write timer so rapid mutations coalesce into one fs write
let localWriteTimer: ReturnType<typeof setTimeout> | null = null;
let localWritePending = false;

async function ensureLocalDataDir(): Promise<void> {
  try {
    await fs.mkdir(LOCAL_DATA_DIR, { recursive: true });
  } catch {
    // Directory already exists or cannot be created — fall back to pure memory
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
    // File missing or corrupt — start fresh (first run or corrupted file)
  }
  return {};
}

async function flushLocalData(data: Record<string, string>): Promise<void> {
  try {
    await ensureLocalDataDir();
    // Write atomically: write to temp file, then rename to avoid partial reads
    const tmpFile = `${LOCAL_DATA_FILE}.tmp`;
    await fs.writeFile(tmpFile, JSON.stringify(data), "utf-8");
    await fs.rename(tmpFile, LOCAL_DATA_FILE);
  } catch {
    // File system error (read-only, disk full, etc.) — keep running with memory only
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

// Local mode: flush pending writes on graceful shutdown so a SIGTERM/SIGINT
// or PM2 stop doesn't lose the last mutations sitting in the debounce timer.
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

// Local mode: load data from disk on startup
let localDataLoaded = false;
async function ensureLocalDataLoaded(): Promise<void> {
  if (localDataLoaded || !isLocalMode) return;
  localDataLoaded = true;
  const data = await loadLocalData();
  Object.assign(memoryStore, data);
}

// --- TCP Redis (ioredis) client, lazily created from REDIS_URL ---
let redisClient: any = null;

// Legacy REST KV client (Upstash / Vercel KV), lazily created.
let kv: any = null;

/**
 * True when running on Cloudflare Workers (OpenNext deploy). Workers run on
 * V8 isolates with no TCP socket support, so a TCP Redis client (ioredis)
 * can NEVER connect — every `await store.get(...)` would hang until the
 * Worker stall-detector kills the request. Detect this and skip the TCP store.
 */
function isCloudflareWorkers(): boolean {
  try {
    const ua = (globalThis as any).navigator?.userAgent;
    return typeof ua === "string" && ua.includes("Cloudflare");
  } catch {
    return false;
  }
}

function getRedisConfig() {
  // Local mode: skip ALL external databases
  if (isLocalMode) return null;
  // TCP Redis is unavailable on Cloudflare Workers (no TCP sockets) — see
  // isCloudflareWorkers(). Skipping it makes readData/writeData fall through to
  // the in-memory store instantly instead of hanging forever on a dead connect.
  if (isCloudflareWorkers()) return null;
  // Primary: Railway / any standard TCP Redis connection string.
  if (process.env.REDIS_URL) {
    return { type: "tcp" as const, url: process.env.REDIS_URL };
  }
  return null;
}

// --- Upstash / Vercel KV (REST) config ---
// IMPORTANT: No hardcoded fallback. Set KV_REST_API_URL + KV_REST_API_TOKEN
// (or UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN) in your .env file,
// or use REDIS_URL for TCP Redis. Without env vars, the app falls through
// to in-memory storage (or local file mode if local=true).
function getKvConfig() {
  // Local mode: skip ALL external databases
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
  // lazyConnect: don't open a socket until the first command, so a bad URL
  // fails on use (not at module load). maxRetriesPerRequest keeps a single
  // blip from hanging the request; the storage layer degrades to memory if it
  // truly can't reach Redis.
  redisClient = new Redis(config.url, {
    lazyConnect: true,
    // Fail fast if a TCP connect stalls instead of hanging the whole request.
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

// True when any persistent store (TCP Redis or REST KV) is configured.
function hasRedisConfig(): boolean {
  return getRedisConfig() !== null || getKvConfig() !== null;
}

/**
 * Returns a normalized store interface ({ get, set }) for whichever persistent
 * backend is configured, preferring TCP Redis (REDIS_URL) over legacy REST KV.
 * Order matters: Railway Redis is primary when REDIS_URL is present.
 *
 * IMPORTANT: @vercel/kv (REST) auto JSON-(de)serializes, but ioredis (TCP)
 * does NOT — it stores whatever you pass via String(). So for the ioredis
 * branch we JSON.stringify on write and JSON.parse on read here, keeping the
 * rest of the storage layer (which assumes JS objects) backend-agnostic.
 */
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
          // Stored value wasn't valid JSON — return as-is (defensive).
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

// Fallback for local development: in-memory store (since file system doesn't work on Vercel)
// In production with proper KV setup, this won't be used
const memoryStore: Record<string, string> = {};

/**
 * Hard ceiling on any single storage I/O op. Guarantees no `await` in the
 * storage layer can hang a request indefinitely — if the backend (TCP Redis or
 * a slow REST KV) stalls, we reject and fall through to the in-memory store.
 */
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

/**
 * In-process read cache. Collapses the many repeated GETs a single chat
 * request triggers (global settings, paid codes, free-tier usage are each
 * read several times per message). This is the single biggest lever against
 * Upstash's monthly request quota — reads that would hit KV instead hit RAM.
 *
 * Short TTL by design: settings/codes/usage change rarely mid-request, and a
 * 5s window is plenty to absorb bursts without serving stale data for long.
 */
const READ_CACHE_TTL_MS = 5_000;
const READ_CACHE_MAX = 200;
type CacheEntry = { value: string; expires: number };
const readCache = new Map<string, CacheEntry>();
const CACHE_MISS = "__miss__";

function cacheSet(key: string, value: string) {
  if (readCache.size >= READ_CACHE_MAX) {
    // Evict the oldest entry (insertion order) to bound memory.
    const first = readCache.keys().next().value as string | undefined;
    if (first !== undefined) readCache.delete(first);
  }
  readCache.set(key, { value, expires: Date.now() + READ_CACHE_TTL_MS });
}

/**
 * Once KV is unreachable (quota exceeded, hard limit, or repeated transient
 * failure) we flip to in-memory-only mode for the lifetime of the process.
 * This prevents every subsequent request from 500-ing with "Invalid request"
 * just because the monthly quota is spent — writes still succeed locally, and
 * the app keeps working (data resets on cold start, which is acceptable
 * degradation versus a hard outage).
 */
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

/**
 * Describes which backend the storage layer will actually use. Surfaced by the
 * admin storage-status endpoint so the UI can warn loudly (instead of silently
 * falling back to empty in-memory state) when no persistent store is active.
 */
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

/** Detects Upstash hard-limit / quota-exceeded responses. */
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
  // Local mode: skip ALL external databases, use in-memory only
  if (isLocalMode) {
    // Load from disk on first access after startup
    await ensureLocalDataLoaded();
    if (memoryStore[key] === undefined) return defaultValue;
    try {
      return JSON.parse(memoryStore[key]) as T;
    } catch {
      return defaultValue;
    }
  }

  // 1) In-process cache (cheap, collapses repeated reads within the TTL).
  //    `bypassCache` forces a fresh read (still refreshes the cache) — used by
  //    the public maintenance endpoint right after an admin toggle so a stale
  //    cached value can't briefly blank the banner.
  if (!opts?.bypassCache) {
    const cached = readCache.get(key);
    if (cached && cached.expires > Date.now()) {
      if (cached.value === CACHE_MISS) return defaultValue;
      try {
        return JSON.parse(cached.value) as T;
      } catch {
        // corrupt entry — fall through to a fresh read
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
      // Self-heal legacy corruption: before the ioredis JSON fix, objects were
      // written via String(obj) and stored as the literal "[object Object]".
      // Such a value is a primitive string, not the expected object — treat it
      // as missing so callers (e.g. settings.maintenanceMode = ...) don't throw
      // and the next write replaces it with real JSON.
      if (typeof data === "string") {
        try {
          const reparsed = JSON.parse(data);
          if (reparsed !== null && typeof reparsed === "object") {
            const serialized = JSON.stringify(reparsed);
            cacheSet(key, serialized);
            return reparsed as T;
          }
        } catch {
          /* not valid JSON — fall through to treat as missing */
        }
        cacheSet(key, CACHE_MISS);
        return defaultValue;
      }
      const serialized = JSON.stringify(data);
      cacheSet(key, serialized);
      return data as T;
    } catch (err) {
      // Hard limits (e.g. Upstash monthly quota) are non-recoverable for the
      // process — degrade to in-memory so we stop 500-ing. A transient error
      // must NOT degrade: a single blip would permanently orphan this instance
      // from the store, making every later read fall back to empty in-memory
      // state and surface stale defaults to users (e.g. admin edits that
      // "revert" on a page refresh). Just fall through to memory for this one
      // read and let the store recover on subsequent requests.
      if (isKvQuotaError(err)) {
        markStorageDegraded(err instanceof Error ? err.message : String(err));
      } else {
        console.error(`Storage read error for ${key}:`, err);
      }
      // fall through to in-memory store
    }
  }

  if (isVercelProduction() && hasRedisConfig()) {
    // Store configured but degraded in production: serve from memory store only.
  } else if (isVercelProduction()) {
    throw new Error("Redis is not configured. Set REDIS_URL (Railway) or KV_REST_API_URL/KV_REST_API_TOKEN or UPSTASH_REDIS_REST_URL/UPSTASH_REDIS_REST_TOKEN for persistent storage.");
  }

  // In-memory fallback / degraded mode.
  if (memoryStore[key] === undefined) return defaultValue;
  try {
    return JSON.parse(memoryStore[key]) as T;
  } catch {
    return defaultValue;
  }
}

export async function writeData<T = any>(key: string, data: T): Promise<void> {
  const serialized = JSON.stringify(data);

  // Local mode: skip ALL external databases, use in-memory only
  if (isLocalMode) {
    // Load from disk on first write after startup (edge case: process
    // started but no read happened before the first write — seed memory
    // so existing keys aren't overwritten as if new).
    await ensureLocalDataLoaded();
    memoryStore[key] = serialized;
    // Debounced disk flush — coalesce rapid mutations into a single write
    scheduleLocalFlush();
    return;
  }

  // Keep the read cache coherent so a read immediately after a write (even in
  // the same request) sees the new value.
  cacheSet(key, serialized);

  if (hasRedisConfig() && !storageDegraded) {
    try {
      const store = await getStore();
      await withStorageTimeout(store.set(key, data), `set ${key}`);
      return;
    } catch (err) {
      // Quota/hard-limit errors are non-recoverable for the process — degrade
      // to in-memory. A transient error must NOT degrade: a single write blip
      // must not permanently disable persistence for this instance (otherwise
      // admin edits never reach Redis and revert to defaults on the next
      // refresh). Fall through to memory for this one write and let the next
      // attempt hit the store again.
      if (isKvQuotaError(err)) {
        markStorageDegraded(err instanceof Error ? err.message : String(err));
      } else {
        console.error(`Storage write error for ${key}:`, err);
      }
      // fall through to in-memory store
    }
  }

  if (isVercelProduction() && hasRedisConfig()) {
    // degraded: persist to memory only
  } else if (isVercelProduction()) {
    throw new Error("Redis is not configured. Set KV_REST_API_URL/KV_REST_API_TOKEN or UPSTASH_REDIS_REST_URL/UPSTASH_REDIS_REST_TOKEN for persistent storage.");
  }

  // Fallback: in-memory store
  memoryStore[key] = serialized;
}

// Storage keys
export const STORAGE_KEYS = {
  PAID_CODES: "nova:paid-codes",
  GLOBAL_SETTINGS: "nova:global-settings",
  GLOBAL_SETTINGS_HISTORY: "nova:global-settings-history",
  FREE_TIER_USAGE: "nova:free-tier-usage",
  SETTINGS_VERSION: "nova:settings-version",
} as const;

/**
 * In-process mutex that serializes async critical sections per key within a
 * single server instance. This closes the read-modify-write races for the
 * free-tier counter and paid-code redemption that occur when two requests for
 * the same resource run concurrently (e.g. a user double-submits, or two
 * parallel chat calls). The storage layer itself (KV / in-memory) has no
 * compare-and-swap, so we chain promises per key.
 *
 * Note: this only synchronizes requests that share a process. True
 * horizontally-scaled serverless deployments would additionally need a
 * distributed lock; for the dev server and typical single-instance
 * deployments this fully prevents the over-increment / over-redemption race.
 */
const lockReleases = new Map<string, Promise<void>>();

export function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prevRelease = lockReleases.get(key);
  let release!: () => void;
  const myRelease = new Promise<void>((resolve) => {
    release = resolve;
  });
  // Subsequent callers queue behind this holder finishing.
  lockReleases.set(key, myRelease);

  const run = async (): Promise<T> => {
    try {
      if (prevRelease) await prevRelease;
      return await fn();
    } finally {
      release();
      // Prune the map when this holder is still the tail (no queued holder).
      if (lockReleases.get(key) === myRelease) {
        lockReleases.delete(key);
      }
    }
  };

  return run();
}

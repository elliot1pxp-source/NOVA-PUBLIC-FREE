"use client";

// Client-side cache for batched status responses. Stores the combined
// /api/status payload in localStorage with ETag-style version validation.
// Sends the cached version to the server; if unchanged, the server returns
// 304 (no data), so we keep our cached copy. Otherwise we update everything.
// Result: one lightweight request per page load, instant updates on changes.

const CACHE_KEY = "nova_status_cache_v1";

type CachedStatus = {
  welcome: {
    welcomeSubtitle: string;
    showWelcomeSubtitle: boolean;
    showThinkingContext: boolean;
  };
  thinkEffortDefaults: Record<string, string>;
  freeTierLimit: number;
  maintenance: {
    mode: boolean;
    message: string;
  };
};

type CacheEntry = {
  data: CachedStatus;
  version: string;
};

function isBrowser(): boolean {
  return typeof window !== "undefined";
}

export function readStatusCache(): CacheEntry | null {
  if (!isBrowser()) return null;
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const entry = JSON.parse(raw) as CacheEntry;
    return entry;
  } catch {
    return null;
  }
}

export function writeStatusCache(data: CachedStatus, version: string): void {
  if (!isBrowser()) return;
  try {
    const entry: CacheEntry = { data, version };
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(entry));
  } catch {
    // storage full — fail silently
  }
}

export function clearStatusCache(): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.removeItem(CACHE_KEY);
  } catch {
    // ignore
  }
}

/**
 * Fetches the batched status from /api/status. Sends the cached version;
 * if server returns 304, we return the cached data. On 200, we update the
 * cache with the new data + version.
 */

export async function fetchStatus(clientId: string, chatId: string, onChange?: (data: CachedStatus) => void): Promise<CachedStatus | null> {
  const cached = readStatusCache();
  const params = new URLSearchParams();
  if (clientId) params.set("clientId", clientId);
  if (chatId) params.set("chatId", chatId);
  if (cached?.version) params.set("version", cached.version);

  try {
    const res = await fetch(`/api/status?${params.toString()}`, {
      cache: "no-store",
    });

    if (res.status === 304) {
      // Version unchanged — return cached data
      return cached?.data ?? null;
    }

    if (!res.ok) return cached?.data ?? null;

    const data = (await res.json()) as CachedStatus & { version: string };
    const newVersion = data.version || "";
    const { version: _omit, ...statusData } = data;

    // If version changed since our cache, notify caller
    if (cached && cached.version !== newVersion && onChange) {
      onChange(statusData);
    }

    writeStatusCache(statusData, newVersion);
    return statusData;
  } catch {
    // Network error — fall back to cache
    return cached?.data ?? null;
  }
}

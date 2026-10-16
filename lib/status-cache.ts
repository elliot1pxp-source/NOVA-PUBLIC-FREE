"use client";







const CACHE_KEY = "nova_status_cache_v1";

export type CachedStatus = {
  welcome: {
    welcomeSubtitle: string;
    showWelcomeSubtitle: boolean;
    showThinkingContext: boolean;
  };
  thinkEffortDefaults: Record<string, string>;
  freeTierLimit: number;
  requireThinkingExpert?: boolean;
  maintenance: {
    mode: boolean;
    message: string;
  };
};

export type CacheEntry = {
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
    
  }
}

export function clearStatusCache(): boolean {
  if (!isBrowser()) return false;
  try {
    window.localStorage.removeItem(CACHE_KEY);
    return window.localStorage.getItem(CACHE_KEY) === null;
  } catch {
    return false;
  }
}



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
      
      return cached?.data ?? null;
    }

    if (!res.ok) return cached?.data ?? null;

    const data = (await res.json()) as CachedStatus & { version: string };
    const newVersion = data.version || "";
    const { version: _omit, ...statusData } = data;

    
    if (cached && cached.version !== newVersion && onChange) {
      onChange(statusData);
    }

    writeStatusCache(statusData, newVersion);
    return statusData;
  } catch {
    
    return cached?.data ?? null;
  }
}

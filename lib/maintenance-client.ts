// Client-side source of truth for the maintenance flag.
//
// The admin API persists settings to @vercel/kv (Upstash). When that write
// fails silently (quota exceeded / creds / not configured) the storage layer
// falls back to a per-serverless-instance in-memory store, so a request served
// by a different instance returns the defaults — the maintenance toggle "reverts
// after a few seconds". To make the toggle reliable we treat each browser's
// localStorage as the authoritative mirror: the admin toggle writes it directly
// and the public gate trusts it, so it survives refreshes and a broken backend.

export const MAINTENANCE_LS_KEY = "nova_maintenance_v1";
export const MAINTENANCE_CHANNEL = "nova-maintenance";

export type MaintenanceState = {
  mode: boolean;
  message: string;
};

export function readLocalMaintenance(): MaintenanceState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(MAINTENANCE_LS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<MaintenanceState>;
    return {
      mode: Boolean(parsed.mode),
      message: typeof parsed.message === "string" ? parsed.message : "",
    };
  } catch {
    return null;
  }
}

export function writeLocalMaintenance(s: MaintenanceState): void {
  if (typeof window === "undefined") return;
  try {
    if (s.mode) {
      window.localStorage.setItem(MAINTENANCE_LS_KEY, JSON.stringify(s));
    } else {
      window.localStorage.removeItem(MAINTENANCE_LS_KEY);
    }
  } catch {
    /* storage unavailable — server is source of truth */
  }
}

export function clearLocalMaintenance(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(MAINTENANCE_LS_KEY);
  } catch {
    /* storage unavailable */
  }
}

export function broadcastMaintenanceChange(): void {
  try {
    new BroadcastChannel(MAINTENANCE_CHANNEL).postMessage("changed");
  } catch {
    /* BroadcastChannel unavailable — poll fallback still covers it */
  }
}

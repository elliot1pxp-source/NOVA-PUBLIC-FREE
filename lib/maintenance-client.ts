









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
    
  }
}

export function clearLocalMaintenance(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(MAINTENANCE_LS_KEY);
  } catch {
    
  }
}

export function broadcastMaintenanceChange(): void {
  /*
   * The channel has to be closed: an abandoned instance is never collected
   * while the page lives, so broadcasting on every settings write used to leak
   * one channel per save.
   */
  let channel: BroadcastChannel | null = null;
  try {
    channel = new BroadcastChannel(MAINTENANCE_CHANNEL);
    channel.postMessage("changed");
  } catch {
    
  } finally {
    channel?.close();
  }
}

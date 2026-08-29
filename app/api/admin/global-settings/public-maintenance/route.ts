import { NextResponse } from "next/server";
import { readData, STORAGE_KEYS, isStorageDegraded } from "@/lib/server-storage";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * Public, unauthenticated endpoint exposing ONLY the maintenance-mode flag and
 * message. Intentionally does NOT require admin auth and does NOT return any
 * settings secrets — it exists so the client maintenance gate can check the
 * flag without exposing the admin key or other global settings.
 */

// Server-side STICKY cache. The maintenance flag changes rarely, but the public
// gate polls it repeatedly; re-hitting KV on every poll is what burned the
// Upstash request quota AND caused flicker (a flaky/over-quota KV read would
// momentarily return mode=false, toggling the screen off then on). We cache
// the last *confirmed* value and only refresh from a successful read, so a
// transient KV error (or degraded storage) keeps serving the known state
// instead of flipping the banner.
const CACHE_TTL_MS = 5_000;
type CachedMaintenance = { mode: boolean; message: string; at: number };
let cached: CachedMaintenance = { mode: false, message: "", at: 0 };

export async function GET(req: Request) {
  const now = Date.now();
  if (now - cached.at < CACHE_TTL_MS) {
    return NextResponse.json(
      { maintenanceMode: cached.mode, maintenanceMessage: cached.message },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }

  try {
    // If storage is already degraded (e.g. Upstash quota spent), do NOT trust a
    // fresh (empty) read — keep serving the last known maintenance state so the
    // banner doesn't flicker off.
    if (isStorageDegraded()) {
      return NextResponse.json(
        { maintenanceMode: cached.mode, maintenanceMessage: cached.message },
        { headers: { "Cache-Control": "no-store, max-age=0" } }
      );
    }
    const settings = await readData<{
      maintenanceMode?: boolean;
      maintenanceMessage?: string;
    }>(STORAGE_KEYS.GLOBAL_SETTINGS, {});
    cached = {
      mode: Boolean(settings.maintenanceMode),
      message: typeof settings.maintenanceMessage === "string" ? settings.maintenanceMessage : "",
      at: now,
    };
  } catch (err) {
    // KV read failed: serve the last known good value (sticky), don't flip.
    console.error("GET /api/admin/global-settings/public-maintenance error:", err);
  }

  return NextResponse.json(
    { maintenanceMode: cached.mode, maintenanceMessage: cached.message },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}

import { NextResponse } from "next/server";
import { readData, STORAGE_KEYS } from "@/lib/server-storage";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * Public, unauthenticated endpoint exposing ONLY the maintenance-mode flag and
 * message. Intentionally does NOT require admin auth and does NOT return any
 * settings secrets — it exists so the client maintenance gate can check the
 * flag without exposing the admin key or other global settings.
 *
 * On Vercel (serverless) each request may run in a different instance, so the
 * ONLY shared store between the admin write and this read is KV (Upstash). We
 * therefore ALWAYS read from KV here — never a per-instance memory cache that
 * the admin toggle couldn't reach. A short in-memory cache just rate-limits the
 * KV hits within a single warm instance; a miss always falls through to KV.
 *
 * Flicker protection: a transient KV error keeps serving the last *confirmed*
 * value rather than flipping to false. But we never permanently stop reading —
 * if KV recovers (e.g. quota resets) the flag updates on the next successful
 * read.
 */
const CACHE_TTL_MS = 5_000;
type CachedMaintenance = { mode: boolean; message: string; at: number };
let cached: CachedMaintenance = { mode: false, message: "", at: 0 };

export async function GET(req: Request) {
  // An explicit cache-bust (the broadcast / fresh-read path) makes a just-toggled
  // flag reflect immediately instead of serving a stale cached value that would
  // briefly blank the public banner.
  let bypass = false;
  try {
    bypass = new URL(req.url).searchParams.get("bypass") === "1";
  } catch {
    bypass = false;
  }

  const now = Date.now();
  if (!bypass && now - cached.at < CACHE_TTL_MS) {
    return NextResponse.json(
      { maintenanceMode: cached.mode, maintenanceMessage: cached.message },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }

  try {
    const settings = await readData<{
      maintenanceMode?: boolean;
      maintenanceMessage?: string;
    }>(STORAGE_KEYS.GLOBAL_SETTINGS, {}, { bypassCache: bypass });
    cached = {
      mode: Boolean(settings.maintenanceMode),
      message: typeof settings.maintenanceMessage === "string" ? settings.maintenanceMessage : "",
      at: now,
    };
  } catch (err) {
    // KV read failed: serve the last known good value (sticky), don't flip.
    // Do NOT throw — a transient error must never blank the banner.
    console.error("GET /api/admin/global-settings/public-maintenance error:", err);
  }

  return NextResponse.json(
    { maintenanceMode: cached.mode, maintenanceMessage: cached.message },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}


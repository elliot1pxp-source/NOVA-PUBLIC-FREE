import { NextResponse } from "next/server";
import { readData, STORAGE_KEYS } from "@/lib/server-storage";

export const dynamic = "force-dynamic";
export const revalidate = 0;


const CACHE_TTL_MS = 5_000;
type CachedMaintenance = { mode: boolean; message: string; at: number };
let cached: CachedMaintenance = { mode: false, message: "", at: 0 };

export async function GET(req: Request) {
  
  
  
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
    
    
    console.error("GET /api/admin/global-settings/public-maintenance error:", err);
  }

  return NextResponse.json(
    { maintenanceMode: cached.mode, maintenanceMessage: cached.message },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}


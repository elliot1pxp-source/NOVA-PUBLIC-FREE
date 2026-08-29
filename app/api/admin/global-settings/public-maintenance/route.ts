import { NextResponse } from "next/server";
import { readData, STORAGE_KEYS } from "@/lib/server-storage";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * Public, unauthenticated endpoint exposing ONLY the maintenance-mode flag and
 * message. Intentionally does NOT require admin auth and does NOT return any
 * settings secrets — it exists so the client maintenance gate can check the
 * flag without exposing the admin key or other global settings.
 */
export async function GET(req: Request) {
  try {
    const settings = await readData<{
      maintenanceMode?: boolean;
      maintenanceMessage?: string;
    }>(STORAGE_KEYS.GLOBAL_SETTINGS, {});
    return NextResponse.json(
      {
        maintenanceMode: Boolean(settings.maintenanceMode),
        maintenanceMessage:
          typeof settings.maintenanceMessage === "string"
            ? settings.maintenanceMessage
            : "",
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (err) {
    console.error("GET /api/admin/global-settings/public-maintenance error:", err);
    return NextResponse.json({ maintenanceMode: false, maintenanceMessage: "" });
  }
}

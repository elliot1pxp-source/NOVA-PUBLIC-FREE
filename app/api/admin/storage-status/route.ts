import { isAdminAuthorized } from "@/lib/admin-auth";
import { writeData, readData, STORAGE_KEYS, getStorageMode } from "@/lib/server-storage";

export const dynamic = "force-dynamic";
export const revalidate = 0;


export async function GET(req: Request) {
  if (!isAdminAuthorized(req)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const mode = getStorageMode();

  let writable = false;
  let probeError: string | null = null;
  let degraded = false;
  try {
    
    const probeKey = "nova:__storage_status_probe__";
    await writeData(probeKey, { t: Date.now() });
    const back = await readData<{ t: number } | null>(probeKey, null);
    writable = back !== null && typeof back === "object" && typeof back.t === "number";
    await writeData(probeKey, "__delete__"); 
    degraded = getStorageMode().degraded;
  } catch (err) {
    probeError = err instanceof Error ? err.message : String(err);
  }

  return Response.json({
    mode: mode.mode, 
    configured: mode.configured,
    writable,
    degraded,
    probeError,
    
    
    persisting: mode.mode === "local" || (writable && !degraded),
  });
}

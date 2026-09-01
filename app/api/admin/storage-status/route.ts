import { isAdminAuthorized } from "@/lib/admin-auth";
import { writeData, readData, STORAGE_KEYS, getStorageMode } from "@/lib/server-storage";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * Reports the active persistent-storage backend so the admin UI can warn
 * loudly when data is NOT actually persisting (e.g. on a host that can't
 * reach TCP Redis, or where no store is configured). This converts the old
 * silent in-memory fallback — which made a misconfiguration look like "empty
 * settings" — into an explicit, actionable banner.
 */
export async function GET(req: Request) {
  if (!isAdminAuthorized(req)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const mode = getStorageMode();

  let writable = false;
  let probeError: string | null = null;
  let degraded = false;
  try {
    // Probe a roundtrip through the real storage path.
    const probeKey = "nova:__storage_status_probe__";
    await writeData(probeKey, { t: Date.now() });
    const back = await readData<{ t: number } | null>(probeKey, null);
    writable = back !== null && typeof back === "object" && typeof back.t === "number";
    await writeData(probeKey, "__delete__"); // best-effort cleanup marker
    degraded = getStorageMode().degraded;
  } catch (err) {
    probeError = err instanceof Error ? err.message : String(err);
  }

  return Response.json({
    mode: mode.mode, // "redis-tcp" | "redis-rest" | "memory" | "local"
    configured: mode.configured,
    writable,
    degraded,
    probeError,
    // Local mode persists to disk (file-based), so it IS persisting.
    // Only "memory" mode (no store configured, no local=true) is non-persisting.
    persisting: mode.mode === "local" || (writable && !degraded),
  });
}

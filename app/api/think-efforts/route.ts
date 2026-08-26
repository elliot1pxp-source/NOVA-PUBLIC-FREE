import { NextResponse } from "next/server";
import { readData, STORAGE_KEYS } from "@/lib/server-storage";
import { DEFAULT_THINKING_EFFORT } from "@/lib/llm-providers";

export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * Public (unauthenticated) endpoint exposing the admin-configured per-model
 * default thinking efforts so the client UI can honor them.
 *
 * Response: { thinkEffortDefaults: Record<modelKey, effort>, updatedAt?: string }
 */
export async function GET() {
  try {
    const settings = await readData<{
      thinkEffortDefaults?: Record<string, string>;
    }>(STORAGE_KEYS.GLOBAL_SETTINGS, {});

    const raw = settings?.thinkEffortDefaults ?? {};
    // Validate server-side too, so a hand-edited KV entry can't poison clients.
    const VALID = ["none", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
    type Effort = (typeof VALID)[number];
    const out: Record<string, Effort> = {};
    for (const [key, value] of Object.entries(raw)) {
      const v = String(value).trim().toLowerCase();
      if ((VALID as readonly string[]).includes(v)) out[key] = v as Effort;
    }

    return NextResponse.json(
      { thinkEffortDefaults: Object.keys(out).length > 0 ? out : DEFAULT_THINKING_EFFORT },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch {
    return NextResponse.json({ thinkEffortDefaults: DEFAULT_THINKING_EFFORT });
  }
}

import { NextResponse } from "next/server";
import { readData, writeData, STORAGE_KEYS } from "@/lib/server-storage";
import { isAdminAuthorized } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type ModelMap = Record<string, string>;

type GlobalSettings = {
  MAIN_BASED_URL_KEY?: string;
  FALLBACK_API_KEY?: string;
  SERPER_API_KEY?: string;
  MAIN_BASED_URL?: string;
  FALLBACK_BASED_URL?: string;
  useFallbackAsPrimary?: boolean;
  PRIMARY_MODELS?: ModelMap;
  FALLBACK_MODELS?: ModelMap;
};

export type GlobalSettingsHistoryEntry = {
  id: string;
  timestamp: string;
  label: string;
  changedBy: string;
  before: GlobalSettings;
  after: GlobalSettings;
  changes: Record<string, { before: any; after: any }>;
};

async function readSettingsHistory(): Promise<GlobalSettingsHistoryEntry[]> {
  try {
    return await readData<GlobalSettingsHistoryEntry[]>(STORAGE_KEYS.GLOBAL_SETTINGS_HISTORY, []);
  } catch (err) {
    console.error("readSettingsHistory error:", err);
    return [];
  }
}

async function writeSettingsHistory(history: GlobalSettingsHistoryEntry[]): Promise<void> {
  try {
    await writeData(STORAGE_KEYS.GLOBAL_SETTINGS_HISTORY, history);
  } catch (err) {
    console.error("writeSettingsHistory error:", err);
    throw err;
  }
}

export async function GET(req: Request) {
  if (!isAdminAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const history = await readSettingsHistory();
  return NextResponse.json(
    { history },
    { headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}

export async function DELETE(req: Request) {
  if (!isAdminAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const { id } = body;

    if (!id || typeof id !== "string") {
      return NextResponse.json({ error: "Missing or invalid 'id' field" }, { status: 400 });
    }

    const history = await readSettingsHistory();
    const filtered = history.filter((entry) => entry.id !== id);

    if (filtered.length === history.length) {
      // No entry matched the id — not found.
      return NextResponse.json({ error: "History entry not found" }, { status: 404 });
    }

    await writeSettingsHistory(filtered);
    return NextResponse.json({ success: true, deleted: id });
  } catch (err) {
    console.error("DELETE /api/admin/global-settings/history error:", err);
    return NextResponse.json(
      { error: `Invalid request: ${err instanceof Error ? err.message : "Unknown error"}` },
      { status: 400 },
    );
  }
}

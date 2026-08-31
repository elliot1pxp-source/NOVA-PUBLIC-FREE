import { NextResponse } from "next/server";
import { readData, writeData, STORAGE_KEYS } from "@/lib/server-storage";
import { isAdminAuthorized } from "@/lib/admin-auth";
import { getEffectiveSystemPrompt, getEffectiveInitialPrompt, readInitialPromptFile } from "@/lib/system-prompt";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export type ModelMap = Record<string, string>;

export type GlobalSettings = {
  MAIN_BASED_URL_KEY?: string;
  FALLBACK_API_KEY?: string;
  SERPER_API_KEY?: string;
  MAIN_BASED_URL?: string;
  FALLBACK_BASED_URL?: string;
  useFallbackAsPrimary?: boolean;
  PRIMARY_MODELS?: ModelMap;
  FALLBACK_MODELS?: ModelMap;
  /** When true, chat history is converted to a single string and injected into the system prompt instead of being sent as a messages array. Useful for web-cookie models that don't support message arrays. */
  stringBasedChatHistory?: boolean;
  /** When true, automatically detect web-cookie models (containing "web" in model name) and apply string-based chat history. */
  autoDetectWebCookieModels?: boolean;
  /** Live-editable system prompt. When set (non-empty) it overrides the bundled systemprompt.txt at runtime. */
  SYSTEM_PROMPT?: string;
  /** Live-editable initial chat prompt. Appended to the system prompt on every message (or chat start). */
  INITIAL_CHAT_PROMPT?: string;
  /** When true, apply INITIAL_CHAT_PROMPT to every message. When false, only apply on chat start. */
  applyInitialPromptToEveryMessage?: boolean;
  /** Per-model default thinking effort when DeepThink is enabled. */
  thinkEffort?: Record<
    string,
    "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max"
  >;
  /**
   * Admin-configured built-in defaults per model key. These replace
   * DEFAULT_THINKING_EFFORT for users who have never customized their own
   * per-model effort in the settings dialog. Distinct from `thinkEffort`,
   * which is a last-resort override applied when no client value exists.
   */
  thinkEffortDefaults?: Record<
    string,
    "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max"
  >;
  /** Free-tier per-chat message limit. Falls back to FREE_TIER_MESSAGE_LIMIT (20) when unset/invalid. */
  freeTierMessageLimit?: number;
  /** Optional subtitle shown under "Start chatting with NOVA". Hidden when showWelcomeSubtitle is false or text is empty. */
  welcomeSubtitle?: string;
  /** Toggle controlling whether the welcome subtitle is displayed at all. */
  showWelcomeSubtitle?: boolean;
  /** When true, the public site shows a maintenance page instead of the app. The admin page is always exempt so it can be toggled off. */
  maintenanceMode?: boolean;
  /** Custom message shown on the maintenance page when maintenanceMode is on. Falls back to a default when empty. */
  maintenanceMessage?: string;
  /** When true, the reasoning/thinking context is shown under the "Thinking…" label. When false, only the "Thinking… Ns" timer is shown. */
  showThinkingContext?: boolean;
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

const DEFAULT_SETTINGS: GlobalSettings = {
  MAIN_BASED_URL_KEY: "",
  FALLBACK_API_KEY: "",
  SERPER_API_KEY: "",
  MAIN_BASED_URL: "",
  FALLBACK_BASED_URL: "",
  useFallbackAsPrimary: false,
  PRIMARY_MODELS: undefined,
  FALLBACK_MODELS: undefined,
  stringBasedChatHistory: false,
  autoDetectWebCookieModels: false,
  SYSTEM_PROMPT: "",
  INITIAL_CHAT_PROMPT: "",
  applyInitialPromptToEveryMessage: true,
  thinkEffort: {
    instant: "low",
    expert: "high",
    websearch: "low",
    fileAnalysis: "low",
    coding: "medium",
  },
  thinkEffortDefaults: {},
  freeTierMessageLimit: 20,
  welcomeSubtitle: "",
  showWelcomeSubtitle: false,
  maintenanceMode: false,
  maintenanceMessage: "",
  showThinkingContext: false,
};

async function readSettings(): Promise<GlobalSettings> {
  try {
    return await readData<GlobalSettings>(STORAGE_KEYS.GLOBAL_SETTINGS, DEFAULT_SETTINGS);
  } catch (err) {
    console.error("readSettings error:", err);
    return { ...DEFAULT_SETTINGS };
  }
}

async function writeSettings(settings: GlobalSettings): Promise<void> {
  try {
    await writeData(STORAGE_KEYS.GLOBAL_SETTINGS, settings);
  } catch (err) {
    console.error("writeSettings error:", err);
    throw err;
  }
}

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

function computeChanges(before: GlobalSettings, after: GlobalSettings) {
  const allKeys = new Set<string>([...Object.keys(before), ...Object.keys(after)]);
  const changes: Record<string, { before: any; after: any }> = {};

  allKeys.forEach((key) => {
    const beforeValue = (before as any)[key];
    const afterValue = (after as any)[key];
    const beforeJson = JSON.stringify(beforeValue ?? null);
    const afterJson = JSON.stringify(afterValue ?? null);
    if (beforeJson !== afterJson) {
      changes[key] = {
        before: beforeValue === undefined ? null : beforeValue,
        after: afterValue === undefined ? null : afterValue,
      };
    }
  });

  return changes;
}

async function appendSettingsHistory(entry: GlobalSettingsHistoryEntry): Promise<void> {
  const history = await readSettingsHistory();
  history.unshift(entry);
  await writeSettingsHistory(history);
}

export async function GET(req: Request) {
  if (!isAdminAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const settings = await readSettings();
  // The admin UI displays the real secret values so the operator can see and
  // copy them. This endpoint is already gated by isAdminAuthorized, so only an
  // authenticated admin receives them. Return the actual env bytes verbatim.
  const env = {
    ADMIN_KEY: process.env.ADMIN_KEY ?? "",
    MAIN_BASED_URL_KEY: process.env.MAIN_BASED_URL_KEY ?? process.env.BLOCKRUN_TOKEN ?? process.env.OPENAI_API_KEY ?? "",
    FALLBACK_API_KEY: process.env.FALLBACK_API_KEY ?? "",
    SERPER_API_KEY: process.env.SERPER_API_KEY ?? "",
    MAIN_BASED_URL: process.env.MAIN_BASED_URL ?? process.env.BASE_URL ?? process.env.BLOCKRUN_BASE_URL ?? process.env.OPENAI_BASE_URL ?? "",
    FALLBACK_BASED_URL: process.env.FALLBACK_BASED_URL ?? "",
  };

  // The prompt that will actually be used at runtime. The admin-editable
  // SYSTEM_PROMPT is the sole source of truth (there is no bundled-file
  // fallback), so this simply surfaces the effective value for prefill.
  const effectiveSystemPrompt = await getEffectiveSystemPrompt();

  // The initial chat prompt that will actually be used at runtime.
  const effectiveInitialPrompt = await getEffectiveInitialPrompt();
  const fileInitialPrompt = readInitialPromptFile();

  return NextResponse.json(
    { settings, env, effectiveSystemPrompt, usingFileFallback: false, fileSystemPrompt: "", effectiveInitialPrompt, fileInitialPrompt },
    { headers: { "Cache-Control": "no-store, max-age=0" } },
  );
}

export async function PUT(req: Request) {
  if (!isAdminAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const {
      MAIN_BASED_URL_KEY,
      FALLBACK_API_KEY,
      SERPER_API_KEY,
      MAIN_BASED_URL,
      FALLBACK_BASED_URL,
      useFallbackAsPrimary,
      PRIMARY_MODELS,
      FALLBACK_MODELS,
      stringBasedChatHistory,
      autoDetectWebCookieModels,
      SYSTEM_PROMPT,
      INITIAL_CHAT_PROMPT,
      applyInitialPromptToEveryMessage,
      thinkEffort,
      thinkEffortDefaults,
      freeTierMessageLimit,
      welcomeSubtitle,
      showWelcomeSubtitle,
      maintenanceMode,
      showThinkingContext,
      maintenanceMessage,
    } = body;
    
    const settings = await readSettings();
    const previousSettings: GlobalSettings = {
      ...settings,
      PRIMARY_MODELS: settings.PRIMARY_MODELS ? { ...settings.PRIMARY_MODELS } : undefined,
      FALLBACK_MODELS: settings.FALLBACK_MODELS ? { ...settings.FALLBACK_MODELS } : undefined,
    };

    // Merge semantics: only fields present in the request body are applied.
    // The admin UI saves each section independently (per-section Apply
    // buttons), so absent fields must keep their stored values untouched.
    // To explicitly clear a field, send an explicit empty value (e.g. "").
    if (MAIN_BASED_URL_KEY !== undefined) settings.MAIN_BASED_URL_KEY = MAIN_BASED_URL_KEY;
    if (FALLBACK_API_KEY !== undefined) settings.FALLBACK_API_KEY = FALLBACK_API_KEY;
    if (SERPER_API_KEY !== undefined) settings.SERPER_API_KEY = SERPER_API_KEY;
    if (MAIN_BASED_URL !== undefined) settings.MAIN_BASED_URL = MAIN_BASED_URL;
    if (FALLBACK_BASED_URL !== undefined) settings.FALLBACK_BASED_URL = FALLBACK_BASED_URL;
    if (useFallbackAsPrimary !== undefined) settings.useFallbackAsPrimary = Boolean(useFallbackAsPrimary);
    if (PRIMARY_MODELS !== undefined) settings.PRIMARY_MODELS = PRIMARY_MODELS;
    if (FALLBACK_MODELS !== undefined) settings.FALLBACK_MODELS = FALLBACK_MODELS;
    if (stringBasedChatHistory !== undefined) settings.stringBasedChatHistory = Boolean(stringBasedChatHistory);
    if (autoDetectWebCookieModels !== undefined) settings.autoDetectWebCookieModels = Boolean(autoDetectWebCookieModels);
    if (SYSTEM_PROMPT !== undefined) settings.SYSTEM_PROMPT = SYSTEM_PROMPT;
    if (INITIAL_CHAT_PROMPT !== undefined) settings.INITIAL_CHAT_PROMPT = INITIAL_CHAT_PROMPT;
    if (applyInitialPromptToEveryMessage !== undefined) settings.applyInitialPromptToEveryMessage = Boolean(applyInitialPromptToEveryMessage);
    if (thinkEffort !== undefined) {
      // Free-text admin input: validate each value against the allowed efforts,
      // drop invalid/empty entries instead of persisting them.
      const VALID_EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
      type Effort = (typeof VALID_EFFORTS)[number];
      const normalized: Record<string, Effort> = {};
      for (const [key, value] of Object.entries(thinkEffort)) {
        const v = String(value).trim().toLowerCase();
        if ((VALID_EFFORTS as readonly string[]).includes(v)) normalized[key] = v as Effort;
      }
      settings.thinkEffort = normalized;
    }
    if (thinkEffortDefaults !== undefined) {
      // Same validation as thinkEffort. Empty value = clear the entry so the
      // model falls back to the code-level DEFAULT_THINKING_EFFORT.
      const VALID_EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
      type Effort = (typeof VALID_EFFORTS)[number];
      const normalizedDefaults: Record<string, Effort> = {};
      for (const [key, value] of Object.entries(thinkEffortDefaults)) {
        const v = String(value).trim().toLowerCase();
        if ((VALID_EFFORTS as readonly string[]).includes(v)) normalizedDefaults[key] = v as Effort;
      }
      settings.thinkEffortDefaults = normalizedDefaults;
    }
    if (freeTierMessageLimit !== undefined) {
      // Accept numeric strings from free-text admin input. Clamp to >= 0
      // (0 = unlimited free tier); invalid values fall back to 20.
      const n = Number(freeTierMessageLimit);
      settings.freeTierMessageLimit =
        Number.isFinite(n) && n >= 0 ? Math.floor(n) : 20;
    }
    if (welcomeSubtitle !== undefined) {
      const text = String(welcomeSubtitle).trim();
      // Empty string clears the subtitle entirely.
      settings.welcomeSubtitle = text.length > 0 ? text : "";
    }
    if (showWelcomeSubtitle !== undefined) {
      settings.showWelcomeSubtitle = Boolean(showWelcomeSubtitle);
    }
    if (maintenanceMode !== undefined) {
      settings.maintenanceMode = Boolean(maintenanceMode);
    }
    if (maintenanceMessage !== undefined) {
      // Free-text, admin-controlled. No secret exposure; stored verbatim.
      settings.maintenanceMessage = String(maintenanceMessage ?? "");
    }
    if (showThinkingContext !== undefined) {
      settings.showThinkingContext = Boolean(showThinkingContext);
    }

    const label = typeof body.label === "string" && body.label.trim().length > 0
      ? body.label.trim()
      : "Updated global settings";
    const authHeader = req.headers.get("authorization") ?? "";
    const changedBy = authHeader.startsWith("Bearer ")
      ? `admin-${authHeader.slice(7, 11)}...`
      : "admin";

    await writeSettings(settings);
    const changes = computeChanges(previousSettings, settings);
    if (Object.keys(changes).length > 0) {
      // Bump the settings version so clients know to invalidate their cache
      const newVersion = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      await writeData(STORAGE_KEYS.SETTINGS_VERSION, newVersion);
      await appendSettingsHistory({
        id: newVersion,
        timestamp: new Date().toISOString(),
        label,
        changedBy,
        before: previousSettings,
        after: settings,
        changes,
      });
    }

    return NextResponse.json({ success: true, settings });
  } catch (err) {
    console.error("PUT /api/admin/global-settings error:", err);
    return NextResponse.json({ error: `Invalid request: ${err instanceof Error ? err.message : "Unknown error"}` }, { status: 400 });
  }
}

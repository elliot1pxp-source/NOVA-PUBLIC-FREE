import { isAdminAuthorized } from "@/lib/admin-auth";
import { DEFAULT_PAID_TIER_PRICES } from "@/lib/paid-tier-pricing";
import { readData, STORAGE_KEYS, writeData } from "@/lib/server-storage";
import { StorageDecryptionError } from "@/lib/storage-encryption";
import { getEffectiveInitialPrompt, getEffectiveSystemPrompt, getModePrompt, readCodingPromptFile, readExpertPromptFile, readInitialPromptFile } from "@/lib/system-prompt";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export type ModelMap = Record<string, string>;

export type GlobalSettings = {
  MAIN_BASED_URL_KEY?: string;
  FALLBACK_API_KEY?: string;
  MAIN_BASED_URL?: string;
  FALLBACK_BASED_URL?: string;
  useFallbackAsPrimary?: boolean;
  PRIMARY_MODELS?: ModelMap;
  FALLBACK_MODELS?: ModelMap;
  
  stringBasedChatHistory?: boolean;
  
  autoDetectWebCookieModels?: boolean;
  
  SYSTEM_PROMPT?: string;
  
  EXPERT_PROMPT?: string;
  
  CODING_PROMPT?: string;
  
  INITIAL_CHAT_PROMPT?: string;
  
  applyInitialPromptToEveryMessage?: boolean;
  
  thinkEffort?: Record<
    string,
    "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max"
  >;
  
  thinkEffortDefaults?: Record<
    string,
    "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max"
  >;
  
  freeTierMessageLimit?: number;
  paidTierSevenDayPrice?: number;
  paidTierThirtyDayPrice?: number;
  
  welcomeSubtitle?: string;
  
  showWelcomeSubtitle?: boolean;
  
  maintenanceMode?: boolean;
  
  maintenanceMessage?: string;
  
  showThinkingContext?: boolean;
  
  requireThinkingExpert?: boolean;
  allowApiToSeeEarlierMessageReasoningContent?: boolean;
};

const DEFAULT_SETTINGS: GlobalSettings = {
  MAIN_BASED_URL_KEY: "",
  FALLBACK_API_KEY: "",
  MAIN_BASED_URL: "",
  FALLBACK_BASED_URL: "",
  useFallbackAsPrimary: false,
  PRIMARY_MODELS: undefined,
  FALLBACK_MODELS: undefined,
  stringBasedChatHistory: false,
  autoDetectWebCookieModels: false,
  SYSTEM_PROMPT: "",
  EXPERT_PROMPT: "",
  CODING_PROMPT: "",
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
  paidTierSevenDayPrice: DEFAULT_PAID_TIER_PRICES.sevenDay,
  paidTierThirtyDayPrice: DEFAULT_PAID_TIER_PRICES.thirtyDay,
  welcomeSubtitle: "",
  showWelcomeSubtitle: false,
  maintenanceMode: false,
  maintenanceMessage: "",
  showThinkingContext: false,
  requireThinkingExpert: true,
  allowApiToSeeEarlierMessageReasoningContent: true,
};

async function readSettings(): Promise<GlobalSettings> {
  try {
    return await readData<GlobalSettings>(STORAGE_KEYS.GLOBAL_SETTINGS, DEFAULT_SETTINGS);
  } catch (err) {
    console.error("readSettings error:", err);
    if (err instanceof StorageDecryptionError) throw err;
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

export async function GET(req: Request) {
  if (!isAdminAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const storedSettings = await readSettings();
  const settings = {
    ...storedSettings,
    MAIN_BASED_URL_KEY: "",
    FALLBACK_API_KEY: "",
  };
  const legacySettings = settings as Record<string, unknown>;
  delete legacySettings.SEARXNG_URL;
  delete legacySettings.SEARXNG_FALLBACK_URLS;
  delete legacySettings.SEARXNG_API_KEY;
  
  
  
  const env = {
    MAIN_BASED_URL_KEY: "",
    FALLBACK_API_KEY: "",
    MAIN_BASED_URL: process.env.MAIN_BASED_URL ?? process.env.BASE_URL ?? process.env.BLOCKRUN_BASE_URL ?? process.env.OPENAI_BASE_URL ?? "",
    FALLBACK_BASED_URL: process.env.FALLBACK_BASED_URL ?? "",
  };

  
  
  
  const effectiveSystemPrompt = await getEffectiveSystemPrompt();

  
  const effectiveInitialPrompt = await getEffectiveInitialPrompt();
  const fileInitialPrompt = readInitialPromptFile();

  const effectiveExpertPrompt = await getModePrompt("expert");
  const effectiveCodingPrompt = await getModePrompt("coding");
  const fileExpertPrompt = readExpertPromptFile();
  const fileCodingPrompt = readCodingPromptFile();

  return NextResponse.json(
    {
      settings,
      env,
      secretsConfigured: {
        MAIN_BASED_URL_KEY: Boolean(storedSettings.MAIN_BASED_URL_KEY || process.env.MAIN_BASED_URL_KEY || process.env.BLOCKRUN_TOKEN || process.env.OPENAI_API_KEY),
        FALLBACK_API_KEY: Boolean(storedSettings.FALLBACK_API_KEY || process.env.FALLBACK_API_KEY),
      },
      effectiveSystemPrompt,
      usingFileFallback: false,
      fileSystemPrompt: "",
      effectiveInitialPrompt,
      fileInitialPrompt,
      effectiveExpertPrompt,
      fileExpertPrompt,
      effectiveCodingPrompt,
      fileCodingPrompt,
    },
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
      MAIN_BASED_URL,
      FALLBACK_BASED_URL,
      useFallbackAsPrimary,
      PRIMARY_MODELS,
      FALLBACK_MODELS,
      stringBasedChatHistory,
      autoDetectWebCookieModels,
      SYSTEM_PROMPT,
      EXPERT_PROMPT,
      CODING_PROMPT,
      INITIAL_CHAT_PROMPT,
      applyInitialPromptToEveryMessage,
      thinkEffort,
      thinkEffortDefaults,
      freeTierMessageLimit,
      paidTierSevenDayPrice,
      paidTierThirtyDayPrice,
      welcomeSubtitle,
      showWelcomeSubtitle,
      maintenanceMode,
      showThinkingContext,
      requireThinkingExpert,
      allowApiToSeeEarlierMessageReasoningContent,
      maintenanceMessage,
    } = body;
    
    const settings = await readSettings();
    const legacySettings = settings as Record<string, unknown>;
    delete legacySettings.SEARXNG_URL;
    delete legacySettings.SEARXNG_FALLBACK_URLS;
    delete legacySettings.SEARXNG_API_KEY;
    
    
    
    if (MAIN_BASED_URL_KEY !== undefined) settings.MAIN_BASED_URL_KEY = MAIN_BASED_URL_KEY;
    if (FALLBACK_API_KEY !== undefined) settings.FALLBACK_API_KEY = FALLBACK_API_KEY;
    if (MAIN_BASED_URL !== undefined) settings.MAIN_BASED_URL = MAIN_BASED_URL;
    if (FALLBACK_BASED_URL !== undefined) settings.FALLBACK_BASED_URL = FALLBACK_BASED_URL;
    if (useFallbackAsPrimary !== undefined) settings.useFallbackAsPrimary = Boolean(useFallbackAsPrimary);
    if (PRIMARY_MODELS !== undefined) settings.PRIMARY_MODELS = PRIMARY_MODELS;
    if (FALLBACK_MODELS !== undefined) settings.FALLBACK_MODELS = FALLBACK_MODELS;
    if (stringBasedChatHistory !== undefined) settings.stringBasedChatHistory = Boolean(stringBasedChatHistory);
    if (autoDetectWebCookieModels !== undefined) settings.autoDetectWebCookieModels = Boolean(autoDetectWebCookieModels);
    if (SYSTEM_PROMPT !== undefined) settings.SYSTEM_PROMPT = SYSTEM_PROMPT;
    if (EXPERT_PROMPT !== undefined) settings.EXPERT_PROMPT = EXPERT_PROMPT;
    if (CODING_PROMPT !== undefined) settings.CODING_PROMPT = CODING_PROMPT;
    if (INITIAL_CHAT_PROMPT !== undefined) settings.INITIAL_CHAT_PROMPT = INITIAL_CHAT_PROMPT;
    if (applyInitialPromptToEveryMessage !== undefined) settings.applyInitialPromptToEveryMessage = Boolean(applyInitialPromptToEveryMessage);
    if (thinkEffort !== undefined) {
      
      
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
      
      
      const n = Number(freeTierMessageLimit);
      settings.freeTierMessageLimit =
        Number.isFinite(n) && n >= 0 ? Math.floor(n) : 20;
    }
    for (const [key, value] of [
      ["paidTierSevenDayPrice", paidTierSevenDayPrice],
      ["paidTierThirtyDayPrice", paidTierThirtyDayPrice],
    ] as const) {
      if (value === undefined) continue;
      const price = Number(value);
      if (!Number.isFinite(price) || price < 0 || price > 1_000_000) {
        return NextResponse.json({ error: `${key} must be between 0 and 1,000,000.` }, { status: 400 });
      }
      settings[key] = Math.round(price * 100) / 100;
    }
    if (welcomeSubtitle !== undefined) {
      const text = String(welcomeSubtitle).trim();
      
      settings.welcomeSubtitle = text.length > 0 ? text : "";
    }
    if (showWelcomeSubtitle !== undefined) {
      settings.showWelcomeSubtitle = Boolean(showWelcomeSubtitle);
    }
    if (maintenanceMode !== undefined) {
      settings.maintenanceMode = Boolean(maintenanceMode);
    }
    if (maintenanceMessage !== undefined) {
      
      settings.maintenanceMessage = String(maintenanceMessage ?? "");
    }
    if (showThinkingContext !== undefined) {
      settings.showThinkingContext = Boolean(showThinkingContext);
    }
    if (requireThinkingExpert !== undefined) {
      settings.requireThinkingExpert = Boolean(requireThinkingExpert);
    }
    if (allowApiToSeeEarlierMessageReasoningContent !== undefined) {
      settings.allowApiToSeeEarlierMessageReasoningContent = Boolean(allowApiToSeeEarlierMessageReasoningContent);
    }

    await writeSettings(settings);
    const newVersion = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    await writeData(STORAGE_KEYS.SETTINGS_VERSION, newVersion);

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("PUT /api/admin/global-settings error:", err);
    return NextResponse.json({ error: `Invalid request: ${err instanceof Error ? err.message : "Unknown error"}` }, { status: 400 });
  }
}

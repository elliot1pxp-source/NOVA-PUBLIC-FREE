"use client";




export type StoredChat = {
  id: string;
  title: string;
  createdAt: string; 
  pinned?: boolean;
};


export type ChatFile = {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  dataUrl: string;
  createdAt: string; 
};


import { DEFAULT_THINKING_EFFORT, type ThinkingEffort } from "@/lib/llm-providers";
import { isLocalMode } from "@/lib/local-mode";
import { clearStatusCache } from "@/lib/status-cache";

export type ModelParams = {
  temperature: number;
  maxTokens: number;
  
  thinkEffort: ThinkingEffort;
  /*
   * Per-mode master switch for the temperature and token sliders above. When
   * false, NOVA stops sending temperature/maxTokens for THIS model only and
   * the provider's own defaults apply, so the UI can never disagree with what
   * reached the model. Each of Genereal / Expert / Coding carries its own flag.
   * Defaults to true: existing users keep exactly the behaviour they had.
   */
  customParamsEnabled?: boolean;
};

export type ModelKey = "instant" | "expert" | "coding";

export type AppFontChoice = "system" | "serif" | "rounded" | "mono";
export const DEFAULT_APP_FONT_CHOICE: AppFontChoice = "system";
export const DEFAULT_APP_CONTENT_WIDTH = 48;

export type ModelSettings = {
  instant: ModelParams;
  expert: ModelParams;
  coding: ModelParams;
};

export const DEFAULT_MODEL_SETTINGS: ModelSettings = {
  instant: {
    temperature: 0.5,
    maxTokens: 32768,
    thinkEffort: DEFAULT_THINKING_EFFORT.instant,
    customParamsEnabled: true,
  },
  expert: {
    temperature: 0.5,
    maxTokens: 32768,
    thinkEffort: DEFAULT_THINKING_EFFORT.expert,
    customParamsEnabled: true,
  },
  coding: {
    temperature: 0.5,
    maxTokens: 32768,
    thinkEffort: DEFAULT_THINKING_EFFORT.coding,
    customParamsEnabled: true,
  },
};

const BUILT_IN_AGENT_TOOL_NAMES = new Set([
  "listWorkspace",
  "searchFiles",
  "runCommand",
  "readFile",
  "writeFile",
  "readFileRange",
  "getFileInfo",
  "fileExists",
  "getWorkspaceInfo",
  "createDirectory",
  "summarizeDirectory",
]);

export function isBuiltInAgentToolStepName(name: unknown): boolean {
  return typeof name === "string" && BUILT_IN_AGENT_TOOL_NAMES.has(name);
}

export function countAgentToolStepCalls(messages: unknown[], excludeToolCallId?: string): number {
  if (!Array.isArray(messages)) return 0;

  let total = 0;
  for (const message of messages) {
    if (!message || typeof message !== "object") continue;
    const candidate = message as { role?: string; parts?: unknown[] };
    if (candidate.role !== "assistant" || !Array.isArray(candidate.parts)) continue;

    for (const part of candidate.parts) {
      if (!part || typeof part !== "object") continue;
      const entry = part as {
        type?: string;
        toolName?: string;
        toolCallId?: string;
        id?: string;
      };

      const matchesKnownTool =
        entry.type === "tool-runCommand" ||
        entry.type === "tool-listWorkspace" ||
        entry.type === "tool-searchFiles" ||
        entry.type === "tool-readFile" ||
        entry.type === "tool-writeFile" ||
        (entry.type === "dynamic-tool" && isBuiltInAgentToolStepName(entry.toolName)) ||
        (typeof entry.type === "string" && entry.type.startsWith("tool-") && isBuiltInAgentToolStepName(entry.type.replace(/^tool-/, "")));

      if (!matchesKnownTool) continue;
      const toolId = entry.toolCallId ?? entry.id;
      if (excludeToolCallId && toolId === excludeToolCallId) continue;
      total += 1;
    }
  }

  return total;
}

/*
 * Only the per-mode profiles. Anything that iterates settings must use this
 * rather than `keyof ModelSettings` — that type also admits non-object keys,
 * which silently break the think-effort sync loops below.
 */
export const MODEL_KEYS: readonly ModelKey[] = ["instant", "expert", "coding"];

export type AgentModePreference = "nova-built-in" | "local" | "docker";
export const DEFAULT_AGENT_MODE: AgentModePreference = "nova-built-in";
export const DEFAULT_AGENT_TOOL_STEPS = 20;
export const DEFAULT_AGENT_COMMAND_TIMEOUT_SECONDS = 300;
const AGENT_MODE_KEY = "nova_agent_mode_v1";
const AGENT_TOOL_STEP_LIMIT_KEY = "nova_agent_tool_step_limit_v1";
const AGENT_COMMAND_TIMEOUT_KEY = "nova_agent_command_timeout_seconds_v1";
const AGENT_SLIDER_DEFAULTS_MIGRATION_KEY = "nova_agent_slider_defaults_migrated_v1";

function migrateMinimumAgentSliderDefaults() {
  if (!isBrowser()) return;
  try {
    if (window.localStorage.getItem(AGENT_SLIDER_DEFAULTS_MIGRATION_KEY) === "1") return;
    if (Number(window.localStorage.getItem(AGENT_TOOL_STEP_LIMIT_KEY)) === 1) {
      window.localStorage.setItem(AGENT_TOOL_STEP_LIMIT_KEY, String(DEFAULT_AGENT_TOOL_STEPS));
    }
    if (Number(window.localStorage.getItem(AGENT_COMMAND_TIMEOUT_KEY)) === 1) {
      window.localStorage.setItem(AGENT_COMMAND_TIMEOUT_KEY, String(DEFAULT_AGENT_COMMAND_TIMEOUT_SECONDS));
    }
    window.localStorage.setItem(AGENT_SLIDER_DEFAULTS_MIGRATION_KEY, "1");
  } catch { /* Keep settings readable when storage is unavailable. */ }
}

export function loadAgentModePreference(): AgentModePreference {
  if (!isBrowser()) return DEFAULT_AGENT_MODE;
  try {
    const raw = window.localStorage.getItem(AGENT_MODE_KEY);
    if (raw === "docker") return "docker";
    if (raw === "local" && isLocalMode()) return "local";
    return "nova-built-in";
  } catch {
    return DEFAULT_AGENT_MODE;
  }
}

export function saveAgentModePreference(mode: AgentModePreference) {
  if (!isBrowser()) return;
  try {
    const safeMode = mode === "docker"
      ? "docker"
      : mode === "local" && isLocalMode()
        ? "local"
        : "nova-built-in";
    window.localStorage.setItem(AGENT_MODE_KEY, safeMode);
  } catch {
    
  }
}

export function loadMaxToolSteps(): number {
  if (!isBrowser()) return DEFAULT_AGENT_TOOL_STEPS;
  migrateMinimumAgentSliderDefaults();
  try {
    const stored = window.localStorage.getItem(AGENT_TOOL_STEP_LIMIT_KEY);
    if (stored === null) return DEFAULT_AGENT_TOOL_STEPS;
    const raw = Number(stored);
    if (!Number.isFinite(raw)) return DEFAULT_AGENT_TOOL_STEPS;
    const clamped = Math.min(Math.max(Math.floor(raw), 1), 100);
    return clamped;
  } catch {
    return DEFAULT_AGENT_TOOL_STEPS;
  }
}

export function saveMaxToolSteps(value: number) {
  if (!isBrowser()) return;
  try {
    const safe = Math.min(Math.max(Math.floor(Number(value) || DEFAULT_AGENT_TOOL_STEPS), 1), 100);
    window.localStorage.setItem(AGENT_TOOL_STEP_LIMIT_KEY, String(safe));
  } catch {
    
  }
}

export function loadAgentCommandTimeoutSeconds(): number {
  if (!isBrowser()) return DEFAULT_AGENT_COMMAND_TIMEOUT_SECONDS;
  migrateMinimumAgentSliderDefaults();
  try {
    const stored = window.localStorage.getItem(AGENT_COMMAND_TIMEOUT_KEY);
    if (stored === null) return DEFAULT_AGENT_COMMAND_TIMEOUT_SECONDS;
    const raw = Number(stored);
    if (!Number.isFinite(raw)) return DEFAULT_AGENT_COMMAND_TIMEOUT_SECONDS;
    const clamped = Math.min(Math.max(Math.floor(raw), 1), 3600);
    return clamped;
  } catch {
    return DEFAULT_AGENT_COMMAND_TIMEOUT_SECONDS;
  }
}

export function saveAgentCommandTimeoutSeconds(value: number) {
  if (!isBrowser()) return;
  try {
    const safe = Math.min(Math.max(Math.floor(Number(value) || DEFAULT_AGENT_COMMAND_TIMEOUT_SECONDS), 1), 3600);
    window.localStorage.setItem(AGENT_COMMAND_TIMEOUT_KEY, String(safe));
  } catch {
    
  }
}

export function loadAgentCommandTimeoutMs(): number {
  return loadAgentCommandTimeoutSeconds() * 1000;
}

const CHATS_KEY = "nova_chats_v1";
const MESSAGES_PREFIX = "nova_messages_v1_";
const FILES_PREFIX = "nova_files_v1_";
const SETTINGS_KEY = "nova_model_settings_v1";
const SETTINGS_MIGRATION_KEY = "nova_model_settings_migrated_v2";
const LAST_CHAT_KEY = "nova_last_chat_v1";
const CHAT_MESSAGE_BLUR_PREFIX = "nova_chat_message_blur_v1_";
const BLUR_CHATS_BY_DEFAULT_KEY = "nova_blur_chats_by_default_v1";
const REDUCE_MOTION_KEY = "nova_reduce_motion_v1";
const HIGH_CONTRAST_KEY = "nova_high_contrast_v1";
const APP_UI_SCALE_KEY = "nova_app_ui_scale_v1";
const APP_FONT_CHOICE_KEY = "nova_app_font_choice_v1";
const APP_CONTENT_WIDTH_KEY = "nova_app_content_width_v1";
const HIDE_CHAT_TITLES_KEY = "nova_hide_chat_titles_v1";
const BLUR_ON_WINDOW_INACTIVE_KEY = "nova_blur_on_window_inactive_v1";
const INACTIVITY_CLEANUP_KEY = "nova_inactivity_cleanup_days_v1";
const INACTIVITY_KEEP_PAID_KEY = "nova_inactivity_keep_paid_v1";
const INACTIVITY_LAST_ACTIVE_KEY = "nova_inactivity_cleanup_last_active_v1";
let inactivityCleanupInitialized = false;




export const BRANCHES_PREFIX = "nova-edit-branches:";
export const TEMPORARY_CHAT_KEY = "nova_temporary_chat_v1";
const deletedChatIds = new Set<string>();
const temporaryChatIds = new Set<string>();

/** Marks a chat as session-only so chat-scoped storage helpers reject writes. */
export function markChatTemporary(chatId: string): void {
  if (chatId) temporaryChatIds.add(chatId);
}

export function isTemporaryChat(chatId: string): boolean {
  return temporaryChatIds.has(chatId);
}

const messagesKey = (chatId: string) => `${MESSAGES_PREFIX}${chatId}`;
const filesKey = (chatId: string) => `${FILES_PREFIX}${chatId}`;
const chatMessageBlurKey = (chatId: string) => `${CHAT_MESSAGE_BLUR_PREFIX}${chatId}`;
export const branchesKey = (chatId: string) => `${BRANCHES_PREFIX}${chatId}`;

export function loadBlurChatsByDefault(): boolean {
  if (!isBrowser()) return false;
  try {
    return window.localStorage.getItem(BLUR_CHATS_BY_DEFAULT_KEY) === "1";
  } catch {
    return false;
  }
}

export function saveBlurChatsByDefault(blurred: boolean) {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(BLUR_CHATS_BY_DEFAULT_KEY, blurred ? "1" : "0");
  } catch {
    // Keep the setting available for this session if browser storage is blocked.
  }
}

export function loadReduceMotion(): boolean {
  if (!isBrowser()) return false;
  try {
    return window.localStorage.getItem(REDUCE_MOTION_KEY) === "1";
  } catch {
    return false;
  }
}

export function saveReduceMotion(enabled: boolean) {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(REDUCE_MOTION_KEY, enabled ? "1" : "0");
  } catch {
    // Keep the setting active for this session when storage is unavailable.
  }
}

export function loadHighContrast(): boolean {
  if (!isBrowser()) return false;
  try {
    return window.localStorage.getItem(HIGH_CONTRAST_KEY) === "1";
  } catch {
    return false;
  }
}

export function saveHighContrast(enabled: boolean) {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(HIGH_CONTRAST_KEY, enabled ? "1" : "0");
  } catch {
    // Keep the setting active for this session when storage is unavailable.
  }
}

export function loadAppUiScale(): number {
  if (!isBrowser()) return 1;
  try {
    const scale = Number(window.localStorage.getItem(APP_UI_SCALE_KEY));
    return Number.isFinite(scale) && scale >= 0.85 && scale <= 1.15 ? scale : 1;
  } catch {
    return 1;
  }
}

export function saveAppUiScale(scale: number) {
  if (!isBrowser()) return;
  const safeScale = Number.isFinite(scale) ? Math.min(1.15, Math.max(0.85, scale)) : 1;
  try {
    window.localStorage.setItem(APP_UI_SCALE_KEY, String(safeScale));
  } catch {
    // Keep the setting active for this session when storage is unavailable.
  }
}

export function loadAppFontChoice(): AppFontChoice {
  if (!isBrowser()) return DEFAULT_APP_FONT_CHOICE;
  try {
    const stored = window.localStorage.getItem(APP_FONT_CHOICE_KEY);
    return stored === "serif" || stored === "rounded" || stored === "mono"
      ? stored
      : DEFAULT_APP_FONT_CHOICE;
  } catch {
    return DEFAULT_APP_FONT_CHOICE;
  }
}

export function saveAppFontChoice(choice: AppFontChoice) {
  if (!isBrowser()) return;
  const safeChoice: AppFontChoice = choice === "serif" || choice === "rounded" || choice === "mono"
    ? choice
    : DEFAULT_APP_FONT_CHOICE;
  try {
    window.localStorage.setItem(APP_FONT_CHOICE_KEY, safeChoice);
  } catch {
    // Keep the control usable for this session when browser storage is blocked.
  }
}

export function loadAppContentWidth(): number {
  if (!isBrowser()) return DEFAULT_APP_CONTENT_WIDTH;
  try {
    const stored = Number(window.localStorage.getItem(APP_CONTENT_WIDTH_KEY));
    if (!Number.isFinite(stored) || stored < 36 || stored > 60) return DEFAULT_APP_CONTENT_WIDTH;
    return Math.min(60, Math.max(36, Math.round(stored / 4) * 4));
  } catch {
    return DEFAULT_APP_CONTENT_WIDTH;
  }
}

export function saveAppContentWidth(width: number) {
  if (!isBrowser()) return;
  const safeWidth = Math.min(60, Math.max(36, Math.round((Number(width) || DEFAULT_APP_CONTENT_WIDTH) / 4) * 4));
  try {
    window.localStorage.setItem(APP_CONTENT_WIDTH_KEY, String(safeWidth));
  } catch {
    // Keep the control usable for this session when browser storage is blocked.
  }
}

export function loadHideChatTitles(): boolean {
  if (!isBrowser()) return false;
  try { return window.localStorage.getItem(HIDE_CHAT_TITLES_KEY) === "1"; } catch { return false; }
}

export function saveHideChatTitles(hidden: boolean) {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(HIDE_CHAT_TITLES_KEY, hidden ? "1" : "0");
  } catch {
    // Keep the setting available for this session when browser storage is blocked.
  }
  window.dispatchEvent(new CustomEvent("nova:hide-chat-titles", { detail: hidden }));
}

export function loadBlurOnWindowInactive(): boolean {
  if (!isBrowser()) return false;
  try { return window.localStorage.getItem(BLUR_ON_WINDOW_INACTIVE_KEY) === "1"; } catch { return false; }
}

export function saveBlurOnWindowInactive(enabled: boolean) {
  if (!isBrowser()) return;
  try { window.localStorage.setItem(BLUR_ON_WINDOW_INACTIVE_KEY, enabled ? "1" : "0"); } catch {}
  window.dispatchEvent(new CustomEvent("nova:blur-on-window-inactive", { detail: enabled }));
}

export type InactivityCleanupPolicy = { days: number; hours: number; custom: boolean };

export function loadInactivityCleanupPolicy(): InactivityCleanupPolicy | null {
  if (!isBrowser()) return null;
  try {
    const raw = window.localStorage.getItem(INACTIVITY_CLEANUP_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<InactivityCleanupPolicy>;
    const days = Number(value.days);
    if (!Number.isInteger(days) || days < 0 || days > 365) return null;
    const hours = Number(value.hours) || 0;
    if (!Number.isFinite(hours) || hours < 0 || hours > 23) return { days, hours: 0, custom: value.custom === true };
    // At least 1 hour total
    if (days === 0 && hours === 0) return null;
    return { days, hours: Math.floor(hours), custom: value.custom === true };
  } catch { return null; }
}

export function saveInactivityCleanupPolicy(policy: InactivityCleanupPolicy | null) {
  if (!isBrowser()) return;
  try {
    if (!policy) window.localStorage.removeItem(INACTIVITY_CLEANUP_KEY);
    else {
      const days = Math.min(365, Math.max(0, Math.floor(policy.days)));
      const hours = Math.min(23, Math.max(0, Math.floor(policy.hours || 0)));
      // Ensure at least 1 hour total
      if (days === 0 && hours === 0) {
        window.localStorage.removeItem(INACTIVITY_CLEANUP_KEY);
        return;
      }
      window.localStorage.setItem(INACTIVITY_CLEANUP_KEY, JSON.stringify({
        days,
        hours,
        custom: policy.custom === true,
      }));
    }
  } catch { /* Keep the control usable for the current session. */ }
}

export function loadInactivityCleanupKeepsPaidAccess(): boolean {
  if (!isBrowser()) return true;
  try { return window.localStorage.getItem(INACTIVITY_KEEP_PAID_KEY) !== "0"; } catch { return true; }
}

export function saveInactivityCleanupKeepsPaidAccess(keep: boolean) {
  if (!isBrowser()) return;
  try { window.localStorage.setItem(INACTIVITY_KEEP_PAID_KEY, keep ? "1" : "0"); } catch {}
}

export function resetAllClientSettings() {
  if (!isBrowser()) return;
  const settingKeys = new Set([
    AGENT_MODE_KEY, AGENT_TOOL_STEP_LIMIT_KEY, AGENT_COMMAND_TIMEOUT_KEY,
    AGENT_SLIDER_DEFAULTS_MIGRATION_KEY, SETTINGS_KEY, SETTINGS_MIGRATION_KEY,
    BLUR_CHATS_BY_DEFAULT_KEY, REDUCE_MOTION_KEY, HIGH_CONTRAST_KEY,
    APP_UI_SCALE_KEY, APP_FONT_CHOICE_KEY, APP_CONTENT_WIDTH_KEY, HIDE_CHAT_TITLES_KEY, BLUR_ON_WINDOW_INACTIVE_KEY,
    INACTIVITY_CLEANUP_KEY, INACTIVITY_KEEP_PAID_KEY, "nova_theme_v1",
    "nova_theme_backlight_v1", "nova:app-text-scale",
  ]);
  try {
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const key = window.localStorage.key(i);
      if (key && (settingKeys.has(key) || key.startsWith("nova_chat_message_blur_v1_"))) {
        window.localStorage.removeItem(key);
      }
    }
    window.sessionStorage.clear();
  } catch { /* Reset what browser storage permits. */ }
}

/**
 * Checks inactivity before chat data is read, then tracks that this site is
 * open. Chat/settings/site-local data is cleared while the expiration policy
 * and client identity are retained; paid entitlement follows its saved switch.
 */
export function initializeInactivityCleanup(): boolean {
  if (!isBrowser()) return false;
  if (inactivityCleanupInitialized) return false;
  inactivityCleanupInitialized = true;
  let cleared = false;
  try {
    const policy = loadInactivityCleanupPolicy();
    const lastActive = Number(window.localStorage.getItem(INACTIVITY_LAST_ACTIVE_KEY));
    const now = Date.now();
    if (policy && Number.isFinite(lastActive) && lastActive > 0 && now - lastActive >= (policy.days * 86_400_000 + (policy.hours || 0) * 3_600_000)) {
      const keep = new Set([
        INACTIVITY_CLEANUP_KEY,
        INACTIVITY_KEEP_PAID_KEY,
        INACTIVITY_LAST_ACTIVE_KEY,
        "nova_client_id_v1",
      ]);
      if (loadInactivityCleanupKeepsPaidAccess()) {
        keep.add("nova_paid_tier_v1");
        keep.add("nova_server_mode_v1");
      }
      for (const storage of [window.localStorage, window.sessionStorage]) {
        for (let index = storage.length - 1; index >= 0; index -= 1) {
          const itemKey = storage.key(index);
          const isFreeTierUsage = itemKey?.startsWith("nova_local_free_tier_v1:") ?? false;
          if (itemKey && !keep.has(itemKey) && !isFreeTierUsage) storage.removeItem(itemKey);
        }
      }
      if ("caches" in window) {
        void window.caches.keys().then((keys) => Promise.all(keys.map((key) => window.caches.delete(key))));
      }
      cleared = true;
    }
    window.localStorage.setItem(INACTIVITY_LAST_ACTIVE_KEY, String(now));
  } catch {
    // Do not block startup if browser storage is unavailable.
  }

  const recordActive = () => {
    try { window.localStorage.setItem(INACTIVITY_LAST_ACTIVE_KEY, String(Date.now())); } catch {}
  };
  window.addEventListener("pagehide", recordActive);
  const interval = window.setInterval(recordActive, 5 * 60_000);
  window.addEventListener("pagehide", () => window.clearInterval(interval), { once: true });
  return cleared;
}

export function loadChatMessagesBlurred(chatId: string, includeDefaultBlur = true): boolean {
  if (!isBrowser()) return false;
  if (isTemporaryChat(chatId)) return includeDefaultBlur && loadBlurChatsByDefault();
  if (includeDefaultBlur && loadBlurChatsByDefault()) return true;
  try {
    return window.localStorage.getItem(chatMessageBlurKey(chatId)) === "1";
  } catch {
    return false;
  }
}

export function saveChatMessagesBlurred(chatId: string, blurred: boolean) {
  if (!isBrowser() || !chatId || isTemporaryChat(chatId)) return;
  try {
    window.localStorage.setItem(chatMessageBlurKey(chatId), blurred ? "1" : "0");
  } catch {
    // Ignore storage quota and privacy mode errors; the in-memory toggle still works.
  }
}






const CLIENT_ID_KEY = "nova_client_id_v1";
const CLIENT_ID_COOKIE = "nova_client_id_v1";

function cookieName(): string {
  if (!isBrowser()) return CLIENT_ID_COOKIE;
  
  
  
  
  
  const secure = window.location.protocol === "https:";
  return secure ? `__Host-${CLIENT_ID_COOKIE}` : CLIENT_ID_COOKIE;
}

function readCookie(name: string): string | null {
  if (!isBrowser()) return null;
  const match = document.cookie.match(new RegExp("(?:^|; )" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "=([^;]*)"));
  return match ? decodeURIComponent(match[1]) : null;
}

function writeCookie(name: string, value: string) {
  if (!isBrowser()) return;
  
  
  
  
  
  const secure = window.location.protocol === "https:";
  const flags = ["path=/"];
  if (secure) flags.push("Secure");
  flags.push("SameSite=Lax");
  document.cookie = `${name}=${encodeURIComponent(value)}; expires=Fri, 31 Dec 9999 23:59:59 GMT; ${flags.join("; ")}`;
}

export function getClientId(): string {
  if (!isBrowser()) return "";

  const fromCookie = readCookie(cookieName());
  if (fromCookie) {
    
    
    try {
      if (window.localStorage.getItem(CLIENT_ID_KEY) !== fromCookie) {
        window.localStorage.setItem(CLIENT_ID_KEY, fromCookie);
      }
    } catch {
      
    }
    return fromCookie;
  }

  const fromStorage = window.localStorage.getItem(CLIENT_ID_KEY);
  if (fromStorage) {
    writeCookie(cookieName(), fromStorage);
    return fromStorage;
  }

  const generated = window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
  try {
    window.localStorage.setItem(CLIENT_ID_KEY, generated);
  } catch {
    
  }
  writeCookie(cookieName(), generated);
  return generated;
}


function isBrowser() {
  return typeof window !== "undefined";
}

function dedupeById<T extends { id?: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const id = item?.id;
    if (typeof id !== "string" || id.length === 0) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}


export function loadChats(): StoredChat[] {
  if (!isBrowser()) return [];
  try {
    const raw = window.localStorage.getItem(CHATS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? dedupeById(parsed) : [];
  } catch {
    return [];
  }
}

export function saveChats(chats: StoredChat[]) {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(CHATS_KEY, JSON.stringify(dedupeById(chats)));
  } catch {
    
  }
}

export function loadLastChatId(): string | null {
  if (!isBrowser()) return null;
  try {
    const raw = window.localStorage.getItem(LAST_CHAT_KEY);
    return raw && typeof raw === "string" ? raw : null;
  } catch {
    return null;
  }
}

export function saveLastChatId(chatId: string) {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(LAST_CHAT_KEY, chatId);
  } catch {
    
  }
}

export function deleteLastChatId() {
  if (!isBrowser()) return;
  window.localStorage.removeItem(LAST_CHAT_KEY);
}


export function loadMessages<T = unknown>(chatId: string): T[] {
  if (!isBrowser()) return [];
  if (isTemporaryChat(chatId)) return [];
  try {
    const raw = window.localStorage.getItem(messagesKey(chatId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return dedupeById(parsed as Array<{ id?: string }>) as T[];
  } catch {
    return [];
  }
}


function stripDataUrls(messages: Array<{ id?: string }>) {
  return messages.map((m: any) => ({
    ...m,
    parts: Array.isArray(m?.parts)
      ? m.parts.map((part: any) =>
          part?.type === "file" && typeof part?.url === "string" && part.url.startsWith("data:")
            ? { ...part, url: "" }
            : part
        )
      : m?.parts,
  }));
}


function stripProgressParts(messages: Array<{ id?: string }>) {
  return messages.map((m: any) => ({
    ...m,
    parts: Array.isArray(m?.parts)
      ? m.parts.filter((part: any) => !String(part?.type ?? "").startsWith("data-"))
      : m?.parts,
  }));
}


function evictOtherChatBranchSnapshots(keepChatId: string): boolean {
  let evicted = false;
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(BRANCHES_PREFIX) && key !== branchesKey(keepChatId)) {
        keys.push(key);
      }
    }
    for (const key of keys) {
      window.localStorage.removeItem(key);
      evicted = true;
    }
  } catch {
    
  }
  return evicted;
}


export function saveMessages(chatId: string, messages: unknown[]) {
  if (!isBrowser()) return;
  if (deletedChatIds.has(chatId) || isTemporaryChat(chatId)) return;
  const deduped = dedupeById(messages as Array<{ id?: string }>);
  if (deduped.length === 0) return;

  const key = messagesKey(chatId);
  const write = (payload: unknown[]): boolean => {
    try {
      window.localStorage.setItem(key, JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  };

  
  if (write(deduped)) return;
  
  const slim = stripDataUrls(deduped);
  if (write(slim)) return;
  
  if (evictOtherChatBranchSnapshots(chatId) && write(slim)) return;
  
  const minimal = stripProgressParts(slim);
  if (write(minimal)) return;
  
  
  for (const limit of [100, 50, 20, 10, 4]) {
    if (minimal.length <= limit) continue;
    if (write(minimal.slice(-limit))) return;
  }
  
  
  console.warn(`[storage] unable to persist messages for chat ${chatId}`);
}

export function deleteMessages(chatId: string) {
  if (!isBrowser()) return;
  window.localStorage.removeItem(messagesKey(chatId));
}

export function deleteBranchSnapshots(chatId: string) {
  if (!isBrowser()) return;
  try {
    window.localStorage.removeItem(branchesKey(chatId));
  } catch {
    
  }
}

const BRANCH_GC_KEY = "nova_branch_gc_v1";


export function reclaimOrphanedBranchSnapshots() {
  if (!isBrowser()) return;
  try {
    if (window.localStorage.getItem(BRANCH_GC_KEY)) return;
    const liveChatIds = new Set(loadChats().map((c) => c.id));
    const orphaned: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith(BRANCHES_PREFIX)) continue;
      const chatId = key.slice(BRANCHES_PREFIX.length);
      if (!liveChatIds.has(chatId)) orphaned.push(key);
    }
    for (const key of orphaned) window.localStorage.removeItem(key);
    window.localStorage.setItem(BRANCH_GC_KEY, "1");
    if (orphaned.length > 0) {
      console.info(`[storage] reclaimed ${orphaned.length} orphaned branch snapshot(s)`);
    }
  } catch {
    
  }
}

export function deleteChat(chatId: string) {
  if (!isBrowser()) return;
  deletedChatIds.add(chatId);
  const chats = loadChats().filter((c) => c.id !== chatId);
  saveChats(chats);
  deleteMessages(chatId);
  deleteChatFiles(chatId);
  try {
    window.localStorage.removeItem(chatMessageBlurKey(chatId));
  } catch {
    // Ignore inaccessible storage during deletion.
  }
  clearBuiltInAgentWorkspaceForChat(chatId);
  
  
  deleteBranchSnapshots(chatId);
}

export function setTemporaryChatId(chatId: string) {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(TEMPORARY_CHAT_KEY, chatId);
  } catch {
    
  }
}

export function getTemporaryChatId(): string | null {
  if (!isBrowser()) return null;
  try {
    return window.localStorage.getItem(TEMPORARY_CHAT_KEY);
  } catch {
    return null;
  }
}

export function clearTemporaryChatId() {
  if (!isBrowser()) return;
  try {
    window.localStorage.removeItem(TEMPORARY_CHAT_KEY);
  } catch {
    
  }
}


export function exportAllHistory(): { chats: StoredChat[]; messages: Record<string, unknown[]> } {
  const chats = loadChats();
  const messages: Record<string, unknown[]> = {};
  for (const chat of chats) {
    const stored = loadMessages(chat.id);
    if (stored.length > 0) messages[chat.id] = stored;
  }
  return { chats, messages };
}

export function importAllHistory(history: { chats: StoredChat[]; messages?: Record<string, unknown[]> }): boolean {
  if (!isBrowser()) return false;
  if (!Array.isArray(history?.chats) || history.chats.length === 0) return false;
  const existing = new Set(loadChats().map((c) => c.id));
  const toAdd = history.chats.filter((c) => c && typeof c.id === "string" && !existing.has(c.id));
  let changed = false;
  if (toAdd.length > 0) {
    saveChats(dedupeById([...loadChats(), ...toAdd]));
    changed = true;
  }
  const remoteMessages = history.messages ?? {};
  for (const chatId of Object.keys(remoteMessages)) {
    const msgs = remoteMessages[chatId];
    if (!Array.isArray(msgs) || msgs.length === 0) continue;
    if (loadMessages(chatId).length > 0) continue; 
    try {
      window.localStorage.setItem(messagesKey(chatId), JSON.stringify(dedupeById(msgs as Array<{ id?: string }>)));
      changed = true;
    } catch {
      
    }
  }
  return changed;
}

export function clearAllChats() {
  if (!isBrowser()) return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (
        key &&
        (key === CHATS_KEY ||
          key.startsWith(MESSAGES_PREFIX) ||
          key.startsWith(FILES_PREFIX) ||
          key.startsWith(CHAT_MESSAGE_BLUR_PREFIX) ||
          key.startsWith(BRANCHES_PREFIX) ||
          key === BUILT_IN_AGENT_WORKSPACE_KEY ||
          key.startsWith(`${BUILT_IN_AGENT_WORKSPACE_KEY}_`))
      ) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    
  }
}


export function loadChatFiles(chatId: string): ChatFile[] {
  if (!isBrowser()) return [];
  if (isTemporaryChat(chatId)) return [];
  try {
    const raw = window.localStorage.getItem(filesKey(chatId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveChatFiles(chatId: string, files: ChatFile[]) {
  if (!isBrowser()) return;
  if (isTemporaryChat(chatId)) return;
  try {
    window.localStorage.setItem(filesKey(chatId), JSON.stringify(files));
  } catch {
    
  }
}

export function addChatFile(chatId: string, file: ChatFile) {
  const files = loadChatFiles(chatId);
  files.push(file);
  saveChatFiles(chatId, files);
}

export function deleteChatFile(chatId: string, fileId: string) {
  const files = loadChatFiles(chatId).filter((f) => f.id !== fileId);
  saveChatFiles(chatId, files);
}

export function deleteChatFiles(chatId: string) {
  if (!isBrowser()) return;
  window.localStorage.removeItem(filesKey(chatId));
}

export const BUILT_IN_AGENT_WORKSPACE_KEY = "nova_builtin_agent_workspace_v1";
export function getBuiltInAgentWorkspaceKey(chatId: string): string {
  return `${BUILT_IN_AGENT_WORKSPACE_KEY}_${chatId}`;
}

export type ClientCacheClearResult = {
  removedFiles: number;
  removedAgentFiles: number;
  removedPythonPackages: number;
  removedStatusCache: boolean;
  error?: string;
};

export function clearAllChatFiles(): { removedFiles: number; error?: string } {
  if (!isBrowser()) return { removedFiles: 0, error: "Browser storage is unavailable." };
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(FILES_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((k) => window.localStorage.removeItem(k));
    const remainingFiles = keysToRemove.filter((key) => window.localStorage.getItem(key) !== null);
    return remainingFiles.length > 0
      ? { removedFiles: keysToRemove.length - remainingFiles.length, error: "Some uploaded file caches could not be removed." }
      : { removedFiles: keysToRemove.length };
  } catch {
    return { removedFiles: 0, error: "Browser storage could not be written." };
  }
}

export function clearBuiltInAgentWorkspaceForChat(chatId: string): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.removeItem(getBuiltInAgentWorkspaceKey(chatId));
    window.localStorage.removeItem(BUILT_IN_AGENT_WORKSPACE_KEY);
  } catch {
  }
}

export function clearBuiltInAgentWorkspace(): { removedAgentFiles: number; error?: string } {
  if (!isBrowser()) return { removedAgentFiles: 0, error: "Browser storage is unavailable." };
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key && (key === BUILT_IN_AGENT_WORKSPACE_KEY || key.startsWith(`${BUILT_IN_AGENT_WORKSPACE_KEY}_`))) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((key) => window.localStorage.removeItem(key));
    const remaining = keysToRemove.filter((key) => window.localStorage.getItem(key) !== null);
    return remaining.length > 0
      ? { removedAgentFiles: keysToRemove.length - remaining.length, error: "Some built-in agent workspaces could not be removed." }
      : { removedAgentFiles: keysToRemove.length };
  } catch {
    return { removedAgentFiles: 0, error: "The built-in agent workspace could not be removed." };
  }
}

export const PYTHON_PACKAGES_KEY = "nova_global_python_packages_v1";

export function loadInstalledPythonPackages(): string[] {
  if (!isBrowser()) return [];
  try {
    const raw = window.localStorage.getItem(PYTHON_PACKAGES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return Array.from(new Set(
      parsed
        .filter((entry): entry is string => typeof entry === "string")
        .map((entry) => entry.trim())
        .filter(Boolean)
        .map((entry) => entry.toLowerCase())
    ));
  } catch {
    return [];
  }
}

export function saveInstalledPythonPackages(packages: string[]) {
  if (!isBrowser()) return;
  try {
    const normalized = Array.from(new Set(
      (packages ?? [])
        .filter((entry): entry is string => typeof entry === "string")
        .map((entry) => entry.trim())
        .filter(Boolean)
        .map((entry) => entry.toLowerCase())
    ));
    window.localStorage.setItem(PYTHON_PACKAGES_KEY, JSON.stringify(normalized));
  } catch {
  }
}

export function clearInstalledPythonPackages(): number {
  if (!isBrowser()) return 0;
  try {
    const current = loadInstalledPythonPackages();
    window.localStorage.removeItem(PYTHON_PACKAGES_KEY);
    return current.length;
  } catch {
    return 0;
  }
}

export function clearClientCaches(): ClientCacheClearResult {
  const files = clearAllChatFiles();
  const agentFiles = clearBuiltInAgentWorkspace();
  const removedPythonPackages = clearInstalledPythonPackages();
  const removedStatusCache = clearStatusCache();
  const errors = [
    files.error,
    agentFiles.error,
    !removedStatusCache ? "The status cache could not be removed." : undefined,
  ].filter(Boolean);
  return {
    removedFiles: files.removedFiles,
    removedAgentFiles: agentFiles.removedAgentFiles,
    removedPythonPackages,
    removedStatusCache,
    ...(errors.length > 0 ? { error: errors.join(" ") } : {}),
  };
}


export function loadModelSettings(): ModelSettings {
  if (!isBrowser()) return DEFAULT_MODEL_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_MODEL_SETTINGS;
    const stored = JSON.parse(raw) as Partial<ModelSettings>;
    /*
     * The flag used to live at the top level of this blob; it is now per mode.
     * Carry a stored top-level value across to all three modes so a user who
     * already turned custom parameters off does not silently get them back on
     * after this change, then let a per-mode value win when one exists.
     */
    const legacyGlobalFlag = (stored as { customParamsEnabled?: boolean }).customParamsEnabled;
    const fallbackFlag = legacyGlobalFlag ?? true;
    const merged: ModelSettings = {
      instant: { ...DEFAULT_MODEL_SETTINGS.instant, customParamsEnabled: fallbackFlag, ...stored.instant },
      expert: { ...DEFAULT_MODEL_SETTINGS.expert, customParamsEnabled: fallbackFlag, ...stored.expert },
      coding: { ...DEFAULT_MODEL_SETTINGS.coding, customParamsEnabled: fallbackFlag, ...stored.coding },
    };
    
    
    if (!window.localStorage.getItem(SETTINGS_MIGRATION_KEY)) {
      merged.instant.maxTokens = DEFAULT_MODEL_SETTINGS.instant.maxTokens;
      merged.expert.maxTokens = DEFAULT_MODEL_SETTINGS.expert.maxTokens;
      merged.coding.maxTokens = DEFAULT_MODEL_SETTINGS.coding.maxTokens;
      window.localStorage.setItem(SETTINGS_MIGRATION_KEY, "1");
      saveModelSettings(merged);
    }
    return merged;
  } catch {
    return DEFAULT_MODEL_SETTINGS;
  }
}

export function saveModelSettings(settings: ModelSettings) {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    
  }
}


export async function syncThinkEffortsWithAdminDefaults(): Promise<void> {
  if (!isBrowser()) return;
  try {
    const res = await fetch("/api/think-efforts", { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as { thinkEffortDefaults?: Record<string, string> };
    const defaults = data.thinkEffortDefaults;
    if (!defaults || typeof defaults !== "object") return;

    const current = loadModelSettings();
    const next = { ...current };
    let changed = false;

    MODEL_KEYS.forEach((key) => {
      const adminDefault = defaults[key];
      if (!adminDefault || next[key].thinkEffort === adminDefault) return;
      
      
      if (next[key].thinkEffort === DEFAULT_MODEL_SETTINGS[key].thinkEffort) {
        next[key] = { ...next[key], thinkEffort: adminDefault as ModelParams["thinkEffort"] };
        changed = true;
}
    });

    if (changed) saveModelSettings(next);
  } catch {
    
  }
}

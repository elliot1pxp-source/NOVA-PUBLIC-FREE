"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Wrench, Clock } from "lucide-react";

// Path of the (obfuscated) admin page. Maintenance mode must NEVER block the
// admin page, otherwise there would be no way to turn it off.
const ADMIN_PATH = "/gihreheiedjvdkvhdkjpp1";

const DEFAULT_MAINTENANCE_MESSAGE = "Website under fixes. Will be back soon.";

// Same-origin broadcast so an admin toggle reaches already-open public tabs
// instantly (no waiting for the poll).
const MAINTENANCE_CHANNEL = "nova-maintenance";

// Browser-side mirror of the maintenance decision. This is what makes the
// banner PERSIST across page refreshes: on a hard reload there is no in-flight
// server confirmation yet, but the last-known ON state is read synchronously
// from localStorage so the banner shows immediately and never blanks out just
// because the fetch is slow or KV had a transient hiccup. It is only cleared
// once the server CONFIRMS maintenanceMode:false.
const LS_KEY = "nova_maintenance_v1";

type MaintenanceState = {
  mode: boolean;
  message: string;
};

function readLocal(): MaintenanceState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<MaintenanceState>;
    return {
      mode: Boolean(parsed.mode),
      message: typeof parsed.message === "string" ? parsed.message : "",
    };
  } catch {
    return null;
  }
}

function writeLocal(s: MaintenanceState) {
  if (typeof window === "undefined") return;
  try {
    if (s.mode) {
      window.localStorage.setItem(LS_KEY, JSON.stringify(s));
    } else {
      window.localStorage.removeItem(LS_KEY);
    }
  } catch {
    /* storage unavailable — ignore, server is source of truth */
  }
}

async function fetchMaintenanceState(skipCache = false): Promise<MaintenanceState> {
  const url = skipCache
    ? "/api/admin/global-settings/public-maintenance?bypass=1"
    : "/api/admin/global-settings/public-maintenance";
  const res = await fetch(url, {
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`maintenance status ${res.status}`);
  const data = await res.json();
  return {
    mode: Boolean(data.maintenanceMode),
    message: typeof data.maintenanceMessage === "string" ? data.maintenanceMessage : "",
  };
}

/**
 * Wraps the public app. When maintenance mode is active (and the current path
 * is not the admin page), renders a full-screen maintenance screen instead of
 * the app.
 *
 * PERMANENT-UNTIL-DEACTIVATED behavior:
 *  - The decision is mirrored in localStorage, so a page refresh shows the
 *    banner instantly and never disappears just because the server read is slow
 *    or KV blipped. It only clears once the server CONFIRMS mode=false.
 *  - STICKY on error: a failed fetch keeps the last known (mirrored) state.
 *  - INSTANT: an admin toggle broadcasts on MAINTENANCE_CHANNEL, triggering an
 *    immediate re-fetch instead of waiting for the poll.
 */
export default function MaintenanceGate({ children }: { children: ReactNode }) {
  // Initial state MUST be identical on server and client to avoid a hydration
  // mismatch (the previous version seeded from localStorage in useState, which
  // diverged from the server-rendered HTML). The localStorage mirror is applied
  // in the effect below, after mount.
  const [state, setState] = useState<MaintenanceState>({ mode: false, message: "" });
  const [checked, setChecked] = useState(false);
  const onAdminRef = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    onAdminRef.current = window.location.pathname.startsWith(ADMIN_PATH);
    if (onAdminRef.current) {
      // Admin is always exempt — never gate it.
      setChecked(true);
      return;
    }

    let active = true;

    const apply = (s: MaintenanceState) => {
      setState(s);
      setChecked(true);
      writeLocal(s);
    };

    // Reveal the mirrored ON state immediately on mount (before any network
    // round-trip) so a refresh shows the banner without it disappearing — even
    // if the server read is slow or KV blips. A transient fetch failure keeps
    // this mirrored state; only a confirmed mode=false clears it.
    const local = readLocal();
    if (local && local.mode) apply(local);

    const load = async (skipCache = false) => {
      try {
        const s = await fetchMaintenanceState(skipCache);
        if (!active) return;
        apply(s);
      } catch {
        if (!active) return;
        // Keep the mirrored state (don't blank the banner on a transient error).
        const local2 = readLocal();
        if (local2) apply(local2);
        else setChecked(true);
      }
    };

    // Fresh read on mount so a refresh shows the correct (non-stale) state and
    // keeps the localStorage mirror accurate.
    load(true);

    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel(MAINTENANCE_CHANNEL);
      channel.onmessage = (e) => {
        // Admin toggle: re-fetch fresh (bypass cache) so the banner flips
        // instantly and the mirror is never wrongly cleared by a stale value.
        if (e.data === "changed") load(true);
      };
    } catch {
      channel = null;
    }

    const interval = setInterval(() => load(false), 2000);
    const onVisible = () => {
      if (document.visibilityState === "visible") load(false);
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      active = false;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      channel?.close();
    };
  }, []);

  // Admin is exempt: always render the real content.
  if (onAdminRef.current) {
    return <>{children}</>;
  }

  // Before the first confirmed/mirrored read, show a blank screen (not the
  // app) so the real UI never flashes for a split second before maintenance
  // kicks in (or before we confirm it's off).
  if (!checked) {
    return <div className="fixed inset-0 bg-[#0d0d0d]" aria-hidden />;
  }

  if (!state.mode) {
    return <>{children}</>;
  }

  const message = state.message.trim().length > 0 ? state.message : DEFAULT_MAINTENANCE_MESSAGE;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#0d0d0d] px-6">
      <div className="flex max-w-md flex-col items-center text-center">
        <div className="mb-6 flex h-16 w-16 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04]">
          <Wrench className="h-8 w-8 text-[#8c8f9c]" />
        </div>
        <h1 className="text-2xl font-semibold text-white">Under Maintenance</h1>
        <div className="mt-3 flex items-center gap-2 text-sm text-[#8c8f9c]">
          <Clock className="h-4 w-4" />
          <span>{message}</span>
        </div>
        <p className="mt-8 text-xs text-[#5e616e]">Thank you for your patience.</p>
      </div>
    </div>
  );
}
import {
  getSupportedAttachmentMimeType,
  isImageMimeType,
  isTextMimeType,
  normalizeAttachmentForModel,
} from "@/lib/attachments";
import {
  createProviderClients,
  DEFAULT_THINKING_EFFORT,
  getFileAnalysisProviderPreference,
  getServerEnvValue,
  isPaidOnlyModel,
  MODELS,
  MODEL_MAX_RETRIES,
  runSubcallWithFallback,
  streamTextWithFallback,
  type ProviderClients,
} from "@/lib/llm-providers";
import { readData, STORAGE_KEYS } from "@/lib/server-storage";
import { getEffectiveSystemPrompt, getEffectiveInitialPrompt } from "@/lib/system-prompt";
import { hasRedeemedCode, isCodeExpired, PaidCode } from "@/lib/paid-codes";
import { enforceFreeTierLimit } from "@/lib/free-tier";


export const maxDuration = 300;
// Sub-calls (search query generation, file extraction) run
// before the main response stream and have no client-side watchdog once
// progress parts are sent, so bound their internal retries to avoid very long
// server hangs.
const SUBCALL_MAX_RETRIES = 3;
const APPLY_INITIAL_PROMPT_TO_EVERY_MESSAGE = true;
// The models on these endpoints reason BY DEFAULT even when no reasoning
// parameter is sent, so "none" must be sent explicitly to disable it. Used
// for web-search query generation, file analysis, and chat when Deep Think
// is off — none of them may ever carry hidden reasoning effort.
const NO_REASONING = "none" as const;

const FILTER_PHRASES = [
  "This response is AI-generated, for reference only.",
];

function filterResponseText(text: string): string {
  let filtered = text;
  for (const phrase of FILTER_PHRASES) {
    filtered = filtered.replaceAll(phrase, '');
  }
  return filtered;
}

function lastUserText(messages: UIMessage[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === "user") {
      return m.parts
        .filter((p): p is { type: "text"; text: string } => p.type === "text")
        .map((p) => p.text)
        .join(" ");
    }
  }
  return "";
}

function lastUserMessageId(messages: UIMessage[]): string | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === "user") return m.id;
  }
  return undefined;
}

function isChatStart(messages: UIMessage[]): boolean {
  const userCount = messages.filter((message) => message.role === "user").length;
  const assistantCount = messages.filter((message) => message.role === "assistant").length;
  return userCount === 1 && assistantCount === 0;
}








type GlobalSettings = {
  MAIN_BASED_URL_KEY?: string;
  FALLBACK_API_KEY?: string;
  SERPER_API_KEY?: string;
  MAIN_BASED_URL?: string;
  FALLBACK_BASED_URL?: string;
  useFallbackAsPrimary?: boolean;
  PRIMARY_MODELS?: Record<string, string>;
  FALLBACK_MODELS?: Record<string, string>;
  /** When true, chat history is converted to a single string and injected into the system prompt instead of being sent as a messages array. Useful for web-cookie models that don't support message arrays. */
  stringBasedChatHistory?: boolean;
  /** When true, automatically detect web-cookie models (containing "web" in model name) and apply string-based chat history. */
  autoDetectWebCookieModels?: boolean;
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
   * Admin-configured built-in defaults per model key — replaces
   * DEFAULT_THINKING_EFFORT for users who never customized their own setting.
   */
  thinkEffortDefaults?: Record<
    string,
    "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max"
  >;
};

async function readGlobalSettings(): Promise<GlobalSettings> {
  try {
    return await readData<GlobalSettings>(STORAGE_KEYS.GLOBAL_SETTINGS, {});
  } catch {
    return {};
  }
}

async function readPaidCodeByRedeemedCode(code: string, clientId: string): Promise<PaidCode | null> {
  try {
    const codes = await readData<PaidCode[]>(STORAGE_KEYS.PAID_CODES, []);
    // Must be both redeemed by THIS client AND not expired — an expired code
    // must not keep granting paid-only models or bypass free-tier limits.
    return (
      codes.find(
        (c) => c.code === code && hasRedeemedCode(c, clientId) && !isCodeExpired(c)
      ) || null
    );
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  try {
    const {
      messages,
      model: modelKey = "instant",
      deepThink = false,
      thinkEffort,
      webSearch = false,
      modelSettings,
      paidTierCode,
      paidTierClientId,
      clientId = "",
      chatId = "",
      browserDate,
      browserTime,
    }: {
      messages: UIMessage[];
      model?: string;
      deepThink?: boolean;
      thinkEffort?: string;
      webSearch?: boolean;
      modelSettings?: {
        temperature?: number;
        topK?: number;
        maxTokens?: number;
        thinkEffort?: string;
      };
      paidTierCode?: string;
      paidTierClientId?: string | null;
      clientId?: string;
      chatId?: string;
      browserDate?: string;
      browserTime?: string;
    } = await req.json();

    const normalizedClientId = clientId || paidTierClientId || "";
    const normalizedChatId = chatId || "default";

    // Read the redeemed paid code once and reuse it for both the access check
    // and the token resolution below.
    const paidCode =
      paidTierCode && paidTierClientId
        ? await readPaidCodeByRedeemedCode(paidTierCode, paidTierClientId)
        : null;

    const hasPaidAccess = Boolean(paidCode);

    // SERVER-SIDE paywall enforcement. The client UI hides paid-only models,
    // but that is NOT a security boundary — a free user can call this endpoint
    // directly (DevTools, curl) with model: "expert"/"coding" and get the paid
    // model. Enforce it here: deny paid-only models unless the redemption
    // record actually exists server-side (hasPaidAccess already verified that).
    if (!hasPaidAccess && isPaidOnlyModel(modelKey)) {
      return Response.json(
        { error: "This model requires an active Paid Tier code." },
        { status: 403 }
      );
    }

    // Reasoning is ONLY active when the user explicitly enables Deep Think
    // and picks a level. Deep Think off = explicit "none" (these endpoints
    // think by default otherwise). Deep Think on = the validated level.
    // High and xhigh are restricted to paid users only.
    const modelId = MODELS[modelKey] ?? MODELS.instant;
    // The browser supplies its local date and time, avoiding a server-timezone mismatch.
    const browserDateIsValid =
      typeof browserDate === "string" && /^\d{2}\/\d{2}\/\d{4}$/.test(browserDate);
    const browserTimeIsValid =
      typeof browserTime === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(browserTime);
    const browserDateTimeContext = browserDateIsValid
      ? browserTimeIsValid
        ? `Current date and time: ${browserDate} ${browserTime}`
        : `Current date: ${browserDate}`
      : "";
    const baseSystemPrompt = [browserDateTimeContext, await getEffectiveSystemPrompt()]
      .filter(Boolean)
      .join("\n\n");

    // Determine which API keys to use:
    // 1. Global settings (admin-controlled) are the runtime baseline for
    //    EVERYONE — endpoints, models, and keys.
    // 2. A redeemed paid tier code overrides API keys only (its dedicated
    //    tokens); it never replaces the endpoint/model configuration.
    // 3. Environment variables are the final fallback for anything unset.
    let apiKey = getServerEnvValue("MAIN_BASED_URL_KEY", "BLOCKRUN_TOKEN", "OPENAI_API_KEY");
    let fallbackApiKey = getServerEnvValue("FALLBACK_API_KEY");
    let serperApiKey = getServerEnvValue("SERPER_API_KEY");
    let primaryBaseURL = getServerEnvValue("MAIN_BASED_URL", "BASE_URL", "BLOCKRUN_BASE_URL", "OPENAI_BASE_URL");
    let fallbackBaseURL = getServerEnvValue("FALLBACK_BASED_URL");
    let useFallbackAsPrimary = false;
    let runtimePrimaryModels: Record<string, string> | undefined;
    let runtimeFallbackModels: Record<string, string> | undefined;

    const globalSettings = await readGlobalSettings();
    // Admin-configurable per-model thinking efforts (runtime overridable):
    // - thinkEffortDefaults: the "built-in default" for users who never chose
    //   their own level in settings.
    // - thinkEffort: a hard fallback applied when no client value exists at all.
    const globalThinkEffort = globalSettings.thinkEffort;
    const globalThinkEffortDefaults =
      globalSettings.thinkEffortDefaults ?? DEFAULT_THINKING_EFFORT;
    if (globalSettings.MAIN_BASED_URL_KEY) apiKey = globalSettings.MAIN_BASED_URL_KEY;
    if (globalSettings.FALLBACK_API_KEY) fallbackApiKey = globalSettings.FALLBACK_API_KEY;
    if (globalSettings.SERPER_API_KEY) serperApiKey = globalSettings.SERPER_API_KEY;
    if (globalSettings.MAIN_BASED_URL) primaryBaseURL = globalSettings.MAIN_BASED_URL;
    if (globalSettings.FALLBACK_BASED_URL) fallbackBaseURL = globalSettings.FALLBACK_BASED_URL;
    useFallbackAsPrimary = Boolean(globalSettings.useFallbackAsPrimary);
    runtimePrimaryModels = globalSettings.PRIMARY_MODELS;
    runtimeFallbackModels = globalSettings.FALLBACK_MODELS;
    const stringBasedChatHistory = Boolean(globalSettings.stringBasedChatHistory);
    const autoDetectWebCookieModels = Boolean(globalSettings.autoDetectWebCookieModels);
    const applyInitialPromptToEveryMessage = globalSettings.applyInitialPromptToEveryMessage ?? true;

    if (!hasPaidAccess) {
      await enforceFreeTierLimit(normalizedClientId, normalizedChatId, lastUserMessageId(messages));
    }

    const invalidAttachment = messages.some((message) =>
      message.parts.some((part) => {
        if (part.type !== "file") return false;

        const mimeType = getSupportedAttachmentMimeType({
          mimeType:
            (part as { mediaType?: string; mimeType?: string }).mediaType ??
            (part as { mediaType?: string; mimeType?: string }).mimeType,
          filename: (part as { filename?: string }).filename,
        });

        return !mimeType || isImageMimeType(mimeType);
      })
    );

    if (invalidAttachment) {
      return Response.json(
        { error: "Image uploads are not supported." },
        { status: 400 }
      );
    }

    // Resolve reasoning effort: if DeepThink is on, use the model's configured
    // thinkEffort. Precedence:
    //   client setting > admin override (thinkEffort) > admin default
    //   (thinkEffortDefaults, replaces the built-in DEFAULT_THINKING_EFFORT)
    // otherwise "none". High/xhigh/max are gated to paid users.
    const effortMap: Record<
      string,
      "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max"
    > = {
      none: "none",
      minimal: "minimal",
      low: "low",
      medium: "medium",
      high: "high",
      xhigh: "xhigh",
      max: "max",
    };
    const rawEffort = deepThink
      ? (modelSettings?.thinkEffort ??
        globalThinkEffort?.[modelKey] ??
        globalThinkEffortDefaults[modelKey] ??
        effortMap.low)
      : "none";
    const isRestrictedEffort =
      rawEffort === "high" || rawEffort === "xhigh" || rawEffort === "max";
    const resolvedReasoning = deepThink
      ? (isRestrictedEffort && !hasPaidAccess ? "medium" : rawEffort)
      : "none";
    console.info(`[chat] reasoning: ${resolvedReasoning}`);
    // INITIAL_CHAT_PROMPT: runtime-overridable preamble appended to every
    // system prompt. Resolved live from KV → initial_prompt.txt → default.
    const INITIAL_CHAT_PROMPT = await getEffectiveInitialPrompt();

    if (paidCode?.expiresAt && new Date(paidCode.expiresAt) > new Date()) {
      if (paidCode.tokens.MAIN_BASED_URL_KEY) apiKey = paidCode.tokens.MAIN_BASED_URL_KEY;
      if (paidCode.tokens.FALLBACK_API_KEY) fallbackApiKey = paidCode.tokens.FALLBACK_API_KEY;
      if (paidCode.tokens.SERPER_API_KEY) serperApiKey = paidCode.tokens.SERPER_API_KEY;
      if (paidCode.tokens.MAIN_BASED_URL) primaryBaseURL = paidCode.tokens.MAIN_BASED_URL;
      if (paidCode.tokens.FALLBACK_BASED_URL) fallbackBaseURL = paidCode.tokens.FALLBACK_BASED_URL;
    }

    if (useFallbackAsPrimary) {
      [primaryBaseURL, fallbackBaseURL] = [fallbackBaseURL, primaryBaseURL];
      [apiKey, fallbackApiKey] = [fallbackApiKey, apiKey];
      [runtimePrimaryModels, runtimeFallbackModels] = [runtimeFallbackModels, runtimePrimaryModels];
    }

    // Resolve the actual model ID that will be used and detect web-cookie models
    // (e.g. "ds-web/deepseek-v4-flash"). When autoDetect is on, a model whose id
    // contains "web" forces string-based chat history automatically.
    const resolvedModelId =
      (useFallbackAsPrimary ? runtimeFallbackModels : runtimePrimaryModels)?.[modelKey] ??
      runtimePrimaryModels?.[modelKey] ??
      modelId;
    const isWebCookieModel = /web/i.test(resolvedModelId);

    const effectiveStringBasedChatHistory =
      stringBasedChatHistory || (autoDetectWebCookieModels && isWebCookieModel);

    const providerClients = createProviderClients(apiKey, {
      primaryBaseURL,
      fallbackBaseURL,
      fallbackApiKey,
    });

    // Normalize any file attachment MIME types before sending them to the model provider so
    // browser-reported variants like text/x-go are converted to a supported type.
    function decodeDataUrlToText(dataUrl: string) {
      const match = dataUrl.match(/^data:[^;]+;base64,(.*)$/);
      if (!match) return dataUrl;
      return Buffer.from(match[1], "base64").toString("utf-8");
    }

    const normalizedMessages = messages.map((message) => ({
      ...message,
      parts: message.parts.flatMap((part) => {
        if (part.type !== "file") {
          // Drop UI-only progress parts (data-thought / data-search / data-file)
          // so a prior turn's reasoning / search / file-scan results are never
          // re-fed to the model as conversation history. Otherwise a model like
          // tencent/hy3 sees the earlier thinking and suppresses re-reasoning on
          // follow-up turns, making Deep Think only fire on the first message.
          if ((part.type as string).startsWith("data-")) return [];
          return [part];
        }

        const mimeType = getSupportedAttachmentMimeType({
          mimeType:
            (part as { mediaType?: string; mimeType?: string }).mediaType ??
            (part as { mediaType?: string; mimeType?: string }).mimeType,
          filename: (part as { filename?: string }).filename,
        });

        if (mimeType && isTextMimeType(mimeType)) {
          const textContent = decodeDataUrlToText((part as { url: string }).url);
          const filename = (part as { filename?: string }).filename || "attachment";
          return [
            {
              type: "text" as const,
              text: `File: ${filename}\nMime-Type: ${mimeType}\n\n${textContent}`,
            },
          ];
        }

        return [normalizeAttachmentForModel(part as any) as any];
      }),
    }));

    // Convert messages once so they can be reused for search query
    // generation, file analysis and the final response.
    let modelMessages = await convertToModelMessages(normalizedMessages);

    // Diagnostic: confirm the message roles being sent to the model.
    console.info(
      `[chat] history: ${modelMessages.length} message(s) -> ` +
        modelMessages.map((m) => m.role).join(", ")
    );

    const stream = createUIMessageStream({
      onError: (error) => {
        console.error("[chat] stream error", error);
        if (error instanceof Error) {
          return error.message;
        }
        return typeof error === "string" ? error : "An error occurred while processing your request.";
      },
      execute: async ({ writer }) => {
        // --- Per-file sequential scanning (runs FIRST) ---
        // Extract file attachments from the last user message and process each
        // file through a focused sub-agent call, one at a time. This avoids
        // sending all raw file content in one request (which causes "structurally
        // heavy" / long-context errors) and instead injects compact summaries.
        let fileContext = "";
        let responseModelMessages = modelMessages;

        const lastUserMsg = [...normalizedMessages]
          .reverse()
          .find((m) => m.role === "user");
        const fileTextParts =
          lastUserMsg?.parts.filter(
            (p): p is { type: "text"; text: string } =>
              p.type === "text" && p.text.startsWith("File: ")
          ) ?? [];
        const hasFiles = fileTextParts.length > 0;
        if (hasFiles) {
          const userQuestion = lastUserText(messages);
          const extractedContexts: string[] = [];
          const fileCount = fileTextParts.length;

          // When there is only ONE file, skip the per-file analysis sub-call
          // and keep the full file content directly in the message. Only
          // multiple files trigger the sequential extraction to avoid overly
          // heavy requests.
          if (fileCount === 1) {
            writer.write({
              type: "data-file",
              id: "file-scan-0",
              data: { status: "ready", total: 1 },
            });
            // Keep the full file content as-is; fileContext stays empty so the
            // raw "File: ..." text part is sent to the model directly.
          } else {
            // NOTE: data parts with the same type+id REPLACE each other in the
            // AI SDK stream, so every event gets a unique id and the client
            // aggregates the full state from the accumulated parts.
            let eventSeq = 0;
            const nextEventId = () => `file-scan-${eventSeq++}`;

            writer.write({
              type: "data-file",
              id: nextEventId(),
              data: { status: "Analyzing files: ", total: fileCount },
            });

            for (let i = 0; i < fileTextParts.length; i++) {
              const text = fileTextParts[i].text;
              const match = text.match(
                /^File: (.+?)\nMime-Type: (.+?)\n\n([\s\S]*)$/
              );
              if (!match) continue;
              const [, filename, mimeType, content] = match;

              const cappedContent =
                content.length > 80_000
                  ? content.slice(0, 80_000) +
                    "\n\n[...truncated – content exceeds 80 000 characters]"
                  : content;

              writer.write({
                type: "data-file",
                id: nextEventId(),
                data: {
                  status: "reading",
                  filename,
                  mimeType,
                  index: i,
                  total: fileCount,
                },
              });

              try {
                const extracted = await runSubcallWithFallback(providerClients, {
                  modelId: MODELS.fileAnalysis,
                  startProvider: getFileAnalysisProviderPreference(),
                  system:
                    "You are a file analysis tool. Read the following file and extract only the information that is relevant to the user's question. Be concise but thorough. If the file contains code, describe its structure, key functions, exports, and anything relevant to the question. Do not repeat the entire file — extract only what matters.",
                  messages: [
                    {
                      role: "user" as const,
                      content: `File: ${filename} (type: ${mimeType})\n\n${cappedContent}\n\n---\nUser's question: ${userQuestion}\n\nExtract the relevant information from this file.`,
                    },
                  ],
                  maxRetries: SUBCALL_MAX_RETRIES,
                  // File extraction is a utility sub-call — never reason.
                  reasoning: NO_REASONING,
                  // Hard deadline: a single slow/free provider call must not hang
                  // the entire chat response forever (it blocks the stream until
                  // the main model can begin). Abort after 45s and limit to 2
                  // endpoint attempts per file so a batch of N files can't stall
                  // indefinitely — the per-file error handler then skips the file
                  // gracefully and the main answer still streams.
                  abortSignal: AbortSignal.timeout(45_000),
                  maxAttempts: 2,
                  primaryModels: runtimePrimaryModels,
                  fallbackModels: runtimeFallbackModels,
                });
                const trimmed = filterResponseText(extracted).trim();
                if (trimmed) {
                  extractedContexts.push(`### ${filename}\n\n${trimmed}`);
                }
              } catch (error) {
                console.error(
                  `[chat] file extraction failed for ${filename}`,
                  error
                );
              }

              writer.write({
                type: "data-file",
                id: nextEventId(),
                data: {
                  status: "analyzed",
                  filename,
                  mimeType,
                  index: i,
                  total: fileCount,
                },
              });
            }

            writer.write({
              type: "data-file",
              id: nextEventId(),
              data: { status: "done", total: fileCount },
            });
          }

          if (extractedContexts.length > 0) {
            fileContext = extractedContexts.join("\n\n");
            // Replace the full file content in the last user message with a
            // compact reference so the final request is lightweight.
            const lastUserMsgIdx = normalizedMessages.indexOf(lastUserMsg!);
            const strippedParts = lastUserMsg!.parts.map((part) => {
              if (
                part.type === "text" &&
                (part as { text?: string }).text?.startsWith("File: ")
              ) {
                const nameMatch = (part as { text: string }).text.match(
                  /^File: (.+?)\n/
                );
                return {
                  type: "text" as const,
                  text: `[File: ${nameMatch?.[1] ?? "attachment"} — context extracted below]`,
                };
              }
              return part;
            });
            const strippedMessages = [...normalizedMessages];
            strippedMessages[lastUserMsgIdx] = {
              ...lastUserMsg!,
              parts: strippedParts,
            } as any;
            responseModelMessages =
              await convertToModelMessages(strippedMessages);
          }
        }

        // --- Web search (disabled when files are attached) ---
        // Web search runs as a NATIVE tool call: the model decides when to
        // invoke the tool and generates the query itself; the results come
        // back as a tool result. Progress is streamed through data-search
        // parts (kept for the typing-indicator logic), while the tool's own
        // part (tool-webSearch) drives the visible "searching" UI.
        // Per-turn memory that stops the model looping on web search: it
        // remembers every query it has already run and refuses to re-run an
        // identical one, returning the cached results instead. A hard cap on
        // the total number of searches per turn prevents runaway re-searching.
        const webSearchMemory: { queries: string[]; cache: Map<string, any[]>; count: number } = {
          queries: [],
          cache: new Map(),
          count: 0,
        };
        const MAX_WEB_SEARCHES_PER_TURN = 4;

        const webSearchTool =
          webSearch && !hasFiles
            ? {
                webSearch: tool({
                  description:
                    `${baseSystemPrompt} Search the live web for up-to-date, factual, or outside-knowledge information (current events, prices, stats, recent facts). Call this tool before answering whenever the user asks for information that may have changed or is not in your training data. Provide a concise, specific keyword query. Only search ONCE per distinct topic — do not repeat a search you have already performed this turn.`,
                  inputSchema: jsonSchema<{ query: string }>({
                    type: "object",
                    properties: {
                      query: {
                        type: "string",
                        description:
                          "The web search query. 5–10 keywords, not a full sentence. Must be a NEW topic you have not already searched this turn.",
                      },
                    },
                    required: ["query"],
                    additionalProperties: false,
                  }),
                  execute: async (input: { query: string }) => {
                    const query = input.query;
                    const normalized = query?.trim().toLowerCase() ?? "";

                    // Loop guard: identical or already-searched query → return
                    // the cached results and tell the model it already searched.
                    if (
                      normalized &&
                      (webSearchMemory.queries.includes(normalized) ||
                        webSearchMemory.cache.has(normalized))
                    ) {
                      writer.write({
                        type: "data-search",
                        id: "search",
                        data: {
                          status: "done",
                          query,
                          results: webSearchMemory.cache.get(normalized) ?? [],
                          cached: true,
                        },
                      });
                      return {
                        results: webSearchMemory.cache.get(normalized) ?? [],
                        note: "This query was already searched earlier in this conversation turn. Use the results already provided and do not search again.",
                      };
                    }

                    // Hard cap to break any remaining loop.
                    if (webSearchMemory.count >= MAX_WEB_SEARCHES_PER_TURN) {
                      writer.write({
                        type: "data-search",
                        id: "search",
                        data: { status: "done", query, results: [], capped: true },
                      });
                      return {
                        results: [],
                        note: `Search limit of ${MAX_WEB_SEARCHES_PER_TURN} reached for this turn. Answer using the results already gathered.`,
                      };
                    }

                    writer.write({
                      type: "data-search",
                      id: "search",
                      data: { status: "searching", query },
                    });
                    try {
                      const results = query
                        ? await searchWithPageContent(query, serperApiKey)
                        : [];
                      webSearchMemory.queries.push(normalized);
                      webSearchMemory.cache.set(normalized, results);
                      webSearchMemory.count += 1;
                      writer.write({
                        type: "data-search",
                        id: "search",
                        data: { status: "done", query, results },
                      });
                      return { results };
                    } catch (error) {
                      console.error("[chat] web search tool failed", error);
                      writer.write({
                        type: "data-search",
                        id: "search",
                        data: { status: "error", query },
                      });
                      return { results: [] };
                    }
                  },
                }),
              }
            : undefined;

        // --- Build final system prompt with structured sections ---
        let finalSystemPrompt = baseSystemPrompt;
        const shouldApplyInitialPrompt = applyInitialPromptToEveryMessage
          ? true
          : isChatStart(messages);

        if (shouldApplyInitialPrompt) {
          finalSystemPrompt += `\n\n${INITIAL_CHAT_PROMPT}`;
        }
        if (webSearchTool) {
          finalSystemPrompt +=
            `\n\nFor web search: \n\nWeb search is available via the webSearch tool. When you use it, synthesise the returned results into a direct answer and cite sources inline like [1]. Do not mention the tool call itself to the user.`;
        }
        if (fileContext) {
          finalSystemPrompt += `\n\n---FILE CONTEXT---\n\nBelow are focused summaries of the files the user attached. Each file was read and analysed individually to extract only the information relevant to the user's question:\n\n${fileContext}\n\n---END---`;
        }

        // --- Final streaming response (with silent provider fail-over) ---
        // DeepThink now uses the chat model's NATIVE reasoning instead of a
        // separate planner sub-call: we request a higher reasoning effort and
        // surface the model's own thinking text (reasoning_content SSE deltas)
        // through the "thought" progress block. The AI SDK's chat-completions
        // parser discards reasoning_content, so a dedicated client pair tees
        // the raw SSE stream for the final response only.
        const thought = { startedAt: 0, accumulated: "", lastWrite: 0, done: false };
        const responseClients = deepThink
          ? createProviderClients(apiKey, {
              // Must mirror the resolved endpoint/key configuration of
              // providerClients (including the useFallbackAsPrimary swap and
              // global-settings endpoints), or the final answer would hit the
              // raw env endpoints with swapped keys/models.
              primaryBaseURL,
              fallbackBaseURL,
              fallbackApiKey,
              onReasoningDelta: (delta) => {
                if (thought.done) return;
                thought.accumulated += delta;
                const now = Date.now();
                if (now - thought.lastWrite >= 150) {
                  thought.lastWrite = now;
                  writer.write({
                    type: "data-thought",
                    id: "thought",
                    data: { status: "thinking", text: filterResponseText(thought.accumulated) },
                  });
                }
              },
            })
          : providerClients;

        let stream;
        try {
          if (deepThink) {
            thought.startedAt = Date.now();
            writer.write({ type: "data-thought", id: "thought", data: { status: "thinking" } });
          }

          // String-based chat history: inject formatted history into system prompt
          // and only send the last user message. For web-cookie models that don't
          // support message arrays (e.g., ds-web/deepseek-v4-flash).
          if (effectiveStringBasedChatHistory && normalizedMessages.length > 1) {
            const lastUserMsg = [...normalizedMessages].reverse().find((m) => m.role === "user");
            const historyMessages = normalizedMessages.slice(0, -1);

            const historyString = historyMessages
              .map((msg) => {
                const role = msg.role === "user" ? "User" : msg.role === "assistant" ? "Assistant" : "System";
                const text = msg.parts
                  .filter((p: any) => p.type === "text")
                  .map((p: any) => p.text ?? "")
                  .join("\n");
                return `${role}: ${text}`;
              })
              .join("\n\n");

            finalSystemPrompt += `\n\n--- CHAT HISTORY ---\n${historyString}\n--- END CHAT HISTORY ---`;

            responseModelMessages = lastUserMsg
              ? await convertToModelMessages([lastUserMsg])
              : await convertToModelMessages([]);
          }

          const reasoningValue = resolvedReasoning as "none" | "minimal" | "low" | "medium" | "high" | "xhigh";

          stream = streamTextWithFallback(responseClients, {
            modelId,
            system: finalSystemPrompt,
            messages: responseModelMessages,
            modelSettings,
            // "none" when Deep Think is off (these endpoints think by default
            // otherwise), or the user-selected low/medium/high level.
            reasoning: reasoningValue,
            // Native tool calling: the model can invoke webSearch and gets the
            // results fed back to answer. stopWhen lets the SDK loop run the
            // tool result through before producing the final answer.
            tools: webSearchTool,
            stopWhen: webSearchTool
              ? [
                  ({ steps }: { steps: Array<{ toolCalls?: Array<{ toolName: string }> }> }) =>
                    (steps[steps.length - 1]?.toolCalls?.length ?? 0) === 0,
                  ({ steps }: { steps: Array<unknown> }) => steps.length >= 2,
                ]
              : undefined,
            maxRetries: MODEL_MAX_RETRIES,
            primaryModels: runtimePrimaryModels,
            fallbackModels: runtimeFallbackModels,
            onTextDelta: (text) => filterResponseText(text),
            onAttemptStart: () => {
              // A failed attempt is retried on the other endpoint — discard
              // any reasoning text it produced before the switchover.
              thought.accumulated = "";
              thought.lastWrite = 0;
            },
            onFirstText: () => {
              if (!deepThink || thought.done) return;
              thought.done = true;
              const seconds = Math.max(1, Math.round((Date.now() - thought.startedAt) / 1000));
              writer.write({
                type: "data-thought",
                id: "thought",
                data: {
                  status: "done",
                  text: filterResponseText(thought.accumulated),
                  seconds,
                },
              });
            },
            onProviderSwitch: (provider, attempt) => {
              console.warn(
                `[chat] switching to ${provider} endpoint after attempt ${attempt + 1}`
              );
            },
            onAttemptError: (error, attempt) => {
              console.error(
                `[chat] provider attempt ${attempt + 1} failed`,
                error
              );
            },
          });
        } catch (error) {
          console.error("[chat] streamText failed", error);
          const message = error instanceof Error ? error.message : "Unknown provider error";
          throw new Error(`AI request failed: ${message}`);
        }

        writer.merge(
          toUIMessageStream({
            stream,
            sendStart: false,
            sendFinish: false,
            onError: (error) => {
              console.error("[chat] ui stream error", error);
              // Don't leave the thought block stuck in "Thinking…" when the
              // whole response failed.
              if (deepThink && !thought.done) {
                thought.done = true;
                writer.write({
                  type: "data-thought",
                  id: "thought",
                  data: { status: "error" },
                });
              }
              if (error instanceof Error) {
                return error.message;
              }
              return typeof error === "string" ? error : "An error occurred while processing your request.";
            },
          })
        );
      },
    });

    try {
      return createUIMessageStreamResponse({ stream });
    } catch (error) {
      const message = error instanceof Error ? error.message : "An unexpected error occurred.";
      console.error("[chat] stream response failed", error);
      return Response.json({ error: message }, { status: 500 });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "An unexpected error occurred.";
    console.error("[chat] POST failed", error);
    return Response.json({ error: message }, { status: 500 });
  }
}

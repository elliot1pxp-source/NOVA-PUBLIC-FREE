import {
    scrapeSearchResults,
    searchWeb,
    type SearchResult,
} from "@/app/api/search/route";
import {
    getSupportedAttachmentMimeType,
    isImageMimeType,
    isTextMimeType,
    normalizeAttachmentForModel,
} from "@/lib/attachments";
import { isDeveloperMode } from "@/lib/developer-mode";
import { enforceFreeTierLimit, FreeTierLimitError, FreeTierStorageError, reconcileFreeTierUsage } from "@/lib/free-tier";
import { FreeTierIdentityError, getFreeTierIdentity, type FreeTierIdentity } from "@/lib/free-tier-identity";
import {
    createProviderClients,
    DEFAULT_THINKING_EFFORT,
    getFileAnalysisProviderPreference,
    getServerEnvValue,
    isPaidOnlyModel,
    MODEL_MAX_RETRIES,
    MODELS,
    runSubcallWithFallback,
    streamTextWithFallback
} from "@/lib/llm-providers";
import { hasRedeemedCodeForDevice, isCodeExpired, PaidCode } from "@/lib/paid-codes";
import { readData, STORAGE_KEYS } from "@/lib/server-storage";
import { getEffectiveInitialPrompt, getEffectiveSystemPrompt, getModePrompt } from "@/lib/system-prompt";
import {
    convertToModelMessages,
    createUIMessageStream,
    createUIMessageStreamResponse,
    jsonSchema,
    tool,
    toUIMessageStream,
    UIMessage,
} from "ai";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";

export const maxDuration = 300;

const AGENT_WORKSPACE_ROOT = path.resolve(process.cwd(), "agent-workspace");

const SUBCALL_MAX_RETRIES = 3;




const NO_REASONING = "none" as const;
const FILE_ANALYSIS_INPUT_LIMIT = 80_000;
const FILE_ANALYSIS_OUTPUT_LIMIT = 20_000;
const FILE_CONTEXT_LIMIT = 60_000;
const MAX_MODEL_INPUT_CHARS = 720_000;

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

function sanitizeAgentSystemInfo(value: unknown): string {
  if (!value || typeof value !== "object") {
    return "No local companion profile is available. Use POSIX-compatible commands in the configured Linux container and inspect with simple commands such as pwd, ls, uname, and command -v before assuming a tool exists.";
  }
  const profile = value as {
    host?: Record<string, unknown>;
    execution?: Record<string, unknown>;
  };
  const clean = (input: unknown, fallback = "unknown") =>
    typeof input === "string"
      ? input.replace(/[^\w .()+/:_-]/g, "").trim().slice(0, 120) || fallback
      : fallback;
  return JSON.stringify({
    host: {
      os: clean(profile.host?.os),
      platform: clean(profile.host?.platform),
      architecture: clean(profile.host?.architecture),
      defaultShell: clean(profile.host?.defaultShell),
    },
    execution: {
      kind: clean(profile.execution?.kind),
      image: clean(profile.execution?.image),
      shell: clean(profile.execution?.shell),
      workingDirectory: clean(profile.execution?.workingDirectory),
      architecture: clean(profile.execution?.architecture),
      node: clean(profile.execution?.node),
      python: clean(profile.execution?.python, "python3 + pip3"),
      dockerReady: profile.execution?.dockerReady === true,
      dockerError: clean(profile.execution?.dockerError, "none"),
    },
  }, null, 2);
}

function resolveWorkspacePath(rawPath: string): string {
  const root = AGENT_WORKSPACE_ROOT;
  if (!existsSync(root)) mkdirSync(root, { recursive: true });
  const resolved = path.isAbsolute(rawPath) ? rawPath : path.resolve(root, rawPath || ".");
  const relative = path.relative(root, resolved);
  if (relative === ".." || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Path escapes the agent workspace: ${rawPath}`);
  }
  return resolved;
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

function compactModelMessages<T>(messages: T[], maxChars: number): T[] {
  const compacted = [...messages];
  while (compacted.length > 1 && JSON.stringify(compacted).length > maxChars) {
    compacted.shift();
  }
  return compacted;
}

function isChatStart(messages: UIMessage[]): boolean {
  const userCount = messages.filter((message) => message.role === "user").length;
  const assistantCount = messages.filter((message) => message.role === "assistant").length;
  return userCount === 1 && assistantCount === 0;
}








type GlobalSettings = {
  MAIN_BASED_URL_KEY?: string;
  FALLBACK_API_KEY?: string;
  MAIN_BASED_URL?: string;
  FALLBACK_BASED_URL?: string;
  useFallbackAsPrimary?: boolean;
  PRIMARY_MODELS?: Record<string, string>;
  FALLBACK_MODELS?: Record<string, string>;
  
  stringBasedChatHistory?: boolean;
  
  autoDetectWebCookieModels?: boolean;
  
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
  
  requireThinkingExpert?: boolean;
  allowApiToSeeEarlierMessageReasoningContent?: boolean;
};

async function readGlobalSettings(): Promise<GlobalSettings> {
  try {
    return await readData<GlobalSettings>(STORAGE_KEYS.GLOBAL_SETTINGS, {});
  } catch {
    return {};
  }
}

async function readPaidCodeByRedeemedCode(
  code: string,
  identity: FreeTierIdentity,
  legacyClientId?: string
): Promise<PaidCode | null> {
  try {
    const codes = await readData<PaidCode[]>(STORAGE_KEYS.PAID_CODES, []);

    /*
     * Ownership is checked against the signed cookie subject, which is how
     * redemption is recorded. Matching only the browser-supplied `clientId`
     * made every redeemed code look unredeemed here, so paid users were told
     * they needed a code. The legacy id is still accepted so codes redeemed
     * before the identity change keep working.
     */
    return (
      codes.find(
        (c) => c.code === code && hasRedeemedCodeForDevice(c, identity.subject, legacyClientId) && !isCodeExpired(c)
      ) || null
    );
  } catch {
    return null;
  }
}



function assistantReasoningTextFromUIMessage(message: any): string {
  if (!message || message.role !== "assistant" || !Array.isArray(message.parts)) {
    return "";
  }

  const reasoningParts = message.parts
    .filter((part: any) => part?.type === "reasoning" && typeof part?.text === "string")
    .map((part: any) => part.text);
  if (reasoningParts.length > 0) {
    return reasoningParts.join("");
  }

  const thoughtParts = message.parts.filter((part: any) => part?.type === "data-thought");
  for (let i = thoughtParts.length - 1; i >= 0; i--) {
    const text = thoughtParts[i]?.data?.text;
    if (typeof text === "string" && text.trim().length > 0) {
      return text;
    }
  }

  if (typeof message.reasoning_content === "string") {
    return message.reasoning_content;
  }

  return "";
}

function assistantReasoningTextFromModelMessage(message: any): string {
  if (!message || message.role !== "assistant") {
    return "";
  }

  const content = Array.isArray(message.content) ? message.content : [];
  const reasoningParts = content
    .filter((part: any) => part?.type === "reasoning" && typeof part?.text === "string")
    .map((part: any) => part.text);
  if (reasoningParts.length > 0) {
    return reasoningParts.join("");
  }

  if (typeof message.reasoning_content === "string") {
    return message.reasoning_content;
  }

  return "";
}

export async function POST(req: Request) {
  let freeTierSetCookie: string | undefined;
  try {
    const {
      messages,
      model: modelKey = "instant",
      deepThink = false,
      thinkEffort,
      webSearch = false,
      agentMode = false,
      agentSystemInfo,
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
      agentMode?: boolean;
      agentSystemInfo?: {
        host?: {
          os?: string;
          platform?: string;
          architecture?: string;
          defaultShell?: string;
        };
        execution?: {
          kind?: string;
          image?: string;
          shell?: string;
          workingDirectory?: string;
          architecture?: string;
          node?: string;
          dockerReady?: boolean;
          dockerError?: string;
        };
      } | null;
      modelSettings?: {
        temperature?: number;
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

    const normalizedClientId = paidTierClientId || clientId || "";

    /*
     * Resolve the signed identity once and reuse it. Paid-code ownership and the
     * free-tier quota must agree, otherwise a redeemed code is rejected here
     * while the quota counts it under a different subject.
     *
     * Developer mode skips this entirely: there is no code to validate and no
     * quota to attribute, so the signed cookie would only add a
     * `FREE_TIER_SIGNING_SECRET` requirement to a deployment that has no
     * paywall to protect.
     */
    const identity = isDeveloperMode() ? null : getFreeTierIdentity(req);
    freeTierSetCookie = identity?.setCookie;

    const paidCode =
      identity && paidTierCode && paidTierClientId
        ? await readPaidCodeByRedeemedCode(paidTierCode, identity, normalizedClientId)
        : null;

    /* Developer mode is full access by definition: it owns the model gate, the
       quota, and the per-code credential override, all of which are paid-only
       concerns. */
    const hasPaidAccess = isDeveloperMode() || Boolean(paidCode);

    
    
    
    
    
    if (!hasPaidAccess && isPaidOnlyModel(modelKey)) {
      return Response.json(
        { error: "This model requires an active Paid Tier code." },
        { status: 403 }
      );
    }

    
    
    
    
    const modelId = MODELS[modelKey] ?? MODELS.instant;
    
    const browserDateIsValid =
      typeof browserDate === "string" && /^\d{2}\/\d{2}\/\d{4}$/.test(browserDate);
    const browserTimeIsValid =
      typeof browserTime === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(browserTime);
    const browserDateTimeContext = browserDateIsValid
      ? browserTimeIsValid
        ? `Current date and time: ${browserDate} ${browserTime}`
        : `Current date: ${browserDate}`
      : "";
    const baseSystemPrompt = [
      browserDateTimeContext,
      await getEffectiveSystemPrompt(),
    ]
      .filter(Boolean)
      .join("\n\n");

    const modePrompt = await getModePrompt(modelKey);
    const modeAwareSystemPrompt = modePrompt
      ? [baseSystemPrompt, modePrompt].join("\n\n")
      : baseSystemPrompt;

    
    
    
    
    
    
    let apiKey = getServerEnvValue("MAIN_BASED_URL_KEY");
    let fallbackApiKey = getServerEnvValue("FALLBACK_API_KEY");
    let primaryBaseURL = getServerEnvValue("MAIN_BASED_URL");
    let fallbackBaseURL = getServerEnvValue("FALLBACK_BASED_URL");
    let useFallbackAsPrimary = false;
    let runtimePrimaryModels: Record<string, string> | undefined;
    let runtimeFallbackModels: Record<string, string> | undefined;

    const globalSettings = await readGlobalSettings();
    
    
    
    
    const globalThinkEffort = globalSettings.thinkEffort;
    const globalThinkEffortDefaults =
      globalSettings.thinkEffortDefaults ?? DEFAULT_THINKING_EFFORT;
    if (globalSettings.MAIN_BASED_URL_KEY) apiKey = globalSettings.MAIN_BASED_URL_KEY;
    if (globalSettings.FALLBACK_API_KEY) fallbackApiKey = globalSettings.FALLBACK_API_KEY;
    if (globalSettings.MAIN_BASED_URL) primaryBaseURL = globalSettings.MAIN_BASED_URL;
    if (globalSettings.FALLBACK_BASED_URL) fallbackBaseURL = globalSettings.FALLBACK_BASED_URL;
    useFallbackAsPrimary = Boolean(globalSettings.useFallbackAsPrimary);
    runtimePrimaryModels = globalSettings.PRIMARY_MODELS;
    runtimeFallbackModels = globalSettings.FALLBACK_MODELS;
    const stringBasedChatHistory = Boolean(globalSettings.stringBasedChatHistory);
    const autoDetectWebCookieModels = Boolean(globalSettings.autoDetectWebCookieModels);
    const applyInitialPromptToEveryMessage = globalSettings.applyInitialPromptToEveryMessage ?? true;
    const requireThinkingExpert = globalSettings.requireThinkingExpert ?? true;
    const allowApiToSeeEarlierMessageReasoningContent = globalSettings.allowApiToSeeEarlierMessageReasoningContent ?? true;
    /*
     * Expert mode requires thinking unless the admin disables the
     * requirement. The client also locks the DeepThink toggle, but the
     * server enforces it so a modified client cannot silently turn
     * reasoning off while the requirement is on.
     */
    const effectiveDeepThink =
      deepThink || (modelKey === "expert" && requireThinkingExpert);

    if (!hasPaidAccess && identity) {
      if (typeof chatId !== "string" || chatId.length < 1 || chatId.length > 256) {
        throw new Error("A valid chat ID is required for free-tier usage tracking.");
      }
      await enforceFreeTierLimit(identity, identity.subject, chatId);
      /*
       * Reconcile against the user messages actually present in this request.
       * `enforceFreeTierLimit` above is the real gate and increments once per
       * accepted call; this raises the stored total only if it somehow lags the
       * number of messages the user has already sent, so the counter can never
       * read lower than reality. It is one-way - it never grants extra quota.
       */
      const sentUserMessages = messages.filter((message) => message.role === "user").length;
      if (sentUserMessages > 0) {
        await reconcileFreeTierUsage(identity, chatId, sentUserMessages);
      }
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
    const rawEffort = effectiveDeepThink
      ? (modelSettings?.thinkEffort ??
        globalThinkEffort?.[modelKey] ??
        globalThinkEffortDefaults[modelKey] ??
        effortMap.low)
      : "none";
    const isRestrictedEffort =
      rawEffort === "high" || rawEffort === "xhigh" || rawEffort === "max";
    const resolvedReasoning = effectiveDeepThink
      ? (isRestrictedEffort && !hasPaidAccess ? "medium" : rawEffort)
      : "none";
    console.info(`[chat] reasoning: ${resolvedReasoning}`);
    
    
    const INITIAL_CHAT_PROMPT = await getEffectiveInitialPrompt();

    if (paidCode?.expiresAt && new Date(paidCode.expiresAt) > new Date()) {
      if (paidCode.tokens.MAIN_BASED_URL_KEY) apiKey = paidCode.tokens.MAIN_BASED_URL_KEY;
      if (paidCode.tokens.FALLBACK_API_KEY) fallbackApiKey = paidCode.tokens.FALLBACK_API_KEY;
      if (paidCode.tokens.MAIN_BASED_URL) primaryBaseURL = paidCode.tokens.MAIN_BASED_URL;
      if (paidCode.tokens.FALLBACK_BASED_URL) fallbackBaseURL = paidCode.tokens.FALLBACK_BASED_URL;
    }

    if (useFallbackAsPrimary) {
      [primaryBaseURL, fallbackBaseURL] = [fallbackBaseURL, primaryBaseURL];
      [apiKey, fallbackApiKey] = [fallbackApiKey, apiKey];
      [runtimePrimaryModels, runtimeFallbackModels] = [runtimeFallbackModels, runtimePrimaryModels];
    }

    
    
    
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
      allowEarlierReasoningContent: allowApiToSeeEarlierMessageReasoningContent,
    });

    
    
    function decodeDataUrlToText(dataUrl: string) {
      const match = dataUrl.match(/^data:[^;]+;base64,(.*)$/);
      if (!match) return dataUrl;
      return Buffer.from(match[1], "base64").toString("utf-8");
    }

    async function extractTextFromDocument(dataUrl: string, mimeType: string): Promise<string> {
      try {
        const base64 = dataUrl.split(",")[1];
        if (!base64) return "";
        const buffer = Buffer.from(base64, "base64");

        if (mimeType === "application/pdf") {
          const { PDFParse } = await import("pdf-parse");
          
          
          
          
          
          
          
          
          
          
          
          
          try {
            const workerModule = await import(
              "pdfjs-dist/legacy/build/pdf.worker.mjs"
            );
            (globalThis as any).pdfjsWorker = workerModule;
          } catch {
            
            
            
          }
          const instance = new PDFParse({ data: buffer });
          const data = await instance.getText();
          return data.text || "";
        }

        if (
          mimeType ===
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        ) {
          const mammothModule = await import("mammoth");
          const mammoth = mammothModule.default || mammothModule;
          const result = await mammoth.extractRawText({ buffer });
          return result.value || "";
        }

        return "";
      } catch (error) {
        console.error(`[chat] text extraction failed for ${mimeType}:`, error);
        return "";
      }
    }

    const normalizedMessages = await Promise.all(
      messages.map(async (message) => ({
        ...message,
        parts: (await Promise.all(
          message.parts.map(async (part) => {
            if (part.type !== "file") {
              
              
              
              
              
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

            
            if (
              mimeType === "application/pdf" ||
              mimeType ===
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            ) {
              const filename = (part as { filename?: string }).filename || "attachment";
              try {
                const textContent = await extractTextFromDocument(
                  (part as { url: string }).url,
                  mimeType
                );
                if (textContent) {
                  return [
                    {
                      type: "text" as const,
                      text: `File: ${filename}\nMime-Type: ${mimeType}\n\n${textContent}`,
                    },
                  ];
                }
              } catch (error) {
                console.error(`[chat] text extraction failed for ${filename}:`, error);
              }
              
              
              
              return [
                {
                  type: "text" as const,
                  text: `File: ${filename}\nMime-Type: ${mimeType}\n\n[Unable to extract text from this file]`,
                },
              ];
            }

            return [normalizeAttachmentForModel(part as any) as any];
          })
        )).flat(),
      }))
    );

    
    
    let modelMessages = await convertToModelMessages(normalizedMessages);

    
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
        
        
        
        
        
        let fileContext = "";
        let responseModelMessages = modelMessages;
        /*
         * Extract reasoning content from the *original* UI messages, not the
         * model messages. The normalisation step (line ~598) strips every
         * `data-*` part — including `data-thought` — before
         * `convertToModelMessages` runs, so `assistantReasoningTextFromModelMessage`
         * would always find an empty string. The UI messages still carry the
         * `data-thought` parts (and `reasoning` parts when the SDK stores them),
         * so `assistantReasoningTextFromUIMessage` can recover the text.
         *
         * We align the array with modelMessages by mapping over messages (the
         * original UIMessage[]), which has the same count and ordering.
         */
        let messageReasoningContent = messages.map(assistantReasoningTextFromUIMessage);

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
              content.length > FILE_ANALYSIS_INPUT_LIMIT
                ? content.slice(0, FILE_ANALYSIS_INPUT_LIMIT) +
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
                
                reasoning: NO_REASONING,
                
                
                
                
                
                
                abortSignal: AbortSignal.timeout(45_000),
                maxAttempts: 2,
                primaryModels: runtimePrimaryModels,
                fallbackModels: runtimeFallbackModels,
              });
              const trimmed = filterResponseText(extracted)
                .trim()
                .slice(0, FILE_ANALYSIS_OUTPUT_LIMIT);
              if (trimmed) {
                extractedContexts.push(`### ${filename}\n\n${trimmed}`);
              } else if (cappedContent.trim()) {
                extractedContexts.push(
                  `### ${filename}\n\nThe file analyzer returned no summary. Use this file content directly:\n\n${cappedContent}`
                );
              }
            } catch (error) {
              console.error(
                `[chat] file extraction failed for ${filename}`,
                error
              );
              if (cappedContent.trim()) {
                extractedContexts.push(
                  `### ${filename}\n\nFile analysis failed. Use this file content directly:\n\n${cappedContent}`
                );
              }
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

          fileContext = extractedContexts
            .join("\n\n")
            .slice(0, FILE_CONTEXT_LIMIT);

          
          
          
          const strippedMessages = normalizedMessages.map((message) => ({
            ...message,
            parts: message.parts.map((part) => {
              if (
                part.type === "text" &&
                (part as { text?: string }).text?.startsWith("File: ")
              ) {
                const nameMatch = (part as { text: string }).text.match(
                  /^File: (.+?)\n/
                );
                const isCurrentFile = message === lastUserMsg;
                return {
                  type: "text" as const,
                  text: isCurrentFile
                    ? fileContext
                      ? `[File: ${nameMatch?.[1] ?? "attachment"} — context extracted below]`
                      : `[File: ${nameMatch?.[1] ?? "attachment"} — analysis unavailable]`
                    : `[File: ${nameMatch?.[1] ?? "attachment"} — previously analyzed]`,
                };
              }
              return part;
            }),
          }));
          responseModelMessages = await convertToModelMessages(strippedMessages);
          messageReasoningContent = responseModelMessages.map(assistantReasoningTextFromModelMessage);
        }

        
        
        
        
        
        
        
        
        
        
        const webSearchMemory: { queries: string[]; cache: Map<string, any[]>; count: number } = {
          queries: [],
          cache: new Map(),
          count: 0,
        };
        const MAX_WEB_SEARCHES_PER_TURN = 4;
        const MAX_WEB_TOOL_STEPS = 12;

        const webSearchTools =
          webSearch && !hasFiles
            ? {
                webSearch: tool({
                  description:
                    `${baseSystemPrompt} Search the live web for up-to-date, factual, or outside-knowledge information. This returns up to 20 search-result summaries numbered 1–20, without page text. After seeing them, call scrapeWeb with the query and only the result numbers needed to answer.`,
                  inputSchema: jsonSchema<{ query: string }>({
                    type: "object",
                    properties: {
                      query: {
                        type: "string",
                        description: "A specific 5–10 keyword web search query.",
                      },
                    },
                    required: ["query"],
                    additionalProperties: false,
                  }),
                  execute: async (input: { query: string }) => {
                    const query = input.query;
                    const normalized = query?.trim().toLowerCase() ?? "";

                    if (
                      normalized &&
                      (webSearchMemory.queries.includes(normalized) ||
                        webSearchMemory.cache.has(normalized))
                    ) {
                      return {
                        results: webSearchMemory.cache.get(normalized) ?? [],
                        note: "Use scrapeWeb with the 1-based result numbers you need.",
                      };
                    }

                    if (webSearchMemory.count >= MAX_WEB_SEARCHES_PER_TURN) {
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
                        ? (await searchWeb(query, 20)).map(
                            (result, index) => ({ ...result, searchIndex: index + 1 })
                          )
                        : [];
                      webSearchMemory.queries.push(normalized);
                      webSearchMemory.cache.set(normalized, results);
                      webSearchMemory.count += 1;
                      return { results };
                    } catch (error) {
                      console.error("[chat] web search tool failed", error);
                      const errorMessage =
                        error instanceof Error ? error.message : "Web search request failed";
                      writer.write({
                        type: "data-search",
                        id: "search",
                        data: { status: "error", query, error: errorMessage },
                      });
                      return { results: [], error: errorMessage };
                    }
                  },
                }),
                scrapeWeb: tool({
                  description:
                    "Scrape only the selected search-result pages. Call this after webSearch, using the same query and the 1-based result numbers that are relevant. Select as few as needed, up to 5.",
                  inputSchema: jsonSchema<{ query: string; resultIndexes: number[] }>({
                    type: "object",
                    properties: {
                      query: { type: "string", description: "The exact query used with webSearch." },
                      resultIndexes: {
                        type: "array",
                        minItems: 1,
                        maxItems: 5,
                        items: { type: "integer", minimum: 1, maximum: 20 },
                        description: "1-based result numbers to scrape, selecting only relevant sources.",
                      },
                    },
                    required: ["query", "resultIndexes"],
                    additionalProperties: false,
                  }),
                  execute: async (input: { query: string; resultIndexes: number[] }) => {
                    const normalized = input.query?.trim().toLowerCase() ?? "";
                    const discovered = webSearchMemory.cache.get(normalized) ?? [];
                    const indexes = [...new Set(input.resultIndexes ?? [])]
                      .filter((index) => Number.isInteger(index) && index >= 1 && index <= discovered.length)
                      .slice(0, 5);
                    const selected = indexes.map((index) => discovered[index - 1]).filter(Boolean) as SearchResult[];
                    writer.write({
                      type: "data-search",
                      id: "search",
                      data: { status: "scraping", query: input.query },
                    });
                    try {
                      const results = await scrapeSearchResults(selected);
                      const numberedResults = results.map((result, index) => ({
                        ...result,
                        searchIndex: indexes[index],
                      }));
                      writer.write({
                        type: "data-search",
                        id: "search",
                        data: {
                          status: "done",
                          query: input.query,
                          results: numberedResults,
                          scraped: true,
                        },
                      });
                      return { results: numberedResults };
                    } catch (error) {
                      console.error("[chat] selected web scraping failed", error);
                      writer.write({
                        type: "data-search",
                        id: "search",
                        data: {
                          status: "error",
                          query: input.query,
                          error: error instanceof Error ? error.message : "Web scraping failed",
                        },
                      });
                      return { results: [], error: "Web scraping failed" };
                    }
                  },
                }),
              }
            : undefined;

        const agentTools =
          agentMode
            ? {
                listWorkspace: tool({
                  description:
                    "List files and folders under a workspace path. Prefer this over shell directory commands. It returns a safe, structured tree of the workspace with relative paths and entry types so the model can navigate without guessing.",
                  inputSchema: jsonSchema<{ path?: string; recursive?: boolean; maxDepth?: number }>({
                    type: "object",
                    properties: {
                      path: {
                        type: "string",
                        description: "Optional relative path inside the workspace. Defaults to the workspace root.",
                      },
                      recursive: {
                        type: "boolean",
                        description: "Whether to list subdirectories recursively.",
                      },
                      maxDepth: {
                        type: "integer",
                        minimum: 1,
                        maximum: 6,
                        description: "Maximum directory depth when recursive is true.",
                      },
                    },
                    additionalProperties: false,
                  }),
                }),
                searchFiles: tool({
                  description:
                    "Search the connected workspace for file names or text content. Prefer this instead of raw shell grep: it returns focused matches with path and snippet context so the agent can narrow to the exact file before reading it.",
                  inputSchema: jsonSchema<{ query: string; path?: string; filePattern?: string; maxResults?: number }>({
                    type: "object",
                    properties: {
                      query: {
                        type: "string",
                        description: "The filename fragment or text to search for.",
                      },
                      path: {
                        type: "string",
                        description: "Optional relative path inside the workspace to search within. Defaults to the workspace root.",
                      },
                      filePattern: {
                        type: "string",
                        description: "Optional filename pattern such as '*.ts' or '*.md'.",
                      },
                      maxResults: {
                        type: "integer",
                        minimum: 1,
                        maximum: 200,
                        description: "Maximum number of matches to return.",
                      },
                    },
                    required: ["query"],
                    additionalProperties: false,
                  }),
                }),
                runCommand: tool({
                  description:
                    "Fallback workspace shell runner for a narrow operation that cannot be done with the structured workspace tools. In built-in browser mode, the supported subset includes ls/list, pwd, cat, grep, find, which, mkdir, touch, cp, mv/rename, rm, fetch, fetch-url, checkUrl, getUrlHeaders, getUrlStatus, getRedirectUrl, getPageTitle, getPageText, getPageHtml, getPageMetadata, extractLinks, extractImages, extractResources, fetchJson, fetchXml, getRobotsTxt, getSitemap, parseUrl, validateUrl, normalizeUrl, resolveUrl, buildUrl, encodeUrl, decodeUrl, parseQuery, getQueryParam, setQueryParam, removeQueryParam, stripTrackingParams, isSameOrigin, getDomain, joinUrl, append, prepend, insert, delete, remove, edit, replace, replace-line, and browser-run Python commands such as python script.py, python -c \"print('hello')\", python -m pip install requests, and pip install requests. Use which <file-name> like a shell which/locate: it searches every folder in the chat workspace and reports each matching file path (listWorkspace only lists one directory at a time). For external API calls, use the fetch syntax directly: `fetch --bypass --header \"Authorization: Bearer <token>\" https://example.com` or `fetch https://example.com/public.json` as needed. Prefer listWorkspace, searchFiles, and readFile before using this, and for file creation use a complete shell heredoc or Python command instead of a brittle JSON write tool. Keep the command small, scoped, and deterministic.",
                  inputSchema: jsonSchema<{ command: string; cwd?: string; timeoutMs?: number }>({
                    type: "object",
                    properties: {
                      command: {
                        type: "string",
                        description: "The shell command to execute in the workspace.",
                      },
                      cwd: {
                        type: "string",
                        description: "Optional relative path inside the agent's private workspace to run the command from.",
                      },
                      timeoutMs: {
                        type: "integer",
                        minimum: 1000,
                        maximum: 120000,
                        description: "Optional timeout in milliseconds. Default is 30000.",
                      },
                    },
                    required: ["command"],
                    additionalProperties: false,
                  }),
                }),
                readFile: tool({
                  description:
                    "Read a UTF-8 text file from the user's connected local workspace. Use a relative path. The result reports totalChars, lines, and truncated, so only call a file complete when truncated is false. To read more, call again with a higher offset. Call this whenever the user asks to see, show, open, or read a file's contents (for example \"show me the file\", \"give me the whole file\", \"print the file\") — the result renders as a file card the user can copy, so NEVER paste file contents into a fenced code block instead.",
                  inputSchema: jsonSchema<{ path: string; offset?: number; limit?: number }>({
                    type: "object",
                    properties: {
                      path: {
                        type: "string",
                        description: "Relative or absolute path inside the agent workspace.",
                      },
                      offset: { type: "integer", minimum: 0, description: "Optional line/character offset for large files." },
                      limit: { type: "integer", minimum: 1, maximum: 20000, description: "Optional maximum number of characters to return. Omit it for the default; to return a whole file use 20000 and note in your answer if more content remains." },
                    },
                    required: ["path"],
                    additionalProperties: false,
                  }),
                }),
                writeFile: tool({
                  description:
                    "Create or overwrite a file in the workspace with the given content. Use this for creating scripts, config files, or any text file. Preferred over python -c for multi-line code — write the code to a .py file, then run it with runCommand.",
                  inputSchema: jsonSchema<{ path: string; content: string }>({
                    type: "object",
                    properties: {
                      path: {
                        type: "string",
                        description: "Relative path inside the workspace for the file to create or overwrite.",
                      },
                      content: {
                        type: "string",
                        description: "The full text content to write to the file.",
                      },
                    },
                    required: ["path", "content"],
                    additionalProperties: false,
                  }),
                }),
                readFileRange: tool({
                  description: "Read a specific line range from a text file. Useful for large files; returns the selected text and line numbers.",
                  inputSchema: jsonSchema<{ path: string; startLine?: number; endLine?: number; count?: number }>({
                    type: "object",
                    properties: {
                      path: { type: "string" },
                      startLine: { type: "integer", minimum: 1 },
                      endLine: { type: "integer", minimum: 1 },
                      count: { type: "integer", minimum: 1, maximum: 500 },
                    },
                    required: ["path"],
                    additionalProperties: false,
                  }),
                }),
                getFileInfo: tool({
                  description: "Return file metadata, size, and line/word counts for a file in the workspace.",
                  inputSchema: jsonSchema<{ path: string }>({
                    type: "object",
                    properties: { path: { type: "string" } },
                    required: ["path"],
                    additionalProperties: false,
                  }),
                }),
                fileExists: tool({
                  description: "Check whether a path exists in the workspace.",
                  inputSchema: jsonSchema<{ path: string }>({
                    type: "object",
                    properties: { path: { type: "string" } },
                    required: ["path"],
                    additionalProperties: false,
                  }),
                }),
                getWorkspaceInfo: tool({
                  description: "Return workspace root information, counts, and supported capabilities.",
                  inputSchema: jsonSchema<{}>({
                    type: "object",
                    properties: {},
                    additionalProperties: false,
                  }),
                }),
                createDirectory: tool({
                  description: "Create a directory in the browser workspace.",
                  inputSchema: jsonSchema<{ path: string }>({
                    type: "object",
                    properties: { path: { type: "string" } },
                    required: ["path"],
                    additionalProperties: false,
                  }),
                }),
                summarizeDirectory: tool({
                  description: "Summarize the contents of a directory in the workspace.",
                  inputSchema: jsonSchema<{ path?: string }>({
                    type: "object",
                    properties: { path: { type: "string" } },
                    additionalProperties: false,
                  }),
                }),
                previewEdit: tool({
                  description: "Preview a proposed file edit before applying it.",
                  inputSchema: jsonSchema<{ path: string; before: string; after: string }>({
                    type: "object",
                    properties: { path: { type: "string" }, before: { type: "string" }, after: { type: "string" } },
                    required: ["path", "before", "after"],
                    additionalProperties: false,
                  }),
                }),
                applyPatch: tool({
                  description: "Apply a structured patch to one or more files in the workspace.",
                  inputSchema: jsonSchema<{ path: string; patch: string }>({
                    type: "object",
                    properties: { path: { type: "string" }, patch: { type: "string" } },
                    required: ["path", "patch"],
                    additionalProperties: false,
                  }),
                }),
                undo: tool({
                  description: "Reverse the last write or edit in the current workspace session.",
                  inputSchema: jsonSchema<{ path?: string }>({
                    type: "object",
                    properties: { path: { type: "string" } },
                    additionalProperties: false,
                  }),
                }),
                restoreFile: tool({
                  description: "Restore a file from its most recent backup or prior state.",
                  inputSchema: jsonSchema<{ path: string }>({
                    type: "object",
                    properties: { path: { type: "string" } },
                    required: ["path"],
                    additionalProperties: false,
                  }),
                }),
                createBackup: tool({
                  description: "Create a recoverable backup copy of a file in the workspace.",
                  inputSchema: jsonSchema<{ path: string }>({
                    type: "object",
                    properties: { path: { type: "string" } },
                    required: ["path"],
                    additionalProperties: false,
                  }),
                }),
                validateFile: tool({
                  description: "Validate a file for syntax or structural issues using lightweight checks.",
                  inputSchema: jsonSchema<{ path: string; kind?: string }>({
                    type: "object",
                    properties: { path: { type: "string" }, kind: { type: "string" } },
                    required: ["path"],
                    additionalProperties: false,
                  }),
                }),
                deleteToTrash: tool({
                  description: "Delete a file or directory by moving it to a recoverable trash area.",
                  inputSchema: jsonSchema<{ path: string }>({
                    type: "object",
                    properties: { path: { type: "string" } },
                    required: ["path"],
                    additionalProperties: false,
                  }),
                }),
                getFileHash: tool({
                  description: "Compute a checksum for a file to verify integrity or detect changes.",
                  inputSchema: jsonSchema<{ path: string }>({
                    type: "object",
                    properties: { path: { type: "string" } },
                    required: ["path"],
                    additionalProperties: false,
                  }),
                }),
                readJsonPath: tool({
                  description: "Read a value at a JSON path inside a JSON file.",
                  inputSchema: jsonSchema<{ path: string; jsonPath: string }>({
                    type: "object",
                    properties: { path: { type: "string" }, jsonPath: { type: "string" } },
                    required: ["path", "jsonPath"],
                    additionalProperties: false,
                  }),
                }),
                editJsonPath: tool({
                  description: "Edit a value at a specific JSON path inside a JSON file.",
                  inputSchema: jsonSchema<{ path: string; jsonPath: string; value: string }>({
                    type: "object",
                    properties: { path: { type: "string" }, jsonPath: { type: "string" }, value: { type: "string" } },
                    required: ["path", "jsonPath", "value"],
                    additionalProperties: false,
                  }),
                }),
                validateJson: tool({
                  description: "Validate whether a JSON file parses successfully and is structurally valid.",
                  inputSchema: jsonSchema<{ path: string }>({
                    type: "object",
                    properties: { path: { type: "string" } },
                    required: ["path"],
                    additionalProperties: false,
                  }),
                }),
                readCsv: tool({
                  description: "Read CSV data as rows and columns from a file.",
                  inputSchema: jsonSchema<{ path: string; delimiter?: string; limit?: number }>({
                    type: "object",
                    properties: { path: { type: "string" }, delimiter: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 500 } },
                    required: ["path"],
                    additionalProperties: false,
                  }),
                }),
                validateMarkdown: tool({
                  description: "Validate Markdown structure and links in a file.",
                  inputSchema: jsonSchema<{ path: string }>({
                    type: "object",
                    properties: { path: { type: "string" } },
                    required: ["path"],
                    additionalProperties: false,
                  }),
                }),
                findReferences: tool({
                  description: "Find references to a filename, symbol, or identifier across the workspace.",
                  inputSchema: jsonSchema<{ query: string; path?: string }>({
                    type: "object",
                    properties: { query: { type: "string" }, path: { type: "string" } },
                    required: ["query"],
                    additionalProperties: false,
                  }),
                }),
                gitStatus: tool({
                  description: "Show workspace git status information.",
                  inputSchema: jsonSchema<{}>({
                    type: "object",
                    properties: {},
                    additionalProperties: false,
                  }),
                }),
                gitDiff: tool({
                  description: "Display git diff information for the current workspace.",
                  inputSchema: jsonSchema<{}>({
                    type: "object",
                    properties: {},
                    additionalProperties: false,
                  }),
                }),
                gitLog: tool({
                  description: "Show recent git history for the workspace.",
                  inputSchema: jsonSchema<{}>({
                    type: "object",
                    properties: {},
                    additionalProperties: false,
                  }),
                }),
                gitShow: tool({
                  description: "Inspect a specific git commit or file revision.",
                  inputSchema: jsonSchema<{ target: string }>({
                    type: "object",
                    properties: { target: { type: "string" } },
                    required: ["target"],
                    additionalProperties: false,
                  }),
                }),
                gitBlame: tool({
                  description: "Show git blame information for a file or range.",
                  inputSchema: jsonSchema<{ path: string }>({
                    type: "object",
                    properties: { path: { type: "string" } },
                    required: ["path"],
                    additionalProperties: false,
                  }),
                }),
                runChecks: tool({
                  description: "Run the configured validation checks for the workspace or file.",
                  inputSchema: jsonSchema<{ path?: string; command?: string }>({
                    type: "object",
                    properties: { path: { type: "string" }, command: { type: "string" } },
                    additionalProperties: false,
                  }),
                }),
              }
            : undefined;

        const activeTools =
          webSearchTools || agentTools
            ? { ...(webSearchTools ?? {}), ...(agentTools ?? {}) }
            : undefined;

        let finalSystemPrompt = modeAwareSystemPrompt;
        const shouldApplyInitialPrompt = applyInitialPromptToEveryMessage
          ? true
          : isChatStart(messages);

        if (shouldApplyInitialPrompt) {
          finalSystemPrompt += `\n\n${INITIAL_CHAT_PROMPT}`;
        }
        if (webSearchTools) {
          finalSystemPrompt +=
            `\n\nFor web search: first call webSearch to get up to 20 numbered summaries. Then call scrapeWeb with only the relevant 1-based result numbers. Use only the scraped results in your answer and cite them inline like [1]. Do not mention the tools to the user.`;
        }
        if (agentTools) {
          const safeSystemInfo = sanitizeAgentSystemInfo(agentSystemInfo);
          finalSystemPrompt +=
            `\n\n\n\nNOVA Built-in Agent mode is only for files uploaded in the current chat. Uploaded files are stored in this chat's browser workspace under an uploads/ folder and can be accessed with listWorkspace, searchFiles, readFile, and runCommand. Do not talk about access to arbitrary files on the user's computer, host machine, or local filesystem unless the user explicitly uploads a file in this chat. Do not use other host-side commands in built-in mode, including bash, sh, node, npm, npx, curl, wget, docker, git, sed, awk, perl, chmod, chmod +x, or any other raw shell command. Python is allowed in the browser runtime for short scripts, package installs, and workspace scripts: write Python code in the workspace, run it with python script.py or python -c "...", and install packages with python -m pip install <package> or pip install <package>. Packages are shared across chats in the browser runtime. If a task requires something outside that list, use listWorkspace, searchFiles, readFile, and runCommand instead, or explain that the built-in agent cannot do that action.\n\nWhen you need to fetch external data, use the built-in fetch command directly in the same tool call. Public URLs use fetch https://...; authenticated or blocked endpoints use fetch --bypass --header \"Authorization: Bearer <token>\" https://... or another required header pair. Do not ask the user to type the command; emit the full command in the tool call itself.\n\nFile creation: use the writeFile tool with the file path and complete content — it is available and reliable. Do NOT use python -c "..." for multi-line code or any code containing quotes or f-strings, as it always causes SyntaxError. Always writeFile the code first, then run it with python script.py.

When the user asks to see, inspect, or work with an uploaded file, first listWorkspace or searchFiles to find it, then readFile it through the workspace tools instead of ignoring it or asking the user to re-upload it. If a file was not uploaded in this chat, say it is not in the current chat workspace instead of describing arbitrary local machine access.

When describing what the agent can access, refer to files and folders in the current chat workspace, not pasted text or earlier message content. Say "I can access the uploaded files and folders in this chat workspace" instead of talking about text snippets from previous messages.

Prefer file cards over code blocks whenever the output is a file snapshot, file content, or workspace file content. In built-in agent mode, file reads and file writes should render as file cards rather than fenced markdown/code blocks. Only use explicit code fences for actual code explanations, commands, or snippets that are not file contents.\n\nUse searchFiles before opening random files, and use listWorkspace to understand the directory structure before editing or creating files.\n\nNever repeat a tool call you have already made in this turn. If a command, file read, or file write has already returned a result, use that result instead of calling it again - re-running the same command only wastes turns and produces duplicate output. If you genuinely need a fresh result, say why before calling again.\n\nNever claim what is on disk unless a tool proved it. After a file creation command, only state the result after the command has completed successfully and, if needed, verify it with readFile. To actually show a file, call readFile and let the file card display it; do not retype the contents yourself. If you have not run a tool, say what you intend to do instead of asserting a result.\n\n---LOCAL SYSTEM PROFILE---\n${safeSystemInfo}\n---END LOCAL SYSTEM PROFILE---

If running in Docker/local Agent mode, Python 3 and pip are available inside the mounted workspace container. Use python3 for short scripts, python3 -m pip install ... for package installs, and keep the work inside the selected workspace folder.

PYTHON CODING RULES (built-in browser mode):
- NEVER use python -c "..." for any code longer than one line or any code containing quotes or f-strings. It always causes SyntaxError: unterminated string literal.
- For any multi-line script or code with strings: use writeFile to save the code as a .py file first, then run it with python script.py.
- If you get "SyntaxError: unterminated string literal", do NOT retry with python -c. Switch immediately to writeFile + python script.py.
- When writing Python f-strings: if the f-string uses double quotes f"...", use single quotes inside; if it uses single quotes f'...', use double quotes inside. Never mix the same quote type.
- writeFile IS available and works correctly — use it freely for any code file creation.`;
        }
        if (fileContext) {
          finalSystemPrompt += `\n\n---FILE CONTEXT---\n\nBelow are focused summaries of the files the user attached. Each file was read and analysed individually to extract only the information relevant to the user's question:\n\n${fileContext}\n\n---END---`;
        }

        
        function sanitizeStreamText(text: string) {
          let t = filterResponseText(text);
          try {
            if (finalSystemPrompt) t = t.replaceAll(finalSystemPrompt, "");
          } catch {}
          try {
            if (INITIAL_CHAT_PROMPT) t = t.replaceAll(INITIAL_CHAT_PROMPT, "");
          } catch {}
          return t;
        }

        
        
        
        
        
        
        
        const thought = { startedAt: 0, accumulated: "", lastWrite: 0, done: false };
        const responseClients = effectiveDeepThink
          ? createProviderClients(apiKey, {
              
              
              
              
              primaryBaseURL,
              fallbackBaseURL,
              fallbackApiKey,
              allowEarlierReasoningContent: allowApiToSeeEarlierMessageReasoningContent,
              onReasoningDelta: (delta) => {
                if (thought.done) return;
                thought.accumulated += delta;
                const now = Date.now();
                if (now - thought.lastWrite >= 150) {
                  thought.lastWrite = now;
                  writer.write({
                    type: "data-thought",
                    id: "thought",
                    data: { status: "thinking", text: sanitizeStreamText(thought.accumulated) },
                  });
                }
              },
            })
          : providerClients;

        let stream;
        try {
          if (effectiveDeepThink) {
            thought.startedAt = Date.now();
            writer.write({ type: "data-thought", id: "thought", data: { status: "thinking" } });
          }

          
          
          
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
            messageReasoningContent = responseModelMessages.map(() => "");
          }

          const originalModelMessageCount = responseModelMessages.length;
          const compactedMessages = [...responseModelMessages];
          const compactedReasoning = [...messageReasoningContent];
          while (compactedMessages.length > 1 && JSON.stringify(compactedMessages).length > MAX_MODEL_INPUT_CHARS) {
            compactedMessages.shift();
            compactedReasoning.shift();
          }
          responseModelMessages = compactedMessages;
          messageReasoningContent = compactedReasoning;
          if (responseModelMessages.length !== originalModelMessageCount) {
            console.warn(
              `[chat] compacted model history from ${originalModelMessageCount} to ${responseModelMessages.length} messages to stay within context budget`
            );
          }

          const reasoningValue = resolvedReasoning as "none" | "minimal" | "low" | "medium" | "high" | "xhigh";

          responseClients.reasoningState.messageReasoningContent = messageReasoningContent;

          stream = streamTextWithFallback(responseClients, {
            modelId,
            system: finalSystemPrompt,
            messages: responseModelMessages,
            modelSettings,
            
            
            reasoning: reasoningValue,
            
            
            
            tools: activeTools,
            stopWhen: activeTools
              ? [
                  ({ steps }: { steps: Array<{ toolCalls?: Array<{ toolName: string }> }> }) =>
                    (steps[steps.length - 1]?.toolCalls?.length ?? 0) === 0,
                  ({ steps }: { steps: Array<unknown> }) => steps.length >= MAX_WEB_TOOL_STEPS,
                ]
              : undefined,
            maxRetries: MODEL_MAX_RETRIES,
            primaryModels: runtimePrimaryModels,
            fallbackModels: runtimeFallbackModels,
            onTextDelta: (text) => sanitizeStreamText(text),
            onAttemptStart: () => {
              // Reset thought state for each provider attempt so DeepThink
              // works correctly after a provider switch/retry.
              thought.accumulated = "";
              thought.lastWrite = 0;
              thought.done = false;
              thought.startedAt = Date.now();
            },
            onFirstText: () => {
              if (!effectiveDeepThink || thought.done) return;
              thought.done = true;
              const seconds = Math.max(1, Math.round((Date.now() - thought.startedAt) / 1000));
              writer.write({
                type: "data-thought",
                id: "thought",
                data: {
                  status: "done",
                  text: sanitizeStreamText(thought.accumulated),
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
              
              
              if (effectiveDeepThink && !thought.done) {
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
      const response = createUIMessageStreamResponse({ stream });
      if (freeTierSetCookie) response.headers.append("Set-Cookie", freeTierSetCookie);
      return response;
    } catch (error) {
      const message = error instanceof Error ? error.message : "An unexpected error occurred.";
      console.error("[chat] stream response failed", error);
      return Response.json({ error: message }, { status: 500 });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "An unexpected error occurred.";
    console.error("[chat] POST failed", error);
    const status = error instanceof FreeTierLimitError
      ? 429
      : error instanceof FreeTierStorageError || error instanceof FreeTierIdentityError
        ? 503
        : 500;
    const response = Response.json({ error: message }, { status });
    if (freeTierSetCookie) response.headers.append("Set-Cookie", freeTierSetCookie);
    return response;
  }
}

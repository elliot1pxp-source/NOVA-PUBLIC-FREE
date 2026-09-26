import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  jsonSchema,
  tool,
  toUIMessageStream,
  UIMessage,
} from "ai";
import {
  scrapeSearchResults,
  searchSearXNG,
  type SearchResult,
} from "@/app/api/search/route";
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
import { getEffectiveSystemPrompt, getEffectiveInitialPrompt, getModePrompt } from "@/lib/system-prompt";
import { hasRedeemedCode, isCodeExpired, PaidCode } from "@/lib/paid-codes";
import { enforceFreeTierLimit, FreeTierLimitError, FreeTierStorageError } from "@/lib/free-tier";
import { getFreeTierIdentity, FreeTierIdentityError } from "@/lib/free-tier-identity";

export const maxDuration = 300;




const SUBCALL_MAX_RETRIES = 3;
const APPLY_INITIAL_PROMPT_TO_EVERY_MESSAGE = false;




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
  SEARXNG_URL?: string;
  SEARXNG_FALLBACK_URLS?: string;
  SEARXNG_API_KEY?: string;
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
  let freeTierSetCookie: string | undefined;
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

    const normalizedClientId = paidTierClientId || clientId || "";

    
    
    const paidCode =
      paidTierCode && paidTierClientId
        ? await readPaidCodeByRedeemedCode(paidTierCode, paidTierClientId)
        : null;

    const hasPaidAccess = Boolean(paidCode);

    
    
    
    
    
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
    let searxngUrl = getServerEnvValue("SEARXNG_URL");
    let searxngFallbackUrls = getServerEnvValue("SEARXNG_FALLBACK_URLS");
    let searxngApiKey = getServerEnvValue("SEARXNG_API_KEY");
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
    if (globalSettings.SEARXNG_URL) searxngUrl = globalSettings.SEARXNG_URL;
    if (globalSettings.SEARXNG_FALLBACK_URLS) searxngFallbackUrls = globalSettings.SEARXNG_FALLBACK_URLS;
    if (globalSettings.SEARXNG_API_KEY) searxngApiKey = globalSettings.SEARXNG_API_KEY;
    if (globalSettings.MAIN_BASED_URL) primaryBaseURL = globalSettings.MAIN_BASED_URL;
    if (globalSettings.FALLBACK_BASED_URL) fallbackBaseURL = globalSettings.FALLBACK_BASED_URL;
    useFallbackAsPrimary = Boolean(globalSettings.useFallbackAsPrimary);
    runtimePrimaryModels = globalSettings.PRIMARY_MODELS;
    runtimeFallbackModels = globalSettings.FALLBACK_MODELS;
    const stringBasedChatHistory = Boolean(globalSettings.stringBasedChatHistory);
    const autoDetectWebCookieModels = Boolean(globalSettings.autoDetectWebCookieModels);
    const applyInitialPromptToEveryMessage = globalSettings.applyInitialPromptToEveryMessage ?? true;

    if (!hasPaidAccess) {
      const identity = getFreeTierIdentity(req);
      freeTierSetCookie = identity.setCookie;
      if (typeof chatId !== "string" || chatId.length < 1 || chatId.length > 256) {
        throw new Error("A valid chat ID is required for free-tier usage tracking.");
      }
      await enforceFreeTierLimit(identity, identity.subject);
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
                        ? (await searchSearXNG(query, searxngUrl, searxngApiKey, 20, searxngFallbackUrls)).map(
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
        const responseClients = deepThink
          ? createProviderClients(apiKey, {
              
              
              
              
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
                    data: { status: "thinking", text: sanitizeStreamText(thought.accumulated) },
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

          const originalModelMessageCount = responseModelMessages.length;
          responseModelMessages = compactModelMessages(
            responseModelMessages,
            MAX_MODEL_INPUT_CHARS,
          );
          if (responseModelMessages.length !== originalModelMessageCount) {
            console.warn(
              `[chat] compacted model history from ${originalModelMessageCount} to ${responseModelMessages.length} messages to stay within context budget`
            );
          }

          const reasoningValue = resolvedReasoning as "none" | "minimal" | "low" | "medium" | "high" | "xhigh";

          stream = streamTextWithFallback(responseClients, {
            modelId,
            system: finalSystemPrompt,
            messages: responseModelMessages,
            modelSettings,
            
            
            reasoning: reasoningValue,
            
            
            
            tools: webSearchTools,
            stopWhen: webSearchTools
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


import { createOpenAI } from "@ai-sdk/openai";
import {
    streamText,
    type TextStreamPart,
    type ToolSet,
} from "ai";
import { isDeveloperMode } from "./developer-mode";





export const PRIMARY_MODELS: Record<string, string> = {
  instant: "inclusionai/ling-3.0-flash-sante:free",
  expert: "dots-studio/dots-3-note-preview:free",
  websearch: "inclusionai/ling-3.0-flash-sante:free",
  fileAnalysis: "dots-studio/dots-3-note-preview:free",
  coding: "dots-studio/dots-3-note-preview:free",
  // codingAgent: tool-capable model used when coding mode is combined with agent
  // tools (runCommand). dots-3-note-preview does not support function calling and
  // returns 404 when tool schemas are attached, so we fall back to the same
  // tool-capable model that instant and websearch use.
  codingAgent: "inclusionai/ling-3.0-flash-sante:free",
};

export const FALLBACK_MODELS: Record<string, string> = {
  instant: "nvidia/nemotron-3-super-120b-a12b:free",
  expert: "nvidia/nemotron-3-ultra-550b-a55b:free",
  websearch: "nvidia/nemotron-3-super-120b-a12b:free",
  fileAnalysis: "nvidia/nemotron-3-super-120b-a12b:free",
  coding: "nvidia/nemotron-3-super-120b-a12b:free",
  codingAgent: "nvidia/nemotron-3-super-120b-a12b:free",
};



export const MODELS: Record<string, string> = {
  instant: "instant",
  expert: "expert",
  coding: "coding",
  codingAgent: "codingAgent",
  websearch: "websearch",
  
  
  fileAnalysis: "fileAnalysis",
};




export type ThinkingEffort = "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
export const DEFAULT_THINKING_EFFORT: Record<string, ThinkingEffort> = {
  instant: "low",
  expert: "high",
  websearch: "low",
  fileAnalysis: "low",
  coding: "medium",
  codingAgent: "low",
};


export const PAID_ONLY_MODELS: ReadonlyArray<string> = ["expert", "coding"];

/*
 * The model gate. Every 403 for a paid-only model resolves through here, on the
 * server and on the client (this module is imported by both), so developer mode
 * only has to be answered once. Returning `false` unlocks Expert and Coding
 * without touching either call site's control flow.
 */
export function isPaidOnlyModel(model: string): boolean {
  if (isDeveloperMode()) return false;
  return PAID_ONLY_MODELS.includes(model);
}




export type ProviderPreference = "primary" | "fallback";

export function getFileAnalysisProviderPreference(): ProviderPreference {
  const raw = getServerEnvValue("FILE_ANALYSIS_PROVIDER")?.toLowerCase();
  return raw === "fallback" ? "fallback" : "primary";
}



export const MAX_FALLBACK_ATTEMPTS = 5;

export const RETRY_DELAY_MS = 5_000;

export const MODEL_MAX_RETRIES = 3;

export type RetryAttempt = {
  provider: "primary" | "fallback";
  modelId: string;
};

export function getRetryPlan(options: {
  modelId: string;
  hasFallback?: boolean;
  primaryModels?: Record<string, string>;
  fallbackModels?: Record<string, string>;
  startProvider?: ProviderPreference;
}): RetryAttempt[] {
  const primaryModelMap = options.primaryModels ?? PRIMARY_MODELS;
  const fallbackModelMap = options.fallbackModels ?? FALLBACK_MODELS;
  const hasFallback = options.hasFallback ?? true;
  const currentProvider = hasFallback && options.startProvider === "fallback" ? "fallback" : "primary";
  const alternateProvider = currentProvider === "primary" ? "fallback" : "primary";

  const toModelId = (modelMap: Record<string, string>) => modelMap[options.modelId] ?? modelMap.instant;
  const plan: RetryAttempt[] = [
    { provider: currentProvider, modelId: toModelId(primaryModelMap) },
    { provider: currentProvider, modelId: toModelId(primaryModelMap) },
    { provider: currentProvider, modelId: toModelId(fallbackModelMap) },
  ];

  if (hasFallback) {
    plan.push({ provider: alternateProvider, modelId: toModelId(primaryModelMap) });
    plan.push({ provider: alternateProvider, modelId: toModelId(fallbackModelMap) });
  }

  return plan;
}

function waitBeforeRetry(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
}

export function getServerEnvValue(...names: string[]): string | undefined {
  for (const name of names) {
    const value = process.env[name];
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed) return trimmed;
    }
  }
  return undefined;
}

function parseAuthHeaderTemplate(
  template: string,
  apiKey?: string
): Record<string, string> | undefined {
  const headerValue = apiKey
    ? template.replace(/\{API_KEY\}/gi, apiKey).trim()
    : template.trim();
  const separatorIndex = headerValue.indexOf(":");
  if (separatorIndex < 0) return undefined;

  const name = headerValue.slice(0, separatorIndex).trim();
  const value = headerValue.slice(separatorIndex + 1).trim();
  if (!name || !value) return undefined;

  return { [name]: value };
}


function teeSseEvents(
  response: Response,
  onReasoningDelta: (text: string) => void
): Response {
  return stripFileAnnotations(
    response,
    (parsed) => {
      
      
      const delta = parsed?.choices?.[0]?.delta;
      const reasoningText = delta?.reasoning_content ?? delta?.reasoning;
      if (typeof reasoningText === "string" && reasoningText.length > 0) {
        onReasoningDelta(reasoningText);
      }
    }
  );
}


function stripFileAnnotations(
  response: Response,
  onDelta?: (parsed: any) => void
): Response {
  if (!response.body) return response;

  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  
  let buffer = "";

  const transformLine = (line: string): string => {
    
    if (!line.startsWith("data:")) return line;

    const prefix = "data:";
    const rest = line.slice(prefix.length);
    const trimmed = rest.startsWith(" ") ? rest.slice(1) : rest;
    if (!trimmed || trimmed === "[DONE]") return line;

    try {
      const parsed = JSON.parse(trimmed);
      if (onDelta) onDelta(parsed);

      
      if (
        parsed &&
        typeof parsed === "object" &&
        Array.isArray(parsed.choices)
      ) {
        for (const choice of parsed.choices) {
          if (choice && typeof choice === "object" && choice.delta) {
            if (Array.isArray(choice.delta.annotations)) {
              choice.delta.annotations = choice.delta.annotations.filter(
                (ann: any) => ann?.type === "url_citation"
              );
              if (choice.delta.annotations.length === 0) {
                choice.delta.annotations = undefined;
              }
            }
          }
        }
      }

      const reserialized = JSON.stringify(parsed);
      return reserialized === trimmed
        ? line
        : `data: ${reserialized}`;
    } catch {
      
      return line;
    }
  };

  const transformer = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      buffer += decoder.decode(chunk, { stream: true });
      let newlineIdx: number;
      while ((newlineIdx = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newlineIdx);
        buffer = buffer.slice(newlineIdx + 1);
        if (line.length > 0) {
          controller.enqueue(encoder.encode(transformLine(line) + "\n"));
        } else {
          
          controller.enqueue(encoder.encode("\n"));
        }
      }
    },
    flush(controller) {
      if (buffer.length > 0) {
        if (!buffer.endsWith("\n")) {
          controller.enqueue(encoder.encode(transformLine(buffer) + "\n"));
        } else {
          
          controller.enqueue(
            encoder.encode(transformLine(buffer.slice(0, -1)) + "\n")
          );
        }
      }
    },
  });

  return new Response(response.body.pipeThrough(transformer), {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}





type ReasoningState = {
  level?: string | undefined;
  delta?: ((text: string) => void) | undefined;
  allowEarlierReasoningContent?: boolean | undefined;
  messageReasoningContent?: string[] | undefined;
};

function createCustomFetch(
  customHeaders: Record<string, string>,
  reasoningState?: ReasoningState
) {
  return async (input: string | Request | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const headers = new Headers(request.headers);

    headers.delete("authorization");
    for (const [key, value] of Object.entries(customHeaders)) {
      headers.set(key, value);
    }

    const requestInit: NodeFetchRequestInit = {
      ...init,
      headers,
      body: request.body,
      method: request.method,
      signal: request.signal,
      
      
      duplex: "half",
    };

    const response = await fetch(request.url, requestInit as RequestInit);
    if (!reasoningState?.delta) return response;
    return teeSseEvents(response, reasoningState.delta);
  };
}

function isOpenRouterCompatibleBaseURL(baseURL: string): boolean {
  const u = baseURL.toLowerCase();
  return u.includes("openrouter.ai") || u.includes("kilo.ai");
}

function normalizeEffort(level: string): "low" | "medium" | "high" | null {
  switch (level) {
    case "low":
      return "low";
    case "medium":
      return "medium";
    case "high":
    case "xhigh":
    case "max":
      
      return "high";
    default:
      return null;
  }
}

export function normalizeKiloReasoningInRequest<T extends Record<string, unknown>>(
  body: T,
  options?: { allowEarlierReasoningContent?: boolean; messageReasoningContent?: string[] }
): T {
  const allowEarlierReasoningContent = options?.allowEarlierReasoningContent ?? true;
  const sidecar = options?.messageReasoningContent;
  const messages = Array.isArray((body as any)?.messages) ? (body as any).messages : null;
  if (!messages) return body;

  let messageIndex = 0;
  for (const message of messages) {
    const currentIndex = messageIndex++;
    if (!message || typeof message !== "object") continue;

    if (message.role !== "assistant") continue;

    const content = Array.isArray(message.content) ? message.content : [];
    const reasoningText = content
      .filter((part: any): part is { text: string } => !!part && typeof part === "object" && part.type === "reasoning" && typeof part.text === "string")
      .map((part: any) => part.text)
      .join("");

    const sidecarReasoning =
      Array.isArray(sidecar) && typeof sidecar[currentIndex] === "string"
        ? sidecar[currentIndex]
        : "";

    if (!allowEarlierReasoningContent) {
      if (typeof message.reasoning_content !== "undefined") delete message.reasoning_content;
      if (Array.isArray(message.content)) {
        message.content = message.content.filter((part: any) => !(part && typeof part === "object" && part.type === "reasoning"));
      }
      continue;
    }

    if (typeof message.reasoning_content !== "string") {
      message.reasoning_content = reasoningText || sidecarReasoning || ".";
    } else if (message.reasoning_content.length === 0 && (reasoningText.length > 0 || sidecarReasoning.length > 0)) {
      message.reasoning_content = reasoningText || sidecarReasoning;
    }

    if (typeof message.reasoning_content === "undefined") {
      message.reasoning_content = reasoningText || sidecarReasoning || ".";
    }

    /* Ensure reasoning_content is never empty — some providers reject it */
    if (message.reasoning_content === "") {
      message.reasoning_content = ".";
    }
  }

  return body;
}


export function createOpenRouterAwareFetch(
  baseURL: string,
  innerFetch: typeof fetch,
  reasoningState: ReasoningState
): typeof fetch {
  const isOpenRouter = isOpenRouterCompatibleBaseURL(baseURL);

  return async (input: string | Request | URL, init?: RequestInit): Promise<Response> => {
    let normalizedInit = init;

    if (isOpenRouter) {
      try {
        const sourceRequest = new Request(input, init);
        const rawBody = sourceRequest.clone().body ? await sourceRequest.clone().text() : "";
        if (rawBody) {
          const body = JSON.parse(rawBody);
          const normalized = normalizeKiloReasoningInRequest(body, {
            allowEarlierReasoningContent: reasoningState.allowEarlierReasoningContent ?? true,
            messageReasoningContent: reasoningState.messageReasoningContent,
          });

          if (normalized.reasoning_effort !== undefined || normalized.reasoning !== undefined) {
            delete normalized.reasoning_effort;
            const effort = normalizeEffort(reasoningState.level ?? "");
            if (effort) {
              normalized.reasoning = { effort, exclude: false };
              normalized.include_reasoning = true;
            } else {
              delete normalized.reasoning;
              delete normalized.include_reasoning;
            }
          }

          normalizedInit = { ...init, body: JSON.stringify(normalized) };
        }
      } catch {
        
      }
    }

    const request = new Request(input, normalizedInit);
    const response = await innerFetch(request.url, {
      ...normalizedInit,
      body: request.body,
      method: request.method,
      signal: request.signal,
      duplex: "half",
    } as NodeFetchRequestInit as RequestInit);

    
    
    
    
    
    if (reasoningState.delta) {
      return teeSseEvents(response, reasoningState.delta);
    }
    
    return stripFileAnnotations(response);
  };
}

export type ProviderClients = {
  
  primary: ReturnType<typeof createOpenAI>;
  
  fallback: ReturnType<typeof createOpenAI>;
  
  hasFallback: boolean;
  
  reasoningState: ReasoningState;
};



type NodeFetchRequestInit = RequestInit & { duplex?: "half" };


export function createProviderClients(
  apiKey?: string,
  options?: {
    onReasoningDelta?: (text: string) => void;
    allowEarlierReasoningContent?: boolean;
    primaryBaseURL?: string;
    fallbackBaseURL?: string;
    fallbackApiKey?: string;
  }
): ProviderClients {
  const onReasoningDelta = options?.onReasoningDelta;
  const allowEarlierReasoningContent = options?.allowEarlierReasoningContent ?? true;
  
  
  const reasoningState: ReasoningState = {
    delta: onReasoningDelta,
    allowEarlierReasoningContent,
  };
  const primaryBaseURL =
    options?.primaryBaseURL ||
    getServerEnvValue("MAIN_BASED_URL");
  if (!primaryBaseURL) {
    throw new Error("Missing required env: MAIN_BASED_URL");
  }
  const primaryAuthHeader = getServerEnvValue("BLOCKRUN_AUTH_HEADER");
  const customPrimaryHeaders =
    primaryAuthHeader && apiKey
      ? parseAuthHeaderTemplate(primaryAuthHeader, apiKey)
      : undefined;
  
  
  let primaryFetch: ((input: string | Request | URL, init?: RequestInit) => Promise<Response>) | undefined;
  if (customPrimaryHeaders) {
    primaryFetch = createOpenRouterAwareFetch(
      primaryBaseURL,
      createCustomFetch(customPrimaryHeaders, reasoningState),
      reasoningState
    ) as typeof fetch;
  } else if (!apiKey) {
    primaryFetch = createOpenRouterAwareFetch(
      primaryBaseURL,
      createCustomFetch({}, reasoningState),
      reasoningState
    ) as typeof fetch;
  } else {
    
    
    
    
    primaryFetch = createOpenRouterAwareFetch(
      primaryBaseURL,
      fetch,
      reasoningState
    ) as typeof fetch;
  }

  const primary = createOpenAI({
    baseURL: primaryBaseURL,
    headers: customPrimaryHeaders,
    fetch: primaryFetch,
    apiKey: customPrimaryHeaders ? undefined : apiKey,
  });

  const fallbackBaseURL =
    options?.fallbackBaseURL || getServerEnvValue("FALLBACK_BASED_URL");
  const fallbackApiKey =
    options?.fallbackApiKey || getServerEnvValue("FALLBACK_API_KEY");
  if (!fallbackBaseURL) {
    throw new Error("Missing required env: FALLBACK_BASED_URL");
  }
  if (!fallbackApiKey) {
    throw new Error("Missing required env: FALLBACK_API_KEY");
  }
  
  
  
  
  
  const hasFallback =
    Boolean(fallbackBaseURL && fallbackApiKey) &&
    (fallbackBaseURL !== primaryBaseURL || fallbackApiKey !== apiKey);

  const fallback = hasFallback
    ? createOpenAI({
        baseURL: fallbackBaseURL,
        apiKey: fallbackApiKey,
        
        fetch: createOpenRouterAwareFetch(fallbackBaseURL, fetch, reasoningState) as typeof fetch,
      })
    : primary;

  return { primary, fallback, hasFallback, reasoningState };
}

export type StreamingModelOptions = {
  temperature?: number;
  maxOutputTokens?: number;
};









const DEFAULT_MAX_OUTPUT_TOKENS = 131_072;

const MODEL_MAX_OUTPUT_TOKENS: Record<string, number> = {
  "oc/deepseek-v4-flash-free": 131_072,
  "oc/big-pickle": 131_072,
  "deepseek-v4-flash-free": 131_072,
  "big-pickle": 131_072,
  "nemotron-3-ultra-free": 131_072,
};


function clampMaxOutputTokens(
  resolvedModelId: string | undefined,
  requested: number | undefined
): number | undefined {
  if (requested === undefined) return undefined;
  const cap =
    (resolvedModelId !== undefined
      ? MODEL_MAX_OUTPUT_TOKENS[resolvedModelId]
      : undefined) ?? DEFAULT_MAX_OUTPUT_TOKENS;
  if (requested > cap) {
    console.warn(
      `[llm-providers] requested maxTokens ${requested} exceeds ${resolvedModelId ?? "model"}'s limit of ${cap} — clamping`
    );
    return cap;
  }
  return requested;
}

export function getStreamingModelOptions(
  modelSettings?: { temperature?: number; maxTokens?: number },
  resolvedModelId?: string
): StreamingModelOptions {
  const options: StreamingModelOptions = {};

  if (modelSettings?.temperature !== undefined) {
    options.temperature = modelSettings.temperature;
  }

  const clampedMaxTokens = clampMaxOutputTokens(resolvedModelId, modelSettings?.maxTokens);
  if (clampedMaxTokens !== undefined) {
    options.maxOutputTokens = clampedMaxTokens;
  }

  return options;
}

type StreamWithFallbackOptions = {
  modelId: string;
  system?: string;
  messages: NonNullable<Parameters<typeof streamText>[0]["messages"]>;
  modelSettings?: { temperature?: number; maxTokens?: number };
  
  maxRetries?: number;
  
  reasoning?: "none" | "minimal" | "low" | "medium" | "high" | "xhigh";
  
  tools?: ToolSet;
  
  toolChoice?: "auto" | "required" | "none" | { type: "tool"; toolName: string };
  
  stopWhen?: any;
  
  onTextDelta?: (text: string) => string;
  
  primaryModels?: Record<string, string>;
  fallbackModels?: Record<string, string>;
  
  onFirstText?: () => void;
  
  onAttemptError?: (error: unknown, attempt: number) => void;
  
  onProviderSwitch?: (from: "primary" | "fallback", attempt: number) => void;
  
  onAttemptStart?: (attempt: number) => void;
  
  startProvider?: ProviderPreference;
  abortSignal?: AbortSignal;
};

export function streamTextWithFallback(
  clients: ProviderClients,
  options: StreamWithFallbackOptions
): ReadableStream<TextStreamPart<any>> {
  const {
    modelId,
    system,
    messages,
    modelSettings,
    maxRetries = MODEL_MAX_RETRIES,
    reasoning,
    tools,
    toolChoice,
    stopWhen,
    onTextDelta,
    onFirstText,
    onAttemptError,
    onProviderSwitch,
    onAttemptStart,
    startProvider = "primary",
    abortSignal,
  } = options;

  const primaryModelMap = options.primaryModels ?? PRIMARY_MODELS;
  const fallbackModelMap = options.fallbackModels ?? FALLBACK_MODELS;
  const retryPlan = getRetryPlan({
    modelId,
    hasFallback: clients.hasFallback,
    primaryModels: primaryModelMap,
    fallbackModels: fallbackModelMap,
    startProvider,
  });

  const outputStream = new ReadableStream<TextStreamPart<any>>({
    async start(controller) {
      for (let attemptIndex = 0; attemptIndex < retryPlan.length; attemptIndex++) {
        const attempt = retryPlan[attemptIndex];
        const client = attempt.provider === "fallback" ? clients.fallback : clients.primary;
        const resolvedModelId = attempt.modelId;
        console.info(
          `[llm] ${attempt.provider} endpoint -> model: ${resolvedModelId} (attempt ${attemptIndex + 1})`
        );

        if (attemptIndex > 0) {
          console.warn(`[llm] retrying after provider error in ${RETRY_DELAY_MS}ms`);
          await waitBeforeRetry();
        }

        let receivedText = false;
        let firstTextFired = false;
        if (onAttemptStart) onAttemptStart(attemptIndex);

        try {
          clients.reasoningState.level = reasoning;
          const result = streamText({
            model: client.chat(resolvedModelId),
            system,
            messages,
            ...getStreamingModelOptions(modelSettings, resolvedModelId),
            ...(reasoning ? { reasoning } : {}),
            ...(tools ? { tools } : {}),
            ...(toolChoice ? { toolChoice } : {}),
            ...(stopWhen ? { stopWhen } : {}),
            maxRetries,
            abortSignal,
            onChunk: onTextDelta
              ? async ({ chunk }: { chunk: TextStreamPart<ToolSet> }) => {
                  if (chunk.type === "text-delta") {
                    chunk.text = onTextDelta(chunk.text);
                  }
                }
              : undefined,
          });

          const reader = result.stream.getReader();
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value.type === "text-delta" && value.text.length > 0) {
              receivedText = true;
              if (onFirstText && !firstTextFired) {
                firstTextFired = true;
                onFirstText();
              }
            }
            // In agent mode the model may call tools before emitting any text.
            // Fire onFirstText on the first tool-call chunk so the DeepThink
            // thought block closes correctly instead of hanging open forever.
            if (value.type === "tool-call" && onFirstText && !firstTextFired) {
              firstTextFired = true;
              onFirstText();
            }
            if (value.type !== "text-delta") {
              receivedText = true;
            }
            controller.enqueue(value);

          }

          if (!receivedText) {
            throw new Error("The model returned an empty response. Please try again.");
          }

          controller.close();
          return;
        } catch (error) {
          if (onAttemptError) onAttemptError(error, attemptIndex);
          if (onProviderSwitch && attemptIndex < retryPlan.length - 1) {
            onProviderSwitch(retryPlan[attemptIndex + 1].provider, attemptIndex);
          }
          if (attemptIndex === retryPlan.length - 1) {
            throw error;
          }
        }
      }

      controller.close();
    },
  });

  return outputStream;
}


export async function runSubcallWithFallback(
  clients: ProviderClients,
  options: StreamWithFallbackOptions & { system?: string; maxAttempts?: number }
): Promise<string> {
  let lastError: unknown;
  const primaryModelMap = options.primaryModels ?? PRIMARY_MODELS;
  const fallbackModelMap = options.fallbackModels ?? FALLBACK_MODELS;
  const retryPlan = getRetryPlan({
    modelId: options.modelId,
    hasFallback: clients.hasFallback,
    primaryModels: primaryModelMap,
    fallbackModels: fallbackModelMap,
    startProvider: options.startProvider,
  });

  for (let attemptIndex = 0; attemptIndex < retryPlan.length; attemptIndex++) {
    const attempt = retryPlan[attemptIndex];
    const client = attempt.provider === "fallback" ? clients.fallback : clients.primary;
    const resolvedModelId = attempt.modelId;
    console.info(
      `[llm] ${attempt.provider} endpoint -> model: ${resolvedModelId} (attempt ${attemptIndex + 1})`
    );

    if (attemptIndex > 0) {
      await waitBeforeRetry();
    }

    if (options.onAttemptStart) options.onAttemptStart(attemptIndex);
    try {
      const result = streamText({
        model: client.chat(resolvedModelId),
        system: options.system,
        messages: options.messages,
        maxRetries: options.maxRetries ?? MODEL_MAX_RETRIES,
        ...(options.reasoning ? { reasoning: options.reasoning } : {}),
        abortSignal: options.abortSignal,
      });

      let text = "";
      let failed = false;
      const reader = result.stream.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value.type === "error") {
          failed = true;
          lastError = value.error;
          break;
        }
        if (value.type === "text-delta") {
          const filtered = options.onTextDelta ? options.onTextDelta(value.text) : value.text;
          text += filtered;
        }
      }

      if (!failed) return text;
      if (options.onAttemptError && lastError !== undefined) {
        options.onAttemptError(lastError, attemptIndex);
      }
    } catch (error) {
      lastError = error;
      if (options.onAttemptError) options.onAttemptError(error, attemptIndex);
    }

    if (attemptIndex === retryPlan.length - 1) break;
  }

  if (lastError !== undefined && options.onAttemptError) {
    options.onAttemptError(lastError, retryPlan.length);
  }
  return "";
}

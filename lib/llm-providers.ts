
import {
  streamText,
  type TextStreamPart,
  type ToolSet,
} from "ai";
import { createOpenAI } from "@ai-sdk/openai";





export const PRIMARY_MODELS: Record<string, string> = {
  instant: "inclusionai/ling-3.0-flash-sante:free",
  expert: "dots-studio/dots-3-note-preview:free",
  websearch: "inclusionai/ling-3.0-flash-sante:free",
  fileAnalysis: "dots-studio/dots-3-note-preview:free",
  coding: "dots-studio/dots-3-note-preview:free"
};

export const FALLBACK_MODELS: Record<string, string> = {
  instant: "nvidia/nemotron-3-super-120b-a12b:free",
  expert: "nvidia/nemotron-3-ultra-550b-a55b:free",
  websearch: "nvidia/nemotron-3-super-120b-a12b:free",
  fileAnalysis: "nvidia/nemotron-3-super-120b-a12b:free",
  coding: "nvidia/nemotron-3-super-120b-a12b:free"
};



export const MODELS: Record<string, string> = {
  instant: "instant",
  expert: "expert",
  coding: "coding",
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
};


export const PAID_ONLY_MODELS: ReadonlyArray<string> = ["expert", "coding"];

export function isPaidOnlyModel(model: string): boolean {
  return PAID_ONLY_MODELS.includes(model);
}




export type ProviderPreference = "primary" | "fallback";

export function getFileAnalysisProviderPreference(): ProviderPreference {
  const raw = getServerEnvValue("FILE_ANALYSIS_PROVIDER")?.toLowerCase();
  return raw === "fallback" ? "fallback" : "primary";
}



export const MAX_FALLBACK_ATTEMPTS = 4;




export const MODEL_MAX_RETRIES = 3;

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


function createOpenRouterAwareFetch(
  baseURL: string,
  innerFetch: typeof fetch,
  reasoningState: ReasoningState
): typeof fetch {
  const isOpenRouter = isOpenRouterCompatibleBaseURL(baseURL);

  return async (input: string | Request | URL, init?: RequestInit): Promise<Response> => {
    
    if (isOpenRouter && init?.body && typeof init.body === "string") {
      try {
        const body = JSON.parse(init.body);
        
        if (body.reasoning_effort !== undefined || body.reasoning !== undefined) {
          delete body.reasoning_effort;
          const effort = normalizeEffort(reasoningState.level ?? "");
          if (effort) {
            body.reasoning = { effort, exclude: false };
            
            body.include_reasoning = true;
          } else {
            delete body.reasoning;
            delete body.include_reasoning;
          }
          init = { ...init, body: JSON.stringify(body) };
        }
      } catch {
        
      }
    }

    const request = new Request(input, init);
    const response = await innerFetch(request.url, {
      ...init,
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
    primaryBaseURL?: string;
    fallbackBaseURL?: string;
    fallbackApiKey?: string;
  }
): ProviderClients {
  const onReasoningDelta = options?.onReasoningDelta;
  
  
  const reasoningState: ReasoningState = { delta: onReasoningDelta };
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
  topK?: number;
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

/*
 * topK was previously accepted in the settings type and then silently dropped,
 * so the settings-dialog slider did nothing at all. It now reaches the provider.
 * Clamped to the same 1–100 window the slider exposes, because a restored or
 * hand-edited localStorage value can be negative, fractional, or far too large.
 */
const MIN_TOP_K = 1;
const MAX_TOP_K = 100;

function clampTopK(requested: number | undefined): number | undefined {
  if (requested === undefined || !Number.isFinite(requested)) return undefined;
  return Math.min(Math.max(Math.round(requested), MIN_TOP_K), MAX_TOP_K);
}

export function getStreamingModelOptions(
  modelSettings?: { temperature?: number; topK?: number; maxTokens?: number },
  resolvedModelId?: string
): StreamingModelOptions {
  const options: StreamingModelOptions = {};

  if (modelSettings?.temperature !== undefined) {
    options.temperature = modelSettings.temperature;
  }

  const clampedTopK = clampTopK(modelSettings?.topK);
  if (clampedTopK !== undefined) {
    options.topK = clampedTopK;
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
  modelSettings?: { temperature?: number; topK?: number; maxTokens?: number };
  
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

  const attempts = MAX_FALLBACK_ATTEMPTS;
  const primaryModelMap = options.primaryModels ?? PRIMARY_MODELS;
  const fallbackModelMap = options.fallbackModels ?? FALLBACK_MODELS;
  
  
  
  const fallbackParity = startProvider === "fallback" ? 0 : 1;

  
  
  const outputStream = new ReadableStream<TextStreamPart<any>>({
    async start(controller) {
      let attempt = 0;

      while (attempt < attempts) {
        const useFallback = clients.hasFallback && attempt % 2 === fallbackParity;
        const client = useFallback ? clients.fallback : clients.primary;
        const modelMap = useFallback ? fallbackModelMap : primaryModelMap;
        const resolvedModelId = modelMap[modelId] ?? modelMap.instant;
        console.info(
          `[llm] ${useFallback ? "fallback" : "primary"} endpoint -> model: ${resolvedModelId} (attempt ${attempt + 1})`
        );
        let receivedText = false;
        let firstTextFired = false;
        if (onAttemptStart) onAttemptStart(attempt);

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
            if (value.type === "error") {
              throw value.error;
            }
            if (value.type === "text-delta" && value.text.length > 0) {
              receivedText = true;
              if (onFirstText && !firstTextFired) {
                firstTextFired = true;
                onFirstText();
              }
            }
            controller.enqueue(value);
          }

          
          
          
          
          
          if (!receivedText) {
            if (onAttemptError) onAttemptError(new Error("empty response (no text token)"), attempt);
            if (attempt < attempts - 1) {
              if (onProviderSwitch) {
                
                onProviderSwitch(useFallback ? "fallback" : "primary", attempt);
              }
              attempt++;
              continue;
            }
            
            
            
            
            controller.enqueue({
              type: "error",
              error: new Error("The model returned an empty response. Please try again."),
            } as TextStreamPart<any>);
            controller.close();
            return;
          }

          
          controller.close();
          return;
        } catch (error) {
          if (onAttemptError) onAttemptError(error, attempt);
          
          
          if (receivedText) throw error;
          if (!clients.hasFallback) throw error;
          if (attempt < attempts - 1) {
            if (onProviderSwitch) {
              
              const nextAttempt = attempt + 1;
              const nextProvider =
                clients.hasFallback && nextAttempt % 2 === fallbackParity ? "fallback" : "primary";
              onProviderSwitch(nextProvider, attempt);
            }
            attempt++;
            continue;
          }
          throw error;
        }
      }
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
  const fallbackParity = options.startProvider === "fallback" ? 0 : 1;

  const maxAttempts = options.maxAttempts ?? MAX_FALLBACK_ATTEMPTS;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const useFallback = clients.hasFallback && attempt % 2 === fallbackParity;
    const client = useFallback ? clients.fallback : clients.primary;
    const modelMap = useFallback ? fallbackModelMap : primaryModelMap;
    const resolvedModelId = modelMap[options.modelId] ?? modelMap.instant;
    console.info(
      `[llm] ${useFallback ? "fallback" : "primary"} endpoint -> model: ${resolvedModelId} (attempt ${attempt + 1})`
    );
    if (options.onAttemptStart) options.onAttemptStart(attempt);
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
        options.onAttemptError(lastError, attempt);
      }
    } catch (error) {
      lastError = error;
      if (options.onAttemptError) options.onAttemptError(error, attempt);
    }

    if (!clients.hasFallback) break;
  }

  if (lastError !== undefined && options.onAttemptError) {
    options.onAttemptError(lastError, MAX_FALLBACK_ATTEMPTS);
  }
  return "";
}

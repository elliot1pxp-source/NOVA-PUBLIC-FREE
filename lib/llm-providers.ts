/**
 * Shared LLM provider layer with a silent fail-over chain.
 *
 * Two OpenAI-compatible endpoints are supported:
 *   1. The primary endpoint (MAIN_BASED_URL / MAIN_BASED_URL_KEY).
 *   2. A fallback endpoint (FALLBACK_BASED_URL / FALLBACK_API_KEY).
 *
 * When a request to the primary endpoint fails (network error, retryable
 * server error, or a rejected request) BEFORE any response text has been
 * delivered, the call is transparently retried against the fallback endpoint,
 * then back to the primary, alternating (primary -> fallback -> primary ->
 * fallback). The switchover is silent: no user-visible changes, only server
 * logs.
 */
import {
  streamText,
  type TextStreamPart,
  type ToolSet,
} from "ai";
import { createOpenAI } from "@ai-sdk/openai";

// Per-provider model mappings. The primary endpoint (MAIN_BASED_URL) uses "oc/"
// prefixed model IDs; the fallback endpoint (FALLBACK_BASED_URL) uses 
// unprefixed IDs. Both expose the same logical models.

export const PRIMARY_MODELS: Record<string, string> = {
  instant: "nvidia/nemotron-3-super-120b-a12b:free",
  expert: "nvidia/nemotron-3-ultra-550b-a55b:free",
  websearch: "nvidia/nemotron-3-super-120b-a12b:free",
  fileAnalysis: "nvidia/nemotron-3-super-120b-a12b:free",
  coding: "nvidia/nemotron-3-super-120b-a12b:free"
};

export const FALLBACK_MODELS: Record<string, string> = {
  instant: "nvidia/nemotron-3-super-120b-a12b:free",
  expert: "nvidia/nemotron-3-ultra-550b-a55b:free",
  websearch: "nvidia/nemotron-3-super-120b-a12b:free",
  fileAnalysis: "nvidia/nemotron-3-super-120b-a12b:free",
  coding: "nvidia/nemotron-3-super-120b-a12b:free"
};

// Model role keys used by call sites. The fallback functions resolve each key
// to the correct per-provider model ID (PRIMARY_MODELS vs FALLBACK_MODELS).
export const MODELS: Record<string, string> = {
  instant: "instant",
  expert: "expert",
  coding: "coding",
  websearch: "websearch",
  // Dedicated model used for per-file analysis sub-calls, decoupled from
  // whichever chat model the user has selected.
  fileAnalysis: "fileAnalysis",
};

// Default native thinking effort per logical model. When DeepThink is on,
// this is the effort the model uses unless the user overrides it per-model in
// the settings dialog. Values follow the effort tiers the endpoints advertise.
export type ThinkingEffort = "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
export const DEFAULT_THINKING_EFFORT: Record<string, ThinkingEffort> = {
  instant: "low",
  expert: "high",
  websearch: "low",
  fileAnalysis: "low",
  coding: "medium",
};

// Models that require an active paid tier to use.
export const PAID_ONLY_MODELS: ReadonlyArray<string> = ["expert", "coding"];

export function isPaidOnlyModel(model: string): boolean {
  return PAID_ONLY_MODELS.includes(model);
}

// Which endpoint the file-analysis sub-calls should try first. Defaults to
// "primary"; set FILE_ANALYSIS_PROVIDER=fallback in the environment to flip
// it. The alternating fail-over chain still applies after the first attempt.
export type ProviderPreference = "primary" | "fallback";

export function getFileAnalysisProviderPreference(): ProviderPreference {
  const raw = getServerEnvValue("FILE_ANALYSIS_PROVIDER")?.toLowerCase();
  return raw === "fallback" ? "fallback" : "primary";
}

// How many alternating provider attempts to make before giving up:
//   default -> fallback -> default -> fallback  (4 attempts total)
export const MAX_FALLBACK_ATTEMPTS = 4;

// Internal retries per single provider attempt. The provider can report
// transient "capacity busy" errors; the AI SDK retries with exponential
// backoff inside each request.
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

/**
 * Extracts `reasoning_content` deltas from an SSE chat-completions stream so
 * the caller can surface the model's native reasoning text. The AI SDK's
 * chat-completions parser discards that field entirely, so the tee taps the
 * raw response body while the original bytes still flow through untouched.
 * Non-SSE bodies (e.g. JSON errors) pass through unchanged.
 */
function teeSseEvents(
  response: Response,
  onReasoningDelta: (text: string) => void
): Response {
  return stripFileAnnotations(
    response,
    (parsed) => {
      // OpenRouter/kilo gateways may emit thinking in either field: DeepSeek-style
      // uses `reasoning_content`, while OpenAI/OpenRouter-style uses `reasoning`.
      const delta = parsed?.choices?.[0]?.delta;
      const reasoningText = delta?.reasoning_content ?? delta?.reasoning;
      if (typeof reasoningText === "string" && reasoningText.length > 0) {
        onReasoningDelta(reasoningText);
      }
    }
  );
}

/**
 * Transforms an SSE chat-completions response stream to strip non-url_citation
 * annotations before they reach @ai-sdk/openai's Zod schema validation.
 *
 * Why: @ai-sdk/openai@4.0.22's delta annotation schema only accepts
 * `type: "url_citation"`. When the Kilo.ai gateway emits other annotation
 * types (e.g. `type: "file"`), the strict Zod validation rejects the entire
 * chunk, silently killing the stream.
 *
 * This wrapper intercepts the raw SSE stream line by line, and for each
 * `data: {json}` line that contains annotations, removes any annotation whose
 * `type` is not `"url_citation"` and re-serializes the cleaned payload.
 * Non-data lines (e.g. `: ping`) pass through unchanged.
 */
function stripFileAnnotations(
  response: Response,
  onDelta?: (parsed: any) => void
): Response {
  if (!response.body) return response;

  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  // SSE lines end with \n; we buffer partial lines across chunk boundaries.
  let buffer = "";

  const transformLine = (line: string): string => {
    // Pass through non-data lines unchanged (comments, event types, IDs, etc.)
    if (!line.startsWith("data:")) return line;

    const prefix = "data:";
    const rest = line.slice(prefix.length);
    const trimmed = rest.startsWith(" ") ? rest.slice(1) : rest;
    if (!trimmed || trimmed === "[DONE]") return line;

    try {
      const parsed = JSON.parse(trimmed);
      if (onDelta) onDelta(parsed);

      // Clean url_citation-only annotations in choice deltas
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
      // Not JSON — pass through unchanged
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
          // Preserve blank lines as SSE event separators
          controller.enqueue(encoder.encode("\n"));
        }
      }
    },
    flush(controller) {
      if (buffer.length > 0) {
        if (!buffer.endsWith("\n")) {
          controller.enqueue(encoder.encode(transformLine(buffer) + "\n"));
        } else {
          // Buffer ends with newline, transform any remaining content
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

// Per-client reasoning context. Stored on the ProviderClients instance (not
// module globals) so concurrent requests can't leak one request's reasoning
// level/delta into another. The fetch factories close over this object and
// read it at request time.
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
      // request.body is always a ReadableStream; Node's fetch requires the
      // duplex option when re-sending a streamed body.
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
      // These endpoints only advertise low/medium/high; clamp the top tiers.
      return "high";
    default:
      return null;
  }
}

/** Fetch wrapper that rewrites request body for OpenRouter-compatible gateways
 *  (injecting reasoning: { effort } and removing reasoning_effort) and
 *  optionally tees SSE events for reasoning_content deltas. */
function createOpenRouterAwareFetch(
  baseURL: string,
  innerFetch: typeof fetch,
  reasoningState: ReasoningState
): typeof fetch {
  const isOpenRouter = isOpenRouterCompatibleBaseURL(baseURL);

  return async (input: string | Request | URL, init?: RequestInit): Promise<Response> => {
    // For OpenRouter-compatible endpoints, rewrite the request body
    if (isOpenRouter && init?.body && typeof init.body === "string") {
      try {
        const body = JSON.parse(init.body);
        // Remove OpenAI-style reasoning_effort; inject OpenRouter-style reasoning object
        if (body.reasoning_effort !== undefined || body.reasoning !== undefined) {
          delete body.reasoning_effort;
          const effort = normalizeEffort(reasoningState.level ?? "");
          if (effort) {
            body.reasoning = { effort, exclude: false };
            // Ensure the gateway returns the thinking tokens in the stream.
            body.include_reasoning = true;
          } else {
            delete body.reasoning;
            delete body.include_reasoning;
          }
          init = { ...init, body: JSON.stringify(body) };
        }
      } catch {
        // ignore parse errors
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

    // Always strip file-type annotations and tee reasoning deltas from SSE
    // chat-completions responses. The @ai-sdk/openai parser enforces a strict
    // Zod schema that only accepts `type: "url_citation"` annotations; file
    // annotations cause the whole chunk to fail validation, silently killing
    // the stream.
    if (reasoningState.delta) {
      return teeSseEvents(response, reasoningState.delta);
    }
    // Even without reasoning tee, strip file annotations to prevent Zod errors
    return stripFileAnnotations(response);
  };
}

export type ProviderClients = {
  /** Primary endpoint client (MAIN_BASED_URL). */
  primary: ReturnType<typeof createOpenAI>;
  /** Fallback endpoint client (FALLBACK_BASED_URL). May be the primary if no fallback is configured. */
  fallback: ReturnType<typeof createOpenAI>;
  /** True when a distinct fallback endpoint + key is configured. */
  hasFallback: boolean;
  /** Per-client reasoning state (level + delta). Stored on the instance to
   *  avoid cross-request leakage of module-level globals. */
  reasoningState: ReasoningState;
};

// Node's fetch (undici) requires `duplex: "half"` when re-sending a streamed
// request body; the DOM RequestInit type doesn't include it.
type NodeFetchRequestInit = RequestInit & { duplex?: "half" };

/**
 * Builds both provider clients from environment configuration.
 *
 * AUTH_HEADER templates like "Authorization: Bearer {API_KEY}" are supported
 * for the primary endpoint; the fallback always uses a plain Bearer token.
 *
 * Pass `onReasoningDelta` to receive the model's native reasoning text
 * (`reasoning_content` SSE deltas) as it streams — the AI SDK discards it.
 * Only enable it on the client(s) serving the main response so progress parts
 * are not flooded by sub-calls.
 */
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
  // Per-client reasoning state — NOT a module global — so concurrent requests
  // don't leak thinking effort / deltas across requests.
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
  // When no real key is configured, strip the Authorization header entirely
  // instead of letting the SDK send an empty/placeholder bearer.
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
    // Always wrap fetch to strip file-type annotations that would break
    // @ai-sdk/openai's strict Zod delta schema. This applies even when
    // onReasoningDelta is not set, since the gateway may emit file annotations
    // during normal streaming responses (e.g. web search citations).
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
  // A fallback is meaningful when it differs from the primary in EITHER its
  // base URL OR its API key. The previous check (`fallbackBaseURL !==
  // primaryBaseURL`) silently disabled fail-over whenever both endpoints
  // shared a host (e.g. the same gateway reached with a different token),
  // which is a valid and common setup.
  const hasFallback =
    Boolean(fallbackBaseURL && fallbackApiKey) &&
    (fallbackBaseURL !== primaryBaseURL || fallbackApiKey !== apiKey);

  const fallback = hasFallback
    ? createOpenAI({
        baseURL: fallbackBaseURL,
        apiKey: fallbackApiKey,
        // Always strip file annotations from the fallback endpoint too
        fetch: createOpenRouterAwareFetch(fallbackBaseURL, fetch, reasoningState) as typeof fetch,
      })
    : primary;

  return { primary, fallback, hasFallback, reasoningState };
}

export type StreamingModelOptions = {
  temperature?: number;
  maxOutputTokens?: number;
};

// PRIMARY_MODELS / FALLBACK_MODELS point at two aggregator/proxy endpoints
// whose advertised max-output-tokens figures do not reliably match what the
// backend actually enforces (confirmed: a request above the real ceiling is
// rejected with a 400 rather than being clamped upstream). Every resolved
// model id currently in use here has been verified to top out at 131072 —
// list them explicitly for clarity, and fall back to that same conservative
// value for anything not listed rather than trusting an unverified
// advertised limit or an unbounded client-supplied maxTokens.
const DEFAULT_MAX_OUTPUT_TOKENS = 131_072;

const MODEL_MAX_OUTPUT_TOKENS: Record<string, number> = {
  "oc/deepseek-v4-flash-free": 131_072,
  "oc/big-pickle": 131_072,
  "deepseek-v4-flash-free": 131_072,
  "big-pickle": 131_072,
  "nemotron-3-ultra-free": 131_072,
};

/**
 * Clamps a requested max-output-tokens value to the known-safe ceiling for
 * the resolved model. Returns `undefined` unchanged when no value was
 * requested — this only guards against asking for MORE than a model
 * supports; it never invents a cap where the caller (or the provider's own
 * default) didn't ask for one.
 */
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
  modelSettings?: { temperature?: number; topK?: number; maxTokens?: number },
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
  modelSettings?: { temperature?: number; topK?: number; maxTokens?: number };
  /** Per-attempt internal retries (AI SDK maxRetries). */
  maxRetries?: number;
  /**
   * Native reasoning effort for the model. Maps to the standard
   * `reasoning_effort` body parameter on OpenAI-compatible endpoints (which
   * this provider layer targets). When set to a value other than "none", the
   * model uses its own built-in thinking instead of an external planner
   * sub-call. Accepted values follow the effort tiers the endpoints advertise.
   */
  reasoning?: "none" | "minimal" | "low" | "medium" | "high" | "xhigh";
  /**
   * Tools exposed to the model for native tool calling. Executed server-side
   * by the AI SDK and fed back to the model; the resulting tool-call /
   * tool-result parts flow through the stream to the client.
   */
  tools?: ToolSet;
  /** Force (or forbid) a tool call. Defaults to the model's choice. */
  toolChoice?: "auto" | "required" | "none" | { type: "tool"; toolName: string };
  /**
   * Stop conditions for the tool-calling loop. Required when `tools` is set,
   * otherwise the SDK stops after a single generation step and never runs the
   * tool result. Accepts any condition the AI SDK's `streamText` supports.
   */
  stopWhen?: any;
  /** Called for every text delta so the caller can filter content. */
  onTextDelta?: (text: string) => string;
  /** Optional runtime model map overrides for admin-configurable models. */
  primaryModels?: Record<string, string>;
  fallbackModels?: Record<string, string>;
  /**
   * Called exactly once, when the first non-empty text delta of the final
   * answer arrives (after any reasoning phase). Lets callers flip progress
   * parts from "thinking" to "done" at the right moment.
   */
  onFirstText?: () => void;
  /** Called with an Error whenever an attempt fails (for diagnostics only). */
  onAttemptError?: (error: unknown, attempt: number) => void;
  /** Called when the provider switches over (diagnostics only). */
  onProviderSwitch?: (from: "primary" | "fallback", attempt: number) => void;
  /** Called before each provider attempt so callers can reset accumulators. */
  onAttemptStart?: (attempt: number) => void;
  /**
   * Which endpoint the FIRST attempt should use. Defaults to "primary". The
   * alternating primary/fallback pattern still applies on retries, it's just
   * shifted to start on whichever endpoint is preferred.
   */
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
  // When startProvider is "fallback", flip which parity of attempt uses the
  // fallback endpoint so the very first attempt goes to fallback instead of
  // primary, while attempts still alternate afterwards.
  const fallbackParity = startProvider === "fallback" ? 0 : 1;

  // Chain of provider streams; each attempt appends its stream (or an error
  // part) to the output stream controller.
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
          // Set the per-client reasoning level so the gateway-aware fetch can
          // inject OpenRouter-compatible reasoning: { effort } instead of
          // reasoning_effort. Scoped to this client — not a module global.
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

          // The attempt ended but produced no text token at all (an empty
          // completion). On free-tier models this is usually a transient empty
          // generation, so re-hit the SAME endpoint rather than burning the
          // fallback — a second try on the same provider typically succeeds.
          // (Genuine errors below still alternate primary<->fallback.)
          if (!receivedText) {
            if (onAttemptError) onAttemptError(new Error("empty response (no text token)"), attempt);
            if (attempt < attempts - 1) {
              if (onProviderSwitch) {
                // Stay on the current provider: empty completions are transient.
                onProviderSwitch(useFallback ? "fallback" : "primary", attempt);
              }
              attempt++;
              continue;
            }
            // Every attempt came back empty — surface an explicit error part
            // (instead of silently closing an empty stream) so the client can
            // show a message and let the user retry, rather than appearing to
            // succeed with a blank answer.
            controller.enqueue({
              type: "error",
              error: new Error("The model returned an empty response. Please try again."),
            } as TextStreamPart<any>);
            controller.close();
            return;
          }

          // Successfully finished this attempt with text — close the stream.
          controller.close();
          return;
        } catch (error) {
          if (onAttemptError) onAttemptError(error, attempt);
          // A mid-stream failure after text has started cannot be retried
          // seamlessly — propagate it to the caller.
          if (receivedText) throw error;
          if (!clients.hasFallback) throw error;
          if (attempt < attempts - 1) {
            if (onProviderSwitch) {
              // Report the provider the next attempt will use.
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

/**
 * Runs a sub-call (search query generation, file extraction, planner) with the
 * same alternating fallback chain. Returns the accumulated text, or "" when
 * every attempt failed.
 *
 * Reads the raw stream parts (not `textStream`, which silently swallows
 * provider errors) so a failed attempt is detected and retried on the other
 * endpoint.
 */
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

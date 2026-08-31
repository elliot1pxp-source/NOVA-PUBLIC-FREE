import { isAdminAuthorized } from "@/lib/admin-auth";
import {
  createProviderClients,
  getServerEnvValue,
  MODELS,
  MAX_FALLBACK_ATTEMPTS,
  streamTextWithFallback,
} from "@/lib/llm-providers";
import { readData, STORAGE_KEYS } from "@/lib/server-storage";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type GlobalSettings = {
  MAIN_BASED_URL_KEY?: string;
  FALLBACK_API_KEY?: string;
  MAIN_BASED_URL?: string;
  FALLBACK_BASED_URL?: string;
  useFallbackAsPrimary?: boolean;
  PRIMARY_MODELS?: Record<string, string>;
  FALLBACK_MODELS?: Record<string, string>;
};

async function readGlobalSettings(): Promise<GlobalSettings> {
  try {
    return await readData<GlobalSettings>(STORAGE_KEYS.GLOBAL_SETTINGS, {});
  } catch {
    return {};
  }
}

const VALID_MODELS = Object.keys(MODELS);
const VALID_EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh"];

/**
 * Admin-only endpoint that pings the configured provider(s) with a tiny prompt
 * using the chosen model + thinking effort, so the operator can verify the
 * endpoint/key/model wiring without opening the public chat. Honors the same
 * global-settings resolution (endpoints, keys, models, useFallbackAsPrimary)
 * as the real chat route.
 */
export async function POST(req: Request) {
  if (!isAdminAuthorized(req)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid body" }, { status: 400 });
  }

  const modelKey = String(body.model ?? "instant");
  const effort = String(body.effort ?? "none");
  if (!VALID_MODELS.includes(modelKey)) {
    return Response.json({ error: "Invalid model" }, { status: 400 });
  }
  if (!VALID_EFFORTS.includes(effort)) {
    return Response.json({ error: "Invalid effort" }, { status: 400 });
  }

  const globalSettings = await readGlobalSettings();

  let apiKey = getServerEnvValue("MAIN_BASED_URL_KEY", "BLOCKRUN_TOKEN", "OPENAI_API_KEY");
  let fallbackApiKey = getServerEnvValue("FALLBACK_API_KEY");
  let primaryBaseURL = getServerEnvValue("MAIN_BASED_URL", "BASE_URL", "BLOCKRUN_BASE_URL", "OPENAI_BASE_URL");
  let fallbackBaseURL = getServerEnvValue("FALLBACK_BASED_URL");
  let useFallbackAsPrimary = false;
  let runtimePrimaryModels: Record<string, string> | undefined;
  let runtimeFallbackModels: Record<string, string> | undefined;

  if (globalSettings.MAIN_BASED_URL_KEY) apiKey = globalSettings.MAIN_BASED_URL_KEY;
  if (globalSettings.FALLBACK_API_KEY) fallbackApiKey = globalSettings.FALLBACK_API_KEY;
  if (globalSettings.MAIN_BASED_URL) primaryBaseURL = globalSettings.MAIN_BASED_URL;
  if (globalSettings.FALLBACK_BASED_URL) fallbackBaseURL = globalSettings.FALLBACK_BASED_URL;
  useFallbackAsPrimary = Boolean(globalSettings.useFallbackAsPrimary);
  runtimePrimaryModels = globalSettings.PRIMARY_MODELS;
  runtimeFallbackModels = globalSettings.FALLBACK_MODELS;

  // Swap endpoints/keys when useFallbackAsPrimary is on (mirrors chat route).
  const effectivePrimaryBaseURL = useFallbackAsPrimary ? fallbackBaseURL : primaryBaseURL;
  const effectiveFallbackBaseURL = useFallbackAsPrimary ? primaryBaseURL : fallbackBaseURL;
  const effectivePrimaryKey = useFallbackAsPrimary ? fallbackApiKey : apiKey;
  const effectiveFallbackKey = useFallbackAsPrimary ? apiKey : fallbackApiKey;

  const clients = createProviderClients(effectivePrimaryKey, {
    primaryBaseURL: effectivePrimaryBaseURL || undefined,
    fallbackBaseURL: effectiveFallbackBaseURL || undefined,
    fallbackApiKey: effectiveFallbackKey || undefined,
  });

  const start = Date.now();
  try {
    const stream = streamTextWithFallback(clients, {
      modelId: MODELS[modelKey] ?? MODELS.instant,
      system: "You are a test harness. Reply with a single short sentence.",
      messages: [{ role: "user", parts: [{ type: "text", text: "Say 'ok'." }] } as any],
      reasoning: (effort as any),
      primaryModels: runtimePrimaryModels,
      fallbackModels: runtimeFallbackModels,
      maxRetries: 1,
      abortSignal: AbortSignal.timeout(45_000),
    });

    let text = "";
    const reader = stream.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.type === "text-delta") text += value.text;
      if (value.type === "error") throw value.error;
    }

    const latencyMs = Date.now() - start;
    return Response.json({
      ok: true,
      model: modelKey,
      effort,
      latencyMs,
      replyLength: text.trim().length,
      replyPreview: text.trim().slice(0, 200),
      attempts: MAX_FALLBACK_ATTEMPTS,
    });
  } catch (err) {
    const latencyMs = Date.now() - start;
    const message = err instanceof Error ? err.message : String(err);
    return Response.json(
      { ok: false, model: modelKey, effort, latencyMs, error: message },
      { status: 200 }
    );
  }
}

import { convertToModelMessages, UIMessage } from "ai";
import { readData, STORAGE_KEYS } from "@/lib/server-storage";
import { hasRedeemedCodeForDevice, isCodeExpired, PaidCode } from "@/lib/paid-codes";
import { getFreeTierIdentity, type FreeTierIdentity } from "@/lib/free-tier-identity";
import {
  createProviderClients,
  getServerEnvValue,
  isPaidOnlyModel,
  MODELS,
  runSubcallWithFallback,
} from "@/lib/llm-providers";
import { isDeveloperMode } from "@/lib/developer-mode";

export const maxDuration = 60;



const MODEL_MAX_RETRIES = 3;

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

async function readPaidCodeByRedeemedCode(
  code: string,
  identity: FreeTierIdentity,
  legacyClientId?: string
): Promise<PaidCode | null> {
  try {
    const codes = await readData<PaidCode[]>(STORAGE_KEYS.PAID_CODES, []);
    /*
     * Match on the signed cookie subject (how redemption is recorded), with the
     * browser-supplied id only as a legacy fallback. Matching `clientId` alone
     * reported every redeemed code as missing and blocked paid models.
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

export async function POST(req: Request) {
  const {
    messages,
    model: modelKey = "instant",
    paidTierCode,
    paidTierClientId,
  }: {
    messages: UIMessage[];
    model?: string;
    paidTierCode?: string;
    paidTierClientId?: string | null;
  } = await req.json();

  if (!Array.isArray(messages) || messages.length === 0) {
    return Response.json({ error: "Messages are required." }, { status: 400 });
  }

  
  
  
  let apiKey = getServerEnvValue("MAIN_BASED_URL_KEY");
  let fallbackApiKey = getServerEnvValue("FALLBACK_API_KEY");
  let primaryBaseURL = getServerEnvValue("MAIN_BASED_URL");
  let fallbackBaseURL = getServerEnvValue("FALLBACK_BASED_URL");
  let useFallbackAsPrimary = false;
  let runtimePrimaryModels: Record<string, string> | undefined;
  let runtimeFallbackModels: Record<string, string> | undefined;

  const identity = getFreeTierIdentity(req);
  const paidCode =
    paidTierCode && paidTierClientId
      ? await readPaidCodeByRedeemedCode(paidTierCode, identity, paidTierClientId)
      : null;

  /* Developer mode is full access by definition; see `lib/developer-mode.ts`. */
  const hasPaidAccess = isDeveloperMode() || Boolean(paidCode);

  
  
  
  if (!hasPaidAccess && isPaidOnlyModel(modelKey)) {
    return Response.json(
      { error: "This model requires an active Paid Tier code." },
      { status: 403 }
    );
  }

  const globalSettings = await readGlobalSettings();
  if (globalSettings.MAIN_BASED_URL_KEY) apiKey = globalSettings.MAIN_BASED_URL_KEY;
  if (globalSettings.FALLBACK_API_KEY) fallbackApiKey = globalSettings.FALLBACK_API_KEY;
  if (globalSettings.MAIN_BASED_URL) primaryBaseURL = globalSettings.MAIN_BASED_URL;
  if (globalSettings.FALLBACK_BASED_URL) fallbackBaseURL = globalSettings.FALLBACK_BASED_URL;
  useFallbackAsPrimary = Boolean(globalSettings.useFallbackAsPrimary);
  runtimePrimaryModels = globalSettings.PRIMARY_MODELS;
  runtimeFallbackModels = globalSettings.FALLBACK_MODELS;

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

  
  const providerClients = createProviderClients(apiKey, {
    primaryBaseURL,
    fallbackBaseURL,
    fallbackApiKey,
  });

  
  
  
  
  const summary = await runSubcallWithFallback(providerClients, {
    modelId: MODELS[modelKey] ?? MODELS.instant,
    system: "You maintain long-running conversation memory for NOVA. Summarize the supplied conversation so it can replace older messages as private context. Preserve the user's goals, relevant background, decisions, constraints, unresolved questions, and important facts. Do not address the user, add new information, or mention that a summary was made. Be concise but specific.",
    messages: await convertToModelMessages(messages),
    maxRetries: MODEL_MAX_RETRIES,
    reasoning: "none",
    primaryModels: runtimePrimaryModels,
    fallbackModels: runtimeFallbackModels,
    onAttemptError: (error, attempt) => {
      console.error(`[summarize] provider attempt ${attempt + 1} failed`, error);
    },
  });

  return Response.json({ summary: summary.trim() });
}

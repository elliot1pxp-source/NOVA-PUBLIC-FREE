"use client";

import { DEVELOPER_MODE } from "@/lib/developer-mode";
import {
    DEFAULT_THINKING_EFFORT,
    FALLBACK_MODELS,
    PRIMARY_MODELS,
} from "@/lib/llm-providers";
import {
    broadcastMaintenanceChange,
    clearLocalMaintenance,
    writeLocalMaintenance,
} from "@/lib/maintenance-client";
import { PAID_CODE_MAX_LENGTH } from "@/lib/paid-codes";
import { DEFAULT_PAID_TIER_PRICES } from "@/lib/paid-tier-pricing";
import { cn } from "@/lib/utils";
import {
    AlertTriangle,
    CheckCircle,
    Clock,
    Cpu,
    Key,
    Maximize2,
    Plus,
    RefreshCw,
    RotateCcw,
    Save,
    Trash2,
    X,
    Zap,
} from "lucide-react";
import {
    useCallback,
    useEffect,
    useRef,
    useState,
    type ButtonHTMLAttributes,
    type ReactNode,
} from "react";

type EffortValue = "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
type ModelKey = "instant" | "expert" | "websearch" | "fileAnalysis" | "coding";

type PaidCode = {
  code: string;
  expiresAt?: string | null;
  durationMinutes?: number;
  maxRedemptions?: number;
  redemptionCount?: number;
  redeemedUserIds?: string[];
  activatedAt?: string | null;
  tokens: {
    MAIN_BASED_URL_KEY?: string;
    FALLBACK_API_KEY?: string;
    MAIN_BASED_URL?: string;
    FALLBACK_BASED_URL?: string;
  };
  tokensConfigured?: {
    MAIN_BASED_URL_KEY?: boolean;
    FALLBACK_API_KEY?: boolean;
  };
  redeemed: boolean;
  redeemedBy?: string | null;
  redeemedAt?: string | null;
};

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
  SYSTEM_PROMPT?: string;
  EXPERT_PROMPT?: string;
  CODING_PROMPT?: string;
  INITIAL_CHAT_PROMPT?: string;
  applyInitialPromptToEveryMessage?: boolean;
  thinkEffort?: Record<string, EffortValue>;
  thinkEffortDefaults?: Record<string, EffortValue>;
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

type EnvironmentValues = {
  MAIN_BASED_URL_KEY: string;
  FALLBACK_API_KEY: string;
  MAIN_BASED_URL: string;
  FALLBACK_BASED_URL: string;
};

type EnvironmentInputs = {
  PRIMARY_KEY: string;
  FALLBACK_KEY: string;
  PRIMARY_ENDPOINT: string;
  FALLBACK_ENDPOINT: string;
};

type StorageStatus = {
  mode: "redis-tcp" | "redis-rest" | "memory" | "local";
  configured: boolean;
  writable: boolean;
  degraded: boolean;
  persisting: boolean;
  probeError: string | null;
};

type TestResult = {
  ok: boolean;
  model?: string;
  effort?: string;
  latencyMs?: number;
  replyLength?: number;
  replyPreview?: string;
  error?: string;
};

const MODEL_KEYS: readonly ModelKey[] = ["instant", "expert", "websearch", "fileAnalysis", "coding"];
const TEST_MODELS = ["instant", "expert", "coding", "websearch", "fileAnalysis"] as const;
const THINKING_EFFORTS: readonly EffortValue[] = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];
const TEST_EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
const EMPTY_ENVIRONMENT: EnvironmentValues = {
  MAIN_BASED_URL_KEY: "",
  FALLBACK_API_KEY: "",
  MAIN_BASED_URL: "",
  FALLBACK_BASED_URL: "",
};
const DEFAULT_SETTINGS: GlobalSettings = {
  useFallbackAsPrimary: false,
  PRIMARY_MODELS,
  FALLBACK_MODELS,
  stringBasedChatHistory: false,
  autoDetectWebCookieModels: false,
  SYSTEM_PROMPT: "",
  EXPERT_PROMPT: "",
  CODING_PROMPT: "",
  INITIAL_CHAT_PROMPT: "",
  applyInitialPromptToEveryMessage: true,
  thinkEffort: { ...DEFAULT_THINKING_EFFORT },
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

function settingLabel(key: string): string {
  return key
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function buildCurrentEnvironmentInputs(settings: GlobalSettings, env: EnvironmentValues): EnvironmentInputs {
  return {
    PRIMARY_KEY: settings.useFallbackAsPrimary
      ? settings.FALLBACK_API_KEY || env.FALLBACK_API_KEY || ""
      : settings.MAIN_BASED_URL_KEY || env.MAIN_BASED_URL_KEY || "",
    FALLBACK_KEY: settings.useFallbackAsPrimary
      ? settings.MAIN_BASED_URL_KEY || env.MAIN_BASED_URL_KEY || ""
      : settings.FALLBACK_API_KEY || env.FALLBACK_API_KEY || "",
    PRIMARY_ENDPOINT: settings.useFallbackAsPrimary
      ? settings.FALLBACK_BASED_URL || env.FALLBACK_BASED_URL || ""
      : settings.MAIN_BASED_URL || env.MAIN_BASED_URL || "",
    FALLBACK_ENDPOINT: settings.useFallbackAsPrimary
      ? settings.MAIN_BASED_URL || env.MAIN_BASED_URL || ""
      : settings.FALLBACK_BASED_URL || env.FALLBACK_BASED_URL || "",
  };
}

function getRedemptionCount(code: PaidCode): number {
  const stored = Number(code.redemptionCount);
  if (Number.isInteger(stored) && stored >= 0) return stored;
  if (Array.isArray(code.redeemedUserIds) && code.redeemedUserIds.length > 0) {
    return code.redeemedUserIds.length;
  }
  return code.redeemed ? 1 : 0;
}

function toDateTimeLocalValue(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const timezoneOffsetMs = date.getTimezoneOffset() * 60 * 1000;
  return new Date(date.getTime() - timezoneOffsetMs).toISOString().slice(0, 16);
}

function HighlightedText({ text, find, activeIndex }: { text: string; find: string; activeIndex?: number }) {
  if (!find) return <>{text}</>;
  const segments: ReactNode[] = [];
  let rest = text;
  let key = 0;
  let position = rest.indexOf(find);
  let matchNumber = 0;

  while (position !== -1) {
    if (position > 0) segments.push(rest.slice(0, position));
    segments.push(
      <mark key={key++} className={cn("admin-editor-match", matchNumber === activeIndex && "is-active")}>
        {find}
      </mark>,
    );
    matchNumber += 1;
    rest = rest.slice(position + find.length);
    position = rest.indexOf(find);
  }
  if (rest) segments.push(rest);
  return <>{segments}</>;
}

type AdminButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: "primary" | "quiet" | "danger" | "plain";
};

function AdminButton({ tone = "quiet", className, type = "button", ...props }: AdminButtonProps) {
  return <button {...props} type={type} className={cn("admin-button", `admin-button--${tone}`, className)} />;
}

function AdminSwitch({
  checked,
  label,
  onClick,
  disabled = false,
}: {
  checked: boolean;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      className={cn("admin-switch", checked && "is-on")}
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      disabled={disabled}
      onClick={onClick}
    >
      <span aria-hidden="true" />
    </button>
  );
}

function AdminField({
  label,
  hint,
  children,
  className,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={cn("admin-field", className)}>
      <span className="admin-field__label">{label}</span>
      {hint ? <span className="admin-field__hint">{hint}</span> : null}
      {children}
    </label>
  );
}

function AdminSectionHeading({
  number,
  title,
  description,
  children,
}: {
  number: string;
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div className="admin-section-heading">
      <span className="admin-section-heading__number">{number}</span>
      <div>
        <h2>{title}</h2>
        {description ? <p>{description}</p> : null}
      </div>
      {children ? <div className="admin-section-heading__actions">{children}</div> : null}
    </div>
  );
}

export default function AdminConsole() {
  const [codes, setCodes] = useState<PaidCode[]>([]);
  const [settings, setSettings] = useState<GlobalSettings>(DEFAULT_SETTINGS);
  const [envValues, setEnvValues] = useState<EnvironmentValues>(EMPTY_ENVIRONMENT);
  const [environmentInputs, setEnvironmentInputs] = useState<EnvironmentInputs>(
    buildCurrentEnvironmentInputs(DEFAULT_SETTINGS, EMPTY_ENVIRONMENT),
  );
  const [secretsConfigured, setSecretsConfigured] = useState({
    MAIN_BASED_URL_KEY: false,
    FALLBACK_API_KEY: false,
  });
  const [loading, setLoading] = useState(false);
  const [refreshingCodes, setRefreshingCodes] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [storageStatus, setStorageStatus] = useState<StorageStatus | null>(null);
  const savedSettingsRef = useRef<GlobalSettings | null>(null);

  const [fileInitialPrompt, setFileInitialPrompt] = useState("");
  const [fileExpertPrompt, setFileExpertPrompt] = useState("");
  const [fileCodingPrompt, setFileCodingPrompt] = useState("");
  const [expandScreen, setExpandScreen] = useState(false);
  const [findText, setFindText] = useState("");
  const [replaceText, setReplaceText] = useState("");
  const [matchIndex, setMatchIndex] = useState(-1);
  const [goToLineValue, setGoToLineValue] = useState("");
  const [showLineNumbers, setShowLineNumbers] = useState(true);
  const [wrapLines, setWrapLines] = useState(true);
  const expandedTextareaRef = useRef<HTMLTextAreaElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const lineNumbersRef = useRef<HTMLDivElement>(null);

  const [newCode, setNewCode] = useState("");
  const [newDurationHours, setNewDurationHours] = useState("24");
  const [newMaxRedemptions, setNewMaxRedemptions] = useState("1");
  const [newPrimaryKey, setNewPrimaryKey] = useState("");
  const [newFallbackKey, setNewFallbackKey] = useState("");
  const [newPrimaryUrl, setNewPrimaryUrl] = useState("");
  const [newFallbackUrl, setNewFallbackUrl] = useState("");
  const [editingCode, setEditingCode] = useState<string | null>(null);
  const [editTokens, setEditTokens] = useState<PaidCode["tokens"] | null>(null);
  const [clearEditKeys, setClearEditKeys] = useState({
    MAIN_BASED_URL_KEY: false,
    FALLBACK_API_KEY: false,
  });
  const [editExpiry, setEditExpiry] = useState("");
  const [editDurationHours, setEditDurationHours] = useState("");
  const [editMaxRedemptions, setEditMaxRedemptions] = useState("");

  const [freeLimitText, setFreeLimitText] = useState("20");
  const [paidPrice7Text, setPaidPrice7Text] = useState(String(DEFAULT_PAID_TIER_PRICES.sevenDay));
  const [paidPrice30Text, setPaidPrice30Text] = useState(String(DEFAULT_PAID_TIER_PRICES.thirtyDay));
  const [allDefaultSnapshot, setAllDefaultSnapshot] = useState<Record<string, EffortValue> | null>(null);
  const [maintenanceSaving, setMaintenanceSaving] = useState(false);
  const [testModel, setTestModel] = useState<string>("instant");
  const [testEffort, setTestEffort] = useState<string>("none");
  const [testResult, setTestResult] = useState<TestResult | null>(null);
  const [testLoading, setTestLoading] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [resetCountdown, setResetCountdown] = useState(10);
  const resetTimerRef = useRef<number | null>(null);

  const adminHeaders = useCallback((): Record<string, string> => ({ "Content-Type": "application/json" }), []);

  const showMessage = useCallback((type: "success" | "error", text: string) => {
    setMessage({ type, text });
    window.setTimeout(() => setMessage(null), 4000);
  }, []);

  const loadStorageStatus = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/storage-status", {
        cache: "no-store",
        headers: adminHeaders(),
      });
      if (response.ok) setStorageStatus(await response.json());
    } catch {
      // Storage status is advisory. The primary forms still report their own errors.
    }
  }, [adminHeaders]);

  const loadCodes = useCallback(async () => {
    if (DEVELOPER_MODE) return;
    setRefreshingCodes(true);
    try {
      const response = await fetch("/api/admin/codes", {
        cache: "no-store",
        headers: adminHeaders(),
      });
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.codes)) {
        throw new Error(data.error || "Failed to load codes");
      }
      setCodes(data.codes);
    } catch {
      showMessage("error", "Failed to refresh access codes.");
    } finally {
      setRefreshingCodes(false);
    }
  }, [adminHeaders, showMessage]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      /* The codes endpoint is paywall state that only exists to back the
         paid tier. Skip it when there is no paywall, so a developer-mode
         deployment without a Redis backend cannot fail the whole load on it. */
      const [codesResponse, settingsResponse] = await Promise.all([
        DEVELOPER_MODE
          ? Promise.resolve(new Response(JSON.stringify({ codes: [] }), { status: 200 }))
          : fetch("/api/admin/codes", { cache: "no-store", headers: adminHeaders() }),
        fetch("/api/admin/global-settings", { cache: "no-store", headers: adminHeaders() }),
      ]);
      const [codesData, settingsData] = await Promise.all([codesResponse.json(), settingsResponse.json()]);
      if (!codesResponse.ok || !settingsResponse.ok) {
        throw new Error(codesData.error || settingsData.error || "Failed to load the control room");
      }

      if (Array.isArray(codesData.codes)) setCodes(codesData.codes);
      const loadedEnvironment: EnvironmentValues = { ...EMPTY_ENVIRONMENT, ...(settingsData.env ?? {}) };
      const stored = settingsData.settings ?? {};
      const loadedSettings: GlobalSettings = {
        ...DEFAULT_SETTINGS,
        ...stored,
        useFallbackAsPrimary: Boolean(stored.useFallbackAsPrimary),
        PRIMARY_MODELS: stored.PRIMARY_MODELS ?? PRIMARY_MODELS,
        FALLBACK_MODELS: stored.FALLBACK_MODELS ?? FALLBACK_MODELS,
        SYSTEM_PROMPT: settingsData.effectiveSystemPrompt ?? stored.SYSTEM_PROMPT ?? "",
        EXPERT_PROMPT: settingsData.effectiveExpertPrompt ?? stored.EXPERT_PROMPT ?? "",
        CODING_PROMPT: settingsData.effectiveCodingPrompt ?? stored.CODING_PROMPT ?? "",
        INITIAL_CHAT_PROMPT: stored.INITIAL_CHAT_PROMPT ?? "",
        freeTierMessageLimit:
          typeof stored.freeTierMessageLimit === "number" && stored.freeTierMessageLimit >= 0
            ? stored.freeTierMessageLimit
            : 20,
        welcomeSubtitle: stored.welcomeSubtitle ?? "",
        showWelcomeSubtitle: Boolean(stored.showWelcomeSubtitle),
        showThinkingContext: Boolean(stored.showThinkingContext),
        requireThinkingExpert: stored.requireThinkingExpert ?? true,
        allowApiToSeeEarlierMessageReasoningContent: stored.allowApiToSeeEarlierMessageReasoningContent ?? true,
        maintenanceMode: Boolean(stored.maintenanceMode),
        maintenanceMessage: stored.maintenanceMessage ?? "",
      };
      setSettings(loadedSettings);
      savedSettingsRef.current = loadedSettings;
      setEnvValues(loadedEnvironment);
      setEnvironmentInputs(buildCurrentEnvironmentInputs(loadedSettings, loadedEnvironment));
      setFreeLimitText(String(loadedSettings.freeTierMessageLimit ?? 20));
      setPaidPrice7Text(String(loadedSettings.paidTierSevenDayPrice ?? DEFAULT_PAID_TIER_PRICES.sevenDay));
      setPaidPrice30Text(String(loadedSettings.paidTierThirtyDayPrice ?? DEFAULT_PAID_TIER_PRICES.thirtyDay));
      setSecretsConfigured({
        MAIN_BASED_URL_KEY: Boolean(settingsData.secretsConfigured?.MAIN_BASED_URL_KEY),
        FALLBACK_API_KEY: Boolean(settingsData.secretsConfigured?.FALLBACK_API_KEY),
      });
      setFileInitialPrompt(settingsData.fileInitialPrompt ?? "");
      setFileExpertPrompt(settingsData.fileExpertPrompt ?? "");
      setFileCodingPrompt(settingsData.fileCodingPrompt ?? "");
    } catch {
      showMessage("error", "Failed to load control-room data.");
    } finally {
      setLoading(false);
    }
  }, [adminHeaders, showMessage]);

  useEffect(() => {
    void loadData();
    void loadStorageStatus();
  }, [loadData, loadStorageStatus]);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current) clearInterval(resetTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setMatchIndex(-1);
  }, [findText]);

  useEffect(() => {
    if (!expandScreen) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, [expandScreen]);

  const validateSettings = (candidate: GlobalSettings, patch: Record<string, unknown>): string | null => {
    const endpointChanged = [
      "MAIN_BASED_URL_KEY",
      "FALLBACK_API_KEY",
      "MAIN_BASED_URL",
      "FALLBACK_BASED_URL",
      "useFallbackAsPrimary",
    ].some((key) => key in patch);
    if (endpointChanged) {
      const endpoints = candidate.useFallbackAsPrimary
        ? [
            { name: "Primary endpoint", value: candidate.FALLBACK_BASED_URL },
            { name: "Fallback endpoint", value: candidate.MAIN_BASED_URL },
          ]
        : [
            { name: "Primary endpoint", value: candidate.MAIN_BASED_URL },
            { name: "Fallback endpoint", value: candidate.FALLBACK_BASED_URL },
          ];
      for (const endpoint of endpoints) {
        if (!endpoint.value?.trim()) continue;
        try {
          new URL(endpoint.value.trim());
        } catch {
          return `${endpoint.name} must be a valid URL.`;
        }
      }
    }
    for (const mapKey of ["PRIMARY_MODELS", "FALLBACK_MODELS"] as const) {
      if (!(mapKey in patch)) continue;
      for (const [model, value] of Object.entries(candidate[mapKey] ?? {})) {
        if (typeof value !== "string") return `Model mapping for ${model} must be a string.`;
      }
    }
    return null;
  };

  const saveGlobalSettings = async (
    patch: Partial<GlobalSettings> & Record<string, unknown>,
    successText: string,
  ): Promise<boolean> => {
    const saved = savedSettingsRef.current ?? settings;
    const changedPatch = Object.fromEntries(
      Object.entries(patch).filter(([key, value]) => {
        if (["MAIN_BASED_URL_KEY", "FALLBACK_API_KEY"].includes(key) && value === "") {
          return false;
        }
        return JSON.stringify((saved as Record<string, unknown>)[key] ?? null) !== JSON.stringify(value ?? null);
      }),
    ) as Partial<GlobalSettings> & Record<string, unknown>;

    if (Object.keys(changedPatch).length === 0) {
      showMessage("success", "No changes detected.");
      return true;
    }
    const candidate = { ...settings, ...changedPatch };
    const validationError = validateSettings(candidate, changedPatch);
    if (validationError) {
      showMessage("error", validationError);
      return false;
    }

    setLoading(true);
    try {
      const response = await fetch("/api/admin/global-settings", {
        method: "PUT",
        headers: adminHeaders(),
        body: JSON.stringify(changedPatch),
      });
      const data = await response.json();
      if (!data.success) {
        showMessage("error", data.error || `Unable to save settings (${response.status}).`);
        return false;
      }
      setSettings((current) => ({ ...current, ...changedPatch }));
      savedSettingsRef.current = { ...saved, ...changedPatch };
      if ("maintenanceMode" in changedPatch || "maintenanceMessage" in changedPatch) {
        const maintenanceEnabled = Boolean(changedPatch.maintenanceMode ?? settings.maintenanceMode);
        if (maintenanceEnabled) {
          writeLocalMaintenance({
            mode: true,
            message: String(changedPatch.maintenanceMessage ?? settings.maintenanceMessage ?? ""),
          });
        } else {
          clearLocalMaintenance();
        }
        broadcastMaintenanceChange();
      }
      showMessage("success", `${successText} Changed: ${Object.keys(changedPatch).map(settingLabel).join(", ")}.`);
      return true;
    } catch (error) {
      showMessage("error", `Unable to save settings: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch("/api/admin/logout", { method: "POST" });
    } finally {
      window.location.replace("/gihreheiedjvdkvhdkjpp1/login");
    }
  };

  const syncBackdropScroll = () => {
    const textarea = expandedTextareaRef.current;
    if (!textarea) return;
    if (backdropRef.current) {
      backdropRef.current.scrollTop = textarea.scrollTop;
      backdropRef.current.scrollLeft = textarea.scrollLeft;
    }
    if (lineNumbersRef.current) lineNumbersRef.current.scrollTop = textarea.scrollTop;
  };

  const promptText = settings.SYSTEM_PROMPT ?? "";
  const findMatches = (() => {
    if (!findText) return [] as number[];
    const matches: number[] = [];
    let from = 0;
    let next = promptText.indexOf(findText, from);
    while (next !== -1) {
      matches.push(next);
      from = next + findText.length;
      next = promptText.indexOf(findText, from);
    }
    return matches;
  })();

  const goToMatch = (rawIndex: number) => {
    if (!findMatches.length || !expandedTextareaRef.current) return;
    const nextIndex = ((rawIndex % findMatches.length) + findMatches.length) % findMatches.length;
    const start = findMatches[nextIndex];
    const textarea = expandedTextareaRef.current;
    textarea.focus();
    textarea.setSelectionRange(start, start + findText.length);
    const lineNumber = promptText.slice(0, start).split("\n").length;
    const lineHeight = Number.parseFloat(getComputedStyle(textarea).lineHeight) || 22;
    textarea.scrollTop = Math.max(0, (lineNumber - 1) * lineHeight - textarea.clientHeight / 2);
    syncBackdropScroll();
    setMatchIndex(nextIndex);
  };

  const goToLine = () => {
    if (!goToLineValue.trim() || !expandedTextareaRef.current) return;
    const textarea = expandedTextareaRef.current;
    const requested = Math.max(1, Number.parseInt(goToLineValue, 10));
    const lines = textarea.value.split("\n");
    const line = Math.min(requested, lines.length);
    const start = lines.slice(0, line - 1).join("\n").length + (line > 1 ? 1 : 0);
    textarea.focus();
    textarea.setSelectionRange(start, start);
    const lineHeight = Number.parseFloat(getComputedStyle(textarea).lineHeight) || 22;
    textarea.scrollTop = Math.max(0, (line - 1) * lineHeight - textarea.clientHeight / 2);
    syncBackdropScroll();
  };

  const handleEditorKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Tab") {
      event.preventDefault();
      const textarea = event.currentTarget;
      const { selectionStart, selectionEnd } = textarea;
      const next = `${textarea.value.slice(0, selectionStart)}  ${textarea.value.slice(selectionEnd)}`;
      setSettings((current) => ({ ...current, SYSTEM_PROMPT: next }));
      window.requestAnimationFrame(() => textarea.setSelectionRange(selectionStart + 2, selectionStart + 2));
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
      event.preventDefault();
      document.querySelector<HTMLInputElement>("[data-admin-find]")?.focus();
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "h") {
      event.preventDefault();
      document.querySelector<HTMLInputElement>("[data-admin-replace]")?.focus();
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "g") {
      event.preventDefault();
      document.querySelector<HTMLInputElement>("[data-admin-goto]")?.focus();
    }
  };

  const generateRandomCode = () => {
    const durationTag = (newDurationHours || "24").replace(/[^A-Za-z0-9]/g, "") || "24";
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const values = new Uint32Array(16);
    window.crypto.getRandomValues(values);
    return `NOVA-${durationTag}-${Array.from(values, (value) => alphabet[value % alphabet.length]).join("")}`;
  };

  const currentSettingsValues = {
    MAIN_BASED_URL_KEY: environmentInputs.PRIMARY_KEY,
    FALLBACK_API_KEY: environmentInputs.FALLBACK_KEY,
    MAIN_BASED_URL: environmentInputs.PRIMARY_ENDPOINT,
    FALLBACK_BASED_URL: environmentInputs.FALLBACK_ENDPOINT,
  };

  const createCode = async () => {
    const durationHours = Number(newDurationHours);
    const maxRedemptions = Number(newMaxRedemptions);
    if (!newCode.trim() || !Number.isFinite(durationHours) || durationHours <= 0 || !Number.isInteger(maxRedemptions) || maxRedemptions <= 0) {
      showMessage("error", "A valid code, duration, and redemption limit are required.");
      return;
    }
    setLoading(true);
    try {
      const response = await fetch("/api/admin/codes", {
        method: "POST",
        headers: adminHeaders(),
        body: JSON.stringify({
          code: newCode.trim(),
          durationMinutes: Math.round(durationHours * 60),
          maxRedemptions,
          tokens: {
            MAIN_BASED_URL_KEY: newPrimaryKey,
            FALLBACK_API_KEY: newFallbackKey,
            MAIN_BASED_URL: newPrimaryUrl,
            FALLBACK_BASED_URL: newFallbackUrl,
          },
        }),
      });
      const data = await response.json();
      if (!data.success) {
        showMessage("error", data.error || "Unable to create code.");
        return;
      }
      setCodes((current) => [...current, data.code]);
      setNewCode("");
      setNewDurationHours("24");
      setNewMaxRedemptions("1");
      setNewPrimaryKey("");
      setNewFallbackKey("");
      setNewPrimaryUrl("");
      setNewFallbackUrl("");
      showMessage("success", "Access code created.");
    } catch {
      showMessage("error", "Unable to create code.");
    } finally {
      setLoading(false);
    }
  };

  const resetCode = async (code: string) => {
    setLoading(true);
    try {
      const response = await fetch("/api/admin/codes", {
        method: "PUT",
        headers: adminHeaders(),
        body: JSON.stringify({ code, redeemed: false }),
      });
      const data = await response.json();
      if (!data.success) {
        showMessage("error", data.error || "Unable to reset code.");
        return;
      }
      setCodes((current) => current.map((item) => (item.code === code ? data.code : item)));
      showMessage("success", `Code ${code} is ready again.`);
    } catch {
      showMessage("error", "Unable to reset code.");
    } finally {
      setLoading(false);
    }
  };

  const deleteCode = async (code: string) => {
    setLoading(true);
    try {
      const response = await fetch("/api/admin/codes", {
        method: "DELETE",
        headers: adminHeaders(),
        body: JSON.stringify({ code }),
      });
      const data = await response.json();
      if (!data.success) {
        showMessage("error", data.error || "Unable to delete code.");
        return;
      }
      setCodes((current) => current.filter((item) => item.code !== code));
      showMessage("success", "Access code deleted.");
    } catch {
      showMessage("error", "Unable to delete code.");
    } finally {
      setLoading(false);
    }
  };

  const saveCode = async (code: string) => {
    const durationHours = Number(editDurationHours);
    const maxRedemptions = Number(editMaxRedemptions);
    if (!editTokens || !Number.isFinite(durationHours) || durationHours <= 0 || !Number.isInteger(maxRedemptions) || maxRedemptions <= 0) {
      showMessage("error", "Use a valid duration and redemption limit.");
      return;
    }
    setLoading(true);
    try {
      const response = await fetch("/api/admin/codes", {
        method: "PUT",
        headers: adminHeaders(),
        body: JSON.stringify({
          code,
          durationMinutes: Math.round(durationHours * 60),
          maxRedemptions,
          ...(editExpiry ? { expiresAt: new Date(editExpiry).toISOString() } : {}),
          tokens: editTokens,
          clearTokens: clearEditKeys,
        }),
      });
      const data = await response.json();
      if (!data.success) {
        showMessage("error", data.error || "Unable to update code.");
        return;
      }
      setCodes((current) => current.map((item) => (item.code === code ? data.code : item)));
      setEditingCode(null);
      setEditTokens(null);
      setClearEditKeys({ MAIN_BASED_URL_KEY: false, FALLBACK_API_KEY: false });
      setEditExpiry("");
      setEditDurationHours("");
      setEditMaxRedemptions("");
      showMessage("success", "Access code updated.");
    } catch {
      showMessage("error", "Unable to update code.");
    } finally {
      setLoading(false);
    }
  };

  const runConnectionTest = async () => {
    setTestLoading(true);
    setTestResult(null);
    try {
      const response = await fetch("/api/admin/test", {
        method: "POST",
        headers: adminHeaders(),
        body: JSON.stringify({ model: testModel, effort: testEffort }),
      });
      const data = await response.json();
      setTestResult({
        ok: Boolean(data.ok),
        model: data.model,
        effort: data.effort,
        latencyMs: data.latencyMs,
        replyLength: data.replyLength,
        replyPreview: data.replyPreview,
        error: data.error,
      });
    } catch (error) {
      setTestResult({ ok: false, error: error instanceof Error ? error.message : String(error) });
    } finally {
      setTestLoading(false);
    }
  };

  const factoryReset = async () => {
    setResetConfirmOpen(false);
    if (resetTimerRef.current) clearInterval(resetTimerRef.current);
    resetTimerRef.current = null;
    setLoading(true);
    try {
      const response = await fetch("/api/admin/global-settings", {
        method: "PUT",
        headers: adminHeaders(),
        body: JSON.stringify({
          MAIN_BASED_URL_KEY: "",
          FALLBACK_API_KEY: "",
          MAIN_BASED_URL: "",
          FALLBACK_BASED_URL: "",
          useFallbackAsPrimary: false,
          PRIMARY_MODELS,
          FALLBACK_MODELS,
          stringBasedChatHistory: false,
          autoDetectWebCookieModels: false,
          SYSTEM_PROMPT: "",
          EXPERT_PROMPT: "",
          CODING_PROMPT: "",
          INITIAL_CHAT_PROMPT: "",
          applyInitialPromptToEveryMessage: true,
          thinkEffort: {},
          thinkEffortDefaults: {},
          freeTierMessageLimit: 20,
          welcomeSubtitle: "",
          showWelcomeSubtitle: false,
          maintenanceMode: false,
          maintenanceMessage: "",
          showThinkingContext: false,
          requireThinkingExpert: true,
        }),
      });
      const data = await response.json();
      if (!data.success) {
        showMessage("error", data.error || "Unable to reset global settings.");
        return;
      }
      const nextSettings = { ...DEFAULT_SETTINGS };
      setSettings(nextSettings);
      savedSettingsRef.current = nextSettings;
      setFreeLimitText("20");
      setSecretsConfigured({ MAIN_BASED_URL_KEY: false, FALLBACK_API_KEY: false });
      setEnvironmentInputs(buildCurrentEnvironmentInputs(nextSettings, envValues));
      clearLocalMaintenance();
      broadcastMaintenanceChange();
      showMessage("success", "Global settings restored to factory defaults.");
    } catch (error) {
      showMessage("error", `Unable to reset: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setLoading(false);
    }
  };

  const startResetCountdown = () => {
    if (resetTimerRef.current) clearInterval(resetTimerRef.current);
    setResetCountdown(10);
    setResetConfirmOpen(true);
    let seconds = 10;
    resetTimerRef.current = window.setInterval(() => {
      seconds -= 1;
      setResetCountdown(seconds);
      if (seconds > 0) return;
      if (resetTimerRef.current) clearInterval(resetTimerRef.current);
      resetTimerRef.current = null;
      void factoryReset();
    }, 1000);
  };

  const cancelResetCountdown = () => {
    if (resetTimerRef.current) clearInterval(resetTimerRef.current);
    resetTimerRef.current = null;
    setResetConfirmOpen(false);
  };

  const activeCodeCount = codes.filter((code) => !code.expiresAt || new Date(code.expiresAt) > new Date()).length;
  const redeemedCodeCount = codes.reduce((total, code) => total + getRedemptionCount(code), 0);
  const effectivePrimaryModels = settings.useFallbackAsPrimary
    ? settings.FALLBACK_MODELS ?? FALLBACK_MODELS
    : settings.PRIMARY_MODELS ?? PRIMARY_MODELS;
  const effectiveFallbackModels = settings.useFallbackAsPrimary
    ? settings.PRIMARY_MODELS ?? PRIMARY_MODELS
    : settings.FALLBACK_MODELS ?? FALLBACK_MODELS;
  const systemPromptIsDefault = !settings.SYSTEM_PROMPT?.trim();
  const expertPromptIsDefault = !settings.EXPERT_PROMPT?.trim();
  const codingPromptIsDefault = !settings.CODING_PROMPT?.trim();
  const storageLabel = storageStatus?.mode === "local"
    ? "LOCAL PERSIST"
    : storageStatus?.persisting
      ? "REDIS PERSIST"
      : storageStatus
        ? "MEMORY ONLY"
        : "CHECKING";
  const storageStateClass = storageStatus
    ? storageStatus.persisting || storageStatus.mode === "local"
      ? "is-healthy"
      : "is-danger"
    : "";

  const setEffectivePrimaryModel = (key: ModelKey, value: string) => {
    setSettings((current) => current.useFallbackAsPrimary
      ? { ...current, FALLBACK_MODELS: { ...(current.FALLBACK_MODELS ?? FALLBACK_MODELS), [key]: value } }
      : { ...current, PRIMARY_MODELS: { ...(current.PRIMARY_MODELS ?? PRIMARY_MODELS), [key]: value } });
  };
  const setEffectiveFallbackModel = (key: ModelKey, value: string) => {
    setSettings((current) => current.useFallbackAsPrimary
      ? { ...current, PRIMARY_MODELS: { ...(current.PRIMARY_MODELS ?? PRIMARY_MODELS), [key]: value } }
      : { ...current, FALLBACK_MODELS: { ...(current.FALLBACK_MODELS ?? FALLBACK_MODELS), [key]: value } });
  };

  const toggleMaintenance = async () => {
    const next = !settings.maintenanceMode;
    setSettings((current) => ({ ...current, maintenanceMode: next }));
    setMaintenanceSaving(true);
    if (next) writeLocalMaintenance({ mode: true, message: settings.maintenanceMessage ?? "" });
    else clearLocalMaintenance();
    broadcastMaintenanceChange();
    const saved = await saveGlobalSettings(
      { maintenanceMode: next, maintenanceMessage: settings.maintenanceMessage ?? "" },
      `Maintenance ${next ? "enabled" : "disabled"}.`,
    );
    if (!saved) {
      setSettings((current) => ({ ...current, maintenanceMode: !next }));
      if (next) clearLocalMaintenance();
      else writeLocalMaintenance({ mode: true, message: settings.maintenanceMessage ?? "" });
      broadcastMaintenanceChange();
    }
    setMaintenanceSaving(false);
  };

  return (
    <div className="admin-control-room">
      {expandScreen ? (
        <div className="admin-editor-dialog" role="dialog" aria-modal="true" aria-label="System prompt editor">
          <div className="admin-editor-dialog__header">
            <div>
              <span className="admin-kicker">SYSTEM INSTRUCTION / FULL EDITOR</span>
              <h2>System prompt</h2>
            </div>
            <div className="admin-editor-dialog__header-actions">
              <span className={cn("admin-state", systemPromptIsDefault ? "is-muted" : "is-live")}>
                {systemPromptIsDefault ? "FILE DEFAULT" : "CUSTOM OVERRIDE"}
              </span>
              <AdminButton tone="plain" onClick={() => setExpandScreen(false)} aria-label="Close full editor">
                <X size={18} />
              </AdminButton>
            </div>
          </div>
          <div className="admin-editor-tools">
            <div className="admin-editor-tools__find">
              <input data-admin-find value={findText} onChange={(event) => setFindText(event.target.value)} placeholder="Find  ⌘F" />
              <input data-admin-replace value={replaceText} onChange={(event) => setReplaceText(event.target.value)} placeholder="Replace  ⌘H" />
              <AdminButton
                tone="quiet"
                disabled={!findText}
                onClick={() => setSettings((current) => ({
                  ...current,
                  SYSTEM_PROMPT: (current.SYSTEM_PROMPT ?? "").split(findText).join(replaceText),
                }))}
              >
                Replace all
              </AdminButton>
              <span className="admin-match-count">{findText ? `${findMatches.length ? matchIndex + 1 : 0}/${findMatches.length}` : "0/0"}</span>
              <AdminButton tone="plain" disabled={!findText} onClick={() => goToMatch(matchIndex - 1)}>Previous</AdminButton>
              <AdminButton tone="plain" disabled={!findText} onClick={() => goToMatch(matchIndex + 1)}>Next</AdminButton>
            </div>
            <div className="admin-editor-tools__options">
              <label>Line <input data-admin-goto type="number" min="1" value={goToLineValue} onChange={(event) => setGoToLineValue(event.target.value)} onKeyDown={(event) => event.key === "Enter" && goToLine()} /></label>
              <AdminButton tone="plain" onClick={goToLine}>Go</AdminButton>
              <label className="admin-check"><input type="checkbox" checked={showLineNumbers} onChange={(event) => setShowLineNumbers(event.target.checked)} /> Line numbers</label>
              <label className="admin-check"><input type="checkbox" checked={wrapLines} onChange={(event) => setWrapLines(event.target.checked)} /> Wrap lines</label>
            </div>
          </div>
          <div className="admin-editor-surface">
            {showLineNumbers ? (
              <div ref={lineNumbersRef} className="admin-editor-lines" aria-hidden="true">
                {Array.from({ length: Math.max(1, promptText.split("\n").length) }, (_, index) => <span key={index}>{index + 1}</span>)}
              </div>
            ) : null}
            <div ref={backdropRef} className="admin-editor-highlight" aria-hidden="true" style={{ paddingLeft: showLineNumbers ? "5.25rem" : "1.5rem", whiteSpace: wrapLines ? "pre-wrap" : "pre" }}>
              <HighlightedText text={promptText} find={findText} activeIndex={matchIndex} />
            </div>
            <textarea
              ref={expandedTextareaRef}
              value={promptText}
              onChange={(event) => setSettings((current) => ({ ...current, SYSTEM_PROMPT: event.target.value }))}
              onScroll={syncBackdropScroll}
              onKeyDown={handleEditorKeyDown}
              spellCheck={false}
              className="admin-editor-textarea"
              style={{ paddingLeft: showLineNumbers ? "5.25rem" : "1.5rem", whiteSpace: wrapLines ? "pre-wrap" : "pre" }}
              placeholder="Enter the system prompt…"
            />
          </div>
          <div className="admin-editor-dialog__footer">
            <AdminButton tone="plain" onClick={() => setSettings((current) => ({ ...current, SYSTEM_PROMPT: "" }))}>Clear draft</AdminButton>
            <div>
              <span className="admin-character-count">{promptText.length.toLocaleString()} chars</span>
              <AdminButton tone="primary" disabled={loading} onClick={() => void saveGlobalSettings({ SYSTEM_PROMPT: promptText }, "System prompt applied.")}>Save system prompt</AdminButton>
              <AdminButton tone="quiet" onClick={() => setExpandScreen(false)}>Done</AdminButton>
            </div>
          </div>
        </div>
      ) : null}

      {resetConfirmOpen ? (
        <div className="admin-confirm" role="dialog" aria-modal="true" aria-label="Factory reset countdown">
          <div className="admin-confirm__panel">
            <span className="admin-kicker">DESTRUCTIVE ACTION</span>
            <h2>Factory reset armed</h2>
            <p>All runtime overrides will be returned to their factory defaults in <strong>{resetCountdown}s</strong>.</p>
            <AdminButton tone="danger" onClick={cancelResetCountdown}>Cancel reset</AdminButton>
          </div>
        </div>
      ) : null}

      {message ? (
        <div className={cn("admin-notice", message.type === "success" ? "is-success" : "is-error")} role="status" aria-live="polite">
          {message.type === "success" ? <CheckCircle size={16} /> : <AlertTriangle size={16} />}
          <span>{message.text}</span>
          <AdminButton tone="plain" onClick={() => setMessage(null)} aria-label="Dismiss notice"><X size={14} /></AdminButton>
        </div>
      ) : null}

      <div className="admin-layout">
        <aside className="admin-rail">
          <div className="admin-rail__brand">
            <strong>NOVA</strong>
            <small>ADMIN</small>
          </div>
          <nav className="admin-rail__nav" aria-label="Control-room sections">
            <a href="#runtime"><span>01</span> Instructions</a>
            <a href="#routing"><span>02</span> Routing</a>
            <a href="#operations"><span>03</span> Operations</a>
            {DEVELOPER_MODE ? null : <a href="#paid-codes"><span>04</span> Access codes</a>}
          </nav>
          <dl className="admin-rail__telemetry">
            <div><dt>Storage</dt><dd className={storageStateClass}>{storageLabel}</dd></div>
            {DEVELOPER_MODE ? <div><dt>Developer mode</dt><dd className="is-caution">ON</dd></div> : <div><dt>Access codes</dt><dd>{activeCodeCount}</dd></div>}
            <div><dt>Maintenance</dt><dd className={settings.maintenanceMode ? "is-caution" : "is-healthy"}>{settings.maintenanceMode ? "GATED" : "OPEN"}</dd></div>
          </dl>
        </aside>

        <div className="admin-canvas">
          <header className="admin-command-bar">
            <div className="flex items-center gap-3">
              <AdminButton
                tone="plain"
                disabled={loading || refreshingCodes}
                onClick={() => {
                  void loadData();
                  void loadStorageStatus();
                }}
              >
                <RefreshCw size={14} className={cn((loading || refreshingCodes) && "animate-spin")} /> Refresh
              </AdminButton>
              <AdminButton tone="quiet" onClick={handleLogout}>Log out</AdminButton>
              {DEVELOPER_MODE && (
                <span className={cn("admin-badge", "is-caution")} aria-label="Developer mode active">
                  <Cpu size={12} /> DEV MODE
                </span>
              )}
            </div>
          </header>

          <main className="admin-workspace">
            <h1 id="admin-title" className="sr-only">NOVA admin controls</h1>

            <dl className="admin-status-strip" aria-label="Current system status">
              {DEVELOPER_MODE ? <div><dt>Developer mode</dt><dd className="is-caution">ON</dd></div> : null}
              {DEVELOPER_MODE ? null : <div><dt>Active codes</dt><dd>{activeCodeCount}</dd></div>}
              {DEVELOPER_MODE ? null : <div><dt>Redemptions</dt><dd>{redeemedCodeCount}</dd></div>}
              <div><dt>Persistence</dt><dd className={storageStateClass}>{storageLabel}</dd>{storageStatus?.probeError ? <small>{storageStatus.probeError}</small> : null}</div>
              <div><dt>Public site</dt><dd className={settings.maintenanceMode ? "is-caution" : "is-healthy"}>{settings.maintenanceMode ? "GATED" : "OPEN"}</dd></div>
            </dl>

            <section id="runtime" className="admin-section">
              <AdminSectionHeading number="01" title="Instructions" />
              <div className="admin-pane admin-pane--prompt">
                <div className="admin-pane__header">
                  <div><h3>System prompt</h3><p>Empty uses file default.</p></div>
                  <div className="admin-pane__header-actions"><span className={cn("admin-state", systemPromptIsDefault ? "is-muted" : "is-live")}>{systemPromptIsDefault ? "FILE DEFAULT" : "CUSTOM"}</span><AdminButton tone="plain" onClick={() => setExpandScreen(true)}><Maximize2 size={14} /> Full editor</AdminButton></div>
                </div>
                <textarea className="admin-textarea admin-textarea--prompt" value={settings.SYSTEM_PROMPT ?? ""} onChange={(event) => setSettings((current) => ({ ...current, SYSTEM_PROMPT: event.target.value }))} rows={10} spellCheck={false} placeholder="Enter the system prompt…" />
                <div className="admin-pane__footer"><span className="admin-character-count">{(settings.SYSTEM_PROMPT ?? "").length.toLocaleString()} chars</span><div><AdminButton tone="plain" onClick={() => setSettings((current) => ({ ...current, SYSTEM_PROMPT: "" }))}>Clear</AdminButton><AdminButton tone="primary" disabled={loading} onClick={() => void saveGlobalSettings({ SYSTEM_PROMPT: settings.SYSTEM_PROMPT ?? "" }, "System prompt applied.")}><Save size={14} /> Apply prompt</AdminButton></div></div>
              </div>

              <div className="admin-pane">
                <div className="admin-pane__header"><div><h3>Expert mode instruction</h3><p>Adds to system prompt in Expert mode.</p></div><span className={cn("admin-state", expertPromptIsDefault ? "is-muted" : "is-live")}>{expertPromptIsDefault ? "FILE DEFAULT" : "CUSTOM"}</span></div>
                <textarea className="admin-textarea" value={settings.EXPERT_PROMPT ?? ""} onChange={(event) => setSettings((current) => ({ ...current, EXPERT_PROMPT: event.target.value }))} rows={6} spellCheck={false} placeholder="Enter the Expert instruction…" />
                <div className="admin-pane__footer"><div><AdminButton tone="plain" disabled={!fileExpertPrompt} onClick={() => setSettings((current) => ({ ...current, EXPERT_PROMPT: fileExpertPrompt }))}>Load file default</AdminButton><AdminButton tone="plain" onClick={() => setSettings((current) => ({ ...current, EXPERT_PROMPT: "" }))}>Clear</AdminButton></div><AdminButton tone="primary" disabled={loading} onClick={() => void saveGlobalSettings({ EXPERT_PROMPT: settings.EXPERT_PROMPT ?? "" }, "Expert instruction applied.")}><Save size={14} /> Apply</AdminButton></div>
              </div>

              <div className="admin-pane">
                <div className="admin-pane__header"><div><h3>Coding mode instruction</h3><p>Adds to system prompt in Coding mode.</p></div><span className={cn("admin-state", codingPromptIsDefault ? "is-muted" : "is-live")}>{codingPromptIsDefault ? "FILE DEFAULT" : "CUSTOM"}</span></div>
                <textarea className="admin-textarea" value={settings.CODING_PROMPT ?? ""} onChange={(event) => setSettings((current) => ({ ...current, CODING_PROMPT: event.target.value }))} rows={6} spellCheck={false} placeholder="Enter the Coding instruction…" />
                <div className="admin-pane__footer"><div><AdminButton tone="plain" disabled={!fileCodingPrompt} onClick={() => setSettings((current) => ({ ...current, CODING_PROMPT: fileCodingPrompt }))}>Load file default</AdminButton><AdminButton tone="plain" onClick={() => setSettings((current) => ({ ...current, CODING_PROMPT: "" }))}>Clear</AdminButton></div><AdminButton tone="primary" disabled={loading} onClick={() => void saveGlobalSettings({ CODING_PROMPT: settings.CODING_PROMPT ?? "" }, "Coding instruction applied.")}><Save size={14} /> Apply</AdminButton></div>
              </div>

              <div className="admin-pane">
                <div className="admin-pane__header"><div><h3>Initial chat instruction</h3><p>Adds to new conversations.</p></div></div>
                <textarea className="admin-textarea" value={settings.INITIAL_CHAT_PROMPT ?? ""} onChange={(event) => setSettings((current) => ({ ...current, INITIAL_CHAT_PROMPT: event.target.value }))} rows={4} spellCheck={false} placeholder="Enter the initial chat instruction…" />
                <div className="admin-row admin-row--compact"><div><strong>Repeat on every message</strong><p>{settings.applyInitialPromptToEveryMessage ? "Every turn." : "First turn only."}</p></div><AdminSwitch checked={Boolean(settings.applyInitialPromptToEveryMessage)} label="Repeat initial prompt on every message" onClick={() => setSettings((current) => ({ ...current, applyInitialPromptToEveryMessage: !current.applyInitialPromptToEveryMessage }))} /></div>
                <div className="admin-pane__footer"><div><AdminButton tone="plain" disabled={!fileInitialPrompt} onClick={() => setSettings((current) => ({ ...current, INITIAL_CHAT_PROMPT: fileInitialPrompt }))}>Load file default</AdminButton><AdminButton tone="plain" onClick={() => setSettings((current) => ({ ...current, INITIAL_CHAT_PROMPT: "" }))}>Clear</AdminButton></div><AdminButton tone="primary" disabled={loading} onClick={() => void saveGlobalSettings({ INITIAL_CHAT_PROMPT: settings.INITIAL_CHAT_PROMPT ?? "", applyInitialPromptToEveryMessage: Boolean(settings.applyInitialPromptToEveryMessage) }, "Initial-chat instruction applied.")}><Save size={14} /> Apply</AdminButton></div>
              </div>
            </section>

            <section id="routing" className="admin-section">
              <AdminSectionHeading number="02" title="Routing" />
              <div className="admin-pane">
                <div className="admin-pane__header"><div><h3>Environment and endpoints</h3><p>Free-tier defaults. Blank secrets keep stored values.</p></div><AdminButton tone="plain" onClick={() => setEnvironmentInputs(buildCurrentEnvironmentInputs(settings, envValues))}><RefreshCw size={14} /> Reset</AdminButton></div>
                <div className="admin-row"><div><strong>Use fallback as primary</strong><p>Swap provider priority.</p></div><AdminSwitch checked={Boolean(settings.useFallbackAsPrimary)} label="Use fallback as primary" onClick={() => {
                  const next = { ...settings, useFallbackAsPrimary: !settings.useFallbackAsPrimary };
                  setSettings(next);
                  setEnvironmentInputs(buildCurrentEnvironmentInputs(next, envValues));
                }} /></div>
                <div className="admin-row"><div><strong>String-based chat history</strong><p>Use string history for web-cookie providers.</p></div><AdminSwitch checked={Boolean(settings.stringBasedChatHistory)} label="Use string-based chat history" onClick={() => setSettings((current) => ({ ...current, stringBasedChatHistory: !current.stringBasedChatHistory }))} /></div>
                <div className="admin-row"><div><strong>Allow API to see earlier message reasoning content</strong><p>Replays assistant reasoning into prior Kilo/OpenRouter turns.</p></div><AdminSwitch checked={Boolean(settings.allowApiToSeeEarlierMessageReasoningContent)} label="Allow API to see earlier message reasoning content" onClick={() => setSettings((current) => ({ ...current, allowApiToSeeEarlierMessageReasoningContent: !current.allowApiToSeeEarlierMessageReasoningContent }))} /></div>
                <div className="admin-row"><div><strong>Auto-detect web-cookie models</strong><p>Enable string history for IDs containing “web”.</p></div><AdminSwitch checked={Boolean(settings.autoDetectWebCookieModels)} label="Auto-detect web-cookie models" onClick={() => setSettings((current) => ({ ...current, autoDetectWebCookieModels: !current.autoDetectWebCookieModels }))} /></div>
                <div className="admin-field-grid">
                  <AdminField label="PRIMARY_KEY"><input type="password" value={environmentInputs.PRIMARY_KEY} onChange={(event) => { const value = event.target.value; setSettings((current) => current.useFallbackAsPrimary ? { ...current, FALLBACK_API_KEY: value } : { ...current, MAIN_BASED_URL_KEY: value }); setEnvironmentInputs((current) => ({ ...current, PRIMARY_KEY: value })); }} placeholder={secretsConfigured[settings.useFallbackAsPrimary ? "FALLBACK_API_KEY" : "MAIN_BASED_URL_KEY"] ? "Configured; enter a replacement" : "Primary API key"} /></AdminField>
                  <AdminField label="FALLBACK_KEY"><input type="password" value={environmentInputs.FALLBACK_KEY} onChange={(event) => { const value = event.target.value; setSettings((current) => current.useFallbackAsPrimary ? { ...current, MAIN_BASED_URL_KEY: value } : { ...current, FALLBACK_API_KEY: value }); setEnvironmentInputs((current) => ({ ...current, FALLBACK_KEY: value })); }} placeholder={secretsConfigured[settings.useFallbackAsPrimary ? "MAIN_BASED_URL_KEY" : "FALLBACK_API_KEY"] ? "Configured; enter a replacement" : "Fallback API key"} /></AdminField>
                  <AdminField label="PRIMARY_ENDPOINT"><input value={environmentInputs.PRIMARY_ENDPOINT} onChange={(event) => { const value = event.target.value; setSettings((current) => current.useFallbackAsPrimary ? { ...current, FALLBACK_BASED_URL: value } : { ...current, MAIN_BASED_URL: value }); setEnvironmentInputs((current) => ({ ...current, PRIMARY_ENDPOINT: value })); }} placeholder="https://provider.example/v1" /></AdminField>
                  <AdminField label="FALLBACK_ENDPOINT"><input value={environmentInputs.FALLBACK_ENDPOINT} onChange={(event) => { const value = event.target.value; setSettings((current) => current.useFallbackAsPrimary ? { ...current, MAIN_BASED_URL: value } : { ...current, FALLBACK_BASED_URL: value }); setEnvironmentInputs((current) => ({ ...current, FALLBACK_ENDPOINT: value })); }} placeholder="https://fallback.example/v1" /></AdminField>
                </div>
                <div className="admin-pane__footer"><span className="admin-note">Secrets are write-only.</span><AdminButton tone="primary" disabled={loading} onClick={() => void saveGlobalSettings({ MAIN_BASED_URL_KEY: settings.MAIN_BASED_URL_KEY ?? "", FALLBACK_API_KEY: settings.FALLBACK_API_KEY ?? "", MAIN_BASED_URL: settings.MAIN_BASED_URL ?? "", FALLBACK_BASED_URL: settings.FALLBACK_BASED_URL ?? "", useFallbackAsPrimary: Boolean(settings.useFallbackAsPrimary), stringBasedChatHistory: Boolean(settings.stringBasedChatHistory), allowApiToSeeEarlierMessageReasoningContent: Boolean(settings.allowApiToSeeEarlierMessageReasoningContent), autoDetectWebCookieModels: Boolean(settings.autoDetectWebCookieModels) }, "Provider settings applied.")}><Save size={14} /> Apply providers</AdminButton></div>
              </div>

              <div className="admin-pane">
                <div className="admin-pane__header"><div><h3>Model map</h3><p>Resolved primary and fallback IDs.</p></div><div className="admin-pane__header-actions"><AdminButton tone="plain" onClick={() => setSettings((current) => current.useFallbackAsPrimary ? { ...current, FALLBACK_MODELS } : { ...current, PRIMARY_MODELS })}>Reset primary</AdminButton><AdminButton tone="plain" onClick={() => setSettings((current) => current.useFallbackAsPrimary ? { ...current, PRIMARY_MODELS } : { ...current, FALLBACK_MODELS })}>Reset fallback</AdminButton></div></div>
                <div className="admin-model-table">
                  <div className="admin-model-table__head"><span>Mode</span><span>Primary model</span><span>Fallback model</span></div>
                  {MODEL_KEYS.map((key) => <div key={key} className="admin-model-table__row"><span>{key}</span><label><span className="sr-only">Primary model for {key}</span><input value={effectivePrimaryModels[key] ?? ""} onChange={(event) => setEffectivePrimaryModel(key, event.target.value)} /></label><label><span className="sr-only">Fallback model for {key}</span><input value={effectiveFallbackModels[key] ?? ""} onChange={(event) => setEffectiveFallbackModel(key, event.target.value)} /></label></div>)}
                </div>
                <div className="admin-pane__footer"><span /><AdminButton tone="primary" disabled={loading} onClick={() => void saveGlobalSettings({ PRIMARY_MODELS: settings.PRIMARY_MODELS, FALLBACK_MODELS: settings.FALLBACK_MODELS }, "Model routing applied.")}><Save size={14} /> Apply routing</AdminButton></div>
              </div>
            </section>

            <section id="operations" className="admin-section">
              <AdminSectionHeading number="03" title="Operations" />
              <div className="admin-pane">
                <div className="admin-pane__header"><div><h3>Paid pass prices</h3><p>Displayed on the Paid Tier page in USD. Changes apply immediately.</p></div></div>
                <div className="admin-field-grid">
                  <AdminField label="7-DAY PASS PRICE" hint="USD; up to two decimal places."><input type="number" min="0" max="1000000" step="0.01" inputMode="decimal" value={paidPrice7Text} onChange={(event) => setPaidPrice7Text(event.target.value)} /></AdminField>
                  <AdminField label="30-DAY PASS PRICE" hint="USD; up to two decimal places."><input type="number" min="0" max="1000000" step="0.01" inputMode="decimal" value={paidPrice30Text} onChange={(event) => setPaidPrice30Text(event.target.value)} /></AdminField>
                </div>
                <div className="admin-pane__footer"><span /><AdminButton tone="primary" disabled={loading || !paidPrice7Text.trim() || !paidPrice30Text.trim() || !Number.isFinite(Number(paidPrice7Text)) || !Number.isFinite(Number(paidPrice30Text)) || Number(paidPrice7Text) < 0 || Number(paidPrice30Text) < 0 || Number(paidPrice7Text) > 1000000 || Number(paidPrice30Text) > 1000000} onClick={() => {
                  const sevenDay = Math.round(Number(paidPrice7Text) * 100) / 100;
                  const thirtyDay = Math.round(Number(paidPrice30Text) * 100) / 100;
                  setSettings((current) => ({ ...current, paidTierSevenDayPrice: sevenDay, paidTierThirtyDayPrice: thirtyDay }));
                  void saveGlobalSettings({ paidTierSevenDayPrice: sevenDay, paidTierThirtyDayPrice: thirtyDay }, "Paid pass prices applied.");
                }}><Save size={14} /> Apply prices</AdminButton></div>
              </div>
              <div className="admin-pane">
                <div className="admin-pane__header"><div><h3>Free-tier message limit</h3><p>Per 24 hours. 0 = unlimited.</p></div>{DEVELOPER_MODE ? null : <AdminButton tone="plain" onClick={() => { setFreeLimitText("20"); setSettings((current) => ({ ...current, freeTierMessageLimit: 20 })); }}>Reset to 20</AdminButton>}</div>
                {DEVELOPER_MODE ? <div className="admin-row admin-row--input"><div><strong>Quota</strong><p>Developer mode: no free-tier quota is enforced.</p></div></div> : <div className="admin-row admin-row--input"><div><strong>Quota</strong><p>{(() => { const limit = Number(freeLimitText); if (!freeLimitText.trim() || !Number.isFinite(limit) || limit < 0) return "Invalid → 20"; return Math.floor(limit) === 0 ? "Unlimited" : `${Math.floor(limit)} messages / 24h`; })()}</p></div><input className="admin-number-input" inputMode="numeric" value={freeLimitText} onChange={(event) => setFreeLimitText(event.target.value)} /></div>}
                {DEVELOPER_MODE ? null : <div className="admin-pane__footer"><span /><AdminButton tone="primary" disabled={loading} onClick={() => { const number = Number(freeLimitText); const limit = freeLimitText.trim() && Number.isFinite(number) && number >= 0 ? Math.floor(number) : 20; setSettings((current) => ({ ...current, freeTierMessageLimit: limit })); void saveGlobalSettings({ freeTierMessageLimit: limit }, "Free-tier quota applied."); }}><Save size={14} /> Apply quota</AdminButton></div>}
              </div>

              <div className="admin-pane">
                <div className="admin-row"><div><strong>Welcome subtitle</strong><p>Show below logo.</p></div><AdminSwitch checked={Boolean(settings.showWelcomeSubtitle)} label="Show welcome subtitle" onClick={() => setSettings((current) => ({ ...current, showWelcomeSubtitle: !current.showWelcomeSubtitle }))} /></div>
                {settings.showWelcomeSubtitle ? <AdminField label="WELCOME SUBTITLE"><textarea className="admin-textarea" rows={2} maxLength={200} value={settings.welcomeSubtitle ?? ""} onChange={(event) => setSettings((current) => ({ ...current, welcomeSubtitle: event.target.value }))} /></AdminField> : null}
                <div className="admin-row"><div><strong>Thinking context</strong><p>Show reasoning below timer.</p></div><AdminSwitch checked={Boolean(settings.showThinkingContext)} label="Show thinking context" onClick={() => setSettings((current) => ({ ...current, showThinkingContext: !current.showThinkingContext }))} /></div>
                <div className="admin-pane__footer"><span /><AdminButton tone="primary" disabled={loading} onClick={() => void saveGlobalSettings({ welcomeSubtitle: settings.welcomeSubtitle ?? "", showWelcomeSubtitle: Boolean(settings.showWelcomeSubtitle), showThinkingContext: Boolean(settings.showThinkingContext) }, "Presentation settings applied.")}><Save size={14} /> Apply presentation</AdminButton></div>
              </div>

              <div className="admin-pane">
                <div className="admin-pane__header"><div><h3>Thinking effort</h3><p>Override by mode; blank inherits.</p></div>{allDefaultSnapshot ? <AdminButton tone="plain" onClick={() => { setSettings((current) => ({ ...current, thinkEffortDefaults: allDefaultSnapshot })); setAllDefaultSnapshot(null); }}><RotateCcw size={14} /> Undo defaults</AdminButton> : <AdminButton tone="plain" onClick={() => setSettings((current) => { setAllDefaultSnapshot({ ...(current.thinkEffortDefaults ?? {}) }); const defaults: Record<string, EffortValue> = {}; for (const key of MODEL_KEYS) defaults[key] = current.thinkEffort?.[key] ?? current.thinkEffortDefaults?.[key] ?? DEFAULT_THINKING_EFFORT[key]; return { ...current, thinkEffortDefaults: defaults }; })}>Set current as defaults</AdminButton>}</div>
                <div className="admin-effort-list">{MODEL_KEYS.map((key) => { const override = settings.thinkEffort?.[key] ?? ""; const fallback = settings.thinkEffortDefaults?.[key] ?? DEFAULT_THINKING_EFFORT[key]; return <label key={key} className="admin-effort-row"><span><strong>{key}</strong><small>Default: {fallback}{override ? " · override active" : ""}</small></span><select value={override} onChange={(event) => setSettings((current) => { const efforts = { ...(current.thinkEffort ?? {}) }; const value = event.target.value as EffortValue | ""; if (value) efforts[key] = value; else delete efforts[key]; return { ...current, thinkEffort: efforts }; })}><option value="">Inherit default</option>{THINKING_EFFORTS.map((effort) => <option key={effort} value={effort}>{effort}</option>)}</select></label>; })}</div>
                <div className="admin-row"><div><strong>Require thinking for Expert mode</strong><p>Expert mode forces DeepThink on.</p></div><AdminSwitch checked={Boolean(settings.requireThinkingExpert)} label="Require thinking for Expert mode" onClick={() => setSettings((current) => ({ ...current, requireThinkingExpert: !current.requireThinkingExpert }))} /></div>
                <div className="admin-pane__footer"><span className="admin-note">DeepThink only.</span><AdminButton tone="primary" disabled={loading} onClick={() => void saveGlobalSettings({ thinkEffort: settings.thinkEffort ?? {}, thinkEffortDefaults: settings.thinkEffortDefaults ?? {}, requireThinkingExpert: Boolean(settings.requireThinkingExpert) }, "Thinking defaults applied.")}><Save size={14} /> Apply thinking</AdminButton></div>
              </div>

              <div className={cn("admin-pane admin-pane--maintenance", settings.maintenanceMode && "is-active")}>
                <div className="admin-row"><div><strong>Maintenance mode</strong><p>Gates the site; APIs are separate.</p></div><AdminSwitch checked={Boolean(settings.maintenanceMode)} label="Toggle maintenance mode" disabled={maintenanceSaving} onClick={() => void toggleMaintenance()} /></div>
                <AdminField label="PUBLIC MAINTENANCE MESSAGE"><textarea className="admin-textarea" rows={2} maxLength={280} value={settings.maintenanceMessage ?? ""} onChange={(event) => setSettings((current) => ({ ...current, maintenanceMessage: event.target.value }))} placeholder="Website under fixes. Will be back soon." /></AdminField>
                <div className="admin-pane__footer"><span /><AdminButton tone="primary" disabled={loading} onClick={() => { if (settings.maintenanceMode) writeLocalMaintenance({ mode: true, message: settings.maintenanceMessage ?? "" }); else clearLocalMaintenance(); broadcastMaintenanceChange(); void saveGlobalSettings({ maintenanceMode: Boolean(settings.maintenanceMode), maintenanceMessage: settings.maintenanceMessage ?? "" }, "Maintenance settings applied."); }}><Save size={14} /> Apply maintenance</AdminButton></div>
              </div>

              <div className="admin-pane">
                <div className="admin-pane__header"><div><h3>Connection diagnostic</h3><p>Test the active provider.</p></div></div>
                <div className="admin-diagnostic-controls"><AdminField label="MODEL"><select value={testModel} onChange={(event) => setTestModel(event.target.value)}>{TEST_MODELS.map((model) => <option key={model} value={model}>{model}</option>)}</select></AdminField><AdminField label="THINKING EFFORT"><select value={testEffort} onChange={(event) => setTestEffort(event.target.value)}>{TEST_EFFORTS.map((effort) => <option key={effort} value={effort}>{effort}</option>)}</select></AdminField><AdminButton tone="primary" disabled={loading || testLoading} onClick={() => void runConnectionTest()}>{testLoading ? <RefreshCw size={14} className="animate-spin" /> : <Zap size={14} />}{testLoading ? "Testing" : "Run test"}</AdminButton></div>
                {testResult ? <div className={cn("admin-test-result", testResult.ok ? "is-success" : "is-error")}><div>{testResult.ok ? <CheckCircle size={16} /> : <AlertTriangle size={16} />}<strong>{testResult.ok ? "Connection passed" : "Connection failed"}</strong><span>{testResult.model} / {testResult.effort}{typeof testResult.latencyMs === "number" ? ` / ${testResult.latencyMs}ms` : ""}</span></div><p>{testResult.ok ? `${testResult.replyLength ?? 0} reply characters${testResult.replyPreview ? ` — “${testResult.replyPreview}”` : ""}` : testResult.error}</p></div> : null}
              </div>

              <div className="admin-danger-zone"><div><span className="admin-kicker">DESTRUCTIVE</span><h3>Factory reset</h3><p>Resets runtime settings after a cancellable 10s countdown.</p></div><AdminButton tone="danger" disabled={loading} onClick={startResetCountdown}><RotateCcw size={14} /> Arm reset</AdminButton></div>
            </section>

            {DEVELOPER_MODE ? null : (<section id="paid-codes" className="admin-section">
              <AdminSectionHeading number="04" title="Access codes">
                <AdminButton tone="plain" disabled={refreshingCodes} onClick={() => void loadCodes()}><RefreshCw size={14} className={cn(refreshingCodes && "animate-spin")} /> Refresh codes</AdminButton>
              </AdminSectionHeading>
              <div className="admin-pane">
                <div className="admin-pane__header"><div><h3>Issue an access code</h3><p>Starts on first redemption. Optional provider override.</p></div></div>
                <div className="admin-code-create-grid"><AdminField label="CODE"><div className="admin-inline-input"><input value={newCode} onChange={(event) => setNewCode(event.target.value.toUpperCase().slice(0, PAID_CODE_MAX_LENGTH))} maxLength={PAID_CODE_MAX_LENGTH} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="NOVA-PRO-…" /><AdminButton tone="plain" onClick={() => setNewCode(generateRandomCode())}><RefreshCw size={14} /> Generate</AdminButton></div></AdminField><AdminField label="DURATION (HOURS)"><input type="number" min="0.02" step="0.01" value={newDurationHours} onChange={(event) => setNewDurationHours(event.target.value)} /></AdminField><AdminField label="MAX REDEMPTIONS"><input type="number" min="1" step="1" value={newMaxRedemptions} onChange={(event) => setNewMaxRedemptions(event.target.value)} /></AdminField></div>
                <details className="admin-details"><summary>Provider credentials <span>Optional</span></summary><div className="admin-field-grid"><AdminField label="MAIN_BASED_URL_KEY"><input type="password" value={newPrimaryKey} onChange={(event) => setNewPrimaryKey(event.target.value)} placeholder="Primary API key" /></AdminField><AdminField label="FALLBACK_API_KEY"><input type="password" value={newFallbackKey} onChange={(event) => setNewFallbackKey(event.target.value)} placeholder="Fallback API key" /></AdminField><AdminField label="MAIN_BASED_URL"><input value={newPrimaryUrl} onChange={(event) => setNewPrimaryUrl(event.target.value)} placeholder="Primary endpoint" /></AdminField><AdminField label="FALLBACK_BASED_URL"><input value={newFallbackUrl} onChange={(event) => setNewFallbackUrl(event.target.value)} placeholder="Fallback endpoint" /></AdminField></div><AdminButton tone="plain" onClick={() => { setNewPrimaryKey(currentSettingsValues.MAIN_BASED_URL_KEY); setNewFallbackKey(currentSettingsValues.FALLBACK_API_KEY); setNewPrimaryUrl(currentSettingsValues.MAIN_BASED_URL); setNewFallbackUrl(currentSettingsValues.FALLBACK_BASED_URL); }}>Use current global values</AdminButton></details>
                <div className="admin-pane__footer"><span /><AdminButton tone="primary" disabled={loading || !newCode.trim() || Number(newDurationHours) <= 0 || Number(newMaxRedemptions) < 1} onClick={() => void createCode()}><Plus size={14} /> Create code</AdminButton></div>
              </div>

              <div className="admin-code-ledger" aria-label="Paid access code ledger">
                <div className="admin-code-ledger__head"><span>Code and state</span><span>Duration / expiry</span><span>Redemptions</span><span>Actions</span></div>
                {codes.length === 0 ? <div className="admin-code-ledger__empty">No access codes.</div> : codes.map((code) => {
                  const redemptions = getRedemptionCount(code);
                  const maxRedemptions = code.maxRedemptions ?? 1;
                  const hasStarted = Boolean(code.activatedAt);
                  const expired = Boolean(code.expiresAt && new Date(code.expiresAt) <= new Date());
                  const atCapacity = redemptions >= maxRedemptions;
                  const state = expired ? "EXPIRED" : atCapacity ? "FULL" : redemptions > 0 ? "ACTIVE" : "READY";
                  return <div key={code.code} className="admin-code-entry">
                    <div className="admin-code-entry__identity"><strong>{code.code}</strong><span className={cn("admin-state", expired ? "is-muted" : atCapacity ? "is-caution" : redemptions ? "is-live" : "is-muted")}>{state}</span></div>
                    <div className="admin-code-entry__time"><Clock size={13} /> {hasStarted && code.expiresAt ? `Expires ${new Date(code.expiresAt).toLocaleString()}` : `${(code.durationMinutes ?? 0) / 60}h from first redemption`}</div>
                    <div className="admin-code-entry__uses">{redemptions} / {maxRedemptions}</div>
                    <div className="admin-code-entry__actions"><AdminButton tone="plain" disabled={loading} onClick={() => void resetCode(code.code)} aria-label={`Reset ${code.code}`} data-tooltip="Reset code"><RefreshCw size={14} /></AdminButton><AdminButton tone="plain" disabled={loading} onClick={() => { setEditingCode(editingCode === code.code ? null : code.code); setEditTokens({ ...code.tokens }); setClearEditKeys({ MAIN_BASED_URL_KEY: false, FALLBACK_API_KEY: false }); setEditExpiry(code.expiresAt ? toDateTimeLocalValue(code.expiresAt) : ""); setEditDurationHours(String((code.durationMinutes ?? 0) / 60)); setEditMaxRedemptions(String(maxRedemptions)); }}> <Key size={14} /> Edit</AdminButton><AdminButton tone="danger" disabled={loading} onClick={() => void deleteCode(code.code)} aria-label={`Delete ${code.code}`} data-tooltip="Delete code"><Trash2 size={14} /></AdminButton></div>
                    {editingCode === code.code && editTokens ? <div className="admin-code-entry__editor">
                      <div className="admin-code-editor-grid">
                        <AdminField label="DURATION (HOURS)"><input type="number" min="0.02" step="0.01" value={editDurationHours} onChange={(event) => setEditDurationHours(event.target.value)} /></AdminField>
                        <AdminField label="MAX REDEMPTIONS"><input type="number" min="1" step="1" value={editMaxRedemptions} onChange={(event) => setEditMaxRedemptions(event.target.value)} /></AdminField>
                        {hasStarted ? <AdminField label="EXPIRY DATE"><input type="datetime-local" value={editExpiry} onChange={(event) => setEditExpiry(event.target.value)} /></AdminField> : null}
                      </div>
                      <details className="admin-details" open>
                        <summary>Provider credentials</summary>
                        <div className="admin-field-grid">
                          <AdminField label="MAIN_BASED_URL_KEY" hint={code.tokensConfigured?.MAIN_BASED_URL_KEY ? "Saved key is hidden. Leave blank to keep it." : undefined}>
                            <input type="password" value={editTokens.MAIN_BASED_URL_KEY ?? ""} placeholder={code.tokensConfigured?.MAIN_BASED_URL_KEY ? "Configured; enter a replacement" : "API key"} onChange={(event) => { setClearEditKeys((current) => ({ ...current, MAIN_BASED_URL_KEY: false })); setEditTokens((current) => ({ ...(current ?? {}), MAIN_BASED_URL_KEY: event.target.value })); }} />
                          </AdminField>
                          <AdminField label="FALLBACK_API_KEY" hint={code.tokensConfigured?.FALLBACK_API_KEY ? "Saved key is hidden. Leave blank to keep it." : undefined}>
                            <input type="password" value={editTokens.FALLBACK_API_KEY ?? ""} placeholder={code.tokensConfigured?.FALLBACK_API_KEY ? "Configured; enter a replacement" : "API key"} onChange={(event) => { setClearEditKeys((current) => ({ ...current, FALLBACK_API_KEY: false })); setEditTokens((current) => ({ ...(current ?? {}), FALLBACK_API_KEY: event.target.value })); }} />
                          </AdminField>
                          <AdminField label="MAIN_BASED_URL"><input value={editTokens.MAIN_BASED_URL ?? ""} onChange={(event) => setEditTokens((current) => ({ ...(current ?? {}), MAIN_BASED_URL: event.target.value }))} /></AdminField>
                          <AdminField label="FALLBACK_BASED_URL"><input value={editTokens.FALLBACK_BASED_URL ?? ""} onChange={(event) => setEditTokens((current) => ({ ...(current ?? {}), FALLBACK_BASED_URL: event.target.value }))} /></AdminField>
                        </div>
                        {code.tokensConfigured?.MAIN_BASED_URL_KEY || code.tokensConfigured?.FALLBACK_API_KEY ? <AdminButton tone={clearEditKeys.MAIN_BASED_URL_KEY || clearEditKeys.FALLBACK_API_KEY ? "danger" : "plain"} onClick={() => setClearEditKeys({
                          MAIN_BASED_URL_KEY: Boolean(code.tokensConfigured?.MAIN_BASED_URL_KEY) && !(clearEditKeys.MAIN_BASED_URL_KEY || clearEditKeys.FALLBACK_API_KEY),
                          FALLBACK_API_KEY: Boolean(code.tokensConfigured?.FALLBACK_API_KEY) && !(clearEditKeys.MAIN_BASED_URL_KEY || clearEditKeys.FALLBACK_API_KEY),
                        })}>{clearEditKeys.MAIN_BASED_URL_KEY || clearEditKeys.FALLBACK_API_KEY ? "Keep saved provider keys" : "Clear saved provider keys on save"}</AdminButton> : null}
                        <AdminButton tone="plain" onClick={() => { setClearEditKeys({ MAIN_BASED_URL_KEY: false, FALLBACK_API_KEY: false }); setEditTokens((current) => ({ MAIN_BASED_URL_KEY: currentSettingsValues.MAIN_BASED_URL_KEY || current?.MAIN_BASED_URL_KEY, FALLBACK_API_KEY: currentSettingsValues.FALLBACK_API_KEY || current?.FALLBACK_API_KEY, MAIN_BASED_URL: currentSettingsValues.MAIN_BASED_URL || current?.MAIN_BASED_URL, FALLBACK_BASED_URL: currentSettingsValues.FALLBACK_BASED_URL || current?.FALLBACK_BASED_URL })); }}>Use current global values</AdminButton>
                      </details>
                      <div className="admin-code-entry__editor-actions">
                        <AdminButton tone="plain" onClick={() => { setEditingCode(null); setEditTokens(null); setClearEditKeys({ MAIN_BASED_URL_KEY: false, FALLBACK_API_KEY: false }); setEditExpiry(""); setEditDurationHours(""); setEditMaxRedemptions(""); }}>Cancel</AdminButton>
                        <AdminButton tone="primary" disabled={loading || Number(editDurationHours) <= 0 || Number(editMaxRedemptions) < redemptions} onClick={() => void saveCode(code.code)}><Save size={14} /> Save code</AdminButton>
                      </div>
                    </div> : null}
                  </div>;
                })}
              </div>
            </section>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}

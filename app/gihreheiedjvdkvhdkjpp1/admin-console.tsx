"use client";

import Link from "next/link";
import { useState, useEffect, useCallback, useRef, type ReactNode } from "react";
import { Shield, Key, Plus, Trash2, Save, Crown, X, RefreshCw, CheckCircle, AlertTriangle, Clock, Maximize2, ChevronDown, RotateCcw, Eye, EyeOff, Zap, Database, ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";
import { PRIMARY_MODELS, FALLBACK_MODELS, DEFAULT_THINKING_EFFORT, type ThinkingEffort } from "@/lib/llm-providers";
import { PAID_CODE_MAX_LENGTH } from "@/lib/paid-codes";
import {
  isAdminAuthenticated,
  logoutAdmin,
} from "@/lib/paid-tier";
import {
  writeLocalMaintenance,
  clearLocalMaintenance,
  broadcastMaintenanceChange,
} from "@/lib/maintenance-client";





function HighlightedText({ text, find, activeIndex }: { text: string; find: string; activeIndex?: number }) {
  if (!find) return <>{text}</>;
  const segments: ReactNode[] = [];
  let rest = text;
  let key = 0;
  let pos = rest.indexOf(find);
  let matchNo = 0;
  while (pos !== -1) {
    if (pos > 0) segments.push(rest.slice(0, pos));
    const isActive = matchNo === activeIndex;
    segments.push(
      <mark
        key={key++}
        className={cn(
          "rounded-[2px] text-transparent",
          isActive ? "bg-amber-300 ring-1 ring-amber-200" : "bg-amber-400/50"
        )}
      >
        {find}
      </mark>
    );
    matchNo++;
    rest = rest.slice(pos + find.length);
    pos = rest.indexOf(find);
  }
  if (rest) segments.push(rest);
  return <>{segments}</>;
}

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
  redeemed: boolean;
  redeemedBy?: string | null;
  redeemedAt?: string | null;
};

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
  
  SYSTEM_PROMPT?: string;
  
  EXPERT_PROMPT?: string;
  
  CODING_PROMPT?: string;
  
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
  
  freeTierMessageLimit?: number;
  
  welcomeSubtitle?: string;
  
  showWelcomeSubtitle?: boolean;
  
  maintenanceMode?: boolean;
  
  maintenanceMessage?: string;
  
  showThinkingContext?: boolean;
};


const THINKING_EFFORTS: ReadonlyArray<string> = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];

const settingLabel = (key: string) =>
  key
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());





function EffortCombo({
  value,
  onChange,
  ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  ariaLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [open]);

  return (
    <div ref={rootRef} className="relative w-full">
      <div className="relative">
        <input
          type="text"
          value={value}
          aria-label={ariaLabel}
          onChange={(e) => {
            onChange(e.target.value.trim().toLowerCase());
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false);
          }}
          className="w-full bg-neutral-900 border border-neutral-800 rounded-xl pl-3.5 pr-11 py-2.5 text-sm text-neutral-100 font-mono placeholder-neutral-500 focus:outline-none focus:border-neutral-700 transition-all"
        />
        <button
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="absolute right-1 top-1 bottom-1 px-2 rounded-lg hover:bg-neutral-800 text-neutral-400 hover:text-neutral-200 transition-colors cursor-pointer"
          aria-label={`${ariaLabel ?? "effort"} options`}
        >
          <ChevronDown className={cn("w-4 h-4 text-neutral-400 transition-transform", open && "rotate-180")} />
        </button>
      </div>
      {open && (
        <div
          role="listbox"
          className="absolute z-30 mt-1 w-full rounded-xl border border-neutral-800 bg-neutral-900 shadow-2xl shadow-black/80 py-1 max-h-56 overflow-y-auto"
        >
          {THINKING_EFFORTS.map((opt) => (
            <button
              key={opt}
              type="button"
              role="option"
              aria-selected={opt === value}
              onClick={() => {
                onChange(opt);
                setOpen(false);
              }}
              className={cn(
                "w-full flex items-center justify-between px-3.5 py-2 text-left text-sm font-mono transition-colors",
                opt === value ? "text-white bg-neutral-800" : "text-neutral-400 hover:bg-neutral-800/60 hover:text-neutral-200"
              )}
            >
              <span>{opt}</span>
              {opt === value && <CheckCircle className="w-3.5 h-3.5 shrink-0 text-white" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}




function SelectDropdown({
  value,
  options,
  onChange,
  ariaLabel,
}: {
  value: string;
  options: readonly string[];
  onChange: (v: string) => void;
  ariaLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative w-full">
      <button
        type="button"
        role="listbox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => setOpen((o) => !o)}
        className="flex items-center justify-between w-full bg-neutral-900 border border-neutral-800 rounded-xl pl-3.5 pr-3 py-2.5 text-sm text-neutral-100 focus:outline-none focus:border-neutral-700 transition-all"
      >
        <span className={value ? "text-neutral-100" : "text-neutral-500"}>{value}</span>
        <ChevronDown className={cn("w-4 h-4 text-neutral-400 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div
          role="listbox"
          className="absolute z-30 mt-1 w-full rounded-xl border border-neutral-800 bg-neutral-900 shadow-2xl shadow-black/80 py-1 max-h-56 overflow-y-auto"
        >
          {options.map((opt) => (
            <button
              key={opt}
              type="button"
              role="option"
              aria-selected={opt === value}
              onClick={() => {
                onChange(opt);
                setOpen(false);
              }}
              className={cn(
                "w-full flex items-center justify-between px-3.5 py-2 text-left text-sm transition-colors",
                opt === value
                  ? "text-white bg-neutral-800"
                  : "text-neutral-400 hover:bg-neutral-800/60 hover:text-neutral-200"
              )}
            >
              <span>{opt}</span>
              {opt === value && <CheckCircle className="w-3.5 h-3.5 shrink-0 text-white" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function AdminPage() {
  // The server component gate (page.tsx) has already verified the admin
  // session cookie before this component is ever sent to the browser, so there
  // is no client-side login state to reconcile on mount.
  const [codes, setCodes] = useState<PaidCode[]>([]);

  const [settings, setSettings] = useState<GlobalSettings>({
    useFallbackAsPrimary: false,
    PRIMARY_MODELS: PRIMARY_MODELS,
    FALLBACK_MODELS: FALLBACK_MODELS,
    thinkEffort: {
      instant: DEFAULT_THINKING_EFFORT.instant,
      expert: DEFAULT_THINKING_EFFORT.expert,
      websearch: DEFAULT_THINKING_EFFORT.websearch,
      fileAnalysis: DEFAULT_THINKING_EFFORT.fileAnalysis,
      coding: DEFAULT_THINKING_EFFORT.coding,
    },
    freeTierMessageLimit: 20,
    welcomeSubtitle: "",
    showWelcomeSubtitle: false,
    maintenanceMode: false,
    maintenanceMessage: "",
    showThinkingContext: false,
  });
  const [envValues, setEnvValues] = useState({
    MAIN_BASED_URL_KEY: "",
    FALLBACK_API_KEY: "",
    SEARXNG_URL: "",
    SEARXNG_FALLBACK_URLS: "",
    SEARXNG_API_KEY: "",
    MAIN_BASED_URL: "",
    FALLBACK_BASED_URL: "",
  });

  
  const TEST_MODELS = ["instant", "expert", "coding", "websearch", "fileAnalysis"];
  const [testModel, setTestModel] = useState<string>("instant");
  const [testEffort, setTestEffort] = useState<string>("none");
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    model?: string;
    effort?: string;
    latencyMs?: number;
    replyLength?: number;
    replyPreview?: string;
    error?: string;
  } | null>(null);
  const [testLoading, setTestLoading] = useState(false);

  
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [resetCountdown, setResetCountdown] = useState(10);
  const resetTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const resetTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [currentEnvironmentInputs, setCurrentEnvironmentInputs] = useState({
    SEARXNG_URL: "",
    SEARXNG_FALLBACK_URLS: "",
    SEARXNG_API_KEY: "",
    PRIMARY_KEY: "",
    FALLBACK_KEY: "",
    PRIMARY_ENDPOINT: "",
    FALLBACK_ENDPOINT: "",
  });
  const [loading, setLoading] = useState(false);
  const savedSettingsRef = useRef<GlobalSettings | null>(null);
  const [maintenanceSaving, setMaintenanceSaving] = useState(false);
  const [refreshingCodes, setRefreshingCodes] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [secretsConfigured, setSecretsConfigured] = useState({
    MAIN_BASED_URL_KEY: false,
    FALLBACK_API_KEY: false,
    SEARXNG_API_KEY: false,
  });
  
  
  const [freeLimitText, setFreeLimitText] = useState("20");

  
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
  
  
  const [storageStatus, setStorageStatus] = useState<{
    mode: "redis-tcp" | "redis-rest" | "memory" | "local";
    configured: boolean;
    writable: boolean;
    degraded: boolean;
    persisting: boolean;
    probeError: string | null;
  } | null>(null);
  const expandedTextareaRef = useRef<HTMLTextAreaElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const lineNumbersRef = useRef<HTMLDivElement>(null);

  
  const syncBackdropScroll = () => {
    const ta = expandedTextareaRef.current;
    const bd = backdropRef.current;
    const ln = lineNumbersRef.current;
    if (ta && bd) {
      bd.scrollTop = ta.scrollTop;
      bd.scrollLeft = ta.scrollLeft;
    }
    if (ta && ln) {
      ln.scrollTop = ta.scrollTop;
    }
  };

  
  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    
    if (e.key === "Tab") {
      e.preventDefault();
      const ta = e.currentTarget;
      const { selectionStart, selectionEnd } = ta;
      const newText = ta.value.slice(0, selectionStart) + "  " + ta.value.slice(selectionEnd);
      ta.value = newText;
      ta.setSelectionRange(selectionStart + 2, selectionStart + 2);
      
      const event = new Event("change", { bubbles: true });
      ta.dispatchEvent(event);
    }
    
    if (e.ctrlKey && e.key === "f") {
      e.preventDefault();
      
      setTimeout(() => {
        const findInput = document.querySelector('input[placeholder="Text to find"]') as HTMLInputElement;
        if (findInput) findInput.focus();
      }, 0);
    }
    
    if (e.ctrlKey && e.key === "h") {
      e.preventDefault();
      const findInput = document.querySelector('input[placeholder="Text to find"]') as HTMLInputElement;
      if (findInput) findInput.focus();
    }
    
    if (e.ctrlKey && e.key === "g") {
      e.preventDefault();
      const lineInput = document.querySelector('input[placeholder="Line number"]') as HTMLInputElement;
      if (lineInput) lineInput.focus();
    }
    
    if (e.key === "Escape") {
      const ta = e.currentTarget;
      ta.setSelectionRange(ta.selectionStart, ta.selectionStart);
    }
  };

  
  const getActiveLineNumber = () => {
    const ta = expandedTextareaRef.current;
    if (!ta) return undefined;
    const { selectionStart } = ta;
    return ta.value.slice(0, selectionStart).split("\n").length;
  };

  
  const handleGoToLine = () => {
    if (!goToLineValue.trim()) return;
    const ta = expandedTextareaRef.current;
    if (!ta) return;
    const lineNum = Math.max(1, parseInt(goToLineValue.trim(), 10));
    const lines = ta.value.split("\n");
    const targetLine = Math.min(lineNum, lines.length);
    const start = lines.slice(0, targetLine - 1).join("\n").length + (targetLine > 1 ? 1 : 0);
    ta.setSelectionRange(start, start);
    const lh = parseFloat(getComputedStyle(ta).lineHeight) || 22;
    ta.scrollTop = Math.max(0, (targetLine - 1) * lh - ta.clientHeight / 2);
    syncBackdropScroll();
    ta.focus();
  };

  
  const promptText = settings.SYSTEM_PROMPT ?? "";
  const findMatches: number[] = (() => {
    if (!findText) return [];
    const out: number[] = [];
    let from = 0;
    let p = promptText.indexOf(findText, from);
    while (p !== -1) {
      out.push(p);
      from = p + findText.length;
      p = promptText.indexOf(findText, from);
    }
    return out;
  })();

  
  
  const goToMatch = (raw: number) => {
    if (findMatches.length === 0) return;
    const idx = ((raw % findMatches.length) + findMatches.length) % findMatches.length;
    const ta = expandedTextareaRef.current;
    if (!ta) return;
    const start = findMatches[idx];
    const end = start + findText.length;
    ta.focus();
    ta.setSelectionRange(start, end);
    const lineNum = promptText.slice(0, start).split("\n").length;
    const lh = parseFloat(getComputedStyle(ta).lineHeight) || 22;
    ta.scrollTop = Math.max(0, (lineNum - 1) * lh - ta.clientHeight / 2);
    syncBackdropScroll();
    setMatchIndex(idx);
  };

  
  useEffect(() => {
    setMatchIndex(-1);
  }, [findText]);

  
  useEffect(() => {
    if (expandScreen) requestAnimationFrame(syncBackdropScroll);
  }, [expandScreen, settings.SYSTEM_PROMPT]);

  
  useEffect(() => {
    if (expandScreen) {
      const originalOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => {
        document.body.style.overflow = originalOverflow;
      };
    }
  }, [expandScreen]);

  
  const generateLineNumbers = (text: string, activeLine?: number) => {
    
    
    const lines = text.length > 0 ? text.split("\n") : [""];
    const numLines = lines.length;
    return Array.from({ length: numLines }, (_, i) => {
      const lineNum = i + 1;
      return (
        <div
          key={i}
          className={cn(
            "select-none text-right pr-2 text-sm leading-relaxed border-r border-white/5",
            
            
            i === 0 ? "pt-4" : "",
            activeLine === lineNum ? "text-amber-400 font-medium" : "text-[#4a4d5a]"
          )}
        >
          {lineNum}
        </div>
      );
    });
  };

  
  const [newCode, setNewCode] = useState("");
  const [newDurationHours, setNewDurationHours] = useState("24");

  const generateRandomCode = () => {
    const duration = newDurationHours || "24";
    const durationTag = duration.replace(/[^A-Za-z0-9]/g, "") || "24";
    const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; 
    const numbers = '23456789'; 
    const alphabet = `${letters}${numbers}`;
    const values = new Uint32Array(16);
    window.crypto.getRandomValues(values);
    const randomPart = Array.from(values, (value) => alphabet[value % alphabet.length]).join("");
    return `NOVA-${durationTag}-${randomPart}`;
  };
  const [newMaxRedemptions, setNewMaxRedemptions] = useState("1");
  const [newBlockrunApiKey, setNewBlockrunApiKey] = useState("");
  const [newFallbackApiKey, setNewFallbackApiKey] = useState("");
  const [newBaseUrl, setNewBaseUrl] = useState("");
  const [newFallbackBaseUrl, setNewFallbackBaseUrl] = useState("");

  
  const [editingCode, setEditingCode] = useState<string | null>(null);
  const [editTokens, setEditTokens] = useState<{ MAIN_BASED_URL_KEY?: string; FALLBACK_API_KEY?: string; MAIN_BASED_URL?: string; FALLBACK_BASED_URL?: string } | null>(null);
  const [editExpiry, setEditExpiry] = useState("");
  const [editDurationHours, setEditDurationHours] = useState("");
  const [editMaxRedemptions, setEditMaxRedemptions] = useState("");

  const toDateTimeLocalValue = (value: string) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    const timezoneOffsetMs = date.getTimezoneOffset() * 60 * 1000;
    return new Date(date.getTime() - timezoneOffsetMs).toISOString().slice(0, 16);
  };

  const adminHeaders = (): Record<string, string> => ({ "Content-Type": "application/json" });

  const loadCodes = useCallback(async () => {
    setRefreshingCodes(true);
    try {
      const response = await fetch("/api/admin/codes", {
        cache: "no-store",
        headers: adminHeaders(),
      });
      const data = await response.json();

      if (!response.ok || !data.codes) {
        throw new Error(data.error || "Failed to load codes");
      }

      setCodes(data.codes);
    } catch {
      setMessage({ type: "error", text: "Failed to refresh codes" });
    } finally {
      setRefreshingCodes(false);
    }
  }, []);

  const buildCurrentEnvironmentInputs = (settings: GlobalSettings, env: typeof envValues) => ({
    SEARXNG_URL: settings.SEARXNG_URL || env.SEARXNG_URL || "",
    SEARXNG_FALLBACK_URLS: settings.SEARXNG_FALLBACK_URLS || env.SEARXNG_FALLBACK_URLS || "",
    SEARXNG_API_KEY: settings.SEARXNG_API_KEY || env.SEARXNG_API_KEY || "",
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
  });

  
  
  
  
  const handleResetEnvironmentValues = useCallback(() => {
    setCurrentEnvironmentInputs(buildCurrentEnvironmentInputs(settings, envValues));
  }, [settings, envValues]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [codesRes, settingsRes] = await Promise.all([
        fetch("/api/admin/codes", {
          cache: "no-store",
          headers: adminHeaders(),
        }),
        fetch("/api/admin/global-settings", {
          cache: "no-store",
          headers: adminHeaders(),
        }),
      ]);

      const codesData = await codesRes.json();
      const settingsData = await settingsRes.json();

      if (!codesRes.ok || !settingsRes.ok) {
        throw new Error(codesData.error || settingsData.error || "Failed to load data");
      }

      if (codesData.codes) setCodes(codesData.codes);
      if (settingsData.settings) {
        const loadedSettings = {
          ...settingsData.settings,
          useFallbackAsPrimary: Boolean(settingsData.settings.useFallbackAsPrimary),
          PRIMARY_MODELS: settingsData.settings.PRIMARY_MODELS ?? PRIMARY_MODELS,
          FALLBACK_MODELS: settingsData.settings.FALLBACK_MODELS ?? FALLBACK_MODELS,
          
          SYSTEM_PROMPT: settingsData.effectiveSystemPrompt ?? settingsData.settings.SYSTEM_PROMPT ?? "",
          EXPERT_PROMPT: settingsData.effectiveExpertPrompt ?? settingsData.settings.EXPERT_PROMPT ?? "",
          CODING_PROMPT: settingsData.effectiveCodingPrompt ?? settingsData.settings.CODING_PROMPT ?? "",
          INITIAL_CHAT_PROMPT: settingsData.settings.INITIAL_CHAT_PROMPT ?? "",
          freeTierMessageLimit:
            typeof settingsData.settings.freeTierMessageLimit === "number" &&
            settingsData.settings.freeTierMessageLimit >= 0
              ? settingsData.settings.freeTierMessageLimit
              : 20,
          welcomeSubtitle: settingsData.settings.welcomeSubtitle ?? "",
          showThinkingContext: Boolean(settingsData.settings.showThinkingContext),
          showWelcomeSubtitle: Boolean(settingsData.settings.showWelcomeSubtitle),
          maintenanceMode: Boolean(settingsData.settings.maintenanceMode),
          maintenanceMessage: settingsData.settings.maintenanceMessage ?? "",
        };
        setSettings(loadedSettings);
        savedSettingsRef.current = loadedSettings;
        setFreeLimitText(String(loadedSettings.freeTierMessageLimit ?? 20));
        setFileInitialPrompt(settingsData.fileInitialPrompt ?? "");
        setFileExpertPrompt(settingsData.fileExpertPrompt ?? "");
        setFileCodingPrompt(settingsData.fileCodingPrompt ?? "");
        setSecretsConfigured({
          MAIN_BASED_URL_KEY: Boolean(settingsData.secretsConfigured?.MAIN_BASED_URL_KEY),
          FALLBACK_API_KEY: Boolean(settingsData.secretsConfigured?.FALLBACK_API_KEY),
          SEARXNG_API_KEY: Boolean(settingsData.secretsConfigured?.SEARXNG_API_KEY),
        });
        setCurrentEnvironmentInputs(buildCurrentEnvironmentInputs(loadedSettings, settingsData.env ?? {
          MAIN_BASED_URL_KEY: "",
          FALLBACK_API_KEY: "",
          SEARXNG_URL: "",
          SEARXNG_FALLBACK_URLS: "",
          SEARXNG_API_KEY: "",
          MAIN_BASED_URL: "",
          FALLBACK_BASED_URL: "",
        }));
      }
      if (settingsData.env) {
        setEnvValues(settingsData.env);
      }
      if (typeof settingsData.fileInitialPrompt === "string") {
        setFileInitialPrompt(settingsData.fileInitialPrompt);
      }
      if (typeof settingsData.fileExpertPrompt === "string") {
        setFileExpertPrompt(settingsData.fileExpertPrompt);
      }
      if (typeof settingsData.fileCodingPrompt === "string") {
        setFileCodingPrompt(settingsData.fileCodingPrompt);
      }
    } catch {
      setMessage({ type: "error", text: "Failed to load data" });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  
  
  const loadStorageStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/storage-status", {
        cache: "no-store",
        headers: adminHeaders(),
      });
      if (res.ok) setStorageStatus(await res.json());
    } catch {
      
    }
  }, []);

  useEffect(() => {
    void loadStorageStatus();
  }, [loadStorageStatus]);

  const handleLogout = async () => {
    logoutAdmin();
    // Clear the HttpOnly session cookie; it is otherwise unreachable from JS.
    try {
      await fetch("/api/admin/logout", { method: "POST" });
    } finally {
      window.location.replace("/gihreheiedjvdkvhdkjpp1/login");
    }
  };

  
  const ENDPOINT_PATCH_KEYS = [
    "MAIN_BASED_URL_KEY",
    "FALLBACK_API_KEY",
    "SEARXNG_URL",
    "MAIN_BASED_URL",
    "FALLBACK_BASED_URL",
    "useFallbackAsPrimary",
  ];

  const validateSettingsFor = (candidate: GlobalSettings, patch: Record<string, unknown>): string | null => {
    
    if (ENDPOINT_PATCH_KEYS.some((k) => k in patch)) {
      
      const effectivePrimaryURL = candidate.useFallbackAsPrimary
        ? candidate.FALLBACK_BASED_URL
        : candidate.MAIN_BASED_URL;
      const effectiveFallbackURL = candidate.useFallbackAsPrimary
        ? candidate.MAIN_BASED_URL
        : candidate.FALLBACK_BASED_URL;

      const urlFields = [
        { label: "Primary endpoint", value: effectivePrimaryURL },
        { label: "Fallback endpoint", value: effectiveFallbackURL },
      ];

      for (const field of urlFields) {
        if (field.value && field.value.trim().length > 0) {
          try {
            new URL(field.value.trim());
          } catch {
            return `${field.label} must be a valid URL.`;
          }
        }
      }
    }

    if ("PRIMARY_MODELS" in patch || "FALLBACK_MODELS" in patch) {
      const modelMaps = [candidate.PRIMARY_MODELS, candidate.FALLBACK_MODELS];
      for (const map of modelMaps) {
        if (!map) continue;
        for (const [key, value] of Object.entries(map)) {
          if (typeof value !== "string") {
            return `Model mapping for ${key} must be a string.`;
          }
        }
      }
    }

    return null;
  };

  
  const saveGlobalSettings = async (
    patch: Partial<GlobalSettings> & Record<string, unknown>,
    opts?: { label?: string; successText?: string }
  ): Promise<boolean> => {
    const savedSettings = savedSettingsRef.current ?? settings;
    const changedPatch = Object.fromEntries(
      Object.entries(patch).filter(([key, value]) =>
        !(["MAIN_BASED_URL_KEY", "FALLBACK_API_KEY", "SEARXNG_API_KEY"].includes(key) && value === "") &&
        JSON.stringify((savedSettings as Record<string, unknown>)[key] ?? null) !==
        JSON.stringify(value ?? null)
      )
    ) as Partial<GlobalSettings> & Record<string, unknown>;

    if (Object.keys(changedPatch).length === 0) {
      setMessage({ type: "success", text: "No changes detected. Nothing was saved." });
      setTimeout(() => setMessage(null), 4000);
      return true;
    }

    const candidate = { ...settings, ...changedPatch };
    const validationError = validateSettingsFor(candidate, changedPatch as Record<string, unknown>);
    if (validationError) {
      setMessage({ type: "error", text: validationError });
      setTimeout(() => setMessage(null), 4000);
      return false;
    }

    let ok = false;
    setLoading(true);
    try {
      const res = await fetch("/api/admin/global-settings", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...adminHeaders(),
        },
        body: JSON.stringify({
          ...changedPatch,
        }),
      });
      const data = await res.json();
      if (data.success) {
        ok = true;
        const changedFields = Object.keys(changedPatch).map(settingLabel).join(", ");
        setMessage({
          type: "success",
          text: `${opts?.successText ?? "Settings updated successfully!"} Changed: ${changedFields}.`,
        });
        
        
        setSettings((s) => ({ ...s, ...changedPatch }));
        savedSettingsRef.current = { ...savedSettings, ...changedPatch };
        
        
        if ("maintenanceMode" in changedPatch || "maintenanceMessage" in changedPatch) {
          
          
          if (Boolean(changedPatch.maintenanceMode ?? settings.maintenanceMode)) {
            writeLocalMaintenance({ mode: true, message: String(changedPatch.maintenanceMessage ?? settings.maintenanceMessage ?? "") });
          } else {
            clearLocalMaintenance();
          }
          broadcastMaintenanceChange();
        }
      } else {
        setMessage({ type: "error", text: data.error || `Failed to update settings (${res.status} ${res.statusText}).` });
      }
    } catch (error) {
      setMessage({ type: "error", text: `Failed to update settings: ${error instanceof Error ? error.message : String(error)}` });
    } finally {
      setLoading(false);
      setTimeout(() => setMessage(null), 4000);
    }
    return ok;
  };

  const handleSetCurrentCodeTokens = () => {
    setNewBlockrunApiKey(currentSettingsValues.MAIN_BASED_URL_KEY);
    setNewFallbackApiKey(currentSettingsValues.FALLBACK_API_KEY);
    setNewBaseUrl(currentSettingsValues.MAIN_BASED_URL);
    setNewFallbackBaseUrl(currentSettingsValues.FALLBACK_BASED_URL);
  };

  const effectivePrimaryBaseURL = settings.useFallbackAsPrimary
    ? settings.FALLBACK_BASED_URL ?? ""
    : settings.MAIN_BASED_URL ?? "";
  const effectiveFallbackBaseURL = settings.useFallbackAsPrimary
    ? settings.MAIN_BASED_URL ?? ""
    : settings.FALLBACK_BASED_URL ?? "";
  const effectiveBlockrunApiKey = settings.useFallbackAsPrimary
    ? settings.FALLBACK_API_KEY ?? ""
    : settings.MAIN_BASED_URL_KEY ?? "";
  const effectiveFallbackApiKey = settings.useFallbackAsPrimary
    ? settings.MAIN_BASED_URL_KEY ?? ""
    : settings.FALLBACK_API_KEY ?? "";

  const isSystemPromptEmpty = !settings.SYSTEM_PROMPT || settings.SYSTEM_PROMPT.trim().length === 0;
  const isExpertPromptEmpty = !settings.EXPERT_PROMPT || settings.EXPERT_PROMPT.trim().length === 0;
  const isCodingPromptEmpty = !settings.CODING_PROMPT || settings.CODING_PROMPT.trim().length === 0;

  const handleSetCurrentEditTokens = () => {
    if (!editTokens) return;
    setEditTokens({
      MAIN_BASED_URL_KEY: currentSettingsValues.MAIN_BASED_URL_KEY || editTokens.MAIN_BASED_URL_KEY,
      FALLBACK_API_KEY: currentSettingsValues.FALLBACK_API_KEY || editTokens.FALLBACK_API_KEY,
      MAIN_BASED_URL: currentSettingsValues.MAIN_BASED_URL || editTokens.MAIN_BASED_URL,
      FALLBACK_BASED_URL: currentSettingsValues.FALLBACK_BASED_URL || editTokens.FALLBACK_BASED_URL,
    });
  };

  const handlePrimaryBaseURLChange = (value: string) => {
    setSettings((current) => {
      const next = current.useFallbackAsPrimary
        ? { ...current, FALLBACK_BASED_URL: value }
        : { ...current, MAIN_BASED_URL: value };
      setCurrentEnvironmentInputs((currentInputs) => ({
        ...currentInputs,
        PRIMARY_ENDPOINT: value,
      }));
      return next;
    });
  };

  const handleFallbackBaseURLChange = (value: string) => {
    setSettings((current) => {
      const next = current.useFallbackAsPrimary
        ? { ...current, MAIN_BASED_URL: value }
        : { ...current, FALLBACK_BASED_URL: value };
      setCurrentEnvironmentInputs((currentInputs) => ({
        ...currentInputs,
        FALLBACK_ENDPOINT: value,
      }));
      return next;
    });
  };

  const handlePrimaryApiKeyChange = (value: string) => {
    setSettings((current) => {
      const next = current.useFallbackAsPrimary
        ? { ...current, FALLBACK_API_KEY: value }
        : { ...current, MAIN_BASED_URL_KEY: value };
      setCurrentEnvironmentInputs((currentInputs) => ({
        ...currentInputs,
        PRIMARY_KEY: value,
      }));
      return next;
    });
  };

  const handleFallbackApiKeyChange = (value: string) => {
    setSettings((current) => {
      const next = current.useFallbackAsPrimary
        ? { ...current, MAIN_BASED_URL_KEY: value }
        : { ...current, FALLBACK_API_KEY: value };
      setCurrentEnvironmentInputs((currentInputs) => ({
        ...currentInputs,
        FALLBACK_KEY: value,
      }));
      return next;
    });
  };

  const handleSearxngUrlChange = (value: string) => {
    setSettings((current) => ({ ...current, SEARXNG_URL: value }));
    setCurrentEnvironmentInputs((currentInputs) => ({
      ...currentInputs,
      SEARXNG_URL: value,
    }));
  };

  const handleSearxngFallbackUrlsChange = (value: string) => {
    setSettings((current) => ({ ...current, SEARXNG_FALLBACK_URLS: value }));
    setCurrentEnvironmentInputs((currentInputs) => ({
      ...currentInputs,
      SEARXNG_FALLBACK_URLS: value,
    }));
  };

  const handleSearxngApiKeyChange = (value: string) => {
    setSettings((current) => ({ ...current, SEARXNG_API_KEY: value }));
    setCurrentEnvironmentInputs((currentInputs) => ({
      ...currentInputs,
      SEARXNG_API_KEY: value,
    }));
  };

  
  const handleRunTest = async () => {
    setTestLoading(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/admin/test", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...adminHeaders() },
        body: JSON.stringify({ model: testModel, effort: testEffort }),
      });
      const data = await res.json();
      setTestResult({
        ok: Boolean(data.ok),
        model: data.model,
        effort: data.effort,
        latencyMs: data.latencyMs,
        replyLength: data.replyLength,
        replyPreview: data.replyPreview,
        error: data.error,
      });
    } catch (err) {
      setTestResult({ ok: false, error: err instanceof Error ? err.message : String(err) });
    } finally {
      setTestLoading(false);
    }
  };

  
  const startResetCountdown = () => {
    setResetCountdown(10);
    setResetConfirmOpen(true);
    resetTimerRef.current = setInterval(() => {
      setResetCountdown((c) => {
        if (c <= 1) {
          if (resetTimerRef.current) clearInterval(resetTimerRef.current);
          resetTimerRef.current = null;
          void executeGlobalReset();
          return 0;
        }
        return c - 1;
      });
    }, 1000);
  };

  const cancelResetCountdown = () => {
    if (resetTimerRef.current) clearInterval(resetTimerRef.current);
    if (resetTimeoutRef.current) clearTimeout(resetTimeoutRef.current);
    resetTimerRef.current = null;
    resetTimeoutRef.current = null;
    setResetConfirmOpen(false);
  };

  const executeGlobalReset = async () => {
    setResetConfirmOpen(false);
    setLoading(true);
    try {
      
      const res = await fetch("/api/admin/global-settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...adminHeaders() },
        body: JSON.stringify({
          MAIN_BASED_URL_KEY: "",
          FALLBACK_API_KEY: "",
          MAIN_BASED_URL: "",
          FALLBACK_BASED_URL: "",
          useFallbackAsPrimary: false,
          PRIMARY_MODELS: PRIMARY_MODELS,
          FALLBACK_MODELS: FALLBACK_MODELS,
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
          label: "Global reset to factory defaults",
        }),
      });
      const data = await res.json();
      if (data.success) {
        setMessage({ type: "success", text: "All settings reset to factory defaults." });
        setSecretsConfigured({ MAIN_BASED_URL_KEY: false, FALLBACK_API_KEY: false, SEARXNG_API_KEY: false });
        
        setSettings((s) => ({
          ...s,
          MAIN_BASED_URL_KEY: "",
          FALLBACK_API_KEY: "",
          MAIN_BASED_URL: "",
          FALLBACK_BASED_URL: "",
          useFallbackAsPrimary: false,
          PRIMARY_MODELS: PRIMARY_MODELS,
          FALLBACK_MODELS: FALLBACK_MODELS,
          stringBasedChatHistory: false,
          autoDetectWebCookieModels: false,
          SYSTEM_PROMPT: "",
          EXPERT_PROMPT: "",
          CODING_PROMPT: "",
          INITIAL_CHAT_PROMPT: "",
          applyInitialPromptToEveryMessage: true,
          thinkEffort: {
            instant: DEFAULT_THINKING_EFFORT.instant,
            expert: DEFAULT_THINKING_EFFORT.expert,
            websearch: DEFAULT_THINKING_EFFORT.websearch,
            fileAnalysis: DEFAULT_THINKING_EFFORT.fileAnalysis,
            coding: DEFAULT_THINKING_EFFORT.coding,
          },
          thinkEffortDefaults: {},
          freeTierMessageLimit: 20,
          welcomeSubtitle: "",
          showWelcomeSubtitle: false,
          maintenanceMode: false,
          maintenanceMessage: "",
          showThinkingContext: false,
        }));
      } else {
        setMessage({ type: "error", text: data.error || "Failed to reset settings" });
      }
    } catch (err) {
      setMessage({ type: "error", text: `Failed to reset: ${err instanceof Error ? err.message : String(err)}` });
    } finally {
      setLoading(false);
      setTimeout(() => setMessage(null), 4000);
    }
  };

  const MODEL_KEYS = ["instant", "expert", "websearch", "fileAnalysis", "coding"] as const;
  type ModelKey = (typeof MODEL_KEYS)[number];

  
  
  
  
  
  type EffortValue = "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
  const [allDefaultSnapshot, setAllDefaultSnapshot] = useState<Record<string, EffortValue> | null>(null);

  const setThinkEffort = useCallback((key: string, raw: string) => {
    setSettings((s) => {
      if (raw === "") {
        const merged = { ...(s.thinkEffort ?? {}) };
        delete merged[key];
        return { ...s, thinkEffort: merged };
      }
      return { ...s, thinkEffort: { ...(s.thinkEffort ?? {}), [key]: raw as EffortValue } };
    });
  }, []);

  const handleSetAllAsDefault = () => {
    setSettings((s) => {
      setAllDefaultSnapshot({ ...(s.thinkEffortDefaults ?? {}) });
      const next: Record<string, EffortValue> = {};
      for (const key of MODEL_KEYS) {
        next[key] = (
          s.thinkEffort?.[key] ??
          s.thinkEffortDefaults?.[key] ??
          DEFAULT_THINKING_EFFORT[key]
        ) as EffortValue;
      }
      return { ...s, thinkEffortDefaults: next };
    });
  };

  const handleUndoAllDefault = () => {
    if (!allDefaultSnapshot) return;
    setSettings((s) => ({ ...s, thinkEffortDefaults: { ...allDefaultSnapshot } }));
    setAllDefaultSnapshot(null);
  };


  const effectivePrimaryModels = settings.useFallbackAsPrimary
    ? settings.FALLBACK_MODELS ?? FALLBACK_MODELS
    : settings.PRIMARY_MODELS ?? PRIMARY_MODELS;
  const effectiveFallbackModels = settings.useFallbackAsPrimary
    ? settings.PRIMARY_MODELS ?? PRIMARY_MODELS
    : settings.FALLBACK_MODELS ?? FALLBACK_MODELS;

  const currentSettingsValues = {
    SEARXNG_URL: settings.SEARXNG_URL || envValues.SEARXNG_URL || "",
    SEARXNG_FALLBACK_URLS: settings.SEARXNG_FALLBACK_URLS || envValues.SEARXNG_FALLBACK_URLS || "",
    SEARXNG_API_KEY: settings.SEARXNG_API_KEY || envValues.SEARXNG_API_KEY || "",
    MAIN_BASED_URL_KEY: settings.useFallbackAsPrimary
      ? settings.FALLBACK_API_KEY || envValues.FALLBACK_API_KEY || ""
      : settings.MAIN_BASED_URL_KEY || envValues.MAIN_BASED_URL_KEY || "",
    FALLBACK_API_KEY: settings.useFallbackAsPrimary
      ? settings.MAIN_BASED_URL_KEY || envValues.MAIN_BASED_URL_KEY || ""
      : settings.FALLBACK_API_KEY || envValues.FALLBACK_API_KEY || "",
    MAIN_BASED_URL: settings.useFallbackAsPrimary
      ? settings.FALLBACK_BASED_URL || envValues.FALLBACK_BASED_URL || ""
      : settings.MAIN_BASED_URL || envValues.MAIN_BASED_URL || "",
    FALLBACK_BASED_URL: settings.useFallbackAsPrimary
      ? settings.MAIN_BASED_URL || envValues.MAIN_BASED_URL || ""
      : settings.FALLBACK_BASED_URL || envValues.FALLBACK_BASED_URL || "",
  };
  const activeCodeCount = codes.filter(
    (code) => !code.expiresAt || new Date(code.expiresAt) > new Date()
  ).length;
  const redeemedCodeCount = codes.reduce(
    (total, code) => total + (code.redemptionCount ?? (code.redeemed ? 1 : 0)),
    0
  );

  const setEffectivePrimaryModel = (key: ModelKey, value: string) => {
    if (settings.useFallbackAsPrimary) {
      setSettings((current) => ({
        ...current,
        FALLBACK_MODELS: {
          ...(current.FALLBACK_MODELS ?? FALLBACK_MODELS),
          [key]: value,
        },
      }));
    } else {
      setSettings((current) => ({
        ...current,
        PRIMARY_MODELS: {
          ...(current.PRIMARY_MODELS ?? PRIMARY_MODELS),
          [key]: value,
        },
      }));
    }
  };

  const setEffectiveFallbackModel = (key: ModelKey, value: string) => {
    if (settings.useFallbackAsPrimary) {
      setSettings((current) => ({
        ...current,
        PRIMARY_MODELS: {
          ...(current.PRIMARY_MODELS ?? PRIMARY_MODELS),
          [key]: value,
        },
      }));
    } else {
      setSettings((current) => ({
        ...current,
        FALLBACK_MODELS: {
          ...(current.FALLBACK_MODELS ?? FALLBACK_MODELS),
          [key]: value,
        },
      }));
    }
  };

  const resetPrimaryModelsToDefault = () => {
    if (settings.useFallbackAsPrimary) {
      setSettings((current) => ({
        ...current,
        FALLBACK_MODELS: FALLBACK_MODELS,
      }));
    } else {
      setSettings((current) => ({
        ...current,
        PRIMARY_MODELS: PRIMARY_MODELS,
      }));
    }
  };

  const resetFallbackModelsToDefault = () => {
    if (settings.useFallbackAsPrimary) {
      setSettings((current) => ({
        ...current,
        PRIMARY_MODELS: PRIMARY_MODELS,
      }));
    } else {
      setSettings((current) => ({
        ...current,
        FALLBACK_MODELS: FALLBACK_MODELS,
      }));
    }
  };

  const handleAddCode = async () => {
    const durationHours = Number(newDurationHours);
    const maxRedemptions = Number(newMaxRedemptions);
    if (!newCode.trim() || !Number.isFinite(durationHours) || durationHours <= 0 || !Number.isInteger(maxRedemptions) || maxRedemptions <= 0) {
      setMessage({ type: "error", text: "Code, duration, and maximum redemptions are required" });
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/admin/codes", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...adminHeaders(),
        },
        body: JSON.stringify({
          code: newCode.trim(),
          durationMinutes: Math.round(durationHours * 60),
          maxRedemptions,
          tokens: {
            MAIN_BASED_URL_KEY: newBlockrunApiKey,
            FALLBACK_API_KEY: newFallbackApiKey,
            MAIN_BASED_URL: newBaseUrl,
            FALLBACK_BASED_URL: newFallbackBaseUrl,
          },
        }),
      });

      const data = await res.json();
      if (data.success) {
        setMessage({ type: "success", text: "Code created successfully!" });
        setCodes((currentCodes) => [...currentCodes, data.code]);
        setNewCode("");
        setNewDurationHours("24");
        setNewMaxRedemptions("1");
        setNewBlockrunApiKey("");
        setNewFallbackApiKey("");
        setNewBaseUrl("");
        setNewFallbackBaseUrl("");
      } else {
        setMessage({ type: "error", text: data.error || "Failed to create code" });
      }
    } catch {
      setMessage({ type: "error", text: "Failed to create code" });
    } finally {
      setLoading(false);
      setTimeout(() => setMessage(null), 4000);
    }
  };

  const handleDeleteCode = async (code: string) => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/codes", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          ...adminHeaders(),
        },
        body: JSON.stringify({ code }),
      });
      const data = await res.json();
      if (data.success) {
        setMessage({ type: "success", text: "Code deleted" });
        setCodes((currentCodes) => currentCodes.filter((item) => item.code !== code));
      } else {
        setMessage({ type: "error", text: data.error || "Failed to delete code" });
      }
    } catch {
      setMessage({ type: "error", text: "Failed to delete code" });
    } finally {
      setLoading(false);
      setTimeout(() => setMessage(null), 4000);
    }
  };

  const handleResetCode = async (code: string) => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/codes", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...adminHeaders(),
        },
        body: JSON.stringify({
          code,
          redeemed: false,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setMessage({ type: "success", text: `Code "${code}" has been reset!` });
        setCodes((currentCodes) => currentCodes.map((item) => (
          item.code === code ? data.code : item
        )));
      } else {
        setMessage({ type: "error", text: data.error || "Failed to reset code" });
      }
    } catch {
      setMessage({ type: "error", text: "Failed to reset code" });
    } finally {
      setLoading(false);
      setTimeout(() => setMessage(null), 4000);
    }
  };

  const handleEditCode = async (code: string) => {
    const durationHours = Number(editDurationHours);
    const maxRedemptions = Number(editMaxRedemptions);
    if (!editTokens || !Number.isFinite(durationHours) || durationHours <= 0 || !Number.isInteger(maxRedemptions) || maxRedemptions <= 0) return;
    setLoading(true);
    try {
      const res = await fetch("/api/admin/codes", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...adminHeaders(),
        },
        body: JSON.stringify({
          code,
          durationMinutes: Math.round(durationHours * 60),
          maxRedemptions,
          ...(editExpiry ? { expiresAt: new Date(editExpiry).toISOString() } : {}),
          tokens: editTokens,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setMessage({ type: "success", text: "Code updated!" });
        setCodes((currentCodes) => currentCodes.map((item) => (
          item.code === code ? data.code : item
        )));
        setEditingCode(null);
        setEditTokens(null);
        setEditExpiry("");
        setEditDurationHours("");
        setEditMaxRedemptions("");
      } else {
        setMessage({ type: "error", text: data.error || "Failed to update code" });
      }
    } catch {
      setMessage({ type: "error", text: "Failed to update code" });
    } finally {
      setLoading(false);
      setTimeout(() => setMessage(null), 4000);
    }
  };

  return (
    <div className="admin-control-room min-h-screen bg-[#090a0f] text-neutral-100 selection:bg-neutral-800">
      
      {expandScreen && (
        <div
          className="fixed inset-0 z-[100] flex flex-col bg-[#090a0f]"
          style={{ position: "fixed" }}
          onClick={() => setExpandScreen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="System Prompt Expanded Editor"
        >
          <div
            className="relative flex h-screen flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            
            <div className="flex items-center justify-between border-b border-neutral-800 px-6 py-4 flex-shrink-0 bg-neutral-900/60 backdrop-blur-md">
              <div className="flex items-center gap-3">
                <p className="text-sm font-semibold text-white">System Prompt — Fullscreen Editor</p>
                <span className={cn(
                  "rounded-md border px-2 py-0.5 text-[10px] font-mono",
                  isSystemPromptEmpty ? "border-neutral-800 bg-neutral-900 text-neutral-400" : "border-neutral-700 bg-neutral-800 text-neutral-200"
                )}>
                  {isSystemPromptEmpty ? "Default (Not Set)" : "Custom Override"}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setExpandScreen(false)}
                className="rounded-lg bg-neutral-900 border border-neutral-800 p-2 text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-white"
                aria-label="Close expanded editor"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            
            <div className="space-y-3 border-b border-neutral-800 px-6 py-3.5 flex-shrink-0 bg-neutral-900/30">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex flex-1 gap-2">
                  <input
                    type="text"
                    value={findText}
                    onChange={(e) => setFindText(e.target.value)}
                    className="flex-1 rounded-xl border border-neutral-800 bg-neutral-950 px-3.5 py-2 font-mono text-xs text-neutral-100 placeholder-neutral-500 focus:border-neutral-600 focus:outline-none"
                    placeholder="Find (Ctrl+F)..."
                  />
                </div>
                <div className="flex flex-1 gap-2">
                  <input
                    type="text"
                    value={replaceText}
                    onChange={(e) => setReplaceText(e.target.value)}
                    className="flex-1 rounded-xl border border-neutral-800 bg-neutral-950 px-3.5 py-2 font-mono text-xs text-neutral-100 placeholder-neutral-500 focus:border-neutral-600 focus:outline-none"
                    placeholder="Replace (Ctrl+H)..."
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (!findText) return;
                    const current = settings.SYSTEM_PROMPT ?? "";
                    setSettings((s) => ({ ...s, SYSTEM_PROMPT: current.split(findText).join(replaceText) }));
                  }}
                  disabled={!findText}
                  className="rounded-xl bg-white hover:bg-neutral-200 text-black px-4 py-2 text-xs font-semibold transition-all active:scale-95 disabled:opacity-40"
                >
                  Replace All
                </button>
                <div className="flex items-center gap-1.5 bg-neutral-900 border border-neutral-800 rounded-xl p-1">
                  <button
                    type="button"
                    onClick={() => goToMatch(matchIndex - 1)}
                    disabled={!findText}
                    className="rounded-lg px-2.5 py-1 text-xs font-medium text-neutral-300 transition-colors hover:bg-neutral-800 disabled:opacity-40"
                    aria-label="Previous match"
                  >
                    Prev
                  </button>
                  <span className="text-[11px] text-neutral-400 font-mono px-1">
                    {findText
                      ? `${findMatches.length ? matchIndex + 1 : 0}/${findMatches.length}`
                      : "0/0"}
                  </span>
                  <button
                    type="button"
                    onClick={() => goToMatch(matchIndex + 1)}
                    disabled={!findText}
                    className="rounded-lg px-2.5 py-1 text-xs font-medium text-neutral-300 transition-colors hover:bg-neutral-800 disabled:opacity-40"
                    aria-label="Next match"
                  >
                    Next
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2 p-1 rounded-xl bg-neutral-900 border border-neutral-800">
                  <span className="text-[11px] text-neutral-400 ml-2">Go to line</span>
                  <input
                    type="number"
                    min="1"
                    value={goToLineValue}
                    onChange={(e) => setGoToLineValue(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && handleGoToLine()}
                    className="w-16 rounded-lg border border-neutral-800 bg-neutral-950 px-2 py-1 font-mono text-xs text-neutral-100 placeholder-neutral-500 focus:border-neutral-600 focus:outline-none"
                    placeholder="Line"
                  />
                  <button
                    type="button"
                    onClick={handleGoToLine}
                    className="px-2.5 py-1 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-xs font-medium text-neutral-200 transition-colors"
                  >
                    Go
                  </button>
                </div>
                <div className="flex items-center gap-4 text-xs text-neutral-400 border-l border-neutral-800 pl-3">
                  <label className="flex items-center gap-2 cursor-pointer hover:text-neutral-200 transition-colors">
                    <input
                      type="checkbox"
                      checked={showLineNumbers}
                      onChange={(e) => setShowLineNumbers(e.target.checked)}
                      className="rounded border-neutral-700 bg-neutral-900 text-white w-3.5 h-3.5 accent-neutral-200"
                    />
                    Line numbers
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer hover:text-neutral-200 transition-colors">
                    <input
                      type="checkbox"
                      checked={wrapLines}
                      onChange={(e) => setWrapLines(e.target.checked)}
                      className="rounded border-neutral-700 bg-neutral-900 text-white w-3.5 h-3.5 accent-neutral-200"
                    />
                    Word wrap
                  </label>
                </div>
              </div>
            </div>

            <div className="relative flex-1 overflow-hidden min-h-0 bg-neutral-950">
              {showLineNumbers && (
                <div
                  ref={lineNumbersRef}
                  className="absolute left-0 top-0 bottom-0 w-12 bg-neutral-900/60 border-r border-neutral-800 flex flex-col overflow-hidden pointer-events-none z-10 select-none"
                >
                  {generateLineNumbers(settings.SYSTEM_PROMPT ?? "", getActiveLineNumber())}
                </div>
              )}
              <div
                ref={backdropRef}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap break-words p-5 font-mono text-sm leading-relaxed text-transparent"
              >
                <HighlightedText text={settings.SYSTEM_PROMPT ?? ""} find={findText} activeIndex={matchIndex} />
              </div>
              <textarea
                ref={expandedTextareaRef}
                value={settings.SYSTEM_PROMPT ?? ""}
                onChange={(e) => setSettings((s) => ({ ...s, SYSTEM_PROMPT: e.target.value }))}
                onScroll={syncBackdropScroll}
                onKeyDown={handleEditorKeyDown}
                spellCheck={false}
                className="absolute inset-0 h-full w-full resize-none whitespace-pre-wrap break-words border-0 bg-transparent p-5 font-mono text-sm leading-relaxed text-neutral-100 caret-white outline-none placeholder-neutral-600 focus:outline-none"
                style={{ 
                  paddingLeft: showLineNumbers ? "56px" : "20px",
                  whiteSpace: wrapLines ? "pre-wrap" : "pre" 
                }}
                placeholder="Enter the system prompt…"
              />
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-neutral-800 px-6 py-4 flex-shrink-0 bg-neutral-900/60 backdrop-blur-md">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setSettings((s) => ({ ...s, SYSTEM_PROMPT: "" }))}
                  className="px-3.5 py-2 rounded-xl bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-xs font-medium text-neutral-300 transition-colors"
                >
                  Clear
                </button>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs text-neutral-500 font-mono">{(settings.SYSTEM_PROMPT ?? "").length} chars</span>
                <button
                  type="button"
                  onClick={() =>
                    saveGlobalSettings(
                      { SYSTEM_PROMPT: settings.SYSTEM_PROMPT ?? "" },
                      { label: "Update system prompt", successText: "System prompt applied!" }
                    )
                  }
                  disabled={loading}
                  className="rounded-xl bg-white px-5 py-2 text-xs font-semibold text-black transition-all active:scale-95 hover:bg-neutral-200 disabled:opacity-40"
                >
                  Save System Prompt
                </button>
                <button
                  type="button"
                  onClick={() => setExpandScreen(false)}
                  className="rounded-xl bg-neutral-900 border border-neutral-800 px-4 py-2 text-xs font-medium text-neutral-300 transition-all hover:bg-neutral-800 hover:text-white"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      
      <header className="sticky top-0 z-40 bg-[#090a0f]/90 backdrop-blur-md border-b border-neutral-800/80 px-6 sm:px-12 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-neutral-400 hover:text-white border border-neutral-800 text-xs font-medium transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Chat</span>
          </Link>
          <div className="h-4 w-px bg-neutral-800 hidden sm:block" />
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-widest text-neutral-400 hidden sm:inline-block">
              NOVA Control Room
            </span>
            <span className="px-2 py-0.5 rounded bg-neutral-800 border border-neutral-700/60 text-neutral-300 text-[10px] font-mono">
              ADMIN
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <nav className="hidden md:flex items-center gap-1 rounded-xl border border-neutral-800 bg-neutral-900/60 p-1" aria-label="Admin sections">
            <a href="#runtime" className="rounded-lg px-3 py-1.5 text-xs font-medium text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-white">Runtime</a>
            <a href="#paid-codes" className="rounded-lg px-3 py-1.5 text-xs font-medium text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-white">Paid Codes</a>
          </nav>
          <button
            type="button"
            onClick={loadCodes}
            disabled={refreshingCodes}
            className="p-2 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800/80 transition-colors disabled:opacity-40"
            data-tooltip="Refresh code list"
            aria-label="Refresh code list"
          >
            <RefreshCw className={cn("w-4 h-4", refreshingCodes && "animate-spin")} />
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="rounded-lg border border-neutral-800 bg-neutral-900 px-3 py-1.5 text-xs font-medium text-neutral-300 transition-colors hover:bg-neutral-800 hover:text-white"
          >
            Logout
          </button>
        </div>
      </header>

      {message && (
        <div
          className={cn(
            "fixed right-4 top-20 z-50 w-[min(34rem,calc(100vw-2rem))] border px-4 py-3 shadow-2xl backdrop-blur-md",
            message.type === "success"
              ? "border-emerald-500/30 bg-[#101915]/95 text-emerald-300"
              : "border-rose-500/40 bg-[#1b1013]/95 text-rose-300"
          )}
          role="status"
          aria-live="polite"
        >
          <div className="flex items-start gap-3">
            {message.type === "success" ? (
              <CheckCircle className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            )}
            <p className="min-w-0 text-xs leading-relaxed">{message.text}</p>
            <button
              type="button"
              onClick={() => setMessage(null)}
              className="ml-auto min-h-0 shrink-0 border-0 bg-transparent p-0 text-neutral-500 hover:text-white"
              aria-label="Dismiss notification"
            >
              <span aria-hidden="true">×</span>
            </button>
          </div>
        </div>
      )}

      <main className="max-w-6xl w-full mx-auto px-4 sm:px-8 py-8 sm:py-10 space-y-8">
        <div className="space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-md bg-neutral-900 border border-neutral-800 text-neutral-300 text-xs font-mono">
            <span>ADMINISTRATION</span>
            <span>•</span>
            <span>CONTROL ROOM</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
            System & Runtime Management
          </h1>
          <p className="text-sm text-neutral-400 max-w-2xl leading-relaxed">
            Configure live endpoints, provider credentials, model routing, system instructions, and paid access tokens.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="border-y border-neutral-800 bg-neutral-900/30 p-3">
            <p className="text-xs font-medium uppercase tracking-wider text-neutral-400">Active Codes</p>
            <p className="mt-2 text-2xl font-bold tracking-tight text-white">{activeCodeCount}</p>
          </div>
          <div className="border-y border-neutral-800 bg-neutral-900/30 p-3">
            <p className="text-xs font-medium uppercase tracking-wider text-neutral-400">Redemptions</p>
            <p className="mt-2 text-2xl font-bold tracking-tight text-white">{redeemedCodeCount}</p>
          </div>
          <div className="border-y border-neutral-800 bg-neutral-900/30 p-3">
            <p className="text-xs font-medium uppercase tracking-wider text-neutral-400">Storage Mode</p>
            <p className={cn("mt-2 text-sm font-semibold font-mono", storageStatus?.persisting || (storageStatus?.mode as string | undefined) === "local" ? "text-emerald-400" : "text-red-400")}>
              {(storageStatus?.mode as string | undefined) === "local" ? "LOCAL PERSIST" : storageStatus?.persisting ? "REDIS PERSIST" : "IN-MEMORY ONLY"}
            </p>
          </div>
          <div className="border-y border-neutral-800 bg-neutral-900/30 p-3">
            <p className="text-xs font-medium uppercase tracking-wider text-neutral-400">Maintenance</p>
            <p className={cn("mt-2 text-sm font-semibold font-mono", settings.maintenanceMode ? "text-amber-400" : "text-emerald-400")}>
              {settings.maintenanceMode ? "ENABLED" : "OPERATIONAL"}
            </p>
          </div>
        </div>

        <section id="runtime" className="space-y-4 scroll-mt-24">
          <div className="flex items-center justify-between border-b border-neutral-800 pb-3">
            <div className="flex items-center gap-2">
              <Key className="w-4 h-4 text-neutral-400" />
              <h2 className="text-sm font-semibold uppercase tracking-wider text-neutral-400">
                Runtime Configuration
              </h2>
            </div>
          </div>

          <div className="space-y-5">
            <div className="grid gap-4 lg:grid-cols-2">
            <div className="bg-neutral-900/45 border-y border-neutral-800 py-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold tracking-tight text-white">System Prompt</p>
                  <p className="text-xs text-neutral-400 mt-0.5">Live runtime editor — applied on next chat request.</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className={cn(
                    "px-2.5 py-1 rounded-md text-[10px] font-mono font-medium",
                    isSystemPromptEmpty ? "bg-neutral-900 text-neutral-500 border border-neutral-800" : "bg-neutral-800 text-neutral-200 border border-neutral-700"
                  )}>
                    {isSystemPromptEmpty ? "Default" : "Custom Override"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setExpandScreen(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-xs font-medium text-neutral-200 transition-colors"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    Fullscreen
                  </button>
                </div>
              </div>

              <textarea
                value={settings.SYSTEM_PROMPT ?? ""}
                onChange={(e) => setSettings((s) => ({ ...s, SYSTEM_PROMPT: e.target.value }))}
                rows={6}
                spellCheck={false}
                className="w-full bg-neutral-950 border border-neutral-800 rounded-xl p-4 text-xs text-neutral-200 font-mono placeholder-neutral-600 focus:outline-none focus:border-neutral-600 transition-all resize-y leading-relaxed"
                placeholder="Enter the system prompt…"
              />
              <div className="flex items-center justify-between pt-1">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setSettings((s) => ({ ...s, SYSTEM_PROMPT: "" }))}
                    className="px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-xs font-medium text-neutral-300 transition-colors"
                  >
                    Clear
                  </button>
                  <span className="text-xs text-neutral-500 font-mono">{(settings.SYSTEM_PROMPT ?? "").length} characters</span>
                </div>
                <button
                  type="button"
                  onClick={() => saveGlobalSettings({ SYSTEM_PROMPT: settings.SYSTEM_PROMPT ?? "" }, { label: "Update system prompt", successText: "System prompt applied!" })}
                  disabled={loading}
                  className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-neutral-200 text-black text-xs font-semibold transition-all active:scale-95 disabled:opacity-40"
                >
                  <Save className="w-3.5 h-3.5" />
                  Apply Prompt
                </button>
              </div>
            </div>

            <div className="bg-neutral-900/45 border-y border-neutral-800 py-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold tracking-tight text-white">Expert Mode Prompt</p>
                  <p className="text-xs text-neutral-400 mt-0.5">Appended below the system prompt when the Expert model is selected. Clear the field to fall back to the default file.</p>
                </div>
                <span className={cn(
                  "px-2.5 py-1 rounded-md text-[10px] font-mono font-medium",
                  isExpertPromptEmpty ? "bg-neutral-900 text-neutral-500 border border-neutral-800" : "bg-neutral-800 text-neutral-200 border border-neutral-700"
                )}>
                  {isExpertPromptEmpty ? "Default" : "Custom Override"}
                </span>
              </div>

              <textarea
                value={settings.EXPERT_PROMPT ?? ""}
                onChange={(e) => setSettings((s) => ({ ...s, EXPERT_PROMPT: e.target.value }))}
                rows={6}
                spellCheck={false}
                className="w-full bg-neutral-950 border border-neutral-800 rounded-xl p-4 text-xs text-neutral-200 font-mono placeholder-neutral-600 focus:outline-none focus:border-neutral-600 transition-all resize-y leading-relaxed"
                placeholder="Enter the expert mode prompt…"
              />
              <div className="flex items-center justify-between pt-1 flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSettings((s) => ({ ...s, EXPERT_PROMPT: fileExpertPrompt }))}
                    disabled={!fileExpertPrompt}
                    className="px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-xs font-medium text-neutral-300 transition-colors disabled:opacity-40"
                  >
                    Load File Default
                  </button>
                  <button
                    type="button"
                    onClick={() => setSettings((s) => ({ ...s, EXPERT_PROMPT: "" }))}
                    className="px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-xs font-medium text-neutral-300 transition-colors"
                  >
                    Clear
                  </button>
                  <span className="text-xs text-neutral-500 font-mono">{(settings.EXPERT_PROMPT ?? "").length} chars</span>
                </div>
                <button
                  type="button"
                  onClick={() => saveGlobalSettings({ EXPERT_PROMPT: settings.EXPERT_PROMPT ?? "" }, { label: "Update expert mode prompt", successText: "Expert mode prompt applied!" })}
                  disabled={loading}
                  className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-neutral-200 text-black text-xs font-semibold transition-all active:scale-95 disabled:opacity-40"
                >
                  <Save className="w-3.5 h-3.5" />
                  Apply
                </button>
              </div>
            </div>

            <div className="bg-neutral-900/45 border-y border-neutral-800 py-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold tracking-tight text-white">Coding Mode Prompt</p>
                  <p className="text-xs text-neutral-400 mt-0.5">Appended below the system prompt when the Coding model is selected. Clear the field to fall back to the default file.</p>
                </div>
                <span className={cn(
                  "px-2.5 py-1 rounded-md text-[10px] font-mono font-medium",
                  isCodingPromptEmpty ? "bg-neutral-900 text-neutral-500 border border-neutral-800" : "bg-neutral-800 text-neutral-200 border border-neutral-700"
                )}>
                  {isCodingPromptEmpty ? "Default" : "Custom Override"}
                </span>
              </div>

              <textarea
                value={settings.CODING_PROMPT ?? ""}
                onChange={(e) => setSettings((s) => ({ ...s, CODING_PROMPT: e.target.value }))}
                rows={6}
                spellCheck={false}
                className="w-full bg-neutral-950 border border-neutral-800 rounded-xl p-4 text-xs text-neutral-200 font-mono placeholder-neutral-600 focus:outline-none focus:border-neutral-600 transition-all resize-y leading-relaxed"
                placeholder="Enter the coding mode prompt…"
              />
              <div className="flex items-center justify-between pt-1 flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSettings((s) => ({ ...s, CODING_PROMPT: fileCodingPrompt }))}
                    disabled={!fileCodingPrompt}
                    className="px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-xs font-medium text-neutral-300 transition-colors disabled:opacity-40"
                  >
                    Load File Default
                  </button>
                  <button
                    type="button"
                    onClick={() => setSettings((s) => ({ ...s, CODING_PROMPT: "" }))}
                    className="px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-xs font-medium text-neutral-300 transition-colors"
                  >
                    Clear
                  </button>
                  <span className="text-xs text-neutral-500 font-mono">{(settings.CODING_PROMPT ?? "").length} chars</span>
                </div>
                <button
                  type="button"
                  onClick={() => saveGlobalSettings({ CODING_PROMPT: settings.CODING_PROMPT ?? "" }, { label: "Update coding mode prompt", successText: "Coding mode prompt applied!" })}
                  disabled={loading}
                  className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-neutral-200 text-black text-xs font-semibold transition-all active:scale-95 disabled:opacity-40"
                >
                  <Save className="w-3.5 h-3.5" />
                  Apply
                </button>
              </div>
            </div>

            <div className="bg-neutral-900/45 border-y border-neutral-800 py-4 space-y-3">
              <div>
                <p className="text-sm font-semibold tracking-tight text-white">Initial Chat Prompt</p>
                <p className="text-xs text-neutral-400 mt-0.5">Appended to the system prompt. Clear the field to fall back to the default file.</p>
              </div>

              <textarea
                value={settings.INITIAL_CHAT_PROMPT ?? ""}
                onChange={(e) => setSettings((s) => ({ ...s, INITIAL_CHAT_PROMPT: e.target.value }))}
                rows={5}
                spellCheck={false}
                className="w-full bg-neutral-950 border border-neutral-800 rounded-xl p-4 text-xs text-neutral-200 font-mono placeholder-neutral-600 focus:outline-none focus:border-neutral-600 transition-all resize-y leading-relaxed"
                placeholder="Enter the initial chat prompt…"
              />
              <div className="flex items-center justify-between pt-1 flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSettings((s) => ({ ...s, INITIAL_CHAT_PROMPT: fileInitialPrompt }))}
                    disabled={!fileInitialPrompt}
                    className="px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-xs font-medium text-neutral-300 transition-colors disabled:opacity-40"
                  >
                    Load File Default
                  </button>
                  <button
                    type="button"
                    onClick={() => setSettings((s) => ({ ...s, INITIAL_CHAT_PROMPT: "" }))}
                    className="px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-xs font-medium text-neutral-300 transition-colors"
                  >
                    Clear
                  </button>
                  <span className="text-xs text-neutral-500 font-mono">{(settings.INITIAL_CHAT_PROMPT ?? "").length} chars</span>
                </div>
                <button
                  type="button"
                  onClick={() => saveGlobalSettings({ INITIAL_CHAT_PROMPT: settings.INITIAL_CHAT_PROMPT ?? "" }, { label: "Update initial chat prompt", successText: "Initial chat prompt applied!" })}
                  disabled={loading}
                  className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-neutral-200 text-black text-xs font-semibold transition-all active:scale-95 disabled:opacity-40"
                >
                  <Save className="w-3.5 h-3.5" />
                  Apply
                </button>
              </div>
            </div>
            </div>

            <div className="border-y border-neutral-800 py-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold tracking-tight text-white">Apply Initial Prompt to Every Message</p>
                  <p className="text-xs text-neutral-400 mt-0.5">
                    {settings.applyInitialPromptToEveryMessage
                      ? "Enabled — Initial prompt is prepended to the system prompt on every turn."
                      : "Disabled — Initial prompt is prepended only on the conversation start."}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(settings.applyInitialPromptToEveryMessage)}
                  onClick={() => setSettings((s) => ({ ...s, applyInitialPromptToEveryMessage: !s.applyInitialPromptToEveryMessage }))}
                  className={cn(
                    "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer",
                    settings.applyInitialPromptToEveryMessage ? "bg-white" : "bg-neutral-800"
                  )}
                  aria-label={settings.applyInitialPromptToEveryMessage ? "Enabled" : "Disabled"}
                >
                  <span className={cn("inline-block h-5 w-5 transform rounded-full bg-neutral-950 transition-transform", settings.applyInitialPromptToEveryMessage ? "translate-x-[22px]" : "translate-x-0.5")} />
                </button>
              </div>
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() =>
                    saveGlobalSettings(
                      { applyInitialPromptToEveryMessage: settings.applyInitialPromptToEveryMessage },
                      {
                        label: `Toggle apply initial prompt to every message: ${settings.applyInitialPromptToEveryMessage ? "on" : "off"}`,
                        successText: "Initial prompt scope applied!",
                      }
                    )
                  }
                  disabled={loading}
                  className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-neutral-200 text-black text-xs font-semibold transition-all active:scale-95 disabled:opacity-40"
                >
                  <Save className="w-3.5 h-3.5" />
                  Apply
                </button>
              </div>
            </div>

            <div className="grid gap-6 lg:grid-cols-2">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3 border-b border-neutral-800 pb-2">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-neutral-400">Environment & Endpoints</p>
                    <p className="text-[11px] text-neutral-500">Default fallback credentials for free tier.</p>
                  </div>
                  <button
                    type="button"
                    onClick={handleResetEnvironmentValues}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-800 bg-neutral-900 px-2.5 py-1 text-xs font-medium text-neutral-300 hover:bg-neutral-800 transition-colors"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Reset
                  </button>
                </div>

                <div className="space-y-2">
                  <label className="flex items-center justify-between gap-3 rounded-xl bg-neutral-900/60 border border-neutral-800 p-3.5 cursor-pointer hover:bg-neutral-900 transition-colors">
                    <div className="pr-2">
                      <span className="text-xs font-medium text-white">Make fallback endpoint primary</span>
                      <p className="text-[10px] text-neutral-400 mt-0.5">Swap primary and fallback provider endpoints.</p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(settings.useFallbackAsPrimary)}
                      onClick={() => {
                        const nextSettings = { ...settings, useFallbackAsPrimary: !settings.useFallbackAsPrimary };
                        setSettings(nextSettings);
                        setCurrentEnvironmentInputs(buildCurrentEnvironmentInputs(nextSettings, envValues));
                      }}
                      className={cn(
                        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors",
                        Boolean(settings.useFallbackAsPrimary) ? "bg-white" : "bg-neutral-800"
                      )}
                    >
                      <span className={cn("inline-block h-4 w-4 transform rounded-full bg-neutral-950 transition-transform", Boolean(settings.useFallbackAsPrimary) ? "translate-x-4" : "translate-x-0.5")} />
                    </button>
                  </label>

                  <label className="flex items-center justify-between gap-3 rounded-xl bg-neutral-900/60 border border-neutral-800 p-3.5 cursor-pointer hover:bg-neutral-900 transition-colors">
                    <div className="pr-2">
                      <span className="text-xs font-medium text-white">String-based chat history</span>
                      <p className="text-[10px] text-neutral-400 mt-0.5">Inject history as string (for web-cookie providers).</p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(settings.stringBasedChatHistory)}
                      onClick={() => {
                        const nextSettings = { ...settings, stringBasedChatHistory: !settings.stringBasedChatHistory };
                        setSettings(nextSettings);
                      }}
                      className={cn(
                        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors",
                        Boolean(settings.stringBasedChatHistory) ? "bg-white" : "bg-neutral-800"
                      )}
                    >
                      <span className={cn("inline-block h-4 w-4 transform rounded-full bg-neutral-950 transition-transform", Boolean(settings.stringBasedChatHistory) ? "translate-x-4" : "translate-x-0.5")} />
                    </button>
                  </label>

                  <label className="flex items-center justify-between gap-3 rounded-xl bg-neutral-900/60 border border-neutral-800 p-3.5 cursor-pointer hover:bg-neutral-900 transition-colors">
                    <div className="pr-2">
                      <span className="text-xs font-medium text-white">Auto-detect web-cookie models</span>
                      <p className="text-[10px] text-neutral-400 mt-0.5">Auto-apply string history when model ID contains "web".</p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(settings.autoDetectWebCookieModels)}
                      onClick={() => {
                        const nextSettings = { ...settings, autoDetectWebCookieModels: !settings.autoDetectWebCookieModels };
                        setSettings(nextSettings);
                      }}
                      className={cn(
                        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors",
                        Boolean(settings.autoDetectWebCookieModels) ? "bg-white" : "bg-neutral-800"
                      )}
                    >
                      <span className={cn("inline-block h-4 w-4 transform rounded-full bg-neutral-950 transition-transform", Boolean(settings.autoDetectWebCookieModels) ? "translate-x-4" : "translate-x-0.5")} />
                    </button>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-neutral-400 mb-1">SEARXNG_URL</label>
                    <input
                      type="url"
                      value={currentEnvironmentInputs.SEARXNG_URL}
                      onChange={(e) => handleSearxngUrlChange(e.target.value)}
                      className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2.5 text-xs text-neutral-100 font-mono placeholder-neutral-600 focus:outline-none focus:border-neutral-600 transition-all"
                      placeholder="https://priv.au/search"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-neutral-400 mb-1">SEARXNG_FALLBACK_URLS</label>
                    <input
                      type="text"
                      value={currentEnvironmentInputs.SEARXNG_FALLBACK_URLS}
                      onChange={(e) => handleSearxngFallbackUrlsChange(e.target.value)}
                      className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2.5 text-xs text-neutral-100 font-mono placeholder-neutral-600 focus:outline-none focus:border-neutral-600 transition-all"
                      placeholder="https://search.lumy.live/search,https://paulgo.io/search"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-neutral-400 mb-1">SEARXNG_API_KEY</label>
                    <input
                      type="password"
                      value={currentEnvironmentInputs.SEARXNG_API_KEY}
                      onChange={(e) => handleSearxngApiKeyChange(e.target.value)}
                      className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2.5 text-xs text-neutral-100 font-mono placeholder-neutral-600 focus:outline-none focus:border-neutral-600 transition-all"
                      placeholder={secretsConfigured.SEARXNG_API_KEY ? "Configured; enter a new key to replace" : "Enter SearXNG API key"}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-neutral-400 mb-1">PRIMARY_KEY</label>
                    <input
                      type="password"
                      value={currentEnvironmentInputs.PRIMARY_KEY}
                      onChange={(e) => handlePrimaryApiKeyChange(e.target.value)}
                      className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2.5 text-xs text-neutral-100 font-mono placeholder-neutral-600 focus:outline-none focus:border-neutral-600 transition-all"
                      placeholder={secretsConfigured[settings.useFallbackAsPrimary ? "FALLBACK_API_KEY" : "MAIN_BASED_URL_KEY"] ? "Configured; enter a new key to replace" : "Enter primary API key"}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-neutral-400 mb-1">FALLBACK_KEY</label>
                    <input
                      type="password"
                      value={currentEnvironmentInputs.FALLBACK_KEY}
                      onChange={(e) => handleFallbackApiKeyChange(e.target.value)}
                      className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2.5 text-xs text-neutral-100 font-mono placeholder-neutral-600 focus:outline-none focus:border-neutral-600 transition-all"
                      placeholder={secretsConfigured[settings.useFallbackAsPrimary ? "MAIN_BASED_URL_KEY" : "FALLBACK_API_KEY"] ? "Configured; enter a new key to replace" : "Enter fallback API key"}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-neutral-400 mb-1">PRIMARY_ENDPOINT</label>
                    <input
                      type="text"
                      value={currentEnvironmentInputs.PRIMARY_ENDPOINT}
                      onChange={(e) => handlePrimaryBaseURLChange(e.target.value)}
                      className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2.5 text-xs text-neutral-100 font-mono placeholder-neutral-600 focus:outline-none focus:border-neutral-600 transition-all"
                      placeholder="Primary endpoint URL"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-neutral-400 mb-1">FALLBACK_ENDPOINT</label>
                    <input
                      type="text"
                      value={currentEnvironmentInputs.FALLBACK_ENDPOINT}
                      onChange={(e) => handleFallbackBaseURLChange(e.target.value)}
                      className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2.5 text-xs text-neutral-100 font-mono placeholder-neutral-600 focus:outline-none focus:border-neutral-600 transition-all"
                      placeholder="Fallback endpoint URL"
                    />
                  </div>
                </div>
                <div className="flex justify-end pt-2">
                  <button
                    type="button"
                    onClick={() =>
                      saveGlobalSettings(
                        {
                          MAIN_BASED_URL_KEY: settings.MAIN_BASED_URL_KEY ?? "",
                          FALLBACK_API_KEY: settings.FALLBACK_API_KEY ?? "",
                          SEARXNG_URL: settings.SEARXNG_URL ?? "",
                          SEARXNG_FALLBACK_URLS: settings.SEARXNG_FALLBACK_URLS ?? "",
                          SEARXNG_API_KEY: settings.SEARXNG_API_KEY ?? "",
                          MAIN_BASED_URL: settings.MAIN_BASED_URL ?? "",
                          FALLBACK_BASED_URL: settings.FALLBACK_BASED_URL ?? "",
                          useFallbackAsPrimary: Boolean(settings.useFallbackAsPrimary),
                          stringBasedChatHistory: Boolean(settings.stringBasedChatHistory),
                          autoDetectWebCookieModels: Boolean(settings.autoDetectWebCookieModels),
                        },
                        { label: "Update environment & endpoints", successText: "Environment settings applied!" }
                      )
                    }
                    disabled={loading}
                    className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-neutral-200 text-black text-xs font-semibold transition-all active:scale-95 disabled:opacity-40"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Apply Endpoints
                  </button>
                </div>
              </div>

              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3 border-b border-neutral-800 pb-2">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-neutral-400">Model Routing</p>
                    <p className="text-[11px] text-neutral-500">Configure primary and fallback model IDs.</p>
                  </div>
                  <button
                    type="button"
                    onClick={resetPrimaryModelsToDefault}
                    className="px-2.5 py-1 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-xs font-medium text-neutral-300 transition-colors"
                  >
                    Reset Defaults
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {MODEL_KEYS.map((key) => (
                    <div key={key} className="grid gap-1">
                      <label className="text-[11px] font-medium text-neutral-400">Primary model for {key}</label>
                      <input
                        type="text"
                        value={effectivePrimaryModels[key] ?? ""}
                        onChange={(e) => setEffectivePrimaryModel(key, e.target.value)}
                        className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-xs text-neutral-100 font-mono placeholder-neutral-600 focus:outline-none focus:border-neutral-600 transition-all"
                        placeholder={`Primary model for ${key}`}
                      />
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between gap-3 pt-3 border-t border-neutral-800">
                  <p className="text-xs font-semibold uppercase tracking-wider text-neutral-400">Fallback Mappings</p>
                  <button
                    type="button"
                    onClick={resetFallbackModelsToDefault}
                    className="px-2.5 py-1 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-xs font-medium text-neutral-300 transition-colors"
                  >
                    Reset Defaults
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {MODEL_KEYS.map((key) => (
                    <div key={key} className="grid gap-1">
                      <label className="text-[11px] font-medium text-neutral-400">Fallback model for {key}</label>
                      <input
                        type="text"
                        value={effectiveFallbackModels[key] ?? ""}
                        onChange={(e) => setEffectiveFallbackModel(key, e.target.value)}
                        className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-xs text-neutral-100 font-mono placeholder-neutral-600 focus:outline-none focus:border-neutral-600 transition-all"
                        placeholder={`Fallback model for ${key}`}
                      />
                    </div>
                  ))}
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="button"
                    onClick={() =>
                      saveGlobalSettings(
                        {
                          PRIMARY_MODELS: settings.PRIMARY_MODELS,
                          FALLBACK_MODELS: settings.FALLBACK_MODELS,
                        },
                        { label: "Update model mappings", successText: "Model mappings applied!" }
                      )
                    }
                    disabled={loading}
                    className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-neutral-200 text-black text-xs font-semibold transition-all active:scale-95 disabled:opacity-40"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Apply Routing
                  </button>
                </div>
              </div>
            </div>

            <div className="space-y-5 pt-4 border-t border-neutral-800">
              <div className="grid gap-4 lg:grid-cols-2">
              <div className="border-y border-neutral-800 py-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold tracking-tight text-white">Free Tier Message Limit</p>
                    <p className="text-xs text-neutral-400 mt-0.5">Maximum messages per chat before quota triggers (0 = unlimited).</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setFreeLimitText("20");
                      setSettings((s) => ({ ...s, freeTierMessageLimit: 20 }));
                    }}
                    className="px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-xs font-medium text-neutral-300 transition-colors whitespace-nowrap"
                  >
                    Reset to 20
                  </button>
                </div>
                <div>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={freeLimitText}
                    onChange={(e) => setFreeLimitText(e.target.value)}
                    placeholder="20"
                    className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2.5 text-xs text-neutral-100 font-mono placeholder-neutral-600 focus:outline-none focus:border-neutral-600 transition-all"
                  />
                  <p className="text-[11px] text-neutral-500 mt-1">
                    {(() => {
                      const n = Number(freeLimitText);
                      if (freeLimitText.trim().length === 0 || !Number.isFinite(n) || n < 0) return "Invalid or empty — will save as 20.";
                      if (Math.floor(n) === 0) return "Free users are UNLIMITED — no message cap.";
                      return `Free users get ${Math.floor(n)} messages per chat.`;
                    })()}
                  </p>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      const parsed = Number(freeLimitText);
                      const limit =
                        freeLimitText.trim().length > 0 && Number.isFinite(parsed) && parsed >= 0
                          ? Math.floor(parsed)
                          : 20;
                      void saveGlobalSettings(
                        { freeTierMessageLimit: limit },
                        { label: `Update free tier message limit to ${limit === 0 ? "unlimited" : limit}`, successText: "Free tier limit applied!" }
                      );
                    }}
                    disabled={loading}
                    className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-neutral-200 text-black text-xs font-semibold transition-all active:scale-95 disabled:opacity-40"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Apply Limit
                  </button>
                </div>
              </div>

              <div className="border-y border-neutral-800 py-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold tracking-tight text-white">Welcome Screen Subtitle</p>
                    <p className="text-xs text-neutral-400 mt-0.5">Optional subtitle shown beneath "Start chatting with NOVA".</p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setSettings((s) => ({ ...s, showWelcomeSubtitle: !s.showWelcomeSubtitle }))
                    }
                    className={cn(
                      "flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap",
                      settings.showWelcomeSubtitle
                        ? "bg-neutral-800 border-neutral-700 text-white"
                        : "bg-neutral-950 hover:bg-neutral-900 border-neutral-800 text-neutral-400"
                    )}
                  >
                    {settings.showWelcomeSubtitle ? (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        Visible
                      </>
                    ) : (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        Hidden
                      </>
                    )}
                  </button>
                </div>
                <textarea
                  value={settings.welcomeSubtitle ?? ""}
                  onChange={(e) => setSettings((s) => ({ ...s, welcomeSubtitle: e.target.value }))}
                  rows={2}
                  maxLength={200}
                  className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2.5 text-xs text-neutral-100 placeholder-neutral-600 focus:outline-none focus:border-neutral-600 transition-all resize-none"
                />
                <p className="text-[11px] text-neutral-500 -mt-1">
                  {(settings.welcomeSubtitle ?? "").length}/200 chars
                </p>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() =>
                      saveGlobalSettings(
                        {
                          welcomeSubtitle: settings.welcomeSubtitle ?? "",
                          showWelcomeSubtitle: Boolean(settings.showWelcomeSubtitle),
                        },
                        { label: "Update welcome subtitle", successText: "Welcome subtitle applied!" }
                      )
                    }
                    disabled={loading}
                    className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-neutral-200 text-black text-xs font-semibold transition-all active:scale-95 disabled:opacity-40"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Apply Subtitle
                  </button>
                </div>
              </div>

              <div className="border-y border-neutral-800 py-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold tracking-tight text-white">Thinking Display Mode</p>
                    <p className="text-xs text-neutral-400 mt-0.5">Show the reasoning thoughts stream under the timer.</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(settings.showThinkingContext)}
                    onClick={() =>
                      setSettings((s) => ({ ...s, showThinkingContext: !s.showThinkingContext }))
                    }
                    className={cn(
                      "flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap",
                      settings.showThinkingContext
                        ? "bg-neutral-800 border-neutral-700 text-white"
                        : "bg-neutral-950 hover:bg-neutral-900 border-neutral-800 text-neutral-400"
                    )}
                  >
                    {settings.showThinkingContext ? (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        Visible
                      </>
                    ) : (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        Hidden
                      </>
                    )}
                  </button>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() =>
                      saveGlobalSettings(
                        { showThinkingContext: Boolean(settings.showThinkingContext) },
                        { label: "Update thinking context visibility", successText: "Thinking context setting applied!" }
                      )
                    }
                    disabled={loading}
                    className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-neutral-200 text-black text-xs font-semibold transition-all active:scale-95 disabled:opacity-40"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Apply
                  </button>
                </div>
              </div>

              </div>

              <div className="border-y border-neutral-800 py-4 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold tracking-tight text-white">Thinking Effort Defaults</p>
                    <p className="text-xs text-neutral-400 mt-0.5">Default reasoning intensity when DeepThink is enabled.</p>
                  </div>
                  {allDefaultSnapshot ? (
                    <button
                      type="button"
                      onClick={handleUndoAllDefault}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-xs font-medium text-neutral-300 transition-colors whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Undo
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleSetAllAsDefault}
                      className="px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-xs font-medium text-neutral-300 transition-colors whitespace-nowrap"
                    >
                      Set all as default
                    </button>
                  )}
                </div>
                <div className="space-y-3">
                  {MODEL_KEYS.map((key) => {
                    const builtinDefault =
                      (allDefaultSnapshot && allDefaultSnapshot[key]) ||
                      settings.thinkEffortDefaults?.[key] ||
                      DEFAULT_THINKING_EFFORT[key];
                    const overrideValue = settings.thinkEffort?.[key];
                    return (
                      <div key={key} className="grid gap-1">
                        <label className="flex items-center gap-3">
                          <span className="text-xs font-medium text-neutral-400 min-w-[140px] font-mono">{key}</span>
                          <EffortCombo
                            value={overrideValue ?? ""}
                            ariaLabel={`Thinking effort for ${key}`}
                            onChange={(v) => setThinkEffort(key, v)}
                          />
                        </label>
                        <p className="text-[10px] text-neutral-500 pl-[152px] -mt-0.5 font-mono">
                          default: <span className={overrideValue ? "text-neutral-500" : "text-neutral-300"}>{builtinDefault}</span>
                          {overrideValue && <span className="text-neutral-400"> (override active)</span>}
                        </p>
                      </div>
                    );
                  })}
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() =>
                      saveGlobalSettings(
                        { thinkEffort: settings.thinkEffort ?? {}, thinkEffortDefaults: settings.thinkEffortDefaults ?? {} },
                        { label: "Update thinking effort settings", successText: "Thinking effort applied!" }
                      )
                    }
                    disabled={loading}
                    className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-neutral-200 text-black text-xs font-semibold transition-all active:scale-95 disabled:opacity-40"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Apply Thinking Defaults
                  </button>
                </div>
              </div>

              <div className="border-y border-neutral-800 py-4">
                <div className="flex items-center justify-between gap-3 mb-4">
                  <div>
                    <p className="text-sm font-semibold tracking-tight text-white">Maintenance Mode</p>
                    <p className="text-xs text-neutral-400 mt-0.5">Displays a maintenance gate page to all visitors.</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={Boolean(settings.maintenanceMode)}
                    disabled={maintenanceSaving}
                    onClick={async () => {
                      const next = !settings.maintenanceMode;
                      setSettings((s) => ({ ...s, maintenanceMode: next }));
                      setMaintenanceSaving(true);
                      try {
                        if (next) {
                          writeLocalMaintenance({ mode: true, message: settings.maintenanceMessage ?? "" });
                        } else {
                          clearLocalMaintenance();
                        }
                        broadcastMaintenanceChange();
                        const ok = await saveGlobalSettings(
                          {
                            maintenanceMode: next,
                            maintenanceMessage: settings.maintenanceMessage ?? "",
                          },
                          {
                            label: `Maintenance mode ${next ? "ON" : "OFF"}`,
                            successText: `Maintenance ${next ? "enabled" : "disabled"}!`,
                          }
                        );
                        if (!ok) {
                          setSettings((s) => ({ ...s, maintenanceMode: !next }));
                          if (next) clearLocalMaintenance();
                          else writeLocalMaintenance({ mode: true, message: settings.maintenanceMessage ?? "" });
                          broadcastMaintenanceChange();
                        }
                      } catch {
                        setSettings((s) => ({ ...s, maintenanceMode: !next }));
                        if (next) clearLocalMaintenance();
                        else writeLocalMaintenance({ mode: true, message: settings.maintenanceMessage ?? "" });
                        broadcastMaintenanceChange();
                      } finally {
                        setMaintenanceSaving(false);
                      }
                    }}
                    className={cn(
                      "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60",
                      settings.maintenanceMode ? "bg-white" : "bg-neutral-800"
                    )}
                    data-tooltip={settings.maintenanceMode ? "Maintenance mode is ON" : "Maintenance mode is OFF"}
                  >
                    <span
                      className={cn(
                        "inline-block h-5 w-5 transform rounded-full bg-neutral-950 shadow-sm transition-transform",
                        settings.maintenanceMode ? "translate-x-[22px]" : "translate-x-0.5"
                      )}
                    />
                  </button>
                </div>
                <div className="space-y-2">
                  <label className="block text-[11px] font-medium text-neutral-400">Custom maintenance message</label>
                  <textarea
                    value={settings.maintenanceMessage ?? ""}
                    onChange={(e) => setSettings((s) => ({ ...s, maintenanceMessage: e.target.value }))}
                    rows={2}
                    maxLength={280}
                    placeholder="Website under fixes. Will be back soon."
                    className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2.5 text-xs text-neutral-100 placeholder-neutral-600 focus:outline-none focus:border-neutral-600 transition-all resize-none"
                  />
                  <p className="text-[11px] text-neutral-500 -mt-1">
                    {(settings.maintenanceMessage ?? "").length}/280 chars
                  </p>
                </div>
                <div className="flex justify-end mt-3">
                  <button
                    type="button"
                    onClick={() => {
                      if (Boolean(settings.maintenanceMode)) {
                        writeLocalMaintenance({ mode: true, message: settings.maintenanceMessage ?? "" });
                      } else {
                        clearLocalMaintenance();
                      }
                      broadcastMaintenanceChange();
                      saveGlobalSettings(
                        {
                          maintenanceMode: Boolean(settings.maintenanceMode),
                          maintenanceMessage: settings.maintenanceMessage ?? "",
                        },
                        { label: "Update maintenance mode", successText: "Maintenance mode updated!" }
                      );
                    }}
                    disabled={loading}
                    className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-neutral-200 text-black text-xs font-semibold transition-all active:scale-95 disabled:opacity-40"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Apply Maintenance
                  </button>
                </div>
              </div>

              <div className="border-y border-neutral-800 py-4 space-y-4">
                <div>
                  <p className="text-sm font-semibold tracking-tight text-white">Connection Diagnostics</p>
                  <p className="text-xs text-neutral-400 mt-0.5">Ping the configured endpoint with chosen model and reasoning depth.</p>
                </div>
                <div className="flex flex-wrap items-end gap-3">
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-neutral-400">Model</label>
                    <SelectDropdown
                      value={testModel}
                      options={TEST_MODELS}
                      ariaLabel="Model to test"
                      onChange={setTestModel}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-neutral-400">Thinking Effort</label>
                    <SelectDropdown
                      value={testEffort}
                      options={["none", "minimal", "low", "medium", "high", "xhigh"]}
                      ariaLabel="Thinking effort to test"
                      onChange={setTestEffort}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleRunTest}
                    disabled={testLoading || loading}
                    className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-neutral-200 text-black text-xs font-semibold transition-all active:scale-95 disabled:opacity-40"
                  >
                    {testLoading ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        Testing…
                      </>
                    ) : (
                      <>
                        <Zap className="w-3.5 h-3.5" />
                        Run Test
                      </>
                    )}
                  </button>
                </div>

                {testResult && (
                  <div
                    className={cn(
                      "rounded-xl border p-4 text-xs font-mono",
                      testResult.ok
                        ? "border-emerald-500/30 bg-neutral-950 text-emerald-400"
                        : "border-red-500/30 bg-neutral-950 text-red-400"
                    )}
                  >
                    <div className="flex items-center gap-2 font-semibold">
                      {testResult.ok ? (
                        <CheckCircle className="w-4 h-4 text-emerald-400" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-red-400" />
                      )}
                      {testResult.ok ? "Success" : "Failed"}
                      <span className="ml-auto font-normal text-neutral-400 text-[11px]">
                        {testResult.model} · effort {testResult.effort}
                        {typeof testResult.latencyMs === "number" && ` · ${testResult.latencyMs}ms`}
                      </span>
                    </div>
                    {testResult.ok ? (
                      <p className="mt-2 text-neutral-300">
                        Reply length: {testResult.replyLength} chars
                        {testResult.replyPreview ? (
                          <span className="block text-neutral-400 mt-1 truncate">“{testResult.replyPreview}”</span>
                        ) : null}
                      </p>
                    ) : (
                      <p className="mt-2 text-red-300 break-words">{testResult.error}</p>
                    )}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-red-500/20 bg-neutral-900/40 p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold tracking-tight text-red-400">Factory Reset</p>
                  <p className="text-xs text-neutral-400 mt-0.5">Wipe all global configurations back to defaults with a 10s cancelable countdown.</p>
                </div>
                <button
                  type="button"
                  onClick={startResetCountdown}
                  disabled={loading}
                  className="flex items-center gap-2 px-4 py-2 rounded-xl bg-red-950/60 hover:bg-red-900/60 border border-red-500/40 text-red-400 text-xs font-medium transition-all active:scale-95 disabled:opacity-40"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset All Settings
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-white/10">
                <p className="text-[10px] text-[#6d7288]">Each section has its own Apply button and saves independently.</p>
                <button
                  type="button"
                  onClick={() => saveGlobalSettings({}, { label: "Updated global settings", successText: "Settings applied!" })}
                  disabled={loading}
                  className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-semibold transition-all active:scale-95 disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  Apply
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-white/10">
              <p className="text-[10px] text-[#6d7288]">Each section has its own Apply button and saves independently.</p>
              <button
                type="button"
                onClick={() => saveGlobalSettings({}, { label: "Updated global settings", successText: "Settings applied!" })}
                disabled={loading}
                className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-semibold transition-all active:scale-95 disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                Apply
              </button>
            </div>
          </div>
        </section>

        
        <section id="paid-codes" className="scroll-mt-24">
          <div className="flex items-center justify-between border-b border-neutral-800 pb-3">
            <div className="flex items-center gap-2.5">
              <Crown className="w-4 h-4 text-neutral-300" />
              <h2 className="text-sm font-semibold uppercase tracking-wider text-neutral-400">
                Paid Tier Codes
              </h2>
              <span className="text-[11px] text-neutral-400 bg-neutral-900 border border-neutral-800 px-2.5 py-0.5 rounded-md font-mono">{codes.length} codes</span>
            </div>
            <button
              type="button"
              onClick={loadCodes}
              disabled={refreshingCodes}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-neutral-400 hover:text-white bg-neutral-900 border border-neutral-800 hover:bg-neutral-800 transition-colors disabled:opacity-40"
              data-tooltip="Refresh code list"
            >
              <RefreshCw className={cn("w-3.5 h-3.5", refreshingCodes && "animate-spin")} />
              Refresh
            </button>
          </div>

          {/* Create New Code Card */}
          <div className="border-y border-neutral-800 py-4 space-y-4">
            <h3 className="text-xs font-semibold text-neutral-300 uppercase tracking-wider flex items-center gap-2">
              <Plus className="w-3.5 h-3.5" />
              Create New Access Code
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-neutral-400 mb-1">Code</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newCode}
                    onChange={(e) => setNewCode(e.target.value.toUpperCase().slice(0, PAID_CODE_MAX_LENGTH))}
                    maxLength={PAID_CODE_MAX_LENGTH}
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    className="flex-1 bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-xs text-neutral-100 font-mono placeholder-neutral-600 focus:outline-none focus:border-neutral-600 transition-all"
                    placeholder="e.g. NOVA-PREMIUM-2025"
                  />
                  <button
                    type="button"
                    onClick={() => setNewCode(generateRandomCode())}
                    className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-neutral-300 hover:text-white bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 rounded-xl transition-colors whitespace-nowrap"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Gen
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-neutral-400 mb-1">Access Duration (Hours)</label>
                <input
                  type="number"
                  min="0.02"
                  step="0.01"
                  value={newDurationHours}
                  onChange={(e) => setNewDurationHours(e.target.value)}
                  className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-xs text-neutral-100 font-mono focus:outline-none focus:border-neutral-600 transition-all"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-neutral-400 mb-1">Maximum Redemptions</label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={newMaxRedemptions}
                  onChange={(e) => setNewMaxRedemptions(e.target.value)}
                  className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-xs text-neutral-100 font-mono focus:outline-none focus:border-neutral-600 transition-all"
                />
              </div>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-medium text-neutral-400 mb-1">MAIN_BASED_URL_KEY (for this code)</label>
                <input
                  type="text"
                  value={newBlockrunApiKey}
                  onChange={(e) => setNewBlockrunApiKey(e.target.value)}
                  className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-xs text-neutral-100 font-mono placeholder-neutral-600 focus:outline-none focus:border-neutral-600 transition-all"
                  placeholder="Enter primary API key for this code..."
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-neutral-400 mb-1">FALLBACK_API_KEY (for this code)</label>
                <input
                  type="text"
                  value={newFallbackApiKey}
                  onChange={(e) => setNewFallbackApiKey(e.target.value)}
                  className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-xs text-neutral-100 font-mono placeholder-neutral-600 focus:outline-none focus:border-neutral-600 transition-all"
                  placeholder="Enter fallback API key for this code..."
                />
              </div>
              <button
                type="button"
                onClick={handleSetCurrentCodeTokens}
                disabled={loading}
                className="px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-xs font-medium text-neutral-300 transition-colors disabled:opacity-40"
              >
                Use current global key values
              </button>
              <div>
                <label className="block text-[11px] font-medium text-neutral-400 mb-1">MAIN_BASED_URL (for this code)</label>
                <input
                  type="text"
                  value={newBaseUrl}
                  onChange={(e) => setNewBaseUrl(e.target.value)}
                  className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-xs text-neutral-100 font-mono placeholder-neutral-600 focus:outline-none focus:border-neutral-600 transition-all"
                  placeholder="Enter primary endpoint URL for this code..."
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-neutral-400 mb-1">FALLBACK_BASED_URL (for this code)</label>
                <input
                  type="text"
                  value={newFallbackBaseUrl}
                  onChange={(e) => setNewFallbackBaseUrl(e.target.value)}
                  className="w-full bg-neutral-950 border border-neutral-800 rounded-xl px-3.5 py-2 text-xs text-neutral-100 font-mono placeholder-neutral-600 focus:outline-none focus:border-neutral-600 transition-all"
                  placeholder="Enter fallback endpoint URL for this code..."
                />
              </div>
            </div>
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={handleAddCode}
                disabled={loading || !newCode.trim() || Number(newDurationHours) <= 0 || Number(newMaxRedemptions) < 1}
                className="flex items-center gap-2 px-5 py-2 rounded-xl bg-white hover:bg-neutral-200 text-black text-xs font-semibold transition-all active:scale-95 disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" />
                Create Code
              </button>
            </div>
          </div>

          {/* Code List */}
          {codes.length === 0 ? (
            <div className="text-center py-10 text-xs text-neutral-500 bg-neutral-900/20 border border-neutral-800 rounded-2xl">
              No access codes created yet
            </div>
          ) : (
            <div className="space-y-3">
              {codes.map((code) => {
                const redemptionCount = code.redemptionCount ?? code.redeemedUserIds?.length ?? Number(code.redeemed);
                const maxRedemptions = code.maxRedemptions ?? 1;
                const hasStarted = Boolean(code.activatedAt);
                const isExpired = Boolean(code.expiresAt && new Date(code.expiresAt) <= new Date());
                const isAtCapacity = redemptionCount >= maxRedemptions;
                return (
                  <div
                    key={code.code}
                    className="border-y border-neutral-800 bg-neutral-900/25 px-2 py-4 transition-colors"
                  >
                    <div className="flex items-center justify-between mb-3">
                      <div className="flex items-center gap-3">
                        <span className="text-sm font-mono font-bold text-white">{code.code}</span>
                        {isExpired ? (
                          <span className="px-2.5 py-0.5 rounded-md text-[10px] font-mono font-semibold bg-neutral-800 text-neutral-400 border border-neutral-700">
                            Expired
                          </span>
                        ) : isAtCapacity ? (
                          <span className="px-2.5 py-0.5 rounded-md text-[10px] font-mono font-semibold bg-emerald-950/60 text-emerald-400 border border-emerald-500/30">
                            Fully Redeemed
                          </span>
                        ) : redemptionCount > 0 ? (
                          <span className="px-2.5 py-0.5 rounded-md text-[10px] font-mono font-semibold bg-emerald-950/60 text-emerald-400 border border-emerald-500/30">
                            Active
                          </span>
                        ) : (
                          <span className="px-2.5 py-0.5 rounded-md text-[10px] font-mono font-semibold bg-neutral-800 text-neutral-300 border border-neutral-700">
                            Ready
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleResetCode(code.code)}
                          disabled={loading}
                          className="p-2 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 transition-colors"
                          data-tooltip="Reset code (make available again)"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCode(code.code)}
                          disabled={loading}
                          className="p-2 rounded-lg text-neutral-400 hover:text-red-400 hover:bg-neutral-800 transition-colors"
                          data-tooltip="Delete code"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="text-xs text-neutral-400 mb-1 flex items-center gap-2">
                      <Clock className="w-3.5 h-3.5 text-neutral-500" />
                      <span>
                        {hasStarted && code.expiresAt
                          ? `Expires: ${new Date(code.expiresAt).toLocaleString()}`
                          : `Duration: ${(code.durationMinutes ?? 0) / 60} hours`}
                      </span>
                    </div>
                    <div className="text-xs text-neutral-500 font-mono mb-2">
                      Redemptions: {redemptionCount} / {maxRedemptions}
                    </div>

                    {/* Edit Form */}
                    {editingCode === code.code ? (
                      <div className="space-y-3 mt-3 p-4 rounded-xl bg-neutral-950 border border-neutral-800">
                        <div>
                          <label className="block text-[11px] font-medium text-neutral-400 mb-1">Access Duration (Hours)</label>
                          <input
                            type="number"
                            min="0.02"
                            step="0.01"
                            value={editDurationHours}
                            onChange={(e) => setEditDurationHours(e.target.value)}
                            className="w-full bg-neutral-900 border border-neutral-800 rounded-lg px-3 py-1.5 text-xs text-neutral-100 font-mono focus:outline-none focus:border-neutral-600 transition-all"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-neutral-400 mb-1">Maximum Redemptions</label>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={editMaxRedemptions}
                            onChange={(e) => setEditMaxRedemptions(e.target.value)}
                            className="w-full bg-neutral-900 border border-neutral-800 rounded-lg px-3 py-1.5 text-xs text-neutral-100 font-mono focus:outline-none focus:border-neutral-600 transition-all"
                          />
                        </div>
                        {hasStarted && (
                          <div>
                            <label className="block text-[11px] font-medium text-neutral-400 mb-1">Expiry Date</label>
                            <input
                              type="datetime-local"
                              value={editExpiry}
                              onChange={(e) => setEditExpiry(e.target.value)}
                              className="w-full bg-neutral-900 border border-neutral-800 rounded-lg px-3 py-1.5 text-xs text-neutral-100 font-mono focus:outline-none focus:border-neutral-600 transition-all"
                            />
                          </div>
                        )}
                        <div>
                          <label className="block text-[11px] font-medium text-neutral-400 mb-1">MAIN_BASED_URL_KEY</label>
                          <input
                            type="text"
                            value={editTokens?.MAIN_BASED_URL_KEY || ""}
                            onChange={(e) => setEditTokens({ ...editTokens!, MAIN_BASED_URL_KEY: e.target.value })}
                            className="w-full bg-neutral-900 border border-neutral-800 rounded-lg px-3 py-1.5 text-xs text-neutral-100 font-mono focus:outline-none focus:border-neutral-600 transition-all"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-neutral-400 mb-1">FALLBACK_API_KEY</label>
                          <input
                            type="text"
                            value={editTokens?.FALLBACK_API_KEY || ""}
                            onChange={(e) => setEditTokens({ ...editTokens!, FALLBACK_API_KEY: e.target.value })}
                            className="w-full bg-neutral-900 border border-neutral-800 rounded-lg px-3 py-1.5 text-xs text-neutral-100 font-mono focus:outline-none focus:border-neutral-600 transition-all"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-neutral-400 mb-1">MAIN_BASED_URL</label>
                          <input
                            type="text"
                            value={editTokens?.MAIN_BASED_URL || ""}
                            onChange={(e) => setEditTokens({ ...editTokens!, MAIN_BASED_URL: e.target.value })}
                            className="w-full bg-neutral-900 border border-neutral-800 rounded-lg px-3 py-1.5 text-xs text-neutral-100 font-mono focus:outline-none focus:border-neutral-600 transition-all"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-medium text-neutral-400 mb-1">FALLBACK_BASED_URL</label>
                          <input
                            type="text"
                            value={editTokens?.FALLBACK_BASED_URL || ""}
                            onChange={(e) => setEditTokens({ ...editTokens!, FALLBACK_BASED_URL: e.target.value })}
                            className="w-full bg-neutral-900 border border-neutral-800 rounded-lg px-3 py-1.5 text-xs text-neutral-100 font-mono focus:outline-none focus:border-neutral-600 transition-all"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={handleSetCurrentEditTokens}
                          className="px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-xs font-medium text-neutral-300 transition-colors"
                        >
                          Use Current Global Values
                        </button>
                        <div className="flex justify-end gap-2 pt-2">
                          <button
                            type="button"
                            onClick={() => { setEditingCode(null); setEditTokens(null); setEditExpiry(""); setEditDurationHours(""); setEditMaxRedemptions(""); }}
                            className="px-3.5 py-1.5 rounded-lg text-xs font-medium text-neutral-400 hover:text-white hover:bg-neutral-800 transition-colors"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => handleEditCode(code.code)}
                            disabled={loading || Number(editDurationHours) <= 0 || Number(editMaxRedemptions) < redemptionCount}
                            className="flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-white hover:bg-neutral-200 text-black text-xs font-semibold transition-all active:scale-95 disabled:opacity-40"
                          >
                            <Save className="w-3.5 h-3.5" />
                            Save Code
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCode(code.code);
                          setEditTokens({ ...code.tokens });
                          setEditExpiry(code.expiresAt ? toDateTimeLocalValue(code.expiresAt) : "");
                          setEditDurationHours(String((code.durationMinutes ?? 0) / 60));
                          setEditMaxRedemptions(String(maxRedemptions));
                        }}
                        className="text-xs text-neutral-400 hover:text-white transition-colors flex items-center gap-1 mt-1"
                      >
                        <Key className="w-3.5 h-3.5" />
                        Edit Code Details
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

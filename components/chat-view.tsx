"use client";

import { MessageNavigator, NavItem } from "@/app/message-navigator";
import { agentCompanionRequest, loadAgentCompanionConnection, loadAgentRuntimeProfile, probeAgentCompanion, streamAgentCommand, type AgentCommandEvent } from "@/lib/agent-companion";
import {
    clearTemporaryBuiltInAgentWorkspace,
    executeBuiltInAgentTool,
    importAttachmentIntoBuiltInAgentWorkspace,
    isSupportedBuiltInAgentToolName
} from "@/lib/browser-agent-tools";
import { isPaidOnlyModel } from "@/lib/llm-providers";
import { openPaidTierDialog } from "@/lib/paid-tier";
import { fetchStatus } from "@/lib/status-cache";
import {
    ChatFile,
    clearBuiltInAgentWorkspaceForChat,
    countAgentToolStepCalls,
    isTemporaryChat,
    loadBlurOnWindowInactive,
    loadChatMessagesBlurred,
    loadChatFiles,
    loadMaxToolSteps,
    loadMessages,
    ModelParams,
    saveMessages,
    saveChatMessagesBlurred,
    type AgentModePreference,
} from "@/lib/storage";
import { hasMeaningfulThoughtText } from "@/lib/thought-utils";
import { useIsMobile } from "@/lib/use-is-mobile";
import { cn } from "@/lib/utils";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, lastAssistantMessageIsCompleteWithToolCalls, type UIMessage } from "ai";
import { AlertTriangle, Check, Code2, Eye, EyeOff, Ghost, Send, Shield, Zap } from "lucide-react";
import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type TouchEvent, type WheelEvent } from "react";
import { ChatInput, PendingAttachment, type MessageAttachmentPreview } from "./chat-input";
import { ChatMessage, TypingIndicator, type AgentActivityLog } from "./chat-message";

import { decodeTextAttachment, getSupportedAttachmentMimeType, isImageMimeType, isNonTextMedia, normalizeDataUrl, SUPPORTED_ATTACHMENT_DESCRIPTION, validateAttachmentBatch, validateFileSize } from "@/lib/attachments";
import { DEVELOPER_MODE } from "@/lib/developer-mode";
import { grantLocalTelegramBonus, hasLocalTelegramBonus, TELEGRAM_BONUS_MESSAGES } from "@/lib/local-free-tier";
import { getPaidTierClientId, getPaidTierData, getServerMode } from "@/lib/paid-tier";

type Model = "instant" | "expert" | "coding";

type AgentActivity = AgentActivityLog;

const MESSAGE_LIMIT = 200;
const RECENT_MESSAGES_TO_KEEP = 180;
const SCROLL_BOTTOM_THRESHOLD = 24;

/*
 * Built-in agent tool calls surface errors from several layers: BrowserAgentTools
 * throws proper Error instances for known usage problems (missing file, unsupported
 * command), while Pyodide's Emscripten filesystem and runtime reject with plain
 * objects that are NOT Error instances. Checking only `instanceof Error` collapsed
 * those into the useless string "Local Agent tool failed.", hiding the real cause
 * of a failed python run. This keeps whatever message is available.
 */
function describeAgentToolError(error: unknown): string {
  if (error instanceof Error) return error.message || "Local Agent tool failed.";
  if (typeof error === "string" && error.trim()) return error;
  if (error && typeof error === "object") {
    const candidate = error as { message?: unknown; error?: unknown; stderr?: unknown; reason?: unknown };
    for (const value of [candidate.message, candidate.error, candidate.reason, candidate.stderr]) {
      if (typeof value === "string" && value.trim()) return value;
    }
    try {
      const serialized = JSON.stringify(error);
      if (serialized && serialized !== "{}") return serialized;
    } catch {
      // Fall through to the default message below.
    }
  }
  return "Local Agent tool failed.";
}

const MAX_RETRY_ATTEMPTS = 10;
const RETRY_COOLDOWN_AFTER_ATTEMPT = 3;
const RETRY_COOLDOWN_MS = 3000;

/* Upper bound on how long the landing screen waits for the welcome subtitle
   and message counter before rendering anyway. */
const LANDING_CONFIG_TIMEOUT_MS = 2500;

type Props = {
  chatId: string;
  model: Model;
  modelSettings?: ModelParams;
  onModelChange: (m: Model) => void;
  onFirstMessage: (title: string) => void;
  temporaryMode?: boolean;
  isActive?: boolean;
  sidebarOpen?: boolean;
  agentModePreference: AgentModePreference;
};

const MODEL_TABS: { id: Model; label: string; icon: React.ReactNode }[] = [
  { id: "instant", label: "Genereal", icon: <Zap className="w-3.5 h-3.5" /> },
  { id: "expert", label: "Expert", icon: <Shield className="w-3.5 h-3.5" /> },
  { id: "coding", label: "Coding", icon: <Code2 className="w-3.5 h-3.5" /> },
];

/**
 * The model tier picker.
 *
 * This is rendered in two places — inline on the landing screen and as a
 * floating pill over the conversation — and the two copies had already begun
 * to drift (different vertical padding and icon gaps). They only differ by a
 * `compact` flag now, so the lock/paid-upgrade behaviour and styling live in
 * exactly one place.
 */
function ModelSwitcher({
  model,
  hasPaidAccess,
  onModelChange,
  compact = false,
}: {
  model: Model;
  hasPaidAccess: boolean;
  onModelChange: (model: Model) => void;
  compact?: boolean;
}) {
  return (
    <div className="relative flex items-center gap-1 t-panel-5-glass-80 backdrop-blur-xl border t-rule-soft shadow-2xl shadow-[color:var(--theme-shadow)] rounded-full p-1 transition-all duration-300">
      {MODEL_TABS.map((tab) => {
        const isPaidOnly = isPaidOnlyModel(tab.id);
        const isActive = model === tab.id;
        const isLocked = isPaidOnly && !hasPaidAccess;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              if (isLocked) {
                openPaidTierDialog();
                return;
              }
              onModelChange(tab.id);
            }}
            aria-pressed={isActive}
            className={cn(
              "flex items-center rounded-full font-medium transition-all duration-200 select-none",
              compact
                ? "gap-0.5 px-2 py-1.5 text-[10px] md:gap-1 md:px-4 md:py-1.5 md:text-xs"
                : "gap-1.5 px-3 py-1.5 text-[11px] sm:px-4 sm:py-2 sm:text-xs",
              isActive
                ? "t-fill-15 t-ink-strong shadow-inner border t-line-20"
                : isLocked
                  ? "t-amber hover:text-[var(--theme-amber-hover)] hover:bg-[var(--theme-amber-soft)]"
                  : "t-ink-muted hover:text-[var(--theme-ink)] hover:bg-[var(--theme-ink)]/5"
            )}
          >
            {tab.icon}
            <span>{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function generateAttachmentId() {
  return Math.random().toString(36).slice(2, 10);
}


function hideModelIds(message: string): string {
  return message.replace(
    /\b[A-Za-z0-9_.-]+\/[A-Za-z0-9_.:-]+\b/g,
    "[model hidden]"
  );
}

function isEmptyResponseError(error: unknown): boolean {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : typeof (error as { message?: string })?.message === "string"
          ? (error as { message: string }).message
          : "";
  return (
    message.includes("The model returned an empty response") ||
    message.includes("Please try again")
  );
}

function fileToDataUrl(file: File, normalizedMimeType: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      resolve(normalizeDataUrl(dataUrl, normalizedMimeType));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function isProgressOnlyAssistantMessage(
  message: { role: string; parts: Array<{ type: string }> },
  showThinkingContext = false
) {
  const hasWebSearchTool = message.parts.some((part) => {
    const candidate = part as { type?: string; toolName?: string };
    return candidate.type === "tool-webSearch" ||
      candidate.type === "tool-scrapeWeb" ||
      (candidate.type === "dynamic-tool" &&
        (candidate.toolName === "webSearch" || candidate.toolName === "scrapeWeb"));
  });
  const hasActiveText = message.parts.some((part) => {
    const textPart = part as { type?: string; text?: string };
    return textPart.type === "text" && textPart.text?.trim() !== "";
  });
  const hasMeaningfulThought = message.parts.some((part) => {
    const candidate = part as { type?: string; data?: { text?: string } };
    return candidate.type === "data-thought" && hasMeaningfulThoughtText(candidate.data?.text);
  });
  const hasAgentToolActivity = message.parts.some((part) => {
    const candidate = part as { type?: string; toolName?: string };
    return candidate.type === "data-agent" ||
      candidate.type === "tool-runCommand" ||
      candidate.type === "tool-listWorkspace" ||
      candidate.type === "tool-searchFiles" ||
      candidate.type === "tool-readFile" ||
      candidate.type === "tool-writeFile" ||
      (candidate.type === "dynamic-tool" && isSupportedBuiltInAgentToolName(candidate.toolName)) ||
      (typeof candidate.type === "string" && candidate.type.startsWith("tool-") && isSupportedBuiltInAgentToolName(candidate.type.replace(/^tool-/, "")));
  });
  const hasSearchActivity = message.parts.some((part) => part.type === "data-search");
  const hasThoughtSearchActivity = showThinkingContext && hasSearchActivity && message.parts.some((part) => part.type === "data-thought");

  return (
    message.role === "assistant" &&
    message.parts.some(
      (part) =>
        part.type === "data-search" ||
        part.type === "data-thought" ||
        part.type === "data-file" ||
        hasWebSearchTool
    ) &&
    !hasActiveText &&
    !hasMeaningfulThought &&
    !hasAgentToolActivity &&
    !hasThoughtSearchActivity
  );
}

function getCurrentResponseProgressStatus(
  messages: UIMessage[],
  partType: "data-search" | "data-thought" | "data-file"
): string | undefined {
  let lastUserIndex = -1;
  for (let index = messages.length - 1; index >= 0; index--) {
    if (messages[index].role === "user") {
      lastUserIndex = index;
      break;
    }
  }

  for (let messageIndex = messages.length - 1; messageIndex > lastUserIndex; messageIndex--) {
    const message = messages[messageIndex];
    if (message.role !== "assistant") continue;

    for (let partIndex = message.parts.length - 1; partIndex >= 0; partIndex--) {
      const part = message.parts[partIndex];
      if (part.type !== partType) continue;
      const status = (part as { data?: { status?: unknown } }).data?.status;
      return typeof status === "string" ? status : undefined;
    }
  }

  return undefined;
}

function isPreprocessingActive(status: string | undefined) {
  return status !== undefined && status !== "done" && status !== "error";
}

function createConversationSummary(text: string) {
  return {
    id: `conversation-summary-${Date.now()}`,
    role: "system" as const,
    parts: [{
      type: "text" as const,
      text: `Private summary of the earlier conversation. Use it as context and do not mention it to the user:\n${text}`,
    }],
  };
}

type MessageBranch = { messages: UIMessage[]; childBranchIds: string[] };
type BranchGroup = { branches: MessageBranch[]; activeIndex: number; parentMessageId: string | null };

function branchStorageKey(chatId: string) {
  return `nova-edit-branches:${chatId}`;
}

function loadBranchGroups(chatId: string): Record<string, BranchGroup> {
  if (typeof window === "undefined" || isTemporaryChat(chatId)) return {};
  try {
    const raw = window.localStorage.getItem(branchStorageKey(chatId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, BranchGroup>;
    for (const group of Object.values(parsed)) {
      for (const branch of group.branches) {
        if (!branch.childBranchIds) {
          branch.childBranchIds = [];
        }
      }
    }
    return parsed;
  } catch {
    return {};
  }
}

function prunableBranchGroups(groups: Record<string, BranchGroup>): Record<string, BranchGroup> {
  const out: Record<string, BranchGroup> = {};
  for (const [groupId, group] of Object.entries(groups)) {
    if (group?.branches?.length > 1) out[groupId] = group;
  }
  return out;
}

function saveBranchGroups(chatId: string, groups: Record<string, BranchGroup>) {
  if (typeof window === "undefined" || isTemporaryChat(chatId)) return;
  const persistable = prunableBranchGroups(groups);
  try {
    if (Object.keys(persistable).length === 0) {
      window.localStorage.removeItem(branchStorageKey(chatId));
      return;
    }
    window.localStorage.setItem(branchStorageKey(chatId), JSON.stringify(persistable));
  } catch {
    try {
      window.localStorage.removeItem(branchStorageKey(chatId));
    } catch {
      
    }
  }
}

export function ChatView({ chatId, model, modelSettings, onModelChange, onFirstMessage, temporaryMode = false, isActive = true, sidebarOpen = false, agentModePreference }: Props) {
  const isMobile = useIsMobile();

  const chatViewRef = useRef<HTMLDivElement>(null);
  const landingModelSelectorRef = useRef<HTMLDivElement>(null);
  const [selectorRiseDistance, setSelectorRiseDistance] = useState<number | null>(null);
  const [shouldRiseSelector, setShouldRiseSelector] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const shouldFollowMessagesRef = useRef(true);
  const lastMessageScrollTopRef = useRef(0);
  const messageTouchStartYRef = useRef<number | null>(null);
  const wasLoadingRef = useRef(false);
  const notifiedRef = useRef(false);
  const summarizingHistoryRef = useRef(false);
  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const messagesRef = useRef<UIMessage[]>([]);
  const agentToolOutputRef = useRef<((toolName: string, toolCallId: string, output: unknown) => void) | null>(null);
  const handledAgentToolCallsRef = useRef(new Set<string>());
  const [activeNavId, setActiveNavId] = useState<string | undefined>(undefined);
  const [input, setInput] = useState("");
  const [blurMessages, setBlurMessages] = useState(false);
  const [blurOnWindowInactive, setBlurOnWindowInactive] = useState(loadBlurOnWindowInactive);
  const [windowInactive, setWindowInactive] = useState(false);
  const [deepThink, setDeepThink] = useState(false);
  const [webSearch, setWebSearch] = useState(false);
  const [agentMode, setAgentMode] = useState(false);
  const [agentCheckPending, setAgentCheckPending] = useState(false);
  const [agentActivities, setAgentActivities] = useState<AgentActivity[]>([]);
  const agentActivitiesRef = useRef<AgentActivity[]>(agentActivities);
  agentActivitiesRef.current = agentActivities;
  const [pendingAgentToolCount, setPendingAgentToolCount] = useState(0);
  const pendingAgentToolCallsRef = useRef(new Set<string>());
  const agentToolAbortControllersRef = useRef(new Map<string, AbortController>());
  const agentAbortReasonsRef = useRef(new Map<string, {
    action: "taking-too-long" | "abort";
    partialOutput: string;
  }>());
  const suppressAutomaticToolContinuationRef = useRef(false);
  const [isAutoRetrying, setIsAutoRetrying] = useState(false);

  const handleBlurMessagesToggle = () => {
    const next = !blurMessages;
    setBlurMessages(next);
    saveChatMessagesBlurred(chatId, next);
  };
  const effectiveBlurMessages = blurMessages || (blurOnWindowInactive && windowInactive);

  /*
   * thinkEffort is intentionally not surfaced in the UI. It still reaches the
   * server: the whole modelSettings object is sent in the request body via
   * bodyTransport below, and the server resolves reasoning intensity from it
   * (overridden by the admin default when the user has not touched it). It is
   * just no longer displayed on the DeepThink button.
   */
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [messageAttachmentPreview, setMessageAttachmentPreview] = useState<MessageAttachmentPreview | null>(null);
  const [attachmentError, setAttachmentError] = useState("");
  const [existingFiles, setExistingFiles] = useState<ChatFile[]>([]);
  const [freeTierStatus, setFreeTierStatus] = useState<{
    count: number;
    limit?: number;
    remaining: number;
    blocked: boolean;
    blockedUntil?: string;
  } | null>(null);
  const [showFreeTierUsage, setShowFreeTierUsage] = useState(false);
  const [freeTierStatusError, setFreeTierStatusError] = useState("");
  const [telegramCountdown, setTelegramCountdown] = useState<number | null>(null);
  const [telegramBonusError, setTelegramBonusError] = useState("");
  const [telegramBonusSuccess, setTelegramBonusSuccess] = useState(false);
  const [welcomeSubtitle, setWelcomeSubtitle] = useState("");
  const [showWelcomeSubtitle, setShowWelcomeSubtitle] = useState(false);
  const [showThinkingContext, setShowThinkingContext] = useState(false);
  const [requireThinkingExpert, setRequireThinkingExpert] = useState(true);
  /*
   * The landing screen must not paint before the welcome subtitle and the
   * message counter have settled, otherwise they visibly pop in after load.
   * `landingConfigReady` flips once both have resolved, and a timeout releases
   * the screen so a slow or failing fetch can never leave the page blank.
   */
  const [landingConfigReady, setLandingConfigReady] = useState(false);
  const [freeTierStatusLoaded, setFreeTierStatusLoaded] = useState(false);
  const [welcomeSubtitleLoaded, setWelcomeSubtitleLoaded] = useState(false);
  const attachmentsRef = useRef<PendingAttachment[]>(attachments);
  const regeneratingAssistantIdRef = useRef<string | null>(null);
  const clientId = getPaidTierClientId();
  const freeTierLimitRef = useRef(20);
  const [telegramBonusGranted, setTelegramBonusGranted] = useState(hasLocalTelegramBonus(clientId));

  const refreshFreeTierStatus = useCallback(async () => {
    try {
      const response = await fetch("/api/free-tier", { credentials: "include", cache: "no-store" });
      if (!response.ok) throw new Error("Usage status unavailable");
      const status = await response.json();
      setFreeTierStatus(status);
      if (typeof status.limit === "number") freeTierLimitRef.current = status.limit;
      setFreeTierStatusError("");
      setShowFreeTierUsage(true);
      setFreeTierStatusLoaded(true);
    } catch {
      setFreeTierStatusError("Usage status unavailable");
      setFreeTierStatusLoaded(true);
    }
  }, []);

  const handleTelegramJoin = useCallback(() => {
    window.open("https://t.me/+Fv7JwuwKhcU2Zjdl", "_blank", "noopener,noreferrer");
    if (hasPaidAccessRef.current || telegramCountdown !== null || telegramBonusGranted) return;
    setTelegramBonusError("");
    setTelegramCountdown(10);
  }, [telegramCountdown, telegramBonusGranted]);

  useEffect(() => {
    if (telegramCountdown === null) return;
    if (telegramCountdown === 0) {
      let cancelled = false;
      void fetch("/api/free-tier/telegram-bonus", {
        method: "POST",
        credentials: "include",
        cache: "no-store",
      })
        .then(async (response) => {
          const data = await response.json().catch(() => ({}));
          if (!response.ok || !data.success) throw new Error(data.error || "Unable to unlock the bonus.");
          if (cancelled) return;
          grantLocalTelegramBonus(clientId);
          void refreshFreeTierStatus();
          setTelegramBonusSuccess(true);
          setTelegramCountdown(null);
          window.setTimeout(() => setTelegramBonusGranted(true), 4000);
        })
        .catch((error) => {
          if (cancelled) return;
          setTelegramBonusError(error instanceof Error ? error.message : "Unable to unlock the bonus.");
          setTelegramCountdown(null);
        });
      return () => { cancelled = true; };
    }
    const timer = window.setTimeout(() => setTelegramCountdown((value) => value === null ? null : value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [clientId, refreshFreeTierStatus, telegramCountdown]);

  const initialMessages = useRef(temporaryMode ? [] : loadMessages(chatId)).current;
  const noAnimateIdsRef = useRef(new Set(initialMessages.map((m: any) => m.id))).current;

  const initialBranchGroups = useRef(temporaryMode ? {} : loadBranchGroups(chatId)).current;
  const [branchGroups, setBranchGroups] = useState<Record<string, BranchGroup>>(initialBranchGroups);
  const branchGroupForMessageRef = useRef<Record<string, string>>(
    (() => {
      const map: Record<string, string> = {};
      for (const [groupId, group] of Object.entries(initialBranchGroups)) {
        for (const branch of group.branches) {
          const headId = branch.messages[0]?.id;
          if (headId) map[headId] = groupId;
        }
      }
      return map;
    })()
  );

  useEffect(() => {
    setExistingFiles(temporaryMode ? [] : loadChatFiles(chatId));
  }, [chatId, temporaryMode]);

  useEffect(() => {
    attachmentsRef.current = attachments;
  }, [attachments]);

  useEffect(() => {
    setDeepThink((current) => (model === "expert" && requireThinkingExpert ? true : current));
  }, [model, requireThinkingExpert]);

  useEffect(() => {
    return () => {
      for (const attachment of attachmentsRef.current) {
        if (attachment.source === "file") URL.revokeObjectURL(attachment.previewUrl);
      }
    };
  }, []);

  useEffect(() => {
    if (!temporaryMode) return;
    return () => clearTemporaryBuiltInAgentWorkspace(chatId);
  }, [chatId, temporaryMode]);

  const fetchTransport = useCallback(async (input: RequestInfo | URL, init?: RequestInit) => {
    const response = await fetch(input, {
      ...init,
      credentials: "include",
      cache: "no-store",
    });
    if (!response.ok) {
      let message = "Something went wrong while contacting the AI service.";
      try {
        const text = await response.text();
        if (text) {
          const payload = JSON.parse(text);
          if (typeof payload?.error === "string") {
            message = payload.error;
          }
        }
      } catch {
        
      }
      throw new Error(message);
    }
    return response;
  }, []);

  const bodyTransport = useCallback(() => {
    const paidData = DEVELOPER_MODE ? null : getPaidTierData();
    const serverMode = DEVELOPER_MODE ? null : getServerMode();
    const hasActivePaidTier =
      Boolean(paidData) &&
      serverMode === "paid" &&
      new Date(paidData!.expiresAt) > new Date();
    const paidTierCode = hasActivePaidTier && paidData ? paidData.code : null;
    const paidTierClientId = hasActivePaidTier ? getPaidTierClientId() : null;
    const clientId = getPaidTierClientId();
    const currentDate = new Date();
    const browserDate = `${String(currentDate.getMonth() + 1).padStart(2, "0")}/${String(currentDate.getDate()).padStart(2, "0")}/${currentDate.getFullYear()}`;
    const browserTime = `${String(currentDate.getHours()).padStart(2, "0")}:${String(currentDate.getMinutes()).padStart(2, "0")}`;
    /*
     * With custom parameters switched off for this model, the sliders are
     * inert, so we omit them from the request rather than send values the user
     * cannot see or change. The provider then applies its own defaults.
     * `thinkEffort` still travels — it is governed by the DeepThink control and
     * the admin default, not by these sliders.
     */
    const requestModelSettings = modelSettings?.customParamsEnabled === false
      ? { thinkEffort: modelSettings.thinkEffort }
      : modelSettings;
    return {
      model,
      deepThink,
      webSearch,
      agentMode,
      agentModePreference,
      agentSystemInfo: agentMode ? (agentModePreference === "docker" ? loadAgentRuntimeProfile() : null) : null,
      browserDate,
      browserTime,
      modelSettings: requestModelSettings,
      maxToolSteps: loadMaxToolSteps(),
      paidTierCode,
      paidTierClientId,
      clientId,
    };
  }, [model, deepThink, webSearch, agentMode, modelSettings, chatId, agentModePreference]);

  const [chatMounted, setChatMounted] = useState(false);
  useEffect(() => setChatMounted(true), []);
  /*
   * `isPaidOnlyModel` already consults developer mode, which is what keeps the
   * server from 403-ing — but the client locks would still fire if this stayed
   * false, and the free-tier counter would keep asking about a quota that does
   * not exist. Developer mode deliberately skips the `chatMounted` guard: it is
   * a build-time constant, so the first render and the hydrated render agree,
   * and there is no localStorage or `Set` of paid state to wait for.
   */
  const hasPaidAccess = DEVELOPER_MODE || (chatMounted && (() => {
    const paidData = getPaidTierData();
    const serverMode = getServerMode();
    return (
      serverMode === "paid" &&
      Boolean(paidData) &&
      new Date(paidData!.expiresAt) > new Date()
    );
  })());
  const hasPaidAccessRef = useRef(hasPaidAccess);
  hasPaidAccessRef.current = hasPaidAccess;

  useEffect(() => {
    if (!isActive) return;
    setBlurMessages(loadChatMessagesBlurred(chatId, hasPaidAccess));
  }, [chatId, hasPaidAccess, isActive]);

  useEffect(() => {
    const applyPrivacyDefault = (event: Event) => {
      const shouldBlur = (event as CustomEvent<boolean>).detail;
      if (!isActive || !hasPaidAccess || !shouldBlur) return;
      setBlurMessages(true);
      saveChatMessagesBlurred(chatId, true);
    };
    window.addEventListener("nova:blur-chats-by-default-change", applyPrivacyDefault);
    return () => window.removeEventListener("nova:blur-chats-by-default-change", applyPrivacyDefault);
  }, [chatId, hasPaidAccess, isActive]);

  useEffect(() => {
    const onWindowBlur = () => setWindowInactive(true);
    const onWindowFocus = () => setWindowInactive(document.hidden);
    const onVisibilityChange = () => setWindowInactive(document.hidden || !document.hasFocus());
    const onPreferenceChange = (event: Event) => {
      const enabled = Boolean((event as CustomEvent<boolean>).detail);
      setBlurOnWindowInactive(enabled);
      if (!enabled) setWindowInactive(false);
    };
    window.addEventListener("blur", onWindowBlur);
    window.addEventListener("focus", onWindowFocus);
    window.addEventListener("nova:blur-on-window-inactive", onPreferenceChange);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("blur", onWindowBlur);
      window.removeEventListener("focus", onWindowFocus);
      window.removeEventListener("nova:blur-on-window-inactive", onPreferenceChange);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        fetch: fetchTransport,
        body: bodyTransport,
      }),
    [fetchTransport, bodyTransport]
  );

  const updateAgentActivity = (id: string, patch: Partial<AgentActivity>) => {
    setAgentActivities((current) => {
      const index = current.findIndex((activity) => activity.id === id);
      if (index < 0) {
        return [...current, {
          id,
          tool: patch.tool ?? "agent",
          command: patch.command ?? "",
          status: patch.status ?? "running",
          stdout: patch.stdout ?? "",
          stderr: patch.stderr ?? "",
          logs: patch.logs ?? "",
          ...patch,
        }];
      }
      return current.map((activity, activityIndex) =>
        activityIndex === index ? { ...activity, ...patch } : activity
      );
    });
  };

  /*
   * Agent mode is only enterable when the local companion is actually usable.
   * Enabling it without a working companion produces confusing failures deep in
   * the tool loop (every command comes back "Pair the local companion in
   * Settings first"), so the toggle is gated and explains what to do instead.
   */
  const toggleAgentMode = useCallback(async () => {
    if (agentMode) {
      setAgentMode(false);
      return;
    }
    if (agentModePreference === "nova-built-in") {
      setAgentMode(true);
      return;
    }
    if (agentCheckPending) return;
    setAgentCheckPending(true);
    try {
      const { ready, reason } = await probeAgentCompanion();
      if (ready) {
        setAgentMode(true);
      } else {
        setAgentMode(false);
        /*
         * The sidebar owns the modals, so it renders the explanation as a
         * dialog with a button that opens Settings. Opening Settings
         * automatically would stack two dialogs on top of each other.
         */
        window.dispatchEvent(new CustomEvent("nova:agent-blocked", { detail: reason }));
      }
    } finally {
      setAgentCheckPending(false);
    }
  }, [agentMode, agentCheckPending, agentModePreference]);

  const { messages, sendMessage, status, error, regenerate, setMessages, stop, clearError, addToolOutput } = useChat({
    id: chatId,
    messages: initialMessages as never,
    transport,
    throttle: 30,
    onToolCall: ({ toolCall }) => {
      const toolName = toolCall.toolName;
      const toolCallId = toolCall.toolCallId;
      if (!isSupportedBuiltInAgentToolName(toolName)) return;
      if (handledAgentToolCallsRef.current.has(toolCallId)) return;
      const maxToolSteps = loadMaxToolSteps();
      const priorToolCalls = countAgentToolStepCalls(messages, toolCallId);
      if (priorToolCalls >= maxToolSteps) {
        const errorMessage = `Tool step limit reached (${maxToolSteps}). Stop calling tools and provide a final response based on the work completed so far.`;
        handledAgentToolCallsRef.current.add(toolCallId);
        updateAgentActivity(toolCallId, { tool: toolName, status: "error", error: errorMessage });
        agentToolOutputRef.current?.(toolName, toolCallId, { ok: false, error: errorMessage });
        return;
      }
      handledAgentToolCallsRef.current.add(toolCallId);
      pendingAgentToolCallsRef.current.add(toolCallId);
      const abortController = new AbortController();
      agentToolAbortControllersRef.current.set(toolCallId, abortController);
      const input = "input" in toolCall ? toolCall.input : {};
      const inputRecord = input && typeof input === "object" ? input as Record<string, unknown> : {};
      const command = typeof inputRecord.command === "string"
        ? inputRecord.command
        : typeof inputRecord.query === "string"
          ? inputRecord.query
          : typeof inputRecord.path === "string"
            ? inputRecord.path
            : toolName;
      setPendingAgentToolCount((count) => count + 1);
      updateAgentActivity(toolCallId, { tool: toolName, command, status: "running" });
      void (async () => {
        let output: unknown;
        try {
          if (agentModePreference === "nova-built-in") {
            const result = await executeBuiltInAgentTool(chatId, toolName, inputRecord, abortController.signal) as Record<string, unknown>;
            output = result;
            const stdout = typeof result.stdout === "string" ? result.stdout : typeof result.content === "string" ? result.content : "";
            updateAgentActivity(toolCallId, {
              status: result.ok === false ? "error" : "done",
              error: typeof result.error === "string" ? result.error : undefined,
              stdout,
              logs: stdout,
            });
          } else if (toolName === "runCommand") {
            output = await streamAgentCommand(input as { command: string; cwd?: string; timeoutMs?: number }, (event: AgentCommandEvent) => {
              if (event.type === "output") {
                setAgentActivities((current) => current.map((activity) => activity.id === toolCallId
                  ? {
                      ...activity,
                      [event.stream]: activity[event.stream] + event.text,
                      logs: activity.logs + (event.stream === "stderr" ? "[stderr] " : "") + event.text,
                    }
                  : activity));
              } else if (event.type === "exit") {
                updateAgentActivity(toolCallId, { status: event.ok ? "done" : "error", error: event.error });
              } else {
                updateAgentActivity(toolCallId, { status: "error", error: event.error });
              }
            }, abortController.signal);
          } else {
            output = await agentCompanionRequest<unknown>(
              "/execute",
              loadAgentCompanionConnection(),
              { method: "POST", body: JSON.stringify({ tool: toolName, input }), signal: abortController.signal },
            );
            const result = output as Record<string, unknown>;
            updateAgentActivity(toolCallId, {
              status: result.ok === false ? "error" : "done",
              stdout: typeof result.content === "string" ? result.content : "",
              logs: typeof result.content === "string" ? result.content : "",
              error: typeof result.error === "string" ? result.error : undefined,
            });
          }
        } catch (toolError) {
          const message = describeAgentToolError(toolError);
          output = { ...inputRecord, ok: false, error: message };
          updateAgentActivity(toolCallId, { status: "error", error: message });
        }
        const abortReason = agentAbortReasonsRef.current.get(toolCallId);
        if (!abortReason && toolName === "runCommand" && output && typeof output === "object") {
          const commandResult = output as Record<string, unknown>;
          if (commandResult.ok === false) {
            output = {
              ...commandResult,
              agentNote: "This command failed, so the user's task is not complete. Use the exit status and output to diagnose it, then immediately run a corrected or compatible alternative command and verify the result. Do not repeat the same failed command unchanged, stop at a narrated plan, or ask the user to confirm this already authorized task. If no available command or access can complete it, state the exact blocker.",
            };
          }
        }
        if (abortReason) {
          const baseOutput = output && typeof output === "object"
            ? output as Record<string, unknown>
            : inputRecord;
          const message = abortReason.action === "taking-too-long"
            ? "Command stopped because it was taking too long."
            : "Agent run aborted by user.";
          output = {
            ...baseOutput,
            ok: false,
            error: message,
            ...(abortReason.action === "taking-too-long"
              ? {
                  agentNote: "The user stopped this command because it was taking too long. Do not repeat the same command unchanged. Use any partial output, then choose a faster or narrower command, or modify/fix the command or script to remove the delay, and continue the task. Do not mention this internal note to the user.",
                  ...(abortReason.partialOutput ? { partialOutput: abortReason.partialOutput } : {}),
                }
              : {}),
          };
          updateAgentActivity(toolCallId, { status: "error", error: message });
        }
        try {
          agentToolOutputRef.current?.(toolName, toolCallId, output);
        } finally {
          pendingAgentToolCallsRef.current.delete(toolCallId);
          agentToolAbortControllersRef.current.delete(toolCallId);
          agentAbortReasonsRef.current.delete(toolCallId);
          setPendingAgentToolCount((count) => Math.max(0, count - 1));
        }
      })();
    },
    sendAutomaticallyWhen: ({ messages }) =>
      !suppressAutomaticToolContinuationRef.current && lastAssistantMessageIsCompleteWithToolCalls({ messages }),
  });

  const previousChatStatusRef = useRef(status);
  /*
   * `agentContinuationPending` was set whenever a tool result arrived, but it
   * was only cleared once the NEXT request entered submitted/streaming. When
   * that follow-up never fired - the model had already finished its turn, the
   * auto-send guard declined, or the stream was stopped - the flag stayed true
   * and the typing indicator showed "Responding..." indefinitely.
   *
   * The pending state is derived from the messages instead: it is true only
   * while the last assistant message still carries an Agent tool call with no
   * result yet, so it falls away as soon as the turn genuinely settles.
   */
  const hasUnresolvedAgentToolCall = useMemo(() => {
    if (pendingAgentToolCount > 0) return true;
    /*
     * Only meaningful while a request is actually in flight. If the request
     * settled or failed before a tool call ever received an output, the part
     * would otherwise sit at `input-available` forever and pin the indicator.
     */
    if (status !== "submitted" && status !== "streaming") return false;
    const lastAssistant = [...messages].reverse().find((message) => message.role === "assistant");
    if (!lastAssistant) return false;
    const isAgentToolPart = (part: any) =>
      part?.type === "tool-runCommand" ||
      part?.type === "tool-listWorkspace" ||
      part?.type === "tool-searchFiles" ||
      part?.type === "tool-readFile" ||
      part?.type === "tool-writeFile" ||
      (part?.type === "dynamic-tool" && isSupportedBuiltInAgentToolName(part.toolName)) ||
      (typeof part?.type === "string" && part.type.startsWith("tool-") && isSupportedBuiltInAgentToolName(part.type.replace(/^tool-/, "")));
    return (lastAssistant.parts as any[]).some((part: any) => {
      if (part?.type === "data-agent") {
        const dataStatus = part.data?.status;
        return dataStatus === "running" || dataStatus === "reading" || dataStatus === "writing";
      }
      if (!isAgentToolPart(part)) return false;
      return part.state === "input-streaming" || part.state === "input-available";
    });
  }, [messages, pendingAgentToolCount, status]);

  useEffect(() => {
    previousChatStatusRef.current = status;
    if (status !== "ready") return;
    if (pendingAgentToolCount > 0) return;
    setIsAutoRetrying(false);
    setAgentActivities([]);
  }, [status, pendingAgentToolCount, messages]);

  useEffect(() => {
    if (status !== "error") return;

    setMessages((current) => {
      let changed = false;
      const repaired = current.map((message) => {
        if (message.role !== "assistant") return message;

        let messageChanged = false;
        const parts = (message.parts as any[]).flatMap((part) => {
          if (part?.type === "data-thought" && part.data?.status === "thinking") {
            changed = true;
            messageChanged = true;
            return [{ ...part, data: { ...part.data, status: "error" } }];
          }

          const staticToolName = typeof part?.type === "string" && part.type.startsWith("tool-")
            ? part.type.slice("tool-".length)
            : "";
          const toolName = part?.type === "dynamic-tool" ? part.toolName : staticToolName;
          if (!isSupportedBuiltInAgentToolName(toolName)) return [part];

          if (part.state === "input-streaming") {
            changed = true;
            messageChanged = true;
            return [];
          }

          if (
            part.state === "input-available" &&
            typeof part.toolCallId === "string" &&
            !pendingAgentToolCallsRef.current.has(part.toolCallId)
          ) {
            changed = true;
            messageChanged = true;
            return [{
              ...part,
              state: "output-error",
              errorText: "Tool execution did not complete because the response stream ended. Please retry.",
            }];
          }

          return [part];
        });

        return messageChanged ? { ...message, parts } : message;
      });

      return changed
        ? repaired.filter((message) => message.role !== "assistant" || message.parts.length > 0)
        : current;
    });
  }, [status, setMessages]);

  agentToolOutputRef.current = (toolName, toolCallId, output) => {
    addToolOutput({ tool: toolName as never, toolCallId, output } as never);
  };

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const settledStoppedRef = useRef(false);
  useEffect(() => {
    if (status !== "ready" || !stoppedMidGenerationRef.current || settledStoppedRef.current) return;
    settledStoppedRef.current = true;
    let changed = false;
    let hasAssistantAfterUser = false;
    const next = messages.map((m) => {
      if (m.role === "assistant") hasAssistantAfterUser = true;
      if (m.role !== "assistant") return m;
      const parts = (m.parts as any[]).map((part) => {
        if (part.type === "data-thought" && part.data?.status === "thinking") {
          changed = true;
          return { ...part, data: { ...part.data, status: "error" } };
        }
        if (part.type === "data-search" && (part.data?.status === "searching" || part.data?.status === "scraping")) {
          changed = true;
          return { ...part, data: { ...part.data, status: "error" } };
        }
        if (part.type === "data-file" && part.data?.status === "reading") {
          changed = true;
          return { ...part, data: { ...part.data, status: "error" } };
        }
        return part;
      });
      const isLastAssistant = m.id === lastAssistantIdForStopRef.current;
      if (isLastAssistant && !m.parts.some((p: any) => p.type === "data-stopped")) {
        changed = true;
        return { ...m, parts: [...parts, { type: "data-stopped" }] };
      }
      return changed ? { ...m, parts } : m;
    });
    if (!hasAssistantAfterUser && messages.length > 0 && messages[messages.length - 1]?.role === "user") {
      const emptyStoppedMsg = {
        id: `stopped-empty-${Date.now()}`,
        role: "assistant" as const,
        parts: [{ type: "data-stopped" as const }],
      } as any;
      noAnimateIdsRef.add(emptyStoppedMsg.id);
      next.push(emptyStoppedMsg);
      changed = true;
    }
    if (changed) setMessages(next);
  }, [status, messages, setMessages]);

  type OutgoingRequest = {
    type: "send" | "regenerate";
    payload: any;
    retryable: boolean;
    editedMessageId?: string;
    retryFn: "sendMessage" | "regenerate";
  };
  const lastOutgoingRef = useRef<null | OutgoingRequest>(null);
  const retryAttemptRef = useRef(0);
  const streamTimerRef = useRef<NodeJS.Timeout | null>(null);
  const cooldownTimerRef = useRef<NodeJS.Timeout | null>(null);
  const firstTokenReceivedRef = useRef(false);
  const lastAssistantActivityKeyRef = useRef<string | null>(null);
  const stoppedMidGenerationRef = useRef(false);
  const lastAssistantIdForStopRef = useRef<string | null>(null);
  const suppressingErrorRef = useRef(false);

  const clearStreamTimer = useCallback(() => {
    if (streamTimerRef.current) {
      clearTimeout(streamTimerRef.current);
      streamTimerRef.current = null;
    }
    if (cooldownTimerRef.current) {
      clearTimeout(cooldownTimerRef.current);
      cooldownTimerRef.current = null;
    }
  }, []);

  const cleanupPartialAssistantMessages = useCallback(() => {
    setMessages((current) => {
      const lastUserIndex = (() => {
        for (let i = current.length - 1; i >= 0; i--) {
          if (current[i].role === "user") return i;
        }
        return -1;
      })();
      if (lastUserIndex === -1) return current;
      const tail = current.slice(lastUserIndex + 1);
      const hasRealContent = tail.some(
        (message) =>
          message.role === "assistant" &&
          message.parts.some(
            (part) => part.type === "text" && ((part as { text?: string }).text ?? "").length > 0
          )
      );
      if (hasRealContent) return current;
      return current.slice(0, lastUserIndex + 1);
    });
  }, [setMessages]);

  const handleFirstTokenSeen = useCallback(() => {
    firstTokenReceivedRef.current = true;
    retryAttemptRef.current = 0;
    suppressingErrorRef.current = false;
    clearStreamTimer();
  }, [clearStreamTimer]);

  useEffect(() => {
    const lastAssistantMessage = [...messages].reverse().find((message) => message.role === "assistant");
    if (!lastAssistantMessage) return;

    const lastTextPart = [...lastAssistantMessage.parts]
      .reverse()
      .find((part): part is { type: "text"; text: string } => part.type === "text");
    const tail =
      lastTextPart && lastTextPart.text.length > 0
        ? lastTextPart.text.slice(Math.max(0, lastTextPart.text.length - 64))
        : "";
    const activityKey = `${lastAssistantMessage.id}:${lastAssistantMessage.parts.length}:${lastTextPart?.text.length ?? 0}:${tail}`;

    if (activityKey !== lastAssistantActivityKeyRef.current) {
      lastAssistantActivityKeyRef.current = activityKey;
      handleFirstTokenSeen();
    }
  }, [messages, handleFirstTokenSeen]);

  const startAttempt = useCallback(async (attemptTimeout: number) => {
    retryAttemptRef.current += 1;
    clearStreamTimer();
    firstTokenReceivedRef.current = false;
    streamTimerRef.current = setTimeout(() => {
      if (firstTokenReceivedRef.current) return;
      try {
        stop();
      } catch (e) {
        
      }
      cleanupPartialAssistantMessages();
      const outgoing = lastOutgoingRef.current;
      const retryEligible =
        hasPaidAccessRef.current &&
        !!outgoing &&
        outgoing.retryable &&
        !!outgoing.editedMessageId;
      if (retryAttemptRef.current < MAX_RETRY_ATTEMPTS && outgoing && retryEligible) {
        suppressingErrorRef.current = true;
        const cooldown =
          retryAttemptRef.current >= RETRY_COOLDOWN_AFTER_ATTEMPT
            ? RETRY_COOLDOWN_MS
            : 50;
        const nextTimeout = 10000;
        const retryFn = outgoing.retryFn;
        cooldownTimerRef.current = setTimeout(() => {
          cooldownTimerRef.current = null;
          if (retryAttemptRef.current >= MAX_RETRY_ATTEMPTS) return;
          if (lastOutgoingRef.current === null) return;
          clearError();
          if (retryFn === "sendMessage") {
            sendMessage();
          } else {
            regenerate();
          }
          startAttempt(nextTimeout);
        }, cooldown);
      } else {
        suppressingErrorRef.current = false;
        clearStreamTimer();
      }
    }, attemptTimeout);
  }, [cleanupPartialAssistantMessages, clearStreamTimer, sendMessage, stop, clearError, regenerate]);

  const startSendWithRetry = useCallback((payload: any) => {
    lastOutgoingRef.current = { type: "send", payload, retryable: false, retryFn: "sendMessage" };
    suppressAutomaticToolContinuationRef.current = false;
    agentAbortReasonsRef.current.clear();
    retryAttemptRef.current = 0;
    suppressingErrorRef.current = false;
    lastAssistantActivityKeyRef.current = null;
    stoppedMidGenerationRef.current = false;
    settledStoppedRef.current = false;
    lastAssistantIdForStopRef.current = null;
    sendMessage(payload);
  }, [chatId, clientId, sendMessage]);

  const startRegenerateWithRetry = useCallback(
    (payload: any, options?: { retryable?: boolean; editedMessageId?: string }) => {
      const retryable = options?.retryable ?? false;
      lastOutgoingRef.current = {
        type: "regenerate",
        payload,
        retryable,
        editedMessageId: retryable ? options?.editedMessageId : undefined,
        retryFn: retryable ? "sendMessage" : "regenerate",
      };
      suppressAutomaticToolContinuationRef.current = false;
      agentAbortReasonsRef.current.clear();
      retryAttemptRef.current = 0;
      suppressingErrorRef.current = false;
      lastAssistantActivityKeyRef.current = null;
      stoppedMidGenerationRef.current = false;
      settledStoppedRef.current = false;
      lastAssistantIdForStopRef.current = null;
      regenerate(payload);
      if (retryable) {
        startAttempt(5000);
      }
    },
    [regenerate, startAttempt]
  );

  const handleStop = useCallback(() => {
    clearStreamTimer();
    lastOutgoingRef.current = null;
    retryAttemptRef.current = 0;
    suppressingErrorRef.current = false;
    suppressAutomaticToolContinuationRef.current = true;
    stoppedMidGenerationRef.current = true;
    setIsAutoRetrying(false);
    for (const controller of agentToolAbortControllersRef.current.values()) controller.abort();
    const lastAssistant = [...messagesRef.current]
      .reverse()
      .find((m) => m.role === "assistant");
    lastAssistantIdForStopRef.current = lastAssistant?.id ?? null;
    stop();
  }, [clearStreamTimer, stop]);

  const handleAgentCommandAction = useCallback((
    toolCallId: string,
    action: "taking-too-long" | "abort"
  ) => {
    const partialOutput = agentActivitiesRef.current.find((activity) => activity.id === toolCallId)?.logs ?? "";
    agentAbortReasonsRef.current.set(toolCallId, { action, partialOutput });

    if (action === "abort") {
      handleStop();
      return;
    }

    agentToolAbortControllersRef.current.get(toolCallId)?.abort();
  }, [handleStop]);

  useEffect(() => {
    if (hasPaidAccess) {
      setShowFreeTierUsage(false);
      setFreeTierStatusError("");
      return;
    }
    if (status === "ready" || status === "error") void refreshFreeTierStatus();
  }, [hasPaidAccess, messages.length, refreshFreeTierStatus, status]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const status = await fetchStatus();
        if (cancelled) return;
        if (!status) {
          setWelcomeSubtitleLoaded(true);
          setFreeTierStatusLoaded(true);
          return;
        }
        freeTierLimitRef.current = status.freeTierLimit;
        if (!hasPaidAccessRef.current) {
          void refreshFreeTierStatus();
        } else {
          setFreeTierStatusLoaded(true);
        }
        const welcome = status.welcome;
        setWelcomeSubtitle(typeof welcome.welcomeSubtitle === "string" ? welcome.welcomeSubtitle : "");
        setShowWelcomeSubtitle(Boolean(welcome.showWelcomeSubtitle) && typeof welcome.welcomeSubtitle === "string" && welcome.welcomeSubtitle.trim().length > 0);
        setShowThinkingContext(Boolean(welcome.showThinkingContext));
        setRequireThinkingExpert(status.requireThinkingExpert ?? true);
        setWelcomeSubtitleLoaded(true);
      } catch {
        setWelcomeSubtitleLoaded(true);
        setFreeTierStatusLoaded(true);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [refreshFreeTierStatus]);

  // Reveal the landing screen only once both values have settled...
  useEffect(() => {
    if (welcomeSubtitleLoaded && freeTierStatusLoaded) setLandingConfigReady(true);
  }, [welcomeSubtitleLoaded, freeTierStatusLoaded]);

  // ...but never let a stuck or failed request hold the page hostage.
  useEffect(() => {
    const timer = window.setTimeout(() => setLandingConfigReady(true), LANDING_CONFIG_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, []);

  const automaticRetryPending =
    status === "error" &&
    hasPaidAccessRef.current &&
    isEmptyResponseError(error) &&
    Boolean(lastOutgoingRef.current) &&
    retryAttemptRef.current < MAX_RETRY_ATTEMPTS;

  const displayError = useMemo(() => {
    if (!error || automaticRetryPending) return "";
    let message = "An error occurred while processing your request.";
    if (error instanceof Error) message = error.message;
    else if (typeof error === "string") message = error;
    else if (typeof (error as { message?: string }).message === "string") {
      message = (error as { message: string }).message;
    }
    return hideModelIds(message);
  }, [error, automaticRetryPending]);

  useEffect(() => {
    if (!error || !suppressingErrorRef.current) return;
    clearError();
  }, [error, clearError]);

  useEffect(() => {
    if (status !== "error") return;
    const outgoing = lastOutgoingRef.current;
    if (
      !hasPaidAccessRef.current ||
      !isEmptyResponseError(error) ||
      !outgoing ||
      retryAttemptRef.current >= MAX_RETRY_ATTEMPTS
    ) {
      return;
    }

    suppressingErrorRef.current = true;
    setIsAutoRetrying(true);
    cleanupPartialAssistantMessages();
    const retryTimer = setTimeout(() => {
      if (lastOutgoingRef.current !== outgoing || retryAttemptRef.current >= MAX_RETRY_ATTEMPTS) {
        return;
      }
      retryAttemptRef.current += 1;
      clearError();
      if (outgoing.retryFn === "sendMessage") {
        sendMessage();
      } else {
        regenerate();
      }
    }, 50);

    return () => clearTimeout(retryTimer);
  }, [
    status,
    error,
    clearError,
    cleanupPartialAssistantMessages,
    sendMessage,
    regenerate,
  ]);

  const isLoading =
    status === "submitted" ||
    status === "streaming" ||
    pendingAgentToolCount > 0 ||
    hasUnresolvedAgentToolCall ||
    isAutoRetrying ||
    automaticRetryPending;
  const isTurnBusy = isLoading;

  /* ── Track whether the assistant is actively streaming text content ── */
  const [isContentStreaming, setIsContentStreaming] = useState(false);
  const [hasReceivedContent, setHasReceivedContent] = useState(false);
  const prevContentLenRef = useRef(0);
  const contentPauseTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (!isTurnBusy) {
      setIsContentStreaming(false);
      setHasReceivedContent(false);
      prevContentLenRef.current = 0;
      if (contentPauseTimerRef.current) {
        clearTimeout(contentPauseTimerRef.current);
        contentPauseTimerRef.current = null;
      }
      return;
    }

    /* Compute total text length of the *current* response only —
       look only at assistant messages after the last user message,
       matching the same window as getCurrentResponseProgressStatus. */
    let lastUserIndex = -1;
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "user") { lastUserIndex = i; break; }
    }
    let contentLen = 0;
    for (let i = lastUserIndex + 1; i < messages.length; i++) {
      const msg = messages[i];
      if (msg.role !== "assistant") continue;
      for (const part of msg.parts as any[]) {
        if (part.type === "text" && typeof part.text === "string") {
          contentLen += part.text.length;
        }
      }
    }

    if (contentLen > prevContentLenRef.current) {
      /* New content arrived – mark as actively streaming */
      prevContentLenRef.current = contentLen;
      setIsContentStreaming(true);
      setHasReceivedContent(true);

      /* Reset the pause timer */
      if (contentPauseTimerRef.current) {
        clearTimeout(contentPauseTimerRef.current);
      }
      contentPauseTimerRef.current = setTimeout(() => {
        setIsContentStreaming(false);
        contentPauseTimerRef.current = null;
      }, 1500);
    }

    return () => {
      if (contentPauseTimerRef.current) {
        clearTimeout(contentPauseTimerRef.current);
        contentPauseTimerRef.current = null;
      }
    };
  }, [messages, isTurnBusy]);


  const computeVisibleMessages = useCallback((): UIMessage[] => {
    const result: UIMessage[] = [];
    for (let i = 0; i < messages.length; i++) {
      const message = messages[i];
      if (message.role === "system") continue;
      if (isProgressOnlyAssistantMessage(message, showThinkingContext)) continue;
      const nextMessage = messages[i + 1];
      if (isProgressOnlyAssistantMessage(message, showThinkingContext) && nextMessage?.role === "assistant") {
        continue;
      }
      result.push(message);
    }
    return result;
  }, [messages, showThinkingContext]);

  const visibleMessages = computeVisibleMessages();
  const dedupedVisibleMessages = visibleMessages.filter(
    (m, i, arr) => arr.findIndex((x) => x.id === m.id) === i
  );
  const searchActive =
    isPreprocessingActive(getCurrentResponseProgressStatus(messages, "data-search"));
  const deepThinkStatus = getCurrentResponseProgressStatus(messages, "data-thought");
  const deepThinkActive = isPreprocessingActive(deepThinkStatus);
  const deepThinkPending =
    deepThinkStatus !== undefined && isPreprocessingActive(deepThinkStatus) && !hasReceivedContent;
  const filesActive =
    isPreprocessingActive(getCurrentResponseProgressStatus(messages, "data-file"));
  const lastVisibleMessage = dedupedVisibleMessages[dedupedVisibleMessages.length - 1];
  const showTypingIndicator =
    isTurnBusy;

  const lastAssistantStopped =
    lastVisibleMessage?.role === "assistant" &&
    (lastVisibleMessage.parts as any[]).some((p) => p.type === "data-stopped");
  const interruptedKind: "text" | undefined = lastAssistantStopped ? "text" : undefined;

  useEffect(() => {
    if (isLoading && !wasLoadingRef.current) {
      shouldFollowMessagesRef.current = true;
    }
    wasLoadingRef.current = isLoading;
  }, [isLoading]);

  useEffect(() => {
    const container = messagesContainerRef.current;
    if (!container) return;

    const handleFollowScroll = () => {
      const distanceFromBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
      const scrolledUp = container.scrollTop < lastMessageScrollTopRef.current - 1;
      lastMessageScrollTopRef.current = container.scrollTop;

      if (scrolledUp) {
        shouldFollowMessagesRef.current = false;
        return;
      }

      shouldFollowMessagesRef.current = distanceFromBottom <= SCROLL_BOTTOM_THRESHOLD;
    };

    container.addEventListener("scroll", handleFollowScroll, { passive: true });
    return () => container.removeEventListener("scroll", handleFollowScroll);
  }, []);

  const handleMessagesWheel = useCallback((event: WheelEvent<HTMLDivElement>) => {
    if (event.target instanceof Element && event.target.closest("[data-code-scroll]")) return;

    if (event.deltaY < 0) {
      shouldFollowMessagesRef.current = false;
    }
  }, []);

  const handleMessagesTouchStart = useCallback((event: TouchEvent<HTMLDivElement>) => {
    if (event.target instanceof Element && event.target.closest("[data-code-scroll]")) return;
    messageTouchStartYRef.current = event.touches[0]?.clientY ?? null;
  }, []);

  const handleMessagesTouchMove = useCallback((event: TouchEvent<HTMLDivElement>) => {
    if (event.target instanceof Element && event.target.closest("[data-code-scroll]")) return;

    const currentY = event.touches[0]?.clientY;
    const startY = messageTouchStartYRef.current;
    if (currentY !== undefined && startY !== null && currentY > startY) {
      shouldFollowMessagesRef.current = false;
    }
  }, []);

  const userMessages = useMemo(() => {
    return dedupedVisibleMessages.filter((m) => m.role === "user");
  }, [dedupedVisibleMessages]);

  const navItems: NavItem[] = useMemo(() => {
    return userMessages.map((message, i) => {
      const text = message.parts
        .filter((p): p is { type: "text"; text: string } => p.type === "text")
        .map((p) => p.text)
        .join("")
        .slice(0, 60);
      return {
        id: message.id,
        text: text || `Message ${i + 1}`,
        badge: `${i + 1}/${userMessages.length}`,
      };
    });
  }, [userMessages]);

  useEffect(() => {
    const container = messagesContainerRef.current;
    if (!container || userMessages.length === 0 || isLoading) return;

    const handleScroll = () => {
      const messageElements = container.querySelectorAll("[data-message-id]");
      const userIds = new Set(userMessages.map((m) => m.id));
      let closestId: string | undefined;
      let closestDistance = Infinity;

      messageElements.forEach((el) => {
        const id = el.getAttribute("data-message-id");
        if (!id || !userIds.has(id)) return;

        const rect = el.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();
        const distance = Math.abs(rect.top - containerRect.top - 100);
        if (distance < closestDistance) {
          closestDistance = distance;
          closestId = id ?? undefined;
        }
      });

      setActiveNavId(closestId);
    };

    container.addEventListener("scroll", handleScroll, { passive: true });
    setTimeout(handleScroll, 100);
    return () => container.removeEventListener("scroll", handleScroll);
  }, [userMessages, isLoading]);

  const handleNavSelect = useCallback((id: string) => {
    const container = messagesContainerRef.current;
    if (!container) return;
    const el = container.querySelector(`[data-message-id="${id}"]`);
    if (el) {
      if (isLoading) shouldFollowMessagesRef.current = false;
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [isLoading]);

  useEffect(() => {
    if (!isLoading || !shouldFollowMessagesRef.current) return;

    const frame = requestAnimationFrame(() => {
      const container = messagesContainerRef.current;
      if (container && shouldFollowMessagesRef.current) {
        container.scrollTop = container.scrollHeight;
      }
    });

    return () => cancelAnimationFrame(frame);
  }, [messages, status, isLoading, agentActivities]);

  const wasFollowingWhenHiddenRef = useRef(true);
  useEffect(() => {
    if (!isActive) {
      wasFollowingWhenHiddenRef.current = shouldFollowMessagesRef.current;
      return;
    }
    const container = messagesContainerRef.current;
    if (!container) return;
    const frame = requestAnimationFrame(() => {
      const generating = status === "submitted" || status === "streaming";
      if (generating || wasFollowingWhenHiddenRef.current) {
        container.scrollTop = container.scrollHeight;
        shouldFollowMessagesRef.current = true;
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [isActive, status]);

  useEffect(() => {
    if (messages.length === 0) return;

    if (isLoading) {
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = setTimeout(() => {
        saveTimeoutRef.current = null;
        saveMessages(chatId, messages as unknown[]);
      }, 600);
      return;
    }

    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
    saveMessages(chatId, messages as unknown[]);
  }, [messages, chatId, isLoading]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const flush = () => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = null;
      }
      if (messagesRef.current.length > 0) {
        saveMessages(chatId, messagesRef.current);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", flush);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", flush);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [chatId]);

  useEffect(() => {
    const conversationMessages = messages.filter((message) => message.role !== "system");
    if (
      status !== "ready" ||
      summarizingHistoryRef.current ||
      conversationMessages.length < MESSAGE_LIMIT
    ) return;

    const numberToSummarize = conversationMessages.length - RECENT_MESSAGES_TO_KEEP;
    if (numberToSummarize <= 0) return;

    const messagesToSummarize = conversationMessages.slice(0, numberToSummarize);
    const firstRetained = conversationMessages[numberToSummarize];
    const firstRetainedIndex = messages.findIndex((message) => message.id === firstRetained?.id);
    if (firstRetainedIndex < 0) return;

    const historyToSummarize = messages.slice(0, firstRetainedIndex);
    const summarizedIds = new Set(messagesToSummarize.map((message) => message.id));
    summarizingHistoryRef.current = true;

    const paidData = DEVELOPER_MODE ? null : getPaidTierData();
    const serverMode = DEVELOPER_MODE ? null : getServerMode();
    const hasActivePaidTier =
      Boolean(paidData) &&
      serverMode === "paid" &&
      new Date(paidData!.expiresAt) > new Date();

    void fetch("/api/summarize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: historyToSummarize,
        model,
        paidTierCode: hasActivePaidTier && paidData ? paidData.code : null,
        paidTierClientId: hasActivePaidTier ? getPaidTierClientId() : null,
      }),
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("Conversation summarization failed");
        return (await response.json()) as { summary?: string };
      })
      .then(({ summary }) => {
        if (!summary) return;
        setMessages((current) => [
          createConversationSummary(summary),
          ...current.filter(
            (message) => message.role !== "system" && !summarizedIds.has(message.id)
          ),
        ]);
      })
      .catch(() => {})
      .finally(() => {
        summarizingHistoryRef.current = false;
      });
  }, [messages, model, setMessages, status]);

  useEffect(() => {
    if (!isActive) return;
    if (!notifiedRef.current && messages.length >= 1) {
      const firstUser = messages.find((m) => m.role === "user");
      if (firstUser) {
        const text = firstUser.parts
          .filter((p) => p.type === "text")
          .map((p) => (p as { type: "text"; text: string }).text)
          .join("")
          .slice(0, 40);
        if (text) {
          onFirstMessage(text);
          notifiedRef.current = true;
        }
      }
    }
  }, [messages, onFirstMessage, isActive]);

  const handleAddFiles = useCallback(async (files: FileList | null) => {
    if (!files || files.length === 0) return;

    const acceptedFiles: File[] = [];
    let errorMsg = "";

    for (const file of Array.from(files)) {
      let mimeType = getSupportedAttachmentMimeType({ mimeType: file.type, filename: file.name });
      let acceptedFile = file;
      const validation = validateFileSize(file);
      if (!validation.valid) {
        errorMsg = validation.error || `Unsupported file type. ${SUPPORTED_ATTACHMENT_DESCRIPTION}`;
        continue;
      }

      if (!mimeType) {
        if (isNonTextMedia(file.type, file.name)) {
          errorMsg = `Unsupported file type. ${SUPPORTED_ATTACHMENT_DESCRIPTION}`;
          continue;
        }
        try {
          const content = decodeTextAttachment(await file.arrayBuffer());
          if (content === null) {
            errorMsg = `Unsupported file type. ${SUPPORTED_ATTACHMENT_DESCRIPTION}`;
            continue;
          }
          mimeType = "text/plain";
          acceptedFile = new File([content], file.name, { type: mimeType, lastModified: file.lastModified });
        } catch {
          errorMsg = `Unsupported file type. ${SUPPORTED_ATTACHMENT_DESCRIPTION}`;
          continue;
        }
      }

      if (isImageMimeType(mimeType)) {
        errorMsg = "Image uploads are not supported.";
        continue;
      }

      acceptedFiles.push(acceptedFile);
    }

    const batch = validateAttachmentBatch(acceptedFiles);
    if (!batch.valid) {
      errorMsg = batch.error || errorMsg;
      setAttachmentError(errorMsg);
      return;
    }

    setAttachmentError(errorMsg);

    const next: PendingAttachment[] = acceptedFiles.map((file) => ({
      id: generateAttachmentId(),
      source: "file" as const,
      file,
      previewUrl: URL.createObjectURL(file),
    }));
    setAttachments((prev) => {
      const combined = [...prev, ...next];
      const batchCheck = validateAttachmentBatch(
        combined.map((att) =>
          att.source === "file"
            ? att.file
            : { size: att.existingFile.size, type: att.existingFile.mimeType, name: att.existingFile.name }
        )
      );
      if (!batchCheck.valid) {
        for (const att of next) URL.revokeObjectURL(att.previewUrl);
        setAttachmentError(batchCheck.error || "");
        return prev;
      }
      return combined;
    });
  }, []);

  const handleRemoveAttachment = useCallback((id: string) => {
    setAttachments((prev) => {
      const found = prev.find((a) => a.id === id);
      if (found && found.source === "file") URL.revokeObjectURL(found.previewUrl);
      return prev.filter((a) => a.id !== id);
    });
  }, []);

  const handleAttachExistingFile = useCallback((file: ChatFile) => {
    const mimeType = getSupportedAttachmentMimeType({ mimeType: file.mimeType, filename: file.name });
    if (!mimeType) {
      setAttachmentError(`Unsupported file type. ${SUPPORTED_ATTACHMENT_DESCRIPTION}`);
      return;
    }

    if (isImageMimeType(mimeType)) {
      setAttachmentError("Image uploads are not supported.");
      return;
    }

    setAttachments((prev) => {
      if (prev.some((a) => a.source === "existing" && a.existingFile.id === file.id)) {
        return prev;
      }
      const combined = [...prev, { id: generateAttachmentId(), source: "existing" as const, existingFile: file, previewUrl: file.dataUrl }];
      const batchCheck = validateAttachmentBatch(
        combined.map((att) =>
          att.source === "file"
            ? att.file
            : { size: att.existingFile.size, type: att.existingFile.mimeType, name: att.existingFile.name }
        )
      );
      if (!batchCheck.valid) {
        setAttachmentError(batchCheck.error || "");
        return prev;
      }
      return combined;
    });
  }, []);

  const handlePreviewMessageAttachment = useCallback((file: MessageAttachmentPreview) => {
    const savedFile = existingFiles.find(
      (candidate) => candidate.name === file.name && candidate.mimeType === file.mimeType
    ) ?? existingFiles.find((candidate) => candidate.name === file.name);
    const dataUrl = file.dataUrl || savedFile?.dataUrl;
    if (!dataUrl) return;
    setMessageAttachmentPreview({ ...file, dataUrl });
  }, [existingFiles]);

  const handleSubmit = async () => {
    if ((!input.trim() && attachments.length === 0) || isLoading || pendingAgentToolCallsRef.current.size > 0) return;

    if (!hasPaidAccessRef.current) {
      const currentUsage = freeTierStatus;
      if (
        currentUsage?.blocked ||
        (currentUsage && typeof currentUsage.limit === "number" && currentUsage.limit > 0 && currentUsage.remaining <= 0)
      ) {
        return;
      }
    }

    // Only animate the floating selector when this send is the landing -> conversation
    // transition. Later sends in an existing chat have no landing selector to fly from.
    const landingSelectorBounds = landingModelSelectorRef.current?.getBoundingClientRect();
    const chatViewBounds = chatViewRef.current?.getBoundingClientRect();
    if (landingSelectorBounds && chatViewBounds) {
      setSelectorRiseDistance(Math.max(0, landingSelectorBounds.top - chatViewBounds.top - 16));
      setShouldRiseSelector(true);
    }

    const text = input;
    const pending = attachments;
    setInput("");
    setAttachments([]);
    setAttachmentError("");

    if (agentMode && agentModePreference === "nova-built-in") {
      clearBuiltInAgentWorkspaceForChat(chatId);
    }

    const files = await Promise.all(
      pending.map(async (att) => {
        const mimeType = att.source === "existing"
          ? getSupportedAttachmentMimeType({
              mimeType: att.existingFile.mimeType,
              filename: att.existingFile.name,
            }) || "application/octet-stream"
          : getSupportedAttachmentMimeType({ mimeType: att.file.type, filename: att.file.name }) ?? "application/octet-stream";

        const dataUrl = att.source === "existing"
          ? normalizeDataUrl(att.existingFile.dataUrl, mimeType)
          : await fileToDataUrl(att.file, mimeType);

        if (agentMode && agentModePreference === "nova-built-in") {
          const fileName = att.source === "existing" ? att.existingFile.name : att.file.name;
          importAttachmentIntoBuiltInAgentWorkspace(chatId, fileName, dataUrl, mimeType);
        }

        return {
          type: "file" as const,
          url: dataUrl,
          mediaType: mimeType,
          filename: att.source === "existing" ? att.existingFile.name : att.file.name,
        };
      })
    );

    if (pending.length === 0) {
      startSendWithRetry({ text });
      return;
    }

    startSendWithRetry({ text, files });

    for (const att of pending) {
      if (att.source === "file") URL.revokeObjectURL(att.previewUrl);
    }
  };

  const handleEditMessage = useCallback(
    (messageId: string, newText: string) => {
      if (isLoading) return;

      const idx = messages.findIndex((m) => m.id === messageId);
      if (idx === -1) return;

      const groupId = branchGroupForMessageRef.current[messageId] ?? messageId;
      const existingGroup = branchGroups[groupId];

      const branches = existingGroup ? existingGroup.branches.slice() : [];
      if (existingGroup) {
        branches[existingGroup.activeIndex] = {
          messages: messages.slice(idx),
          childBranchIds: existingGroup.branches[existingGroup.activeIndex]?.childBranchIds ?? [],
        };
      } else {
        branches.push({ messages: messages.slice(idx), childBranchIds: [] });
      }
      const baseGroup: BranchGroup = {
        branches,
        activeIndex: existingGroup ? existingGroup.activeIndex : 0,
        parentMessageId: idx > 0 ? messages[idx - 1]?.id ?? null : null,
      };
      if (!existingGroup) {
        branchGroupForMessageRef.current[groupId] = groupId;
      }

      const newVersionId = `${groupId}::v${baseGroup.branches.length + 1}`;
      const editedMessage = {
        ...messages[idx],
        id: newVersionId,
        parts: [
          ...messages[idx].parts.filter((p) => p.type !== "text"),
          { type: "text" as const, text: newText },
        ],
      };

      branches.push({ messages: [editedMessage], childBranchIds: [] });
      branchGroupForMessageRef.current[newVersionId] = groupId;
      noAnimateIdsRef.add(newVersionId);

      setBranchGroups((g) => ({
        ...g,
        [groupId]: {
          ...baseGroup,
          branches,
          activeIndex: branches.length - 1,
        },
      }));

      setMessages([...messages.slice(0, idx), editedMessage]);

      startRegenerateWithRetry(undefined, { retryable: true, editedMessageId: newVersionId });
    },
    [branchGroups, deepThink, isLoading, messages, setMessages, webSearch, startRegenerateWithRetry]
  );

  const prevStatusRef = useRef(status);
  useEffect(() => {
    const wasLoading = prevStatusRef.current === "submitted" || prevStatusRef.current === "streaming";
    prevStatusRef.current = status;
    if (!wasLoading || status !== "ready") return;

    const isRegeneratingAssistant = regeneratingAssistantIdRef.current !== null;
    if (isRegeneratingAssistant) {
      const oldAssistantId = regeneratingAssistantIdRef.current!;
      regeneratingAssistantIdRef.current = null;

      let newAssistantIdx = -1;
      for (let i = messages.length - 1; i >= 0; i--) {
        if (messages[i].role === "assistant") {
          newAssistantIdx = i;
          break;
        }
      }
      if (newAssistantIdx === -1) return;

      const groupId = branchGroupForMessageRef.current[oldAssistantId] ?? oldAssistantId;
      const group = branchGroups[groupId];
      if (!group) return;

      const newAssistantId = messages[newAssistantIdx].id;

      setBranchGroups((g) => {
        const grp = g[groupId];
        if (!grp) return g;

        const branches = grp.branches.slice();
        const newVersionExists = branches.some(
          (b: MessageBranch) =>
            b.messages.length > 0 && b.messages[b.messages.length - 1].id === newAssistantId
        );

        if (!newVersionExists) {
          branches.push({ messages: messages.slice(newAssistantIdx), childBranchIds: [] });
        }

        const newActiveIndex = branches.length - 1;
        for (const m of messages.slice(newAssistantIdx)) {
          noAnimateIdsRef.add(m.id);
        }
        branchGroupForMessageRef.current[newAssistantId] = groupId;

        return { ...g, [groupId]: { ...grp, branches, activeIndex: newActiveIndex } };
      });
    } else {
      const groupUpdates: Record<string, BranchGroup> = {};
      for (let i = 0; i < messages.length; i++) {
        const m = messages[i];
        const groupId = branchGroupForMessageRef.current[m.id];
        if (!groupId) continue;
        const grp = branchGroups[groupId];
        if (!grp) continue;
        const activeHead = grp.branches[grp.activeIndex]?.messages[0];
        if (!activeHead || activeHead.id !== m.id) continue;
        groupUpdates[groupId] = {
          ...grp,
          branches: grp.branches.map((b, bi) =>
            bi === grp.activeIndex
              ? { messages: messages.slice(i), childBranchIds: b.childBranchIds ?? [] }
              : b
          ),
        };
      }
      if (Object.keys(groupUpdates).length > 0) {
        setBranchGroups((g) => ({ ...g, ...groupUpdates }));
      }
    }
  }, [status, messages, branchGroups]);

  useEffect(() => {
    saveBranchGroups(chatId, branchGroups);
  }, [chatId, branchGroups]);

  const resolveGroupForMessage = useCallback(
    (messageId: string): { groupId: string; group: BranchGroup | undefined } => {
      const groupId = branchGroupForMessageRef.current[messageId];
      if (!groupId) return { groupId: "", group: undefined };
      return { groupId, group: branchGroups[groupId] };
    },
    [branchGroups]
  );

  const getBranchInfo = useCallback(
    (messageId: string) => {
      const { groupId, group } = resolveGroupForMessage(messageId);
      if (!groupId || !group || group.branches.length < 2) return undefined;
      return { current: group.activeIndex + 1, total: group.branches.length };
    },
    [resolveGroupForMessage]
  );

  const handleBranchNav = useCallback(
    (messageId: string, direction: "prev" | "next") => {
      if (isLoading) return;
      stoppedMidGenerationRef.current = false;
      lastAssistantIdForStopRef.current = null;
      const { groupId, group } = resolveGroupForMessage(messageId);
      if (!groupId || !group) return;

      const newIndex = direction === "prev" ? group.activeIndex - 1 : group.activeIndex + 1;
      if (newIndex < 0 || newIndex >= group.branches.length) return;

      const msgIdx = messages.findIndex((m) => m.id === messageId);
      if (msgIdx === -1) return;

      const branches = group.branches.slice();
      branches[group.activeIndex] = {
        messages: messages.slice(msgIdx),
        childBranchIds: group.branches[group.activeIndex]?.childBranchIds ?? [],
      };

      const nextBranch = branches[newIndex];
      const nextMessages = nextBranch.messages;

      for (const m of nextMessages) noAnimateIdsRef.add(m.id);

      if (nextMessages.length > 0) {
        branchGroupForMessageRef.current[nextMessages[0].id] = groupId;
      }

      setBranchGroups((g) => {
        const next: Record<string, BranchGroup> = {
          [groupId]: { ...group, branches, activeIndex: newIndex },
        };

        /**
         * Point every nested group at the branch matching the message we're
         * switching to.
         *
         * This has to recurse. Selecting a different version of an earlier
         * message also changes which version of every *later* message is the
         * right one, and each of those selections can itself point at yet
         * deeper groups. A single-level pass left 3+ deep trees showing a
         * mixture of old and new versions.
         *
         * `groups` is the working copy that accumulates each decision, so a
         * deeper group is matched against the activeIndex its parent just
         * selected rather than the pre-navigation value.
         *
         * A group's own head message maps back to that group, so revisiting is
         * possible in principle; `seen` makes termination explicit rather than
         * relying on the activeIndex comparison to break the cycle.
         */
        const seen = new Set<string>([groupId]);
        const reconcile = (msgs: UIMessage[], groups: Record<string, BranchGroup>) => {
          for (const m of msgs) {
            const nestedGroupId = branchGroupForMessageRef.current[m.id];
            if (!nestedGroupId || seen.has(nestedGroupId)) continue;
            const nestedGroup = groups[nestedGroupId];
            if (!nestedGroup || nestedGroup.branches.length < 2) continue;

            const versionIndex = nestedGroup.branches.findIndex(
              (b) => b.messages[0]?.id === m.id
            );
            if (versionIndex === -1 || versionIndex === nestedGroup.activeIndex) continue;

            const updated: BranchGroup = { ...nestedGroup, activeIndex: versionIndex };
            groups[nestedGroupId] = updated;
            seen.add(nestedGroupId);
            reconcile(updated.branches[versionIndex].messages, groups);
          }
        };

        reconcile(nextMessages, next);
        return { ...g, ...next };
      });

      setMessages([...messages.slice(0, msgIdx), ...nextMessages]);
    },
    [branchGroups, isLoading, messages, resolveGroupForMessage, setMessages]
  );

  const handleRegenerate = useCallback(
    (messageId: string) => {
      if (isLoading) return;

      const assistantIdx = messages.findIndex((m) => m.id === messageId);
      if (assistantIdx === -1) return;

      const groupId = branchGroupForMessageRef.current[messageId] ?? messageId;
      const existingGroup = branchGroups[groupId];

      const branches = existingGroup ? existingGroup.branches.slice() : [];
      if (existingGroup) {
        branches[existingGroup.activeIndex] = {
          messages: messages.slice(assistantIdx),
          childBranchIds: existingGroup.branches[existingGroup.activeIndex]?.childBranchIds ?? [],
        };
      } else {
        branches.push({ messages: messages.slice(assistantIdx), childBranchIds: [] });
      }
      const baseGroup: BranchGroup = {
        branches,
        activeIndex: existingGroup ? existingGroup.activeIndex : 0,
        parentMessageId: messages[assistantIdx - 1]?.id ?? null,
      };
      if (!existingGroup) {
        branchGroupForMessageRef.current[groupId] = groupId;
      }

      regeneratingAssistantIdRef.current = messageId;

      setBranchGroups((g) => ({
        ...g,
        [groupId]: baseGroup,
      }));

      startRegenerateWithRetry({ messageId });
    },
    [branchGroups, deepThink, isLoading, messages, startRegenerateWithRetry, webSearch]
  );

  const isEmpty = messages.length === 0;
  const showModelSelector = !(isMobile && sidebarOpen);

  return (
    <div ref={chatViewRef} className={cn("relative flex flex-col h-full w-full t-ink overflow-hidden antialiased transition-colors duration-500", temporaryMode ? "t-canvas-alt t-selection-soft-alt" : "t-canvas-deep t-selection-soft")}>
      
      <div className={cn("theme-backlight absolute inset-0 pointer-events-none", temporaryMode ? "bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-[var(--theme-ink)]/10 via-transparent to-transparent" : "bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-[var(--theme-tint-wash)] via-transparent to-transparent")} />

      
      {isEmpty ? (
        <>
        {/*
          Hold the landing screen until the welcome subtitle and message counter
          have settled so neither pops in after the page is already visible.

          The entrance animation is deliberately NOT applied while waiting:
          mounting it on an `invisible` element would let it run to completion
          behind the veil, and the user would only ever see the final frame.
          Instead the content stays hidden and fully static, then the whole
          stagger sequence plays on the same frame it is revealed.
          `landingConfigReady` is also force-released by a timeout, so this
          never leaves a blank screen if a request is slow or fails.
        */}
        {!landingConfigReady && (
          <div
            className="absolute inset-0 z-20"
            aria-hidden="true"
            data-landing-pending
          />
        )}
        <div
          className={cn(
            "relative flex flex-1 flex-col items-center justify-center gap-7 px-4 pb-[calc(3.5rem+env(safe-area-inset-bottom))] sm:gap-9 sm:pb-24 max-w-4xl mx-auto w-full z-10",
            landingConfigReady ? "nova-welcome-enter" : "invisible"
          )}>
          
          <div className={cn("theme-backlight theme-backlight-orb absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full blur-[150px] pointer-events-none", temporaryMode ? "t-fill-10" : "t-tint-wash-strong")} />

          
          <div className={cn("flex flex-col items-center gap-2.5 text-center", landingConfigReady && "nova-welcome-stagger-1")}>
            <div className="flex items-center gap-2.5 sm:gap-3">
              <Image
                src="/nova-logo.png"
                alt="NOVA"
                width={32}
                height={32}
                loading="eager"
                fetchPriority="high"
                className="w-9 h-9 sm:w-11 sm:h-11 mix-blend-screen"
              />
              <h1 className="text-xl sm:text-[28px] font-semibold tracking-tight t-ink-strong">
                Start chatting with NOVA
              </h1>
            </div>

          
            {temporaryMode ? (
              <div className="flex items-center gap-1.5 t-ink text-xs font-medium">
                <Ghost className="w-3.5 h-3.5" />
                <span>Temporary Mode Active</span>
              </div>
            ) : showWelcomeSubtitle && welcomeSubtitle.trim().length > 0 ? (
              <p className="max-w-md text-xs sm:text-[13px] t-ink-muted leading-relaxed">
                {welcomeSubtitle}
              </p>
            ) : (
              <p className="max-w-md text-xs sm:text-[13px] t-ink-faint leading-relaxed select-none">
                We answer what you ask — not what you’re supposed to ask.
              </p>
            )}
          </div>

          
          <div ref={landingModelSelectorRef} className={cn("relative z-10", landingConfigReady && "nova-welcome-stagger-2")}>
            <ModelSwitcher
              model={model}
              hasPaidAccess={hasPaidAccess}
              onModelChange={onModelChange}
            />
          </div>

          <div className="w-full max-w-[var(--app-content-width,48rem)] z-10">
            <div className={cn(landingConfigReady && "nova-welcome-stagger-3")}>
            <ChatInput
              input={input}
              onInputChange={setInput}
              onSubmit={handleSubmit}
              onStop={handleStop}
              isLoading={isLoading}
              model={model}
              deepThink={deepThink}
              onToggleDeepThink={() => setDeepThink((v) => !v)}
              requireThinkingExpert={requireThinkingExpert}
              webSearch={webSearch}
              onToggleWebSearch={() => setWebSearch((v) => !v)}
              agentMode={agentMode}
              onToggleAgentMode={toggleAgentMode}
              agentCheckPending={agentCheckPending}
              webSearchDisabled={attachments.length > 0}
              attachments={attachments}
              attachmentError={attachmentError}
              onAddFiles={handleAddFiles}
              onRemoveAttachment={handleRemoveAttachment}
              existingFiles={existingFiles}
              onAttachExistingFile={handleAttachExistingFile}
              messageAttachmentPreview={messageAttachmentPreview}
              freeTierStatus={freeTierStatus}
              showFreeTierUsage={showFreeTierUsage}
              freeTierStatusError={freeTierStatusError}
              isPaidUser={hasPaidAccess}
              isEmpty={isEmpty}
            />
            </div>
            {!hasPaidAccess && !telegramBonusGranted && !telegramBonusSuccess && (
              <div className={cn("mx-auto mt-4 flex w-full max-w-[var(--app-content-width,48rem)] items-center justify-between gap-3 rounded-2xl border t-sky-rule t-sky-fill px-4 py-2.5 shadow-lg shadow-[color:var(--theme-sky-fill)] backdrop-blur-md", landingConfigReady && "nova-welcome-stagger-3")}>
                <p className="min-w-0 text-[11px] sm:text-xs font-medium leading-snug t-sky-ink">
                  Join the Telegram group to unlock{" "}
                  <span className="font-semibold t-sky-ink-strong">+{TELEGRAM_BONUS_MESSAGES} messages</span>
                </p>
                <button
                  type="button"
                  onClick={handleTelegramJoin}
                  disabled={telegramCountdown !== null}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full border t-sky-rule-strong t-sky-soft px-3.5 py-1.5 text-[11px] sm:text-xs font-semibold t-sky-ink-strong transition-all hover:bg-[var(--theme-sky-soft-hover)] disabled:cursor-wait disabled:opacity-70"
                >
                  {telegramCountdown !== null ? `Checking… ${telegramCountdown}s` : <><Send className="h-3.5 w-3.5" /> Join</>}
                </button>
                {telegramBonusError && <p className="hidden" aria-live="polite">{telegramBonusError}</p>}
              </div>
            )}
            {!hasPaidAccess && telegramBonusSuccess && !telegramBonusGranted && (
              <div className={cn("mx-auto mt-4 flex w-full max-w-[var(--app-content-width,48rem)] items-center gap-2 rounded-2xl border t-success-deep-rule t-success-deep px-4 py-2.5 shadow-lg shadow-[color:var(--theme-success-deep)] backdrop-blur-md", landingConfigReady && "nova-welcome-stagger-3")}>
                <Check className="h-3.5 w-3.5 shrink-0 t-success-deep-icon" />
                <p className="min-w-0 text-[11px] sm:text-xs font-medium leading-snug t-success-deep-ink">
                  Telegram bonus unlocked —{" "}
                  <span className="font-semibold t-success-deep-ink-strong">
                    {freeTierStatus ? `${freeTierStatus.limit}` : `+${TELEGRAM_BONUS_MESSAGES}`} messages
                  </span>{" "}
                  available in this chat.
                </p>
              </div>
            )}
            <p className="absolute bottom-[calc(0.75rem+env(safe-area-inset-bottom))] left-12 right-24 px-2 text-center text-[10px] leading-relaxed t-ink-faint z-10 sm:left-0 sm:right-24">
              By chatting with NOVA, you agree that you use this service entirely at your own risk.
            </p>
</div>
        </div>
        </>
      ) : (
        <>
          
          {/* Floating Model Switcher & Temporary Badge */}
          <div
            aria-hidden={!showModelSelector}
            inert={!showModelSelector}
            className={cn(
              "fixed top-[max(1rem,env(safe-area-inset-top))] left-1/2 z-50 flex -translate-x-1/2 items-center justify-center gap-1 transition-opacity duration-200 ease-out motion-reduce:transition-none md:absolute",
              showModelSelector ? "opacity-100" : "pointer-events-none opacity-0",
              showModelSelector && shouldRiseSelector && "nova-model-selector-rise"
            )}
            style={selectorRiseDistance === null ? undefined : ({ "--selector-rise-distance": `${selectorRiseDistance}px` } as CSSProperties)}
            onAnimationEnd={(event) => {
              if (event.animationName === "nova-model-selector-rise") {
                setShouldRiseSelector(false);
              }
            }}
          >
            <div className="pointer-events-auto">
              <ModelSwitcher
                model={model}
                hasPaidAccess={hasPaidAccess}
                onModelChange={onModelChange}
                compact
              />
            </div>

            {temporaryMode && (
              <div className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full t-badge border t-badge-rule backdrop-blur-md text-[11px] font-medium t-badge-ink shadow-lg animate-in fade-in duration-200 pointer-events-auto">
                <Ghost className="w-3.5 h-3.5 t-badge-ink" />
                <span>Temporary</span>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleBlurMessagesToggle}
            aria-label={effectiveBlurMessages ? "Show message text" : "Blur message text"}
            aria-pressed={effectiveBlurMessages}
            title={effectiveBlurMessages ? "Show message text" : "Blur message text"}
            aria-hidden={isMobile && sidebarOpen}
            tabIndex={isMobile && sidebarOpen ? -1 : 0}
            className={cn(
              "chat-blur-button fixed top-[max(1rem,env(safe-area-inset-top))] right-4 z-50 inline-flex h-9 w-9 items-center justify-center rounded-full border t-rule-soft t-panel-5-glass-80 t-ink-muted shadow-2xl backdrop-blur-xl transition-[opacity,color,background-color] duration-200 hover:bg-[var(--theme-panel)] hover:text-[var(--theme-ink-strong)] md:absolute",
              isMobile && sidebarOpen && "pointer-events-none opacity-0"
            )}
          >
            {effectiveBlurMessages ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
          </button>

          {/* Background Fade Elements */}
          <div className={cn("absolute top-0 left-0 right-0 h-16 z-10 pointer-events-none transition-colors duration-500", temporaryMode ? "t-grad-top-alt" : "t-grad-top")} />

          
          <div
            ref={messagesContainerRef}
            onWheel={handleMessagesWheel}
            onTouchStart={handleMessagesTouchStart}
            onTouchMove={handleMessagesTouchMove}
            /*
             * `log` + `aria-live="polite"` so streaming assistant output is
             * announced to screen readers. Without it the conversation was
             * completely silent to non-visual users: the text appeared with no
             * accessible notification at all. "polite" (not "assertive")
             * because the stream updates many times per second and interrupting
             * on each token would be unusable.
             */
            role="log"
            aria-live="polite"
            aria-relevant="additions text"
            aria-label="Conversation"
            className="flex-1 overflow-y-auto px-2 sm:px-4 pt-24 sm:pt-20 pb-44 sm:pb-52 sm:scroll-smooth nova-conversation-enter-delayed"
          >
            <div className="max-w-[var(--app-content-width,48rem)] mx-auto space-y-2 sm:space-y-4">
              {dedupedVisibleMessages.map((message, i) => {
                const isLastAssistant = i === dedupedVisibleMessages.length - 1 && message.role === "assistant";
                const isCurrentStreamingAssistant = isLastAssistant && isTurnBusy;
                return (
                  <div
                    key={message.id}
                    data-message-id={message.id}
                    // The scroller carries pt-24 (96px) of top padding to clear
                    // the floating model switcher, but scrollIntoView with
                    // block:"start" ignores that padding and parks the message
                    // underneath the switcher. This offset cancels it out so a
                    // navigator jump lands on a fully visible message.
                    className="scroll-mt-24 sm:scroll-mt-28"
                  >
                    <ChatMessage
                      message={message}
                      agentActivities={isLastAssistant && message.role === "assistant" ? agentActivities : undefined}
                      onAgentCommandAction={isLastAssistant && message.role === "assistant" ? handleAgentCommandAction : undefined}
                      onRegenerate={
                        message.role === "assistant"
                          ? () => handleRegenerate(message.id)
                          : undefined
                      }
                      onEdit={message.role === "user" ? handleEditMessage : undefined}
                      branchInfo={getBranchInfo(message.id)}
                      onBranchNav={
                        getBranchInfo(message.id)
                          ? (direction) => handleBranchNav(message.id, direction)
                          : undefined
                      }
                      isStreaming={isCurrentStreamingAssistant}
                      blurText={effectiveBlurMessages}
                      interrupted={isLastAssistant ? interruptedKind : undefined}
                      disableActions={isTurnBusy}
                      showThinkingContext={showThinkingContext}
                      onOpenAttachment={handlePreviewMessageAttachment}
                      animateIn={!noAnimateIdsRef.has(message.id)}
                    />
                  </div>
                );
              })}

              <div className="min-h-[3.25rem]">
                {showTypingIndicator && (
                  <TypingIndicator
                    isDeepThinking={deepThinkPending || deepThinkActive}
                    isAnalyzingDocuments={filesActive}
                    isSearchingWeb={searchActive}
                    isActivelyStreaming={isContentStreaming}
                    hasReceivedContent={hasReceivedContent}
                  />
                )}
              </div>

              
              {displayError && (
                <div className="flex gap-3 w-full max-w-[var(--app-content-width,48rem)] mx-auto py-3">
                  <div className="flex items-center gap-2.5 text-xs sm:text-sm leading-relaxed t-danger-deep-ink t-danger-deep border t-danger-deep-rule rounded-xl px-4 py-3 backdrop-blur-md shadow-lg shadow-[color:var(--theme-shadow-banner)]">
                    <AlertTriangle className="w-4 h-4 shrink-0 t-danger-deep-ink" />
                    <span>{displayError}</span>
                  </div>
                </div>
              )}
              <div ref={bottomRef} />
            </div>
          </div>

          
          {navItems.length > 0 && (
            <MessageNavigator
              items={navItems}
              activeId={activeNavId}
              onSelect={handleNavSelect}
            />
          )}

          
          <div className={cn("absolute bottom-0 left-0 right-0 z-20 pointer-events-none pt-10 pb-3 sm:pb-5 px-2 sm:px-4", temporaryMode ? "t-grad-bottom-alt" : "t-grad-bottom")}>
            <div className="pointer-events-auto max-w-[var(--app-content-width,48rem)] mx-auto nova-conversation-enter">
              <ChatInput
                input={input}
                onInputChange={setInput}
                onSubmit={handleSubmit}
                onStop={handleStop}
                isLoading={isLoading}
                model={model}
                deepThink={deepThink}
                onToggleDeepThink={() => setDeepThink((v) => !v)}
                requireThinkingExpert={requireThinkingExpert}
                webSearch={webSearch}
                onToggleWebSearch={() => setWebSearch((v) => !v)}
                agentMode={agentMode}
                onToggleAgentMode={toggleAgentMode}
                agentCheckPending={agentCheckPending}
                webSearchDisabled={attachments.length > 0}
                attachments={attachments}
                attachmentError={attachmentError}
                onAddFiles={handleAddFiles}
                onRemoveAttachment={handleRemoveAttachment}
                existingFiles={existingFiles}
                onAttachExistingFile={handleAttachExistingFile}
                messageAttachmentPreview={messageAttachmentPreview}
                freeTierStatus={freeTierStatus}
                showFreeTierUsage={showFreeTierUsage}
                freeTierStatusError={freeTierStatusError}
                isPaidUser={hasPaidAccess}
                isEmpty={isEmpty}
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}

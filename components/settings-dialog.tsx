"use client";

import {
    agentCompanionRequest,
    DEFAULT_AGENT_COMPANION_URL,
    getAgentCompanionStatus,
    loadAgentCompanionConnection,
    saveAgentCompanionConnection,
    type AgentCompanionStatus,
} from "@/lib/agent-companion";
import { resetBrowserPythonRuntime } from "@/lib/browser-agent-tools";
import { DEVELOPER_MODE } from "@/lib/developer-mode";
import { isLocalMode } from "@/lib/local-mode";
import { getPaidTierData, getServerMode, openPaidTierDialog, PAID_TIER_CHANGE_EVENT } from "@/lib/paid-tier";
import { DEFAULT_AGENT_COMMAND_TIMEOUT_SECONDS, DEFAULT_AGENT_TOOL_STEPS, DEFAULT_MODEL_SETTINGS, loadAgentCommandTimeoutSeconds, loadBlurChatsByDefault, loadInstalledPythonPackages, loadMaxToolSteps, MODEL_KEYS, ModelParams, ModelSettings, saveAgentCommandTimeoutSeconds, saveBlurChatsByDefault, saveInstalledPythonPackages, saveMaxToolSteps, type AgentModePreference, type ClientCacheClearResult } from "@/lib/storage";
import { useFocusTrap } from "@/lib/use-focus-trap";
import { cn } from "@/lib/utils";
import {
    AlertTriangle,
    ArrowLeft,
    Check,
    Code2,
    FolderOpen,
    FolderX,
    Info,
    Link2,
    LoaderCircle,
    RotateCcw,
    Shield,
    Terminal,
    Trash2,
    Zap
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

type Props = {
  isOpen: boolean;
  onClose: () => void;
  settings: ModelSettings;
  onUpdateSettings: (newSettings: ModelSettings) => void;
  agentModePreference: AgentModePreference;
  onAgentModeChange: (mode: AgentModePreference) => void;
  onDeleteAllChats: () => void;
  onDeleteAllFiles?: () => ClientCacheClearResult;
};

type ActiveModelTab = "instant" | "expert" | "coding";

const SETTINGS_SECTION_LINKS = [
  ["privacy-settings", "Privacy"],
  ["model-settings", "Models"],
  ["agent-settings", "Agent"],
  ["data-settings", "Data & reset"],
] as const;

export function SettingsDialog({
  isOpen,
  onClose,
  settings,
  onUpdateSettings,
  agentModePreference,
  onAgentModeChange,
  onDeleteAllChats,
  onDeleteAllFiles,
}: Props) {
  const [activeTab, setActiveTab] = useState<ActiveModelTab>("instant");
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showDeleteFilesConfirm, setShowDeleteFilesConfirm] = useState(false);
  const [showResetNotice, setShowResetNotice] = useState(false);
  const [cacheClearState, setCacheClearState] = useState<"idle" | "clearing" | "success" | "error">("idle");
  const [cacheClearMessage, setCacheClearMessage] = useState("");
  const [agentToken, setAgentToken] = useState("");
  const [agentWorkspace, setAgentWorkspace] = useState("");
  const [agentStatus, setAgentStatus] = useState<AgentCompanionStatus | null>(null);
  const [agentBusy, setAgentBusy] = useState(false);
  const [agentMessage, setAgentMessage] = useState("");
  const [appRestartBusy, setAppRestartBusy] = useState(false);
  const [appRestartMessage, setAppRestartMessage] = useState("");
  const [blurChatsByDefault, setBlurChatsByDefault] = useState(loadBlurChatsByDefault);
  const [appTextScale, setAppTextScale] = useState(() => {
    if (typeof window === "undefined") return 1;
    const saved = Number(window.localStorage.getItem("nova:app-text-scale"));
    return Number.isFinite(saved) && saved >= 0.875 && saved <= 1.25 ? saved : 1;
  });
  const [maxToolSteps, setMaxToolSteps] = useState<number>(loadMaxToolSteps());
  const [commandTimeoutSeconds, setCommandTimeoutSeconds] = useState<number>(loadAgentCommandTimeoutSeconds());
  const [pythonPackages, setPythonPackages] = useState<string[]>([]);

  // Hooks must run before the early return below, so this stays unconditional.
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const sectionLinksRef = useRef<HTMLElement | null>(null);
  const [showStickySectionLinks, setShowStickySectionLinks] = useState(false);
  const [paidStatusReady, setPaidStatusReady] = useState(DEVELOPER_MODE);
  const [hasPaidAccess, setHasPaidAccess] = useState(DEVELOPER_MODE);
  useFocusTrap(dialogRef, isOpen);

  useEffect(() => {
    document.documentElement.style.setProperty("--app-text-scale", String(appTextScale));
    window.localStorage.setItem("nova:app-text-scale", String(appTextScale));
  }, [appTextScale]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) {
      setShowStickySectionLinks(false);
      return;
    }

    const scrollContainer = dialogRef.current;
    const sectionLinks = sectionLinksRef.current;
    if (!scrollContainer || !sectionLinks || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(([entry]) => {
      setShowStickySectionLinks(!entry.isIntersecting);
    }, {
      root: scrollContainer,
      rootMargin: "-64px 0px 0px 0px",
      threshold: 0,
    });

    observer.observe(sectionLinks);
    return () => observer.disconnect();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const refreshPaidAccess = () => {
      const paidData = getPaidTierData();
      const hasAccess = DEVELOPER_MODE || (
        getServerMode() === "paid" &&
        Boolean(paidData) &&
        new Date(paidData!.expiresAt) > new Date()
      );
      setHasPaidAccess(hasAccess);
      setPaidStatusReady(true);

      if (!hasAccess && loadBlurChatsByDefault()) {
        saveBlurChatsByDefault(false);
        setBlurChatsByDefault(false);
      }
    };

    const handlePaidTierChange = () => window.setTimeout(refreshPaidAccess, 0);
    refreshPaidAccess();
    window.addEventListener(PAID_TIER_CHANGE_EVENT, handlePaidTierChange);
    return () => window.removeEventListener(PAID_TIER_CHANGE_EVENT, handlePaidTierChange);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    const hydrateLocalCompanionConfig = async () => {
      try {
        const response = await fetch("/api/local-agent/config", { cache: "no-store" });
        const payload = (await response.json()) as { token?: string; workspace?: string; enabled?: boolean };
        if (cancelled) return;

        if (payload.enabled && typeof payload.token === "string" && payload.token.trim()) {
          const nextConnection = {
            ...loadAgentCompanionConnection(),
            token: payload.token.trim(),
          };
          saveAgentCompanionConnection(nextConnection);
          setAgentToken(nextConnection.token);
        }

        if (typeof payload.workspace === "string" && payload.workspace.trim()) {
          setAgentWorkspace(payload.workspace.trim());
        }
      } catch {
        // Ignore local-config fetch failures and fall back to the in-browser session state.
      }
    };

    setPythonPackages(loadInstalledPythonPackages());
    setMaxToolSteps(loadMaxToolSteps());
    setCommandTimeoutSeconds(loadAgentCommandTimeoutSeconds());
    const connection = loadAgentCompanionConnection();
    setAgentToken(connection.token);
    void hydrateLocalCompanionConfig();

    if (!connection.token) {
      setAgentStatus(null);
      setAgentWorkspace("");
      return () => { cancelled = true; };
    }

    void getAgentCompanionStatus(connection).then((status) => {
      if (cancelled) return;
      setAgentStatus(status);
      setAgentWorkspace(status.workspace);
      setAgentMessage("");
    }).catch((error) => {
      if (!cancelled) {
        setAgentStatus(null);
        setAgentMessage(error instanceof Error ? error.message : "Local companion is unavailable.");
      }
    });

    return () => { cancelled = true; };
  }, [isOpen]);

  if (!isOpen) return null;

  const currentParams = settings[activeTab];
  /*
   * Scoped to the active profile: General, Expert and Coding each keep their own
   * switch. When off, the sliders below still show the stored values but are
   * inert, and that model's chat requests omit them so the provider's own
   * defaults apply. Absent means on, so stored settings from before this flag
   * existed keep their previous behaviour.
   */
  const customParamsEnabled = currentParams.customParamsEnabled ?? true;
  const localAgentEnabled = isLocalMode();
  const canUseAutoBlur = DEVELOPER_MODE || (paidStatusReady && hasPaidAccess);
  const pairCompanionConfig = agentModePreference === "local"
    ? {
        title: "Run Local Agent on this machine",
        description: "Use the NOVA source that is already on this computer. Start the app with npm run dev in the project directory and leave that terminal open. The Local Agent will run shell commands directly on this machine, so there is no separate companion download step for this mode.",
        actionHint: "Then: cd /path/to/NOVA && npm run dev",
      }
    : agentModePreference === "docker"
      ? {
          title: "Pair Docker Agent companion",
          description: "Download the companion, then run node nova-agent-companion.mjs in any folder on this computer. It needs Node.js 22+ and Docker, and does not require the NOVA source code. Keep that terminal open and paste the pairing token it prints below.",
          actionHint: "Then: node nova-agent-companion.mjs",
        }
      : {
          title: "Pair local companion",
          description: "Use the NOVA source on this computer and start the app with npm run dev. Keep the terminal open and paste the token it prints below.",
          actionHint: "Then: npm run dev",
        };
  const agentModeOptions = [
    {
      mode: "nova-built-in" as const,
      title: "Browser Mode",
      description: "Runs entirely in the browser for quick in-page work with the saved browser workspace.",
      detail: "No pairing or computer-side access is required. Best for browser-only tasks, uploaded files, and saved workspace content.",
    },
    ...(localAgentEnabled ? [{
      mode: "local" as const,
      title: "Local Agent",
      description: "Runs on this computer when NOVA is hosted locally and can use the machine-side agent tools.",
      detail: "Available only when LOCAL=true is set. This is the machine-side agent for a locally hosted NOVA instance.",
    }] : []),
    {
      mode: "docker" as const,
      title: "Docker Agent",
      description: "Legacy companion mode that still uses Docker and the local companion workspace execution.",
      detail: "Requires the companion process, Docker, and a paired workspace. Keep this option if you want the existing machine-level companion flow.",
    },
  ];

  const handleParamChange = (key: keyof ModelParams, value: number) => {
    onUpdateSettings({
      ...settings,
      [activeTab]: {
        ...settings[activeTab],
        [key]: value,
      },
    });
  };

  const handleToolStepLimitChange = (value: number) => {
    const nextValue = Math.min(Math.max(Math.floor(Number(value) || DEFAULT_AGENT_TOOL_STEPS), 1), 100);
    setMaxToolSteps(nextValue);
    saveMaxToolSteps(nextValue);
  };

  const handleCommandTimeoutChange = (value: number) => {
    const nextValue = Math.min(Math.max(Math.floor(Number(value) || DEFAULT_AGENT_COMMAND_TIMEOUT_SECONDS), 1), 3600);
    setCommandTimeoutSeconds(nextValue);
    saveAgentCommandTimeoutSeconds(nextValue);
  };

  const handleResetDefaults = () => {
    onUpdateSettings(DEFAULT_MODEL_SETTINGS);
    setShowResetNotice(true);
    setTimeout(() => setShowResetNotice(false), 2500);
  };

  const handleConfirmDeleteAll = () => {
    onDeleteAllChats();
    setShowDeleteConfirm(false);
    onClose();
  };

  const handleConfirmDeleteAllFiles = async () => {
    setCacheClearState("clearing");
    setCacheClearMessage("");
    setShowDeleteFilesConfirm(false);
    await new Promise((resolve) => window.setTimeout(resolve, 180));
    try {
      const result = onDeleteAllFiles?.();
      if (!result) throw new Error("Cache clearing is unavailable.");
      if (result.error) {
        setCacheClearState("error");
        setCacheClearMessage(result.error);
        return;
      }
      const agentText = result.removedAgentFiles > 0
        ? `${result.removedAgentFiles} built-in agent workspace${result.removedAgentFiles === 1 ? "" : "s"}`
        : "no built-in agent workspace";
      const statusText = result.removedStatusCache ? "status cache" : "no status cache";
      const pythonText = result.removedPythonPackages > 0 ? `${result.removedPythonPackages} Python package${result.removedPythonPackages === 1 ? "" : "s"}` : "no Python packages";
      setCacheClearState("success");
      setCacheClearMessage(`${result.removedFiles} file cache${result.removedFiles === 1 ? "" : "s"}, ${agentText}, ${pythonText}, and ${statusText} cleared.`);
    } catch (error) {
      setCacheClearState("error");
      setCacheClearMessage(error instanceof Error ? error.message : "Cache clearing failed.");
    }
  };

  const handleAgentConnect = async () => {
    const connection = { baseUrl: DEFAULT_AGENT_COMPANION_URL, token: agentToken.trim() };
    saveAgentCompanionConnection(connection);
    setAgentBusy(true);
    setAgentMessage("");
    try {
      const status = await getAgentCompanionStatus(connection);
      setAgentStatus(status);
      setAgentWorkspace(status.workspace);
      setAgentMessage(status.dockerReady
        ? "Companion connected. Docker is ready."
        : `Companion connected, but Docker is unavailable: ${status.dockerError || "start Docker to run local tools."}`);
    } catch (error) {
      setAgentStatus(null);
      setAgentMessage(error instanceof Error ? error.message : "Could not connect to the local companion.");
    } finally {
      setAgentBusy(false);
    }
  };

  const handleAgentRestart = async () => {
    setAgentBusy(true);
    setAgentMessage("");
    try {
      const response = await fetch("/api/local-agent/restart", {
        method: "POST",
        cache: "no-store",
      });
      const payload = await response.json().catch(() => ({})) as { token?: string; workspace?: string; error?: string };
      if (!response.ok || !payload.token || !payload.token.trim()) {
        throw new Error(payload.error || "Could not restart the local companion.");
      }

      const connection = { baseUrl: DEFAULT_AGENT_COMPANION_URL, token: payload.token.trim() };
      saveAgentCompanionConnection(connection);
      setAgentToken(connection.token);
      setAgentWorkspace(payload.workspace?.trim() || agentWorkspace || "");

      const status = await getAgentCompanionStatus(connection);
      setAgentStatus(status);
      setAgentWorkspace(status.workspace || payload.workspace?.trim() || agentWorkspace || "");
      setAgentMessage(status.dockerReady
        ? "Companion restarted. The pairing token has been loaded and Docker is ready."
        : `Companion restarted. The pairing token has been loaded, but Docker is unavailable: ${status.dockerError || "start Docker to run local tools."}`);
    } catch (error) {
      setAgentStatus(null);
      setAgentMessage(error instanceof Error ? error.message : "Could not restart the local companion.");
    } finally {
      setAgentBusy(false);
    }
  };

  const handleLocalAppRestart = async () => {
    setAppRestartBusy(true);
    setAppRestartMessage("");
    try {
      const response = await fetch("/api/local/restart", {
        method: "POST",
        cache: "no-store",
        headers: { "X-NOVA-Local-Restart": "1" },
      });
      const payload = await response.json().catch(() => ({})) as { restarting?: boolean; error?: string };
      if (!response.ok || !payload.restarting) {
        throw new Error(payload.error || "Could not restart the local app.");
      }

      setAppRestartMessage("Restarting NOVA and loading the latest .env values…");
      await new Promise((resolve) => window.setTimeout(resolve, 1200));

      for (let attempt = 0; attempt < 120; attempt += 1) {
        try {
          const health = await fetch("/api/local/restart", { cache: "no-store" });
          if (health.ok || health.status === 403) {
            window.location.reload();
            return;
          }
        } catch {
          // The local server is between processes. Keep waiting for its restart.
        }
        await new Promise((resolve) => window.setTimeout(resolve, 500));
      }

      throw new Error("NOVA did not come back online. Check the terminal running npm run dev.");
    } catch (error) {
      setAppRestartBusy(false);
      setAppRestartMessage(error instanceof Error ? error.message : "Could not restart the local app.");
    }
  };

  const handleBlurChatsByDefaultChange = () => {
    if (!canUseAutoBlur) {
      openPaidTierDialog();
      return;
    }
    const next = !blurChatsByDefault;
    setBlurChatsByDefault(next);
    saveBlurChatsByDefault(next);
    window.dispatchEvent(new CustomEvent("nova:blur-chats-by-default-change", { detail: next }));
  };

  const handleAgentWorkspaceSave = async () => {
    const connection = { baseUrl: DEFAULT_AGENT_COMPANION_URL, token: agentToken.trim() };
    setAgentBusy(true);
    setAgentMessage("");
    try {
      const result = await agentCompanionRequest<{ workspace: string }>("/workspace", connection, {
        method: "PUT",
        body: JSON.stringify({ path: agentWorkspace.trim() }),
      });
      const status = await getAgentCompanionStatus(connection);
      setAgentStatus(status);
      setAgentWorkspace(result.workspace);
      setAgentMessage("Workspace folder updated.");
    } catch (error) {
      setAgentMessage(error instanceof Error ? error.message : "Could not change the workspace folder.");
    } finally {
      setAgentBusy(false);
    }
  };

  const handleAgentDisconnect = () => {
    const connection = { baseUrl: DEFAULT_AGENT_COMPANION_URL, token: "" };
    saveAgentCompanionConnection(connection);
    setAgentToken("");
    setAgentStatus(null);
    setAgentMessage("Disconnected from this browser session.");
  };

  return (
    <div
      ref={dialogRef}
      className="fixed inset-0 z-50 t-canvas-deep t-ink flex flex-col overflow-y-auto animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-label="NOVA settings"
    >
      {/* Top Sticky Navigation Bar */}
      <header className="sticky top-0 z-40 flex flex-wrap items-center gap-x-2 gap-y-1.5 border-b t-rule bg-[color-mix(in_srgb,var(--theme-canvas-deep)_88%,transparent)] px-3 py-2 backdrop-blur-xl sm:flex-nowrap sm:justify-between sm:gap-x-3 sm:py-3 sm:px-8">
        <div className="flex min-w-0 flex-1 items-center gap-3 sm:flex-none">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex shrink-0 items-center gap-2 rounded-xl border t-rule t-panel-4-glass-80 px-3 py-2 text-xs font-medium t-ink shadow-sm transition-colors hover:bg-[var(--theme-panel)] hover:text-[var(--theme-ink-strong)]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Chat</span>
          </button>
          <div className="hidden h-5 w-px bg-[var(--theme-rule)]/60 sm:block" />
          <span className="truncate text-sm font-semibold t-ink-strong">
            Workspace
          </span>
        </div>

        <nav
          aria-label="Settings sections"
          aria-hidden={!showStickySectionLinks}
          className={cn(
            "relative order-last z-50 flex w-full min-w-0 justify-start gap-2 overflow-x-auto rounded-none border-0 bg-transparent p-0 transition-[opacity,transform,max-height] duration-200 ease-out motion-reduce:transition-none sm:absolute sm:left-1/2 sm:top-1/2 sm:order-none sm:w-auto sm:-translate-x-1/2",
            showStickySectionLinks
              ? "max-h-10 translate-y-0 opacity-100 sm:max-h-none sm:-translate-y-1/2"
              : "pointer-events-none max-h-0 -translate-y-1 opacity-0 sm:max-h-none sm:-translate-y-[calc(50%+0.25rem)]",
          )}
        >
          {SETTINGS_SECTION_LINKS.map(([sectionId, label]) => (
            <button
              key={sectionId}
              type="button"
              tabIndex={showStickySectionLinks ? 0 : -1}
              onClick={() => document.getElementById(sectionId)?.scrollIntoView({ behavior: "smooth", block: "start" })}
              className="shrink-0 rounded-full border t-rule bg-transparent px-2.5 py-1.5 text-[11px] font-medium t-ink-muted transition-colors hover:border-[var(--theme-rule-strong)] hover:bg-[var(--theme-panel-4)] hover:text-[var(--theme-ink-strong)] sm:px-3 sm:text-xs"
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="hidden items-center gap-2 text-xs t-ink-faint sm:flex">
          <Check className="h-3.5 w-3.5 t-success" />
          <span>Saved automatically</span>
        </div>
      </header>

      {/* Main Settings Page Container */}
      <main className="mx-auto w-full max-w-5xl flex-1 space-y-7 px-3 py-5 sm:space-y-10 sm:px-8 sm:py-10">
        {/* Page Title / Heading */}
        <div className="space-y-3 sm:space-y-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] t-ink-faint">Personalize NOVA</p>
          <h1 className="text-2xl font-bold tracking-tight t-ink-strong sm:text-4xl">
            Settings
          </h1>
          <p className="max-w-2xl text-xs leading-relaxed t-ink-muted sm:text-base">
            Adjust how NOVA responds, configure agent tools, and manage data saved in this browser.
          </p>
          <nav ref={sectionLinksRef} aria-label="Settings sections" className="flex flex-wrap gap-2 pt-2">
            {SETTINGS_SECTION_LINKS.map(([sectionId, label]) => (
              <button
                key={sectionId}
                type="button"
                onClick={() => document.getElementById(sectionId)?.scrollIntoView({ behavior: "smooth", block: "start" })}
                className="rounded-full border t-rule t-panel-4-glass-50 px-3.5 py-1.5 text-xs font-medium t-ink-muted transition-colors hover:border-[var(--theme-rule-strong)] hover:bg-[var(--theme-panel-4)] hover:text-[var(--theme-ink-strong)]"
              >
                {label}
              </button>
            ))}
          </nav>
        </div>

        <section id="privacy-settings" className="scroll-mt-24 space-y-4 sm:space-y-6">
          <div className="border-b t-rule pb-3">
            <h2 className="text-base font-semibold tracking-tight t-ink-strong sm:text-lg">Privacy</h2>
            <p className="mt-1 text-xs t-ink-muted">Choose whether chat content should be hidden when a conversation opens.</p>
          </div>

          <div className="rounded-xl border t-rule t-panel-4-glass-50 p-3.5 sm:rounded-2xl sm:p-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold t-ink-strong">App text size</h3>
                <p className="mt-1 text-xs t-ink-muted">Adjust text throughout NOVA.</p>
              </div>
              <output className="text-xs font-medium tabular-nums t-ink-muted">{Math.round(appTextScale * 100)}%</output>
            </div>
            <input
              type="range"
              min="0.875"
              max="1.25"
              step="0.025"
              value={appTextScale}
              aria-label="App text size"
              onChange={(event) => setAppTextScale(Number(event.target.value))}
              className="mt-3 h-1.5 w-full cursor-pointer accent-[var(--theme-ink-strong)]"
            />
            <div className="flex justify-between text-[10px] t-ink-faint"><span>Smaller</span><button type="button" onClick={() => setAppTextScale(1)} className="underline underline-offset-2">Reset</button><span>Larger</span></div>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border t-rule t-panel-4-glass-50 p-3.5 sm:gap-4 sm:rounded-2xl sm:p-6">
            <div className="min-w-0 space-y-1">
              <h3 className="text-sm font-semibold t-ink-strong">Blur every chat by default</h3>
              <p className="max-w-2xl text-xs leading-relaxed t-ink-muted">
                Messages and agent commands start blurred in every chat. Use the eye button to reveal the current chat when you choose.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {!canUseAutoBlur && (
                <span className="rounded-full border t-accent-rule t-accent-soft px-2 py-1 text-[9px] font-semibold uppercase tracking-wider t-accent-ink">
                  Paid
                </span>
              )}
              <button
                type="button"
                role="switch"
                aria-checked={canUseAutoBlur && blurChatsByDefault}
                aria-label="Blur every chat by default"
                onClick={handleBlurChatsByDefaultChange}
                className={cn(
                  "relative flex-none h-6 w-11 rounded-full border t-rule-strong transition-colors duration-200",
                  canUseAutoBlur && blurChatsByDefault
                    ? "t-ink-strong-fill border-[var(--theme-ink-strong)]"
                    : "bg-[var(--theme-panel-3)]",
                  !canUseAutoBlur && "opacity-60"
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute top-1 left-1 h-4 w-4 rounded-full transition-transform duration-200",
                    canUseAutoBlur && blurChatsByDefault
                      ? "translate-x-5 bg-[var(--theme-canvas)]"
                      : "translate-x-0 bg-[var(--theme-ink-muted)] shadow-sm"
                  )}
                />
              </button>
            </div>
          </div>
        </section>

        {localAgentEnabled && (
          <section className="rounded-2xl border t-rule t-panel-4-glass-50 p-5 sm:p-6 space-y-4">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <h2 className="text-sm font-semibold t-ink-strong">Restart local NOVA</h2>
                <p className="max-w-2xl text-xs leading-relaxed t-ink-muted">
                  Restart the local app to reload changes from .env. The page will reconnect automatically when NOVA is ready.
                </p>
              </div>
              <button
                type="button"
                onClick={handleLocalAppRestart}
                disabled={appRestartBusy}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl t-ink-strong-fill px-4 py-2.5 text-xs font-semibold t-ink-inverse transition-opacity disabled:cursor-wait disabled:opacity-60"
              >
                {appRestartBusy ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                {appRestartBusy ? "Restarting…" : "Restart local app"}
              </button>
            </div>
            {appRestartMessage && (
              <p className="text-xs t-ink-muted" role="status">{appRestartMessage}</p>
            )}
          </section>
        )}

        {/* Section 1: Model Hyperparameters */}
        <section id="model-settings" className="scroll-mt-24 space-y-4 sm:space-y-6">
          <div className="flex flex-col gap-1 border-b t-rule pb-3 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
            <div>
              <h2 className="text-base font-semibold tracking-tight t-ink-strong sm:text-lg">Model behavior</h2>
              <p className="mt-1 text-xs t-ink-muted">Choose a profile and tune its generation limits.</p>
            </div>
            <span className="text-xs t-ink-faint">Saved in this browser</span>
          </div>

          {/* Model Profile Switcher */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {MODEL_KEYS.map((key) => {
              const meta = {
                instant: { Icon: Zap, title: "General", blurb: "Fast, lightweight reasoning for everyday conversations." },
                expert: { Icon: Shield, title: "Expert", blurb: "Deep analytical reasoning and rigorous multi-step problem solving." },
                coding: { Icon: Code2, title: "Coding", blurb: "Optimized for code generation, architectural analysis, and debugging." },
              }[key];
              const Icon = meta.Icon;
              // Surfaced on every card because the toggle below only reflects
              // the selected profile; without this you cannot tell that Expert
              // and Coding are configured differently from General.
              const profileEnabled = settings[key].customParamsEnabled ?? true;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveTab(key)}
                  aria-pressed={activeTab === key}
                  className={cn(
                    "p-3 sm:p-4 rounded-xl border text-left transition-all",
                    activeTab === key
                      ? "t-panel-4 t-rule-strong t-shadow-xs"
                      : "t-panel-4-glass-40 border t-rule hover:border-[var(--theme-rule-strong)] hover:bg-[var(--theme-panel-4)]/60"
                  )}
                >
                  <div className="flex items-center gap-2.5 mb-1.5">
                    <Icon className="w-4 h-4 t-ink" />
                    <span className="font-semibold text-sm t-ink-strong">{meta.title}</span>
                    <span
                      className={cn(
                        "ml-auto text-[10px] font-mono uppercase tracking-wider",
                        profileEnabled ? "t-ink-faint" : "t-accent"
                      )}
                    >
                      {profileEnabled ? "custom" : "defaults"}
                    </span>
                  </div>
                  <p className="text-xs t-ink-muted">{meta.blurb}</p>
                </button>
              );
            })}
          </div>

          {/* Parameter Sliders Panel */}
          <div
            className={cn(
              "p-6 sm:p-8 rounded-2xl border space-y-8 transition-opacity duration-200",
              customParamsEnabled ? "t-panel-4-glass-80 t-rule" : "t-panel-4-glass-30 t-rule opacity-60"
            )}
          >
            {/* Master switch for the three sliders below */}
            <div className="flex items-start justify-between gap-4 pb-6 border-b t-rule">
              <div className="min-w-0">
                <label className="text-sm font-semibold t-ink-strong">Custom Parameters</label>
                <p className="text-xs t-ink-muted mt-0.5">
                  {customParamsEnabled
                    ? "Your temperature and token limits are sent with every request."
                    : "NOVA sends no sampling overrides, so the model's own defaults are used."}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={customParamsEnabled}
                aria-label={`Use custom parameters for ${activeTab}`}
                onClick={() =>
                  onUpdateSettings({
                    ...settings,
                    [activeTab]: {
                      ...settings[activeTab],
                      customParamsEnabled: !customParamsEnabled,
                    },
                  })
                }
                className={cn(
                  "relative flex-none h-6 w-11 rounded-full border t-rule-strong transition-colors duration-200",
                  customParamsEnabled
                    ? "t-ink-strong-fill border-[var(--theme-ink-strong)]"
                    : "bg-[var(--theme-panel-3)]"
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute top-1 left-1 h-4 w-4 rounded-full transition-transform duration-200",
                    customParamsEnabled
                      ? "translate-x-5 bg-[var(--theme-canvas)]"
                      : "translate-x-0 bg-[var(--theme-ink-muted)] shadow-sm"
                  )}
                />
              </button>
            </div>

            {/* Temperature Slider */}
            <div className="space-y-3">
              <div className="flex items-baseline justify-between">
                <div>
                  <label className="text-sm font-semibold t-ink-strong">Temperature</label>
                  <p className="text-xs t-ink-muted mt-0.5">
                    Controls randomness and response variability. Lower values produce focused and deterministic outputs; higher values increase creative breadth.
                  </p>
                </div>
                <span className="font-mono font-semibold text-sm px-3 py-1 rounded-md t-surface border t-rule t-ink">
                  {currentParams.temperature.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={0.01}
                max={1.54}
                step={0.01}
                value={currentParams.temperature}
                disabled={!customParamsEnabled}
                onChange={(e) => handleParamChange("temperature", parseFloat(e.target.value))}
                className="w-full h-1.5 bg-[var(--theme-rule)] rounded-lg appearance-none cursor-pointer accent-[var(--theme-ink-strong)] disabled:cursor-not-allowed"
              />
              <div className="flex justify-between text-[11px] t-ink-faint font-mono">
                <span>0.01 (Precise)</span>
                <span>0.70 (Balanced)</span>
                <span>1.54 (Creative)</span>
              </div>
            </div>

            <div className="h-px bg-[var(--theme-rule)]" />

            {/* Max Output Tokens */}
            <div className="space-y-3">
              <div className="flex items-baseline justify-between">
                <div>
                  <label className="text-sm font-semibold t-ink-strong">Max Output Tokens</label>
                  <p className="text-xs t-ink-muted mt-0.5">
                    Hard ceiling on generated completion length for this model mode (up to 131,072 tokens).
                  </p>
                </div>
                <span className="font-mono font-semibold text-sm px-3 py-1 rounded-md t-surface border t-rule t-ink">
                  {currentParams.maxTokens.toLocaleString()}
                </span>
              </div>
              <input
                type="range"
                min={256}
                max={131072}
                step={512}
                value={currentParams.maxTokens}
                disabled={!customParamsEnabled}
                onChange={(e) => handleParamChange("maxTokens", parseInt(e.target.value, 10))}
                className="w-full h-1.5 bg-[var(--theme-rule)] rounded-lg appearance-none cursor-pointer accent-[var(--theme-ink-strong)] disabled:cursor-not-allowed"
              />
              <div className="flex justify-between text-[11px] t-ink-faint font-mono">
                <span>256</span>
                <span>65,536</span>
                <span>131,072</span>
              </div>
            </div>
          </div>
        </section>

        <section id="agent-settings" className="scroll-mt-24 space-y-4 sm:space-y-6">
          <div className="border-b t-rule pb-3">
            <h2 className="text-base font-semibold tracking-tight t-ink-strong sm:text-lg">Agent tools</h2>
            <p className="mt-1 text-xs t-ink-muted">Select where agent commands run and configure their limits.</p>
          </div>

          <div className="rounded-xl border t-rule t-panel-4-glass-50 p-3.5 space-y-3 sm:p-5 sm:space-y-4">
            <div className="flex items-center gap-2 t-ink-strong">
              <Zap className="h-4 w-4" />
              <h3 className="text-sm font-semibold">Choose how agent mode works</h3>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {agentModeOptions.map((option) => {
                const selected = agentModePreference === option.mode;
                return (
                  <button
                    key={option.mode}
                    type="button"
                    onClick={() => onAgentModeChange(option.mode)}
                    className={cn(
                      "flex h-full flex-col items-start gap-2 rounded-xl border p-4 text-left transition-colors",
                      selected
                        ? "t-fill-15 t-rule t-ink-strong"
                        : "t-panel-4-glass-40 t-rule hover:bg-[color-mix(in_srgb,var(--theme-ink)_8%,transparent)] t-ink-muted"
                    )}
                  >
                    <div className="flex w-full items-center justify-between gap-3">
                      <span className="text-sm font-semibold">{option.title}</span>
                      <span className={cn(
                        "inline-flex h-4 w-4 items-center justify-center rounded-full border text-[10px]",
                        selected ? "border-[var(--theme-ink-strong)] bg-[var(--theme-ink-strong)] text-[var(--theme-canvas)]" : "border-[var(--theme-ink-muted)] t-ink-faint"
                      )}>
                        {selected ? "✓" : ""}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed">{option.description}</p>
                    <p className="text-[11px] leading-relaxed t-ink-faint">{option.detail}</p>
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] leading-relaxed t-ink-faint">
              {agentModePreference === "nova-built-in"
                ? "Browser Mode is active now and opens instantly. No restart is needed for the setting to apply, and clearing caches will also remove any saved browser workspace for this mode."
                : agentModePreference === "local"
                  ? "Local Agent is active on this machine. It stays on the computer hosting NOVA and is the machine-side agent mode for local hosting."
                  : "Docker Agent stays available for the existing companion flow. You must keep Docker and the local companion running for this mode to work."}
            </p>
          </div>

          <div className="rounded-xl border t-rule t-panel-4-glass-50 p-3.5 space-y-3 sm:p-5 sm:space-y-4">
            <div className="flex items-center gap-2 t-ink-strong">
              <Terminal className="h-4 w-4" />
              <h3 className="text-sm font-semibold">Command timeout</h3>
            </div>
            <div className="space-y-3">
              <div className="flex items-baseline justify-between">
                <div>
                  <label className="text-sm font-semibold t-ink-strong">Max time per shell command</label>
                  <p className="text-xs t-ink-muted mt-0.5">
                    Default cap for Local Agent shell commands. When a command exceeds this limit, it stops automatically.
                  </p>
                </div>
                <span className="font-mono font-semibold text-sm px-3 py-1 rounded-md t-surface border t-rule t-ink">
                  {commandTimeoutSeconds}s
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={3600}
                step={5}
                value={commandTimeoutSeconds}
                onChange={(e) => handleCommandTimeoutChange(Number(e.target.value))}
                className="w-full h-1.5 bg-[var(--theme-rule)] rounded-lg appearance-none cursor-pointer accent-[var(--theme-ink-strong)]"
              />
              <div className="flex justify-between text-[11px] t-ink-faint font-mono">
                <span>1s</span>
                <span>60s</span>
                <span>600s</span>
                <span>3600s</span>
              </div>
            </div>
          </div>

          <div className="rounded-xl border t-rule t-panel-4-glass-50 p-3.5 space-y-3 sm:p-5 sm:space-y-4">
            <div className="flex items-center gap-2 t-ink-strong">
              <Terminal className="h-4 w-4" />
              <h3 className="text-sm font-semibold">Tool step limit</h3>
            </div>
            <div className="space-y-3">
              <div className="flex items-baseline justify-between">
                <div>
                  <label className="text-sm font-semibold t-ink-strong">Max tool steps per chat</label>
                  <p className="text-xs t-ink-muted mt-0.5">
                    Caps how many tool-driven actions the agent can take before it must stop and respond.
                  </p>
                </div>
                <span className="font-mono font-semibold text-sm px-3 py-1 rounded-md t-surface border t-rule t-ink">
                  {maxToolSteps}
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={100}
                step={1}
                value={maxToolSteps}
                onChange={(e) => handleToolStepLimitChange(Number(e.target.value))}
                className="w-full h-1.5 bg-[var(--theme-rule)] rounded-lg appearance-none cursor-pointer accent-[var(--theme-ink-strong)]"
              />
              <div className="flex justify-between text-[11px] t-ink-faint font-mono">
                <span>1</span>
                <span>12</span>
                <span>50</span>
                <span>100</span>
              </div>
            </div>
          </div>

          <div className="rounded-xl border t-rule t-panel-4-glass-50 p-3.5 space-y-3 sm:p-5 sm:space-y-4">
            <div className="flex items-center gap-2 t-ink-strong">
              <Terminal className="h-4 w-4" />
              <h3 className="text-sm font-semibold">Python packages</h3>
            </div>
            <p className="text-xs leading-relaxed t-ink-muted">
              Python packages are installed once for all chats in this browser session and shared across the built-in agent runtime.
            </p>
            {pythonPackages.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {pythonPackages.map((pkg) => (
                  <button
                    key={pkg}
                    type="button"
                    onClick={() => {
                      const updated = pythonPackages.filter((item) => item !== pkg);
                      setPythonPackages(updated);
                      saveInstalledPythonPackages(updated);
                      resetBrowserPythonRuntime();
                    }}
                    className="inline-flex items-center gap-1 rounded-full border t-rule bg-[var(--theme-panel)] px-2.5 py-1 text-[11px] t-ink-strong hover:t-danger transition-colors"
                    aria-label={`Remove Python package ${pkg}`}
                  >
                    <Trash2 className="h-3 w-3" />
                    {pkg}
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-xs t-ink-faint">No Python packages have been installed yet.</p>
            )}
            {pythonPackages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setPythonPackages([]);
                  saveInstalledPythonPackages([]);
                  resetBrowserPythonRuntime();
                }}
                className="inline-flex items-center gap-2 rounded-lg border t-rule t-panel px-3 py-2 text-xs font-semibold t-ink-strong"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Python Packages
              </button>
            )}
          </div>

          {agentModePreference === "docker" && (
            <>
              <div className="flex items-center justify-between border-b t-rule pb-3">
                <h2 className="text-sm font-semibold uppercase tracking-wider t-ink-muted">Docker Agent Workspace</h2>
                <span className={cn("text-xs", agentStatus?.dockerReady ? "t-success" : "t-ink-faint")}>
                  {agentStatus?.dockerReady ? "Connected · Docker ready" : agentStatus ? "Connected · Docker offline" : "Not connected"}
                </span>
              </div>

              <div className="grid gap-4 rounded-xl border t-rule t-panel-4-glass-50 p-3.5 sm:gap-5 sm:p-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                <div className="space-y-3">
                  <div className="flex items-center gap-2 t-ink-strong">
                    <Terminal className="h-4 w-4" />
                    <h3 className="text-sm font-semibold">{pairCompanionConfig.title}</h3>
                  </div>
                  <p className="text-xs leading-relaxed t-ink-muted">
                    {pairCompanionConfig.description}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] t-ink-faint">
                      {pairCompanionConfig.actionHint}
                    </span>
                  </div>
                  <label className="block space-y-1.5 text-xs t-ink-muted">
                    <span>Pairing token</span>
                    <input
                      type="password"
                      autoComplete="off"
                      value={agentToken}
                      onChange={(event) => setAgentToken(event.target.value)}
                      placeholder="Paste token from the companion terminal"
                      className="w-full rounded-lg border t-rule t-panel px-3 py-2 font-mono t-ink-strong outline-none focus:border-[var(--theme-ink-muted)]"
                    />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleAgentConnect}
                      disabled={agentBusy || !agentToken.trim()}
                      className="inline-flex items-center gap-2 rounded-lg t-ink-strong-fill px-3 py-2 text-xs font-semibold t-ink-inverse disabled:opacity-50"
                    >
                      {agentBusy ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Link2 className="h-3.5 w-3.5" />}
                      Test connection
                    </button>
                    <button
                      type="button"
                      onClick={handleAgentRestart}
                      disabled={agentBusy}
                      className="inline-flex items-center gap-2 rounded-lg border t-rule t-panel px-3 py-2 text-xs font-semibold t-ink-strong disabled:opacity-50"
                    >
                      {agentBusy ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                      Restart companion
                    </button>
                    {agentStatus && (
                      <button type="button" onClick={handleAgentDisconnect} className="rounded-lg border t-rule px-3 py-2 text-xs t-ink-muted hover:t-ink-strong">
                        Disconnect
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="flex items-center gap-2 t-ink-strong">
                    <FolderOpen className="h-4 w-4" />
                    <h3 className="text-sm font-semibold">Workspace folder</h3>
                  </div>
                  <p className="text-xs leading-relaxed t-ink-muted">
                    NOVA can read, edit, and run commands in this folder and nearby sibling folders under the same parent directory. Use a parent folder if you want broader access to related projects on the same machine.
                  </p>
                  <label className="block space-y-1.5 text-xs t-ink-muted">
                    <span>Absolute folder path</span>
                    <input
                      type="text"
                      value={agentWorkspace}
                      onChange={(event) => setAgentWorkspace(event.target.value)}
                      placeholder="/home/you/project"
                      disabled={!agentStatus || agentBusy}
                      className="w-full rounded-lg border t-rule t-panel px-3 py-2 font-mono text-xs t-ink-strong outline-none focus:border-[var(--theme-ink-muted)] disabled:opacity-50"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={handleAgentWorkspaceSave}
                    disabled={!agentStatus || agentBusy || !agentWorkspace.trim() || agentWorkspace === agentStatus.workspace}
                    className="rounded-lg border t-rule t-panel px-3 py-2 text-xs font-semibold t-ink-strong disabled:opacity-50"
                  >
                    Change workspace folder
                  </button>
                </div>

                {agentMessage && (
                  <p role="status" aria-live="polite" className={cn("text-xs leading-relaxed md:col-span-2", agentStatus ? "t-ink-muted" : "t-danger")}>
                    {agentMessage}
                  </p>
                )}
              </div>

              {/**
                Guarded on `system` itself, not just on `agentStatus`. A companion
                started before the runtime-profile feature returns a status without
                `system`, and reading `agentStatus.system.host` then threw
                "Cannot read properties of undefined" and took Settings down with it.
              */}
              {agentStatus?.system?.host && agentStatus.system.execution && (
                <dl className="grid gap-x-6 gap-y-2 border-b t-rule pb-5 text-xs sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <dt className="t-ink-faint">Host system</dt>
                    <dd className="mt-0.5 t-ink-muted">{agentStatus.system.host.os} · {agentStatus.system.host.architecture}</dd>
                  </div>
                  <div>
                    <dt className="t-ink-faint">Host default shell</dt>
                    <dd className="mt-0.5 font-mono t-ink-muted">{agentStatus.system.host.defaultShell}</dd>
                  </div>
                  <div>
                    <dt className="t-ink-faint">Agent shell</dt>
                    <dd className="mt-0.5 font-mono t-ink-muted">{agentStatus.system.execution.shell}</dd>
                  </div>
                  <div>
                    <dt className="t-ink-faint">Command environment</dt>
                    <dd className="mt-0.5 t-ink-muted">{agentStatus.system.execution.image} · {agentStatus.system.execution.architecture}</dd>
                  </div>
                </dl>
              )}
            </>
          )}
        </section>

        {/* Section 2: Storage & Workspace Management */}
        <section id="data-settings" className="scroll-mt-24 space-y-4 sm:space-y-6">
          <div className="flex flex-col gap-1 border-b t-rule pb-3 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
            <div>
              <h2 className="text-base font-semibold tracking-tight t-ink-strong sm:text-lg">Data & reset</h2>
              <p className="mt-1 text-xs t-ink-muted">Manage saved files, browser caches, and conversation history.</p>
            </div>
            <span className="text-xs t-ink-faint">Stored on this device</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Reset Defaults */}
            <div className="p-3.5 sm:p-5 rounded-xl sm:rounded-2xl t-panel-4-glass-50 border t-rule flex flex-col justify-between space-y-3 sm:space-y-4">
              <div className="space-y-2">
                <div className="flex items-center gap-2 t-ink">
                  <RotateCcw className="w-4 h-4 t-ink-muted" />
                  <h3 className="text-sm font-semibold">Reset Parameters</h3>
                </div>
                <p className="text-xs t-ink-muted leading-relaxed">
                  Restore default temperature and token caps across General, Expert, and Coding modes.
                </p>
              </div>

              <button
                type="button"
                onClick={handleResetDefaults}
                className="w-full py-2.5 px-4 rounded-xl t-panel hover:bg-[var(--theme-ink-ghost)] t-ink-strong text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                {showResetNotice ? (
                  <span className="t-success flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5" />
                    Defaults Restored
                  </span>
                ) : (
                  <span>Reset to Defaults</span>
                )}
              </button>
            </div>

            {/* Clear Client Caches */}
            <div className="p-3.5 sm:p-5 rounded-xl sm:rounded-2xl t-panel-4-glass-50 border t-rule flex flex-col justify-between space-y-3 sm:space-y-4">
              <div className="space-y-2">
                <div className="flex items-center gap-2 t-ink">
                  <FolderX className="w-4 h-4 t-ink-muted" />
                  <h3 className="text-sm font-semibold">Clear Caches</h3>
                </div>
                <p className="text-xs t-ink-muted leading-relaxed">
                  Remove uploaded file data, temporary status caches, and the saved browser workspace used by the Built-in Agent. Chat histories and settings are kept.
                </p>
              </div>

              {cacheClearState === "clearing" ? (
                <div className="flex items-center justify-center gap-2 py-2.5 text-xs font-semibold t-ink" role="status" aria-live="polite">
                  <LoaderCircle className="w-4 h-4 animate-spin" />
                  Clearing caches…
                </div>
              ) : !showDeleteFilesConfirm ? (
                <button
                  type="button"
                  onClick={() => setShowDeleteFilesConfirm(true)}
                  className="w-full py-2.5 px-4 rounded-xl t-panel hover:bg-[var(--theme-ink-ghost)] t-ink-strong text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
                >
                  <span>{cacheClearState === "success" ? "Clear Again" : "Clear Client Caches"}</span>
                </button>
              ) : (
                <div className="space-y-2">
                  <p className="text-[11px] t-danger font-medium">Clear disposable cached data, including the Built-in Agent browser workspace?</p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setShowDeleteFilesConfirm(false)}
                      className="flex-1 py-2 rounded-lg t-panel t-ink text-xs font-medium hover:bg-[var(--theme-ink-ghost)] transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmDeleteAllFiles}
                      className="flex-1 py-2 rounded-lg t-danger-fill t-ink-on-accent text-xs font-semibold hover:bg-[var(--theme-danger-hover)] transition-colors"
                    >
                      Confirm
                    </button>
                  </div>
                </div>
              )}
              {cacheClearMessage && (
                <p
                  className={cn(
                    "text-[11px] leading-relaxed flex items-start gap-1.5",
                    cacheClearState === "success" ? "t-success" : "t-danger"
                  )}
                  role="status"
                  aria-live="polite"
                >
                  {cacheClearState === "success" ? <Check className="w-3.5 h-3.5 mt-0.5 shrink-0" /> : <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />}
                  <span>{cacheClearMessage}</span>
                </p>
              )}
            </div>

            {/* Delete All Conversations */}
            <div className="p-3.5 sm:p-5 rounded-xl sm:rounded-2xl t-panel-4-glass-50 border t-rule flex flex-col justify-between space-y-3 sm:space-y-4">
              <div className="space-y-2">
                <div className="flex items-center gap-2 t-danger">
                  <Trash2 className="w-4 h-4" />
                  <h3 className="text-sm font-semibold">Delete All Chats</h3>
                </div>
                <p className="text-xs t-ink-muted leading-relaxed">
                  Irreversibly erase all conversations, message branch histories, and local data.
                </p>
              </div>

              {!showDeleteConfirm ? (
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(true)}
                  className="w-full py-2.5 px-4 rounded-xl t-danger-soft-quiet hover:bg-[var(--theme-danger)]/20 border t-danger-rule-quiet t-danger-ink text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
                >
                  <span>Clear All History</span>
                </button>
              ) : (
                <div className="space-y-2">
                  <p className="text-[11px] t-danger font-medium">Erase everything permanently?</p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setShowDeleteConfirm(false)}
                      className="flex-1 py-2 rounded-lg t-panel t-ink text-xs font-medium hover:bg-[var(--theme-ink-ghost)] transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmDeleteAll}
                      className="flex-1 py-2 rounded-lg t-danger-fill t-ink-on-accent text-xs font-semibold hover:bg-[var(--theme-danger-hover)] transition-colors"
                    >
                      Confirm
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Footer info note */}
        <footer className="pt-6 border-t t-rule flex items-center justify-between text-xs t-ink-faint">
          <div className="flex items-center gap-2">
            <Info className="w-4 h-4" />
            <span>Settings apply immediately to subsequent generation requests.</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-6 py-2 rounded-xl t-ink-strong-fill t-ink-inverse font-semibold hover:bg-[var(--theme-ink)] transition-colors"
          >
            Done
          </button>
        </footer>
      </main>
    </div>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Sliders,
  Zap,
  Shield,
  Code2,
  RotateCcw,
  Trash2,
  Check,
  FolderX,
  AlertTriangle,
  Info,
  LoaderCircle
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ModelSettings, ModelParams, DEFAULT_MODEL_SETTINGS, type ClientCacheClearResult } from "@/lib/storage";
import { useFocusTrap } from "@/lib/use-focus-trap";

type Props = {
  isOpen: boolean;
  onClose: () => void;
  settings: ModelSettings;
  onUpdateSettings: (newSettings: ModelSettings) => void;
  onDeleteAllChats: () => void;
  onDeleteAllFiles?: () => ClientCacheClearResult;
};

type ActiveModelTab = "instant" | "expert" | "coding";

export function SettingsDialog({
  isOpen,
  onClose,
  settings,
  onUpdateSettings,
  onDeleteAllChats,
  onDeleteAllFiles,
}: Props) {
  const [activeTab, setActiveTab] = useState<ActiveModelTab>("instant");
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showDeleteFilesConfirm, setShowDeleteFilesConfirm] = useState(false);
  const [showResetNotice, setShowResetNotice] = useState(false);
  const [cacheClearState, setCacheClearState] = useState<"idle" | "clearing" | "success" | "error">("idle");
  const [cacheClearMessage, setCacheClearMessage] = useState("");

  // Hooks must run before the early return below, so this stays unconditional.
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(dialogRef, isOpen);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const currentParams = settings[activeTab];

  const handleParamChange = (key: keyof ModelParams, value: number) => {
    onUpdateSettings({
      ...settings,
      [activeTab]: {
        ...settings[activeTab],
        [key]: value,
      },
    });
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
      const statusText = result.removedStatusCache ? "status cache" : "no status cache";
      setCacheClearState("success");
      setCacheClearMessage(`${result.removedFiles} file cache${result.removedFiles === 1 ? "" : "s"} and ${statusText} cleared.`);
    } catch (error) {
      setCacheClearState("error");
      setCacheClearMessage(error instanceof Error ? error.message : "Cache clearing failed.");
    }
  };

  return (
    <div
      ref={dialogRef}
      className="fixed inset-0 z-50 bg-[#090a0f] text-neutral-100 flex flex-col overflow-y-auto animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-label="NOVA settings"
    >
      {/* Top Sticky Navigation Bar */}
      <header className="sticky top-0 z-40 bg-transparent px-6 sm:px-12 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-neutral-900/80 hover:bg-neutral-800 text-neutral-300 hover:text-white border border-neutral-800/80 shadow-lg shadow-black/20 text-xs font-medium transition-all"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Chat</span>
          </button>
          <div className="h-4 w-px bg-neutral-800/60 hidden sm:block" />
          <span className="text-xs font-semibold uppercase tracking-widest text-neutral-400 hidden sm:inline-block">
            Workspace Configuration
          </span>
        </div>

        <div className="flex items-center gap-3">
        </div>
      </header>

      {/* Main Settings Page Container */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-6 sm:px-12 py-10 sm:py-16 space-y-12">
        {/* Page Title / Heading */}
        <div className="space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-md bg-neutral-900 border border-neutral-800 text-neutral-300 text-xs font-mono">
            <span>PREFERENCES</span>
            <span>•</span>
            <span>PARAMETERS</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
            Model & Workspace Settings
          </h1>
          <p className="text-base text-neutral-400 max-w-2xl leading-relaxed">
            Tune generation hyperparameters for each model profile, adjust token output caps, and manage your browser storage data.
          </p>
        </div>

        {/* Section 1: Model Hyperparameters */}
        <section className="space-y-6">
          <div className="flex items-center justify-between border-b border-neutral-800 pb-3">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-neutral-400">
              Model Profiles & Hyperparameters
            </h2>
            <span className="text-xs text-neutral-500">Auto-saved to local browser storage</span>
          </div>

          {/* Model Profile Switcher */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <button
              type="button"
              onClick={() => setActiveTab("instant")}
              className={cn(
                "p-4 rounded-xl border text-left transition-all",
                activeTab === "instant"
                  ? "bg-neutral-900 border-neutral-600 shadow-sm"
                  : "bg-neutral-900/40 border-neutral-800 hover:border-neutral-700 hover:bg-neutral-900/60"
              )}
            >
              <div className="flex items-center gap-2.5 mb-1.5">
                <Zap className="w-4 h-4 text-neutral-300" />
                <span className="font-semibold text-sm text-white">Instant</span>
              </div>
              <p className="text-xs text-neutral-400">
                Low-latency, lightweight reasoning for rapid day-to-day conversation.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("expert")}
              className={cn(
                "p-4 rounded-xl border text-left transition-all",
                activeTab === "expert"
                  ? "bg-neutral-900 border-neutral-600 shadow-sm"
                  : "bg-neutral-900/40 border-neutral-800 hover:border-neutral-700 hover:bg-neutral-900/60"
              )}
            >
              <div className="flex items-center gap-2.5 mb-1.5">
                <Shield className="w-4 h-4 text-neutral-300" />
                <span className="font-semibold text-sm text-white">Expert</span>
              </div>
              <p className="text-xs text-neutral-400">
                Deep analytical reasoning and rigorous multi-step problem solving.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("coding")}
              className={cn(
                "p-4 rounded-xl border text-left transition-all",
                activeTab === "coding"
                  ? "bg-neutral-900 border-neutral-600 shadow-sm"
                  : "bg-neutral-900/40 border-neutral-800 hover:border-neutral-700 hover:bg-neutral-900/60"
              )}
            >
              <div className="flex items-center gap-2.5 mb-1.5">
                <Code2 className="w-4 h-4 text-neutral-300" />
                <span className="font-semibold text-sm text-white">Coding</span>
              </div>
              <p className="text-xs text-neutral-400">
                Optimized for code generation, architectural analysis, and debugging.
              </p>
            </button>
          </div>

          {/* Parameter Sliders Panel */}
          <div className="p-6 sm:p-8 rounded-2xl bg-neutral-900/80 border border-neutral-800 space-y-8">
            {/* Temperature Slider */}
            <div className="space-y-3">
              <div className="flex items-baseline justify-between">
                <div>
                  <label className="text-sm font-semibold text-white">Temperature</label>
                  <p className="text-xs text-neutral-400 mt-0.5">
                    Controls randomness and response variability. Lower values produce focused and deterministic outputs; higher values increase creative breadth.
                  </p>
                </div>
                <span className="font-mono font-semibold text-sm px-3 py-1 rounded-md bg-neutral-950 border border-neutral-800 text-neutral-200">
                  {currentParams.temperature.toFixed(2)}
                </span>
              </div>
              <input
                type="range"
                min={0.01}
                max={1.54}
                step={0.01}
                value={currentParams.temperature}
                onChange={(e) => handleParamChange("temperature", parseFloat(e.target.value))}
                className="w-full h-1.5 bg-neutral-800 rounded-lg appearance-none cursor-pointer accent-white"
              />
              <div className="flex justify-between text-[11px] text-neutral-500 font-mono">
                <span>0.01 (Precise)</span>
                <span>0.70 (Balanced)</span>
                <span>1.54 (Creative)</span>
              </div>
            </div>

            <div className="h-px bg-neutral-800/80" />

            {/* TOP_K Slider */}
            <div className="space-y-3">
              <div className="flex items-baseline justify-between">
                <div>
                  <label className="text-sm font-semibold text-white">Top K Sampling</label>
                  <p className="text-xs text-neutral-400 mt-0.5">
                    Truncates token candidate probabilities to the top K tokens prior to sampling.
                  </p>
                </div>
                <span className="font-mono font-semibold text-sm px-3 py-1 rounded-md bg-neutral-950 border border-neutral-800 text-neutral-200">
                  {currentParams.topK}
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={100}
                step={1}
                value={currentParams.topK}
                onChange={(e) => handleParamChange("topK", parseInt(e.target.value, 10))}
                className="w-full h-1.5 bg-neutral-800 rounded-lg appearance-none cursor-pointer accent-white"
              />
              <div className="flex justify-between text-[11px] text-neutral-500 font-mono">
                <span>1 (Strict)</span>
                <span>50</span>
                <span>100 (Diverse)</span>
              </div>
            </div>

            <div className="h-px bg-neutral-800/80" />

            {/* Max Output Tokens */}
            <div className="space-y-3">
              <div className="flex items-baseline justify-between">
                <div>
                  <label className="text-sm font-semibold text-white">Max Output Tokens</label>
                  <p className="text-xs text-neutral-400 mt-0.5">
                    Hard ceiling on generated completion length for this model mode (up to 131,072 tokens).
                  </p>
                </div>
                <span className="font-mono font-semibold text-sm px-3 py-1 rounded-md bg-neutral-950 border border-neutral-800 text-neutral-200">
                  {currentParams.maxTokens.toLocaleString()}
                </span>
              </div>
              <input
                type="range"
                min={256}
                max={131072}
                step={512}
                value={currentParams.maxTokens}
                onChange={(e) => handleParamChange("maxTokens", parseInt(e.target.value, 10))}
                className="w-full h-1.5 bg-neutral-800 rounded-lg appearance-none cursor-pointer accent-white"
              />
              <div className="flex justify-between text-[11px] text-neutral-500 font-mono">
                <span>256</span>
                <span>65,536</span>
                <span>131,072</span>
              </div>
            </div>
          </div>
        </section>

        {/* Section 2: Storage & Workspace Management */}
        <section className="space-y-6">
          <div className="flex items-center justify-between border-b border-neutral-800 pb-3">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-neutral-400">
              Data Management & Reset
            </h2>
            <span className="text-xs text-neutral-500">Client-Side Persistence</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Reset Defaults */}
            <div className="p-5 rounded-2xl bg-neutral-900/50 border border-neutral-800 flex flex-col justify-between space-y-4">
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-neutral-200">
                  <RotateCcw className="w-4 h-4 text-neutral-400" />
                  <h3 className="text-sm font-semibold">Reset Parameters</h3>
                </div>
                <p className="text-xs text-neutral-400 leading-relaxed">
                  Restore default temperature, top_k, and token caps across Instant, Expert, and Coding modes.
                </p>
              </div>

              <button
                type="button"
                onClick={handleResetDefaults}
                className="w-full py-2.5 px-4 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                {showResetNotice ? (
                  <span className="text-emerald-400 flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5" />
                    Defaults Restored
                  </span>
                ) : (
                  <span>Reset to Defaults</span>
                )}
              </button>
            </div>

            {/* Clear Client Caches */}
            <div className="p-5 rounded-2xl bg-neutral-900/50 border border-neutral-800 flex flex-col justify-between space-y-4">
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-neutral-200">
                  <FolderX className="w-4 h-4 text-neutral-400" />
                  <h3 className="text-sm font-semibold">Clear Caches</h3>
                </div>
                <p className="text-xs text-neutral-400 leading-relaxed">
                  Remove uploaded file data and temporary status caches. Chat histories and settings are kept.
                </p>
              </div>

              {cacheClearState === "clearing" ? (
                <div className="flex items-center justify-center gap-2 py-2.5 text-xs font-semibold text-neutral-300" role="status" aria-live="polite">
                  <LoaderCircle className="w-4 h-4 animate-spin" />
                  Clearing caches…
                </div>
              ) : !showDeleteFilesConfirm ? (
                <button
                  type="button"
                  onClick={() => setShowDeleteFilesConfirm(true)}
                  className="w-full py-2.5 px-4 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
                >
                  <span>{cacheClearState === "success" ? "Clear Again" : "Clear Client Caches"}</span>
                </button>
              ) : (
                <div className="space-y-2">
                  <p className="text-[11px] text-rose-400 font-medium">Clear disposable cached data?</p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setShowDeleteFilesConfirm(false)}
                      className="flex-1 py-2 rounded-lg bg-neutral-800 text-neutral-300 text-xs font-medium hover:bg-neutral-700 transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmDeleteAllFiles}
                      className="flex-1 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-500 transition-colors"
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
                    cacheClearState === "success" ? "text-emerald-400" : "text-rose-400"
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
            <div className="p-5 rounded-2xl bg-neutral-900/50 border border-neutral-800 flex flex-col justify-between space-y-4">
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-rose-400">
                  <Trash2 className="w-4 h-4" />
                  <h3 className="text-sm font-semibold">Delete All Chats</h3>
                </div>
                <p className="text-xs text-neutral-400 leading-relaxed">
                  Irreversibly erase all conversations, message branch histories, and local data.
                </p>
              </div>

              {!showDeleteConfirm ? (
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(true)}
                  className="w-full py-2.5 px-4 rounded-xl bg-rose-950/40 hover:bg-rose-900/60 border border-rose-800/40 text-rose-300 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
                >
                  <span>Clear All History</span>
                </button>
              ) : (
                <div className="space-y-2">
                  <p className="text-[11px] text-rose-400 font-medium">Erase everything permanently?</p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setShowDeleteConfirm(false)}
                      className="flex-1 py-2 rounded-lg bg-neutral-800 text-neutral-300 text-xs font-medium hover:bg-neutral-700 transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmDeleteAll}
                      className="flex-1 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-500 transition-colors"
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
        <footer className="pt-6 border-t border-neutral-800 flex items-center justify-between text-xs text-neutral-500">
          <div className="flex items-center gap-2">
            <Info className="w-4 h-4" />
            <span>Settings apply immediately to subsequent generation requests.</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-6 py-2 rounded-xl bg-white text-black font-semibold hover:bg-neutral-200 transition-colors"
          >
            Done
          </button>
        </footer>
      </main>
    </div>
  );
}
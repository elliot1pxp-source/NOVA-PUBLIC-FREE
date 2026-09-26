"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import {
  Check,
  ArrowLeft,
  Clock,
  AlertTriangle,
  Send,
  ExternalLink,
  Shield,
  Zap,
  Globe,
  Server,
  Terminal,
  Layers,
  Sparkles,
  ChevronRight,
  Trash2
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  getPaidTierClientId,
  getPaidTierData,
  setPaidTierData,
  clearPaidTierData,
  getServerMode,
  setServerMode,
  ServerMode,
  refreshPaidTierStatus
} from "@/lib/paid-tier";
import { normalizePaidCode, PAID_CODE_MAX_LENGTH } from "@/lib/paid-codes";
import { useFocusTrap } from "@/lib/use-focus-trap";

type DialogState = "enter-code" | "paid-user" | "expired";
type AccountAction = "delete" | "disredeem" | null;

type Props = {
  isOpen: boolean;
  onClose: () => void;
};

const FEATURE_LIST = [
  {
    title: "Unlimited Conversations",
    description: "No daily rate limits, no 20-message 24h ceiling, and no cooldown throttling."
  },
  {
    title: "Expert & Coding Models",
    description: "Unrestricted access to all heavy developer models and flagship architectures."
  },
  {
    title: "No Subscriptions or Hidden Fees",
    description: "Single one-time payment per code. No credit cards stored, no recurring bills ever."
  }
];

const COMPARISON_ROWS = [
  { feature: "Daily Message Quota", free: "20 msgs / 24h", paid: "Unlimited" },
  { feature: "Standard AI Models", free: "Included", paid: "Included" },
  { feature: "Expert & Coding Models", free: "Locked", paid: "Full Access" },
  { feature: "Document & Code Deep Analysis", free: "Standard", paid: "Priority" },
  { feature: "Billing Commitment", free: "None", paid: "1-Time Code (No auto-renew)" }
];

export function PaidTierDialog({ isOpen, onClose }: Props) {
  const [dialogState, setDialogState] = useState<DialogState>("enter-code");
  const [code, setCode] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const [expiresAt, setExpiresAt] = useState<Date | null>(null);
  const [timeLeft, setTimeLeft] = useState<string>("");
  const [serverMode, setLocalServerMode] = useState<ServerMode>("global");
  const [verifyingServer, setVerifyingServer] = useState(false);
  const [accountAction, setAccountAction] = useState<"idle" | "deleting" | "disredeeming">("idle");
  const [accountActionError, setAccountActionError] = useState("");
  const [confirmAction, setConfirmAction] = useState<AccountAction>(null);

  const [dialogMounted, setDialogMounted] = useState(false);
  useEffect(() => setDialogMounted(true), []);

  // Unconditional so the hooks run before the `if (!isOpen)` early return.
  // The confirmation overlay is nested, so it gets its own trap.
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const confirmRef = useRef<HTMLDivElement | null>(null);
  const handleCloseRef = useRef<(() => void) | null>(null);

  useFocusTrap(dialogRef, isOpen);
  useFocusTrap(confirmRef, isOpen && confirmAction !== null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // The nested confirmation is dismissible on its own; fall through to it
      // before closing the whole dialog.
      if (confirmAction !== null) {
        setConfirmAction(null);
        return;
      }
      handleCloseRef.current?.();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isOpen, confirmAction]);

  useEffect(() => {
    if (!isOpen) return;

    const mode = getServerMode();
    setLocalServerMode(mode);

    const paidData = getPaidTierData();
    if (paidData) {
      setVerifyingServer(true);
      void refreshPaidTierStatus()
        .then((isValid) => {
          const refreshedData = getPaidTierData();
          if (isValid && refreshedData) {
            const expiry = new Date(refreshedData.expiresAt);
            setDialogState("paid-user");
            setExpiresAt(expiry);
          } else {
            setDialogState("expired");
          }
        })
        .catch(() => {
          setDialogState("expired");
        })
        .finally(() => setVerifyingServer(false));
    } else {
      setDialogState("enter-code");
      setCode("");
      setError("");
    }
  }, [isOpen]);

  useEffect(() => {
    if (dialogState !== "paid-user" || !expiresAt) return;

    const updateTimer = () => {
      const now = new Date();
      const diff = expiresAt.getTime() - now.getTime();

      if (diff <= 0) {
        setDialogState("expired");
        clearPaidTierData();
        return;
      }

      const days = Math.floor(diff / (1000 * 60 * 60 * 24));
      const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
      const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
      const seconds = Math.floor((diff % (1000 * 60)) / 1000);

      let timeStr = "";
      if (days > 0) timeStr += `${days}d `;
      if (hours > 0 || days > 0) timeStr += `${hours}h `;
      timeStr += `${minutes}m ${seconds}s`;

      setTimeLeft(timeStr);
    };

    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [dialogState, expiresAt]);

  const handleCheckCode = useCallback(async () => {
    const normalizedCode = normalizePaidCode(code);
    if (!normalizedCode) {
      setError("Please enter a valid code format.");
      return;
    }

    setChecking(true);
    setError("");

    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 12_000);
    try {
      const response = await fetch("/api/paid-tier/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ code: normalizedCode, clientId: getPaidTierClientId() }),
        credentials: "same-origin",
        cache: "no-store",
        signal: controller.signal,
      });

      let data: { valid?: boolean; data?: { code: string; expiresAt: string }; error?: string } = {};
      try {
        data = await response.json();
      } catch {
        throw new Error("The verification service returned an invalid response.");
      }

      if (response.ok && data.valid && data.data?.code && data.data.expiresAt) {
        setPaidTierData({
          code: data.data.code,
          expiresAt: data.data.expiresAt,
          verified: true,
        });

        setServerMode("paid");
        setLocalServerMode("paid");

        setExpiresAt(new Date(data.data.expiresAt));
        setDialogState("paid-user");
        setCode("");
      } else {
        setError(data.error || "Unable to activate this code. Please verify and try again.");
      }
    } catch (error) {
      setError(
        error instanceof DOMException && error.name === "AbortError"
          ? "Activation request timed out. Please try again."
          : "Unable to activate this code. Please try again."
      );
    } finally {
      window.clearTimeout(timeout);
      setChecking(false);
    }
  }, [code]);

  const handleToggleServerMode = useCallback((mode: ServerMode) => {
    setServerMode(mode);
    setLocalServerMode(mode);
  }, []);

  const handleBackToCodeEntry = useCallback(() => {
    setDialogState("enter-code");
    setCode("");
    setError("");
  }, []);

  const handleDisredeem = useCallback(() => {
    clearPaidTierData();
    setServerMode("global");
    setLocalServerMode("global");
    setDialogState("enter-code");
    setCode("");
    setError("");
    setAccountActionError("");
    setAccountAction("idle");
    setConfirmAction(null);
  }, []);

  const handleDeleteCode = useCallback(async () => {
    const paidData = getPaidTierData();
    if (!paidData) {
      setAccountActionError("The active code could not be found in this browser.");
      return;
    }

    setAccountAction("deleting");
    setAccountActionError("");
    try {
      const response = await fetch("/api/paid-tier/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ code: paidData.code, clientId: getPaidTierClientId() }),
        credentials: "same-origin",
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) {
        throw new Error(data.error || "The code could not be deleted.");
      }
      clearPaidTierData();
      setServerMode("global");
      setLocalServerMode("global");
      setDialogState("enter-code");
      setCode("");
      setConfirmAction(null);
    } catch (error) {
      setAccountActionError(error instanceof Error ? error.message : "The code could not be deleted.");
    } finally {
      setAccountAction("idle");
    }
  }, []);

  const handleClose = useCallback(() => {
    onClose();
    setTimeout(() => {
      setDialogState("enter-code");
      setCode("");
      setError("");
    }, 250);
  }, [onClose]);

  // The Escape listener above is registered before handleClose exists, so it
  // reaches it through a ref rather than re-subscribing on every render.
  useEffect(() => {
    handleCloseRef.current = handleClose;
  }, [handleClose]);

  if (!isOpen) return null;

  return (
    <div
      ref={dialogRef}
      className="fixed inset-0 z-50 bg-[#090a0f] text-neutral-100 flex flex-col overflow-y-auto animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-label="NOVA paid access"
    >
      {/* Top Sticky Navigation Bar */}
      <header className="sticky top-0 z-40 bg-transparent px-6 sm:px-12 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleClose}
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-neutral-900/80 hover:bg-neutral-800 text-neutral-300 hover:text-white border border-neutral-800/80 shadow-lg shadow-black/20 text-xs font-medium transition-all"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Chat</span>
          </button>
          <div className="h-4 w-px bg-neutral-800/60 hidden sm:block" />
          <span className="text-xs font-semibold uppercase tracking-widest text-neutral-400 hidden sm:inline-block">
            NOVA Access Tier
          </span>
        </div>

        <div className="flex items-center gap-3">
          {dialogState === "paid-user" && (
            <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs font-medium">
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              <span>Paid Active</span>
            </div>
          )}
        </div>
      </header>

      {/* Main Page Content Container */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-6 sm:px-12 py-10 sm:py-16 flex flex-col">
        {verifyingServer ? (
          <div className="my-auto py-24 text-center space-y-4">
            <div className="inline-flex p-4 rounded-xl bg-neutral-900 border border-neutral-800 text-neutral-300">
              <Clock className="w-6 h-6 animate-spin" />
            </div>
            <h2 className="text-base font-medium text-neutral-200">Verifying your access credentials...</h2>
          </div>
        ) : dialogState === "paid-user" ? (
          /* Active Paid Tier State */
          <div className="my-auto max-w-2xl mx-auto w-full space-y-8">
            <div className="p-8 sm:p-10 rounded-2xl bg-neutral-900/70 border border-neutral-800 text-center space-y-6">
              <div className="inline-flex p-3 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
                <Check className="w-8 h-8" />
              </div>
              <div className="space-y-2">
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                  Paid Tier Active
                </h1>
                <p className="text-sm text-neutral-400 max-w-md mx-auto">
                  Your code is verified and active. You have complete unrestricted access to all models and capabilities.
                </p>
              </div>

              <div className="p-4 rounded-xl bg-neutral-950 border border-neutral-800/80 inline-flex flex-col sm:flex-row items-center gap-3 px-6">
                <span className="text-xs text-neutral-400 font-medium flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-neutral-400" /> Time Remaining:
                </span>
                <span className="text-lg font-mono font-semibold text-white tabular-nums">
                  {timeLeft || "Calculating..."}
                </span>
              </div>

              {/* Mode Switcher */}
              <div className="pt-4 border-t border-neutral-800/80 max-w-md mx-auto">
                <p className="text-xs text-neutral-400 mb-3 font-medium">Server Routing Mode</p>
                <div className="grid grid-cols-2 gap-2 p-1 bg-neutral-950 rounded-xl border border-neutral-800">
                  <button
                    type="button"
                    onClick={() => handleToggleServerMode("global")}
                    className={cn(
                      "py-2 px-3 rounded-lg text-xs font-medium flex items-center justify-center gap-2 transition-colors",
                      serverMode === "global"
                        ? "bg-neutral-800 text-white"
                        : "text-neutral-400 hover:text-neutral-200"
                    )}
                  >
                    <Globe className="w-3.5 h-3.5" />
                    Free Mode
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleServerMode("paid")}
                    className={cn(
                      "py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-colors",
                      serverMode === "paid"
                        ? "bg-white text-black"
                        : "text-neutral-400 hover:text-neutral-200"
                    )}
                  >
                    <Server className="w-3.5 h-3.5" />
                    Paid Mode
                  </button>
                </div>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-rose-500/20 bg-rose-500/[0.04] p-4 text-left space-y-3">
                <div>
                  <h2 className="text-sm font-semibold text-rose-300 flex items-center gap-2">
                    <Trash2 className="w-4 h-4" /> Delete Code
                  </h2>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-neutral-400">
                    Permanently removes this code from the system. Every device using it will lose access and it cannot be recovered.
                  </p>
                </div>
                {accountAction === "deleting" ? (
                  <div className="text-center text-xs font-semibold text-rose-300 py-2">Deleting code…</div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmAction("delete")}
                    className="w-full rounded-lg border border-rose-500/30 bg-rose-950/40 px-3 py-2 text-xs font-semibold text-rose-300 transition-colors hover:bg-rose-900/60"
                  >
                    Delete Permanently
                  </button>
                )}
              </div>
              <div className="rounded-xl border border-neutral-800 bg-neutral-900/50 p-4 text-left space-y-3">
                <div>
                  <h2 className="text-sm font-semibold text-neutral-200 flex items-center gap-2">
                    <ArrowLeft className="w-4 h-4" /> Disredeem Code
                  </h2>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-neutral-400">
                    Sign out of this code and return to Free Tier. The redemption stays linked to this browser, so using it again will not count twice.
                  </p>
                </div>
                {accountAction === "disredeeming" ? (
                  <div className="text-center text-xs font-semibold text-neutral-300 py-2">Returning to Free Tier…</div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmAction("disredeem")}
                    className="w-full rounded-lg border border-neutral-700 bg-neutral-800 px-3 py-2 text-xs font-semibold text-neutral-200 transition-colors hover:bg-neutral-700"
                  >
                    Disredeem &amp; Sign Out
                  </button>
                )}
              </div>
            </div>
            {accountActionError && (
              <p className="text-center text-xs text-rose-400" role="alert">{accountActionError}</p>
            )}

            {confirmAction && (
              <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm" role="presentation">
                <div
                  ref={confirmRef}
                  className="w-full max-w-md rounded-2xl border border-neutral-700 bg-neutral-900 p-6 text-left shadow-2xl shadow-black/50"
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="paid-tier-confirm-title"
                >
                  <div className="flex items-start gap-3">
                    <div className={cn(
                      "mt-0.5 rounded-xl border p-2",
                      confirmAction === "delete"
                        ? "border-rose-500/30 bg-rose-500/10 text-rose-400"
                        : "border-neutral-700 bg-neutral-800 text-neutral-300"
                    )}>
                      {confirmAction === "delete" ? <Trash2 className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5" />}
                    </div>
                    <div>
                      <h2 id="paid-tier-confirm-title" className="text-base font-semibold text-white">
                        {confirmAction === "delete" ? "Delete this code permanently?" : "Disredeem this code?"}
                      </h2>
                      <p className="mt-2 text-xs leading-relaxed text-neutral-400">
                        {confirmAction === "delete"
                          ? "This removes the code from the system for every device. Paid access will end immediately and this cannot be undone."
                          : "This signs out this browser and returns it to Free Tier. The redemption stays linked, so using the code again will not consume another redemption."}
                      </p>
                    </div>
                  </div>
                  <div className="mt-6 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmAction(null)}
                      className="rounded-lg border border-neutral-700 bg-neutral-800 px-4 py-2 text-xs font-medium text-neutral-300 transition-colors hover:bg-neutral-700"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (confirmAction === "delete") {
                          setConfirmAction(null);
                          void handleDeleteCode();
                        } else {
                          setAccountAction("disredeeming");
                          window.setTimeout(handleDisredeem, 180);
                        }
                      }}
                      className={cn(
                        "rounded-lg px-4 py-2 text-xs font-semibold transition-colors",
                        confirmAction === "delete"
                          ? "bg-rose-600 text-white hover:bg-rose-500"
                          : "bg-white text-black hover:bg-neutral-200"
                      )}
                    >
                      {confirmAction === "delete" ? "Delete Code" : "Disredeem Code"}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : dialogState === "expired" ? (
          /* Expired State */
          <div className="my-auto max-w-xl mx-auto w-full p-8 sm:p-10 rounded-2xl bg-neutral-900/60 border border-neutral-800 text-center space-y-6">
            <div className="inline-flex p-3 rounded-full bg-rose-500/10 border border-rose-500/20 text-rose-400">
              <AlertTriangle className="w-8 h-8" />
            </div>
            <div className="space-y-2">
              <h1 className="text-2xl font-bold text-white tracking-tight">Code Expired</h1>
              <p className="text-sm text-neutral-400">
                Your previous paid pass period has concluded. Your workspace has transitioned back to free tier capacity.
              </p>
            </div>
            <div>
              <button
                type="button"
                onClick={handleBackToCodeEntry}
                className="px-6 py-2.5 rounded-xl bg-white text-black text-xs font-semibold hover:bg-neutral-200 transition-colors"
              >
                Enter a New Code
              </button>
            </div>
          </div>
        ) : (
          /* Main Clean & Large Full Page UI */
          <div className="space-y-16">
            {/* Header / Pitch */}
            <div className="space-y-4 max-w-2xl">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-md bg-neutral-900 border border-neutral-800 text-neutral-300 text-xs font-mono">
                <span>ONE-TIME ACCESS</span>
                <span>•</span>
                <span>NO SUBSCRIPTIONS</span>
              </div>
              <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-white leading-tight">
                Paid Tier Access to NOVA
              </h1>
              <p className="text-base sm:text-lg text-neutral-400 leading-relaxed">
                Simple access codes with no recurring charges. Unlock all model, and bypass per-chat daily message limits.
              </p>
            </div>

            {/* Code Activation Card */}
            <section className="p-6 sm:p-8 rounded-2xl bg-neutral-900/80 border border-neutral-800 space-y-4">
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-white">Activate an Access Code</h2>
                <p className="text-xs text-neutral-400">
                  Enter your paid pass code below to immediately unlock your tier. (Fully Anonymous, no accounts required.)
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 pt-2">
                <input
                  type="text"
                  value={code}
                  onChange={(e) => {
                    setCode(
                      e.target.value
                        .toUpperCase()
                        .replace(/[^A-Z0-9-]/g, "")
                        .slice(0, PAID_CODE_MAX_LENGTH)
                    );
                    setError("");
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !checking) handleCheckCode();
                  }}
                  placeholder="NOVA-XXXX-XXXX-XXXX"
                  className="flex-1 bg-neutral-950 border border-neutral-800 focus:border-neutral-500 rounded-xl px-4 py-3.5 text-sm font-mono text-white placeholder-neutral-600 focus:outline-none transition-colors"
                  disabled={checking}
                  maxLength={PAID_CODE_MAX_LENGTH}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  inputMode="text"
                  aria-invalid={Boolean(error)}
                />
                <button
                  type="button"
                  onClick={handleCheckCode}
                  disabled={checking || !normalizePaidCode(code)}
                  className="px-8 py-3.5 rounded-xl bg-white text-black font-semibold text-sm hover:bg-neutral-200 transition-all disabled:opacity-30 disabled:hover:bg-white disabled:cursor-not-allowed flex items-center justify-center gap-2 shrink-0"
                >
                  {checking ? (
                    <>
                      <Clock className="w-4 h-4 animate-spin text-black" />
                      <span>Checking...</span>
                    </>
                  ) : (
                    <span>Activate Code</span>
                  )}
                </button>
              </div>

              {error && (
                <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/20 text-xs text-rose-400 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
            </section>

            {/* Plans Grid */}
            <section className="space-y-6">
              <div className="flex items-center justify-between border-b border-neutral-800 pb-3">
                <h2 className="text-sm font-semibold uppercase tracking-wider text-neutral-400">
                  Available Passes
                </h2>
                <span className="text-xs text-neutral-500">Pay Once · Active on First Use</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* 7 Days */}
                <div className="p-8 rounded-2xl bg-neutral-900/50 border border-neutral-800 flex flex-col justify-between space-y-6">
                  <div className="space-y-4">
                    <div className="flex items-baseline justify-between">
                      <div>
                        <h3 className="text-xl font-bold text-white">7-Day Sprint Pass</h3>
                        <p className="text-xs text-neutral-400 mt-0.5">Ideal for short projects & tests</p>
                      </div>
                      <div className="text-right">
                        <span className="text-3xl font-extrabold text-white">$5</span>
                        <span className="text-xs text-neutral-500 block">one-time</span>
                      </div>
                    </div>

                    <ul className="space-y-2.5 pt-4 border-t border-neutral-800/60 text-sm text-neutral-300">
                      <li className="flex items-center gap-2.5">
                        <Check className="w-4 h-4 text-neutral-400 shrink-0" />
                        <span>7 continuous days of access</span>
                      </li>
                      <li className="flex items-center gap-2.5">
                        <Check className="w-4 h-4 text-neutral-400 shrink-0" />
                        <span>Zero message quotas</span>
                      </li>
                      <li className="flex items-center gap-2.5">
                        <Check className="w-4 h-4 text-neutral-400 shrink-0" />
                        <span>All models unlocked</span>
                      </li>
                    </ul>
                  </div>

                  <a
                    href="https://t.me/elliotpxp"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-3 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <span>Purchase via Telegram</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>

                {/* 30 Days */}
                <div className="p-8 rounded-2xl bg-neutral-900 border border-neutral-700 flex flex-col justify-between space-y-6 relative">
                  <div className="space-y-4">
                    <div className="flex items-baseline justify-between">
                      <div>
                        <div className="inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase bg-white text-black mb-2">
                          Popular
                        </div>
                        <h3 className="text-xl font-bold text-white">30-Day Pro Pass</h3>
                        <p className="text-xs text-neutral-400 mt-0.5">Best value for everyday coding & research</p>
                      </div>
                      <div className="text-right">
                        <span className="text-3xl font-extrabold text-white">$15</span>
                        <span className="text-xs text-neutral-500 block">one-time</span>
                      </div>
                    </div>

                    <ul className="space-y-2.5 pt-4 border-t border-neutral-800 text-sm text-neutral-300">
                      <li className="flex items-center gap-2.5">
                        <Check className="w-4 h-4 text-white shrink-0" />
                        <span>30 continuous days of access</span>
                      </li>
                      <li className="flex items-center gap-2.5">
                        <Check className="w-4 h-4 text-white shrink-0" />
                        <span>Zero message quotas</span>
                      </li>
                      <li className="flex items-center gap-2.5">
                        <Check className="w-4 h-4 text-white shrink-0" />
                        <span>All models unlocked</span>
                      </li>
                      <li className="flex items-center gap-2.5">
                        <Check className="w-4 h-4 text-white shrink-0" />
                        <span>Priority server routing</span>
                      </li>
                    </ul>
                  </div>

                  <a
                    href="https://t.me/elliotpxp"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-3 rounded-xl bg-white hover:bg-neutral-200 text-black text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <span>Purchase via Telegram</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            </section>

            {/* Comparison Table */}
            <section className="space-y-6">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-neutral-400 border-b border-neutral-800 pb-3">
                Free vs Paid Comparison
              </h2>

              <div className="overflow-x-auto rounded-2xl border border-neutral-800 bg-neutral-900/30">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-neutral-800 bg-neutral-900/60 text-xs uppercase tracking-wider text-neutral-400">
                      <th className="py-4 px-6 font-semibold">Feature</th>
                      <th className="py-4 px-6 font-semibold">Free Tier</th>
                      <th className="py-4 px-6 font-semibold text-white">Paid Pass</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-800/60">
                    {COMPARISON_ROWS.map((row, idx) => (
                      <tr key={idx} className="hover:bg-neutral-900/40 transition-colors">
                        <td className="py-3.5 px-6 font-medium text-neutral-300">{row.feature}</td>
                        <td className="py-3.5 px-6 text-neutral-500">{row.free}</td>
                        <td className="py-3.5 px-6 font-medium text-white">{row.paid}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Core Pillars */}
            <section className="pt-4">
              <div className="flex items-center justify-between border-b border-neutral-800 pb-3 mb-4">
                <h2 className="text-sm font-semibold uppercase tracking-wider text-neutral-400">
                  Included With Every Pass
                </h2>
                <span className="text-xs text-neutral-500">Simple access · no extras</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-px overflow-hidden rounded-2xl border border-neutral-800 bg-neutral-800">
                {FEATURE_LIST.map((feat, i) => (
                  <div key={i} className="relative flex min-h-[150px] flex-col justify-between bg-neutral-900/80 p-5 transition-colors hover:bg-neutral-900">
                    <div className="flex items-center justify-between gap-3">
                      <Check className="h-4 w-4 text-neutral-500" />
                    </div>
                    <div className="space-y-1.5">
                      <h3 className="text-sm font-semibold text-white">{feat.title}</h3>
                      <p className="text-xs leading-relaxed text-neutral-400">{feat.description}</p>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Footer Telegram Support Link */}
            <footer className="pt-8 border-t border-neutral-800 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-neutral-500">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4" />
                <span>Zero recurring obligations. Codes activate on redemption.</span>
              </div>
              <a
                href="https://t.me/elliotpxp"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-neutral-400 hover:text-white transition-colors"
              >
                <span>Direct Inquiries: @elliotpxp</span>
                <Send className="w-3.5 h-3.5" />
              </a>
            </footer>
          </div>
        )}
      </main>
    </div>
  );
}

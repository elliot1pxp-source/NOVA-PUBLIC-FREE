"use client";

import { DEVELOPER_MODE } from "@/lib/developer-mode";
import { normalizePaidCode, PAID_CODE_MAX_LENGTH } from "@/lib/paid-codes";
import { DEFAULT_PAID_TIER_PRICES, formatPaidTierPrice, type PaidTierPrices } from "@/lib/paid-tier-pricing";
import {
  clearPaidTierData,
  getPaidTierClientId,
  getPaidTierData,
  getServerMode,
  refreshPaidTierStatus,
  ServerMode,
  setPaidTierData,
  setServerMode
} from "@/lib/paid-tier";
import { useFocusTrap } from "@/lib/use-focus-trap";
import { cn } from "@/lib/utils";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Clock,
  ExternalLink,
  Globe,
  Send,
  Server,
  Shield,
  Trash2
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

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
    title: "All Themes Included in Paid Tier",
    description: "Unlock every NOVA theme, including all premium color palettes."
  },
  {
    title: "Automatically Blur Every Chat You Open",
    description: "Keep messages, DeepThinking content, and agent commands blurred whenever you open a chat."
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
  { feature: "Themes", free: "Dark & Light", paid: "All Themes" },
  { feature: "Automatic Chat Blur", free: "Manual", paid: "Automatic Feature Unlocked For Every Chat" },
  { feature: "Document & Code Deep Analysis", free: "Standard", paid: "Priority" },
  { feature: "Billing Commitment", free: "None", paid: "1-Time Code (No auto-renew)" }
];

export function PaidTierDialog({ isOpen, onClose }: Props) {
  /* The whole surface is dead weight in developer mode. Bail before any of the
     hooks below run so nothing renders, no timers start, and no paid-status
     request is made when this dialog is (needlessly) mounted. */
  if (DEVELOPER_MODE) return null;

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
  const [passPrices, setPassPrices] = useState<PaidTierPrices>({ ...DEFAULT_PAID_TIER_PRICES });

  // Unconditional so the hooks run before the `if (!isOpen)` early return.
  // The confirmation overlay is nested, so it gets its own trap.
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const confirmRef = useRef<HTMLDivElement | null>(null);
  const handleCloseRef = useRef<(() => void) | null>(null);

  useFocusTrap(dialogRef, isOpen);
  useFocusTrap(confirmRef, isOpen && confirmAction !== null);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    void fetch("/api/paid-tier/pricing", { cache: "no-store" })
      .then((response) => response.ok ? response.json() : null)
      .then((prices: unknown) => {
        if (!active || !prices || typeof prices !== "object") return;
        const value = prices as { sevenDay?: unknown; thirtyDay?: unknown };
        setPassPrices({
          sevenDay: typeof value.sevenDay === "number" && Number.isFinite(value.sevenDay) && value.sevenDay >= 0
            ? value.sevenDay
            : DEFAULT_PAID_TIER_PRICES.sevenDay,
          thirtyDay: typeof value.thirtyDay === "number" && Number.isFinite(value.thirtyDay) && value.thirtyDay >= 0
            ? value.thirtyDay
            : DEFAULT_PAID_TIER_PRICES.thirtyDay,
        });
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [isOpen]);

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
      className="fixed inset-0 z-50 t-canvas-deep t-ink flex flex-col overflow-y-auto animate-in fade-in duration-200"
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
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl t-panel-4-glass-80 hover:bg-[var(--theme-panel)] t-ink hover:text-[var(--theme-ink-strong)] border t-rule shadow-lg shadow-[color:var(--theme-shadow-soft)] text-xs font-medium transition-all"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Chat</span>
          </button>
          <div className="h-4 w-px bg-[var(--theme-rule)]/60 hidden sm:block" />
          <span className="text-xs font-semibold uppercase tracking-widest t-ink-muted hidden sm:inline-block">
            NOVA Access Tier
          </span>
        </div>

        <div className="flex items-center gap-3">
          {dialogState === "paid-user" && (
            <div className="flex items-center gap-2 px-3 py-1 rounded-full t-success-soft border t-success-rule t-success text-xs font-medium">
              <span className="w-2 h-2 rounded-full t-success-fill" />
              <span>Paid Active</span>
            </div>
          )}
        </div>
      </header>

      {/* Main Page Content Container */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-6 sm:px-12 py-10 sm:py-16 flex flex-col">
        {verifyingServer ? (
          <div className="my-auto py-24 text-center space-y-4">
            <div className="inline-flex p-4 rounded-xl t-panel-4 border t-rule t-ink">
              <Clock className="w-6 h-6 animate-spin" />
            </div>
            <h2 className="text-base font-medium t-ink">Verifying your access credentials...</h2>
          </div>
        ) : dialogState === "paid-user" ? (
          /* Active Paid Tier State */
          <div className="my-auto max-w-2xl mx-auto w-full space-y-8">
            <div className="p-8 sm:p-10 rounded-2xl t-panel-4-glass-70 border t-rule text-center space-y-6">
              <div className="inline-flex p-3 rounded-full t-success-soft border t-success-rule t-success">
                <Check className="w-8 h-8" />
              </div>
              <div className="space-y-2">
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight t-ink-strong">
                  Paid Tier Active
                </h1>
                <p className="text-sm t-ink-muted max-w-md mx-auto">
                  Your code is verified and active. You have complete unrestricted access to all models and capabilities.
                </p>
              </div>

              <div className="p-4 rounded-xl t-surface border t-rule inline-flex flex-col sm:flex-row items-center gap-3 px-6">
                <span className="text-xs t-ink-muted font-medium flex items-center gap-1.5">
                  <Clock className="w-4 h-4 t-ink-muted" /> Time Remaining:
                </span>
                <span className="text-lg font-mono font-semibold t-ink-strong tabular-nums">
                  {timeLeft || "Calculating..."}
                </span>
              </div>

              {/* Mode Switcher */}
              <div className="pt-4 border-t t-rule max-w-md mx-auto">
                <p className="text-xs t-ink-muted mb-3 font-medium">Server Routing Mode</p>
                <div className="grid grid-cols-2 gap-2 p-1 t-surface rounded-xl border t-rule">
                  <button
                    type="button"
                    onClick={() => handleToggleServerMode("global")}
                    className={cn(
                      "py-2 px-3 rounded-lg text-xs font-medium flex items-center justify-center gap-2 transition-colors",
                      serverMode === "global"
                        ? "t-panel t-ink-strong"
                        : "t-ink-muted hover:text-[var(--theme-ink)]"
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
                        ? "t-ink-strong-fill t-ink-inverse"
                        : "t-ink-muted hover:text-[var(--theme-ink)]"
                    )}
                  >
                    <Server className="w-3.5 h-3.5" />
                    Paid Mode
                  </button>
                </div>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border t-danger-rule t-danger-soft p-4 text-left space-y-3">
                <div>
                  <h2 className="text-sm font-semibold t-danger-ink flex items-center gap-2">
                    <Trash2 className="w-4 h-4" /> Delete Code
                  </h2>
                  <p className="mt-1.5 text-[11px] leading-relaxed t-ink-muted">
                    Permanently removes this code from the system. Every device using it will lose access and it cannot be recovered.
                  </p>
                </div>
                {accountAction === "deleting" ? (
                  <div className="text-center text-xs font-semibold t-danger-ink py-2">Deleting code…</div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmAction("delete")}
                    className="w-full rounded-lg border t-danger-rule-quiet t-danger-soft-quiet px-3 py-2 text-xs font-semibold t-danger-ink transition-colors hover:bg-[var(--theme-danger)]/20"
                  >
                    Delete Permanently
                  </button>
                )}
              </div>
              <div className="rounded-xl border t-rule t-panel-4-glass-50 p-4 text-left space-y-3">
                <div>
                  <h2 className="text-sm font-semibold t-ink flex items-center gap-2">
                    <ArrowLeft className="w-4 h-4" /> Disredeem Code
                  </h2>
                  <p className="mt-1.5 text-[11px] leading-relaxed t-ink-muted">
                    Sign out of this code and return to Free Tier. The redemption stays linked to this browser, so using it again will not count twice.
                  </p>
                </div>
                {accountAction === "disredeeming" ? (
                  <div className="text-center text-xs font-semibold t-ink py-2">Returning to Free Tier…</div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmAction("disredeem")}
                    className="w-full rounded-lg border t-rule-strong t-panel px-3 py-2 text-xs font-semibold t-ink transition-colors hover:bg-[var(--theme-ink-ghost)]"
                  >
                    Disredeem &amp; Sign Out
                  </button>
                )}
              </div>
            </div>
            {accountActionError && (
              <p className="text-center text-xs t-danger" role="alert">{accountActionError}</p>
            )}

            {confirmAction && (
              <div className="fixed inset-0 z-[60] flex items-center justify-center t-scrim px-4 backdrop-blur-sm" role="presentation">
                <div
                  ref={confirmRef}
                  className="w-full max-w-md rounded-2xl border t-rule-strong t-panel-4 p-6 text-left shadow-2xl shadow-[color:var(--theme-shadow)]"
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="paid-tier-confirm-title"
                >
                  <div className="flex items-start gap-3">
                    <div className={cn(
                      "mt-0.5 rounded-xl border p-2",
                      confirmAction === "delete"
                        ? "border t-danger-rule t-danger-soft t-danger"
                        : "border t-rule-strong t-panel t-ink"
                    )}>
                      {confirmAction === "delete" ? <Trash2 className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5" />}
                    </div>
                    <div>
                      <h2 id="paid-tier-confirm-title" className="text-base font-semibold t-ink-strong">
                        {confirmAction === "delete" ? "Delete this code permanently?" : "Disredeem this code?"}
                      </h2>
                      <p className="mt-2 text-xs leading-relaxed t-ink-muted">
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
                      className="rounded-lg border t-rule-strong t-panel px-4 py-2 text-xs font-medium t-ink transition-colors hover:bg-[var(--theme-ink-ghost)]"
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
                          ? "t-danger-fill t-ink-on-accent hover:bg-[var(--theme-danger-hover)]"
                          : "t-ink-strong-fill t-ink-inverse hover:bg-[var(--theme-ink)]"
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
          <div className="my-auto max-w-xl mx-auto w-full p-8 sm:p-10 rounded-2xl t-panel-4-glass-60 border t-rule text-center space-y-6">
            <div className="inline-flex p-3 rounded-full t-danger-soft border t-danger-rule t-danger">
              <AlertTriangle className="w-8 h-8" />
            </div>
            <div className="space-y-2">
              <h1 className="text-2xl font-bold t-ink-strong tracking-tight">Code Expired</h1>
              <p className="text-sm t-ink-muted">
                Your previous paid pass period has concluded. Your workspace has transitioned back to free tier capacity.
              </p>
            </div>
            <div>
              <button
                type="button"
                onClick={handleBackToCodeEntry}
                className="px-6 py-2.5 rounded-xl t-ink-strong-fill t-ink-inverse text-xs font-semibold hover:bg-[var(--theme-ink)] transition-colors"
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
              <h1 className="text-3xl sm:text-5xl font-bold tracking-tight t-ink-strong leading-tight">
                Paid Tier Access to NOVA
              </h1>
              <p className="text-base sm:text-lg t-ink-muted leading-relaxed">
                Simple access codes with no recurring charges. Unlock all model, and bypass per-chat daily message limits.
              </p>
            </div>

            {/* Code Activation Card */}
            <section className="p-6 sm:p-8 rounded-2xl t-panel-4-glass-80 border t-rule space-y-4">
              <div className="space-y-1">
                <h2 className="text-base font-semibold t-ink-strong">Activate an Access Code</h2>
                <p className="text-xs t-ink-muted">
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
                  className="flex-1 t-surface border t-rule focus:border-[var(--theme-rule-strong)] rounded-xl px-4 py-3.5 text-sm font-mono t-input-ink t-placeholder focus:outline-none transition-colors"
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
                  className="px-8 py-3.5 rounded-xl t-ink-strong-fill t-ink-inverse font-semibold text-sm hover:bg-[var(--theme-ink)] transition-all disabled:opacity-30 disabled:hover:bg-[var(--theme-ink-strong)] disabled:cursor-not-allowed flex items-center justify-center gap-2 shrink-0"
                >
                  {checking ? (
                    <>
                      <Clock className="w-4 h-4 animate-spin t-ink-inverse" />
                      <span>Checking...</span>
                    </>
                  ) : (
                    <span>Activate Code</span>
                  )}
                </button>
              </div>

              {error && (
                <div className="p-3 rounded-lg t-danger-soft border t-danger-rule text-xs t-danger flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
            </section>

            {/* Plans Grid */}
            <section className="space-y-6">
              <div className="flex items-center justify-between border-b t-rule pb-3">
                <h2 className="text-sm font-semibold uppercase tracking-wider t-ink-muted">
                  Available Passes
                </h2>
                <span className="text-xs t-ink-faint">Pay Once · Active Only When Redeem</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* 7 Days */}
                <div className="p-8 rounded-2xl t-panel-4-glass-50 border t-rule flex flex-col justify-between space-y-6">
                  <div className="space-y-4">
                    <div className="flex items-baseline justify-between">
                      <div>
                        <h3 className="text-xl font-bold t-ink-strong">7-Day Sprint Pass</h3>
                        <p className="text-xs t-ink-muted mt-0.5">Ideal for short projects & tests</p>
                      </div>
                      <div className="text-right">
                        <span className="text-3xl font-extrabold t-ink-strong">{formatPaidTierPrice(passPrices.sevenDay)}</span>
                        <span className="text-xs t-ink-faint block">one-time</span>
                      </div>
                    </div>

                    <ul className="space-y-2.5 pt-4 border-t t-rule text-sm t-ink">
                      <li className="flex items-center gap-2.5">
                        <Check className="w-4 h-4 t-ink-muted shrink-0" />
                        <span>7 continuous days of access</span>
                      </li>
                      <li className="flex items-center gap-2.5">
                        <Check className="w-4 h-4 t-ink-muted shrink-0" />
                        <span>Zero message quotas</span>
                      </li>
                      <li className="flex items-center gap-2.5">
                        <Check className="w-4 h-4 t-ink-muted shrink-0" />
                        <span>All models unlocked</span>
                      </li>
                      <li className="flex items-center gap-2.5">
                        <Check className="w-4 h-4 t-ink-muted shrink-0" />
                        <span>All themes included</span>
                      </li>
                      <li className="flex items-center gap-2.5">
                        <Check className="w-4 h-4 t-ink-muted shrink-0" />
                        <span>Priority server routing</span>
                      </li>
                      <li className="flex items-center gap-2.5">
                        <Check className="w-4 h-4 t-ink-muted shrink-0" />
                        <span>Automatically blur every chat you open</span>
                      </li>
                    </ul>
                  </div>

                  <a
                    href="https://t.me/elliotpxp"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-3 rounded-xl t-panel hover:bg-[var(--theme-ink-ghost)] t-ink-strong text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <span>Purchase via Telegram</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>

                {/* 30 Days */}
                <div className="p-8 rounded-2xl t-panel-4 border t-rule-strong flex flex-col justify-between space-y-6 relative">
                  <div className="space-y-4">
                    <div className="flex items-baseline justify-between">
                      <div>
                        <div className="inline-block px-2 py-0.5 rounded text-[10px] font-bold uppercase t-ink-strong-fill t-ink-inverse mb-2">
                          Popular
                        </div>
                        <h3 className="text-xl font-bold t-ink-strong">30-Day Pro Pass</h3>
                        <p className="text-xs t-ink-muted mt-0.5">Best value for everyday coding & research</p>
                      </div>
                      <div className="text-right">
                        <span className="text-3xl font-extrabold t-ink-strong">{formatPaidTierPrice(passPrices.thirtyDay)}</span>
                        <span className="text-xs t-ink-faint block">one-time</span>
                      </div>
                    </div>

                    <ul className="space-y-2.5 pt-4 border-t t-rule text-sm t-ink">
                      <li className="flex items-center gap-2.5">
                        <Check className="w-4 h-4 t-ink-strong shrink-0" />
                        <span>30 continuous days of access</span>
                      </li>
                      <li className="flex items-center gap-2.5">
                        <Check className="w-4 h-4 t-ink-strong shrink-0" />
                        <span>Zero message quotas</span>
                      </li>
                      <li className="flex items-center gap-2.5">
                        <Check className="w-4 h-4 t-ink-strong shrink-0" />
                        <span>All models unlocked</span>
                      </li>
                      <li className="flex items-center gap-2.5">
                        <Check className="w-4 h-4 t-ink-strong shrink-0" />
                        <span>Priority server routing</span>
                      </li>
                      <li className="flex items-center gap-2.5">
                        <Check className="w-4 h-4 t-ink-strong shrink-0" />
                        <span>All themes included</span>
                      </li>
                      <li className="flex items-center gap-2.5">
                        <Check className="w-4 h-4 t-ink-strong shrink-0" />
                        <span>Automatically blur every chat you open</span>
                      </li>
                    </ul>
                  </div>

                  <a
                    href="https://t.me/elliotpxp"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-3 rounded-xl t-ink-strong-fill hover:bg-[var(--theme-ink)] t-ink-inverse text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <span>Purchase via Telegram</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            </section>

            {/* Comparison Table */}
            <section className="space-y-6">
              <h2 className="text-sm font-semibold uppercase tracking-wider t-ink-muted border-b t-rule pb-3">
                Free vs Paid Comparison
              </h2>

              <div className="overflow-x-auto rounded-2xl border t-rule t-panel-4-glass-30">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b t-rule t-panel-4-glass-60 text-xs uppercase tracking-wider t-ink-muted">
                      <th className="py-4 px-6 font-semibold">Feature</th>
                      <th className="py-4 px-6 font-semibold">Free Tier</th>
                      <th className="py-4 px-6 font-semibold t-ink-strong">Paid Pass</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--theme-rule)]">
                    {COMPARISON_ROWS.map((row, idx) => (
                      <tr key={idx} className="hover:bg-[var(--theme-panel-4)]/40 transition-colors">
                        <td className="py-3.5 px-6 font-medium t-ink">{row.feature}</td>
                        <td className="py-3.5 px-6 t-ink-faint">{row.free}</td>
                        <td className="py-3.5 px-6 font-medium t-ink-strong">{row.paid}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Core Pillars */}
            <section className="pt-4">
              <div className="mb-5 flex flex-col gap-1 border-b t-rule pb-4 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.18em] t-ink-faint">Pass benefits</p>
                  <h2 className="text-base font-semibold tracking-tight t-ink-strong">
                    Included With Every Pass
                  </h2>
                </div>
                <span className="text-xs t-ink-faint">Included with both 7-day and 30-day access</span>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
                {FEATURE_LIST.map((feat, index) => (
                  <article
                    key={feat.title}
                    className={cn(
                      "rounded-2xl border t-rule t-panel-4-glass-60 p-5 transition-all hover:border-[var(--theme-rule-strong)] hover:bg-[var(--theme-panel-4)]/70 md:col-span-4",
                      FEATURE_LIST.length % 3 === 2 && index === FEATURE_LIST.length - 2 && "md:col-start-3",
                      FEATURE_LIST.length % 3 === 2 && index === FEATURE_LIST.length - 1 && "md:col-start-7"
                    )}
                  >
                    <div className="min-w-0 space-y-1.5">
                      <h3 className="text-sm font-semibold leading-snug t-ink-strong">{feat.title}</h3>
                      <p className="text-xs leading-relaxed t-ink-muted">{feat.description}</p>
                    </div>
                  </article>
                ))}
              </div>
            </section>

            {/* Footer Telegram Support Link */}
            <footer className="pt-8 border-t t-rule flex flex-col sm:flex-row items-center justify-between gap-4 text-xs t-ink-faint">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4" />
                <span>Zero recurring obligations. Codes activate on redemption.</span>
              </div>
              <a
                href="https://t.me/elliotpxp"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 t-ink-muted hover:text-[var(--theme-ink-strong)] transition-colors"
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

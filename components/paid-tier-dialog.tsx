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
  MessageCircle,
  Send,
  Server,
  Shield,
  Sparkles,
  Trash2,
  Zap
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

type DialogState = "enter-code" | "paid-user" | "expired";
type AccountAction = "delete" | "disredeem" | null;

type Props = {
  isOpen: boolean;
  onClose: () => void;
};

const CONTACT_LINKS = [
  {
    label: "Telegram",
    handle: "@elliotpxp",
    href: "https://t.me/elliotpxp",
    icon: Send,
  },
  {
    label: "WhatsApp",
    handle: "@elliotnivies",
    href: "https://wa.me/elliotnivies",
    icon: MessageCircle,
  },
];

const FEATURE_LIST = [
  {
    title: "Unlimited Conversations",
    description: "No daily rate limits, no 20-message ceiling, no cooldown."
  },
  {
    title: "Expert & Coding Models",
    description: "Full access to all flagship and developer-grade models."
  },
  {
    title: "Every Theme Unlocked",
    description: "All premium color palettes and community themes included."
  },
  {
    title: "Auto-Blur Privacy",
    description: "Automatically blur every chat for added privacy when you open it."
  },
  {
    title: "No Subscriptions Ever",
    description: "One-time code. No credit cards stored, no recurring bills."
  },
  {
    title: "Priority Server Routing",
    description: "Dedicated paid-tier routing for faster, more reliable responses."
  }
];

const COMPARISON_ROWS = [
  { feature: "Daily Messages", free: "20 / 24h", paid: "Unlimited" },
  { feature: "Standard Models", free: "✓", paid: "✓" },
  { feature: "Expert & Coding Models", free: "—", paid: "✓" },
  { feature: "Theme Collection", free: "2 themes", paid: "All themes" },
  { feature: "Auto Chat Blur", free: "Manual only", paid: "Automatic" },
  { feature: "Deep Analysis", free: "Standard", paid: "Priority" },
  { feature: "Billing", free: "Free", paid: "One-time code" }
];

export function PaidTierDialog({ isOpen, onClose }: Props) {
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
      {/* Top Nav */}
      <header className="sticky top-0 z-40 bg-transparent px-5 sm:px-10 py-4 flex items-center justify-between">
        <button
          type="button"
          onClick={handleClose}
          className="flex items-center gap-2 px-3.5 py-2 rounded-full t-panel-4-glass-80 hover:bg-[var(--theme-panel)] t-ink hover:text-[var(--theme-ink-strong)] border t-rule shadow-lg shadow-[color:var(--theme-shadow-soft)] text-xs font-medium transition-all"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back</span>
        </button>

        {dialogState === "paid-user" && (
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full t-success-soft border t-success-rule text-xs font-semibold t-success">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-current opacity-50" />
              <span className="relative inline-flex rounded-full h-2 w-2 t-success-fill" />
            </span>
            Active
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-5 sm:px-10 py-8 sm:py-14 flex flex-col">
        {verifyingServer ? (
          <div className="my-auto py-24 text-center space-y-5">
            <div className="inline-flex p-5 rounded-2xl t-panel-4 border t-rule">
              <Clock className="w-7 h-7 animate-spin t-ink-muted" />
            </div>
            <p className="text-sm font-medium t-ink-muted">Checking your access…</p>
          </div>
        ) : dialogState === "paid-user" ? (
          /* ───── Active Paid State ───── */
          <div className="my-auto max-w-2xl mx-auto w-full space-y-8">
            {/* Status Card */}
            <div className="relative overflow-hidden rounded-3xl border t-rule t-panel-4-glass-70 p-8 sm:p-10">
              {/* Subtle decorative glow */}
              <div className="absolute -top-24 -right-24 w-64 h-64 rounded-full bg-[color-mix(in_srgb,var(--theme-success)_8%,transparent)] blur-3xl pointer-events-none" />

              <div className="relative space-y-6 text-center">
                <div className="inline-flex p-3.5 rounded-2xl t-success-soft border t-success-rule t-success">
                  <Check className="w-8 h-8" strokeWidth={2.5} />
                </div>

                <div className="space-y-2">
                  <h1 className="text-2xl sm:text-3xl font-bold tracking-tight t-ink-strong">
                    You&apos;re all set
                  </h1>
                  <p className="text-sm t-ink-muted max-w-md mx-auto leading-relaxed">
                    Full access to every model, theme, and feature — no limits.
                  </p>
                </div>

                {/* Timer */}
                <div className="inline-flex items-center gap-3 px-5 py-3 rounded-2xl t-surface border t-rule">
                  <Clock className="w-4 h-4 t-ink-muted shrink-0" />
                  <span className="text-xs t-ink-muted font-medium">Remaining</span>
                  <span className="text-lg font-mono font-bold t-ink-strong tabular-nums tracking-tight">
                    {timeLeft || "…"}
                  </span>
                </div>

                {/* Mode Switcher */}
                <div className="pt-5 border-t t-rule max-w-sm mx-auto">
                  <p className="text-[11px] t-ink-faint mb-2.5 font-medium uppercase tracking-widest">Routing</p>
                  <div className="grid grid-cols-2 gap-1.5 p-1 t-surface rounded-xl border t-rule">
                    <button
                      type="button"
                      onClick={() => handleToggleServerMode("global")}
                      className={cn(
                        "py-2.5 px-3 rounded-lg text-xs font-medium flex items-center justify-center gap-2 transition-all",
                        serverMode === "global"
                          ? "t-panel t-ink-strong shadow-sm"
                          : "t-ink-muted hover:text-[var(--theme-ink)]"
                      )}
                    >
                      <Globe className="w-3.5 h-3.5" />
                      Free
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleServerMode("paid")}
                      className={cn(
                        "py-2.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-all",
                        serverMode === "paid"
                          ? "t-ink-strong-fill t-ink-inverse shadow-sm"
                          : "t-ink-muted hover:text-[var(--theme-ink)]"
                      )}
                    >
                      <Server className="w-3.5 h-3.5" />
                      Paid
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Account Actions */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border t-danger-rule t-danger-soft p-5 text-left space-y-3">
                <div>
                  <h2 className="text-sm font-semibold t-danger-ink flex items-center gap-2">
                    <Trash2 className="w-4 h-4" /> Delete Code
                  </h2>
                  <p className="mt-1.5 text-[11px] leading-relaxed t-ink-muted">
                    Permanently removes this code from the system. All devices lose access.
                  </p>
                </div>
                {accountAction === "deleting" ? (
                  <div className="text-center text-xs font-semibold t-danger-ink py-2">Deleting…</div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmAction("delete")}
                    className="w-full rounded-xl border t-danger-rule-quiet t-danger-soft-quiet px-3 py-2.5 text-xs font-semibold t-danger-ink transition-colors hover:bg-[var(--theme-danger)]/20"
                  >
                    Delete Permanently
                  </button>
                )}
              </div>
              <div className="rounded-2xl border t-rule t-panel-4-glass-50 p-5 text-left space-y-3">
                <div>
                  <h2 className="text-sm font-semibold t-ink flex items-center gap-2">
                    <ArrowLeft className="w-4 h-4" /> Disredeem
                  </h2>
                  <p className="mt-1.5 text-[11px] leading-relaxed t-ink-muted">
                    Sign out and return to Free Tier. You can re-use this code later.
                  </p>
                </div>
                {accountAction === "disredeeming" ? (
                  <div className="text-center text-xs font-semibold t-ink py-2">Returning to Free…</div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmAction("disredeem")}
                    className="w-full rounded-xl border t-rule-strong t-panel px-3 py-2.5 text-xs font-semibold t-ink transition-colors hover:bg-[var(--theme-ink-ghost)]"
                  >
                    Disredeem &amp; Sign Out
                  </button>
                )}
              </div>
            </div>
            {accountActionError && (
              <p className="text-center text-xs t-danger" role="alert">{accountActionError}</p>
            )}

            {/* Confirm overlay */}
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
          /* ───── Expired State ───── */
          <div className="my-auto max-w-xl mx-auto w-full p-8 sm:p-10 rounded-3xl t-panel-4-glass-60 border t-rule text-center space-y-6">
            <div className="inline-flex p-3.5 rounded-2xl t-danger-soft border t-danger-rule t-danger">
              <AlertTriangle className="w-8 h-8" />
            </div>
            <div className="space-y-2">
              <h1 className="text-2xl font-bold t-ink-strong tracking-tight">Pass Expired</h1>
              <p className="text-sm t-ink-muted leading-relaxed">
                Your paid pass has ended. You&apos;re back on the free tier.
              </p>
            </div>
            <button
              type="button"
              onClick={handleBackToCodeEntry}
              className="px-6 py-3 rounded-xl t-ink-strong-fill t-ink-inverse text-sm font-semibold hover:bg-[var(--theme-ink)] transition-colors"
            >
              Enter a New Code
            </button>
          </div>
        ) : (
          /* ───── Main Sales Page ───── */
          <div className="space-y-14 sm:space-y-20">

            {/* Hero */}
            <div className="space-y-5 max-w-2xl">
              <h1 className="text-3xl sm:text-[2.75rem] font-bold tracking-tight t-ink-strong leading-[1.15]">
                Unlock the full
                <br />
                power of NOVA
              </h1>
              <p className="text-base sm:text-lg t-ink-muted leading-relaxed max-w-lg">
                Get a code, paste it below, and you&apos;re in. No accounts, no credit cards on file, no recurring charges — ever.
              </p>
            </div>

            {/* Code Activation */}
            <section className="relative overflow-hidden p-6 sm:p-8 rounded-3xl t-panel-4-glass-80 border t-rule space-y-5">
              <div className="absolute -bottom-16 -left-16 w-48 h-48 rounded-full bg-[color-mix(in_srgb,var(--theme-accent)_6%,transparent)] blur-3xl pointer-events-none" />

              <div className="relative space-y-1">
                <h2 className="text-lg font-semibold t-ink-strong flex items-center gap-2">
                  <Zap className="w-4.5 h-4.5 t-ink-muted" />
                  Activate Your Code
                </h2>
                <p className="text-xs t-ink-muted">
                  Fully anonymous — no sign-up, no personal info needed.
                </p>
              </div>

              <div className="relative flex flex-col sm:flex-row gap-3">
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
                  className="px-8 py-3.5 rounded-xl t-ink-strong-fill t-ink-inverse font-semibold text-sm hover:bg-[var(--theme-ink)] transition-all disabled:opacity-30 disabled:cursor-not-allowed flex items-center justify-center gap-2 shrink-0 active:scale-[0.98]"
                >
                  {checking ? (
                    <>
                      <Clock className="w-4 h-4 animate-spin" />
                      <span>Checking…</span>
                    </>
                  ) : (
                    <span>Activate</span>
                  )}
                </button>
              </div>

              {error && (
                <div className="relative p-3 rounded-xl t-danger-soft border t-danger-rule text-xs t-danger flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}
            </section>

            {/* Pricing Cards */}
            <section className="space-y-6">
              <div className="space-y-1">
                <h2 className="text-xl sm:text-2xl font-bold t-ink-strong tracking-tight">Choose your pass</h2>
                <p className="text-sm t-ink-muted">Pay once, activate when you&apos;re ready. No auto-renew.</p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {/* 7-Day */}
                <div className="group relative rounded-3xl border t-rule t-panel-4-glass-50 p-7 sm:p-8 flex flex-col justify-between space-y-6 transition-all hover:border-[var(--theme-rule-strong)]">
                  <div className="space-y-5">
                    <div>
                      <h3 className="text-lg font-bold t-ink-strong">7-Day Sprint</h3>
                      <p className="text-xs t-ink-muted mt-1">Great for short projects</p>
                    </div>
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-4xl font-extrabold t-ink-strong tracking-tight">{formatPaidTierPrice(passPrices.sevenDay)}</span>
                      <span className="text-xs t-ink-faint font-medium">one-time</span>
                    </div>

                    <ul className="space-y-2.5 pt-4 border-t t-rule text-[13px] t-ink">
                      <li className="flex items-center gap-2.5"><Check className="w-4 h-4 t-ink-muted shrink-0" /> 7 days of full access</li>
                      <li className="flex items-center gap-2.5"><Check className="w-4 h-4 t-ink-muted shrink-0" /> Unlimited messages</li>
                      <li className="flex items-center gap-2.5"><Check className="w-4 h-4 t-ink-muted shrink-0" /> All models &amp; themes</li>
                      <li className="flex items-center gap-2.5"><Check className="w-4 h-4 t-ink-muted shrink-0" /> Priority routing</li>
                      <li className="flex items-center gap-2.5"><Check className="w-4 h-4 t-ink-muted shrink-0" /> Auto-blur privacy</li>
                    </ul>
                  </div>

                  {/* Contact Buttons */}
                  <div className="space-y-2">
                    {CONTACT_LINKS.map((contact) => (
                      <a
                        key={contact.label}
                        href={contact.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full py-2.5 rounded-xl border t-rule t-panel hover:bg-[var(--theme-ink-ghost)] t-ink hover:text-[var(--theme-ink-strong)] text-xs font-semibold flex items-center justify-center gap-2 transition-all"
                      >
                        <contact.icon className="w-3.5 h-3.5" />
                        <span>{contact.label}</span>
                        <span className="t-ink-faint font-normal">{contact.handle}</span>
                      </a>
                    ))}
                  </div>
                </div>

                {/* 30-Day */}
                <div className="group relative rounded-3xl border t-rule-strong t-panel-4 p-7 sm:p-8 flex flex-col justify-between space-y-6 transition-all hover:shadow-xl hover:shadow-[color:var(--theme-shadow)]">
                  {/* Badge */}
                  <div className="absolute -top-3 left-6">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full t-ink-strong-fill t-ink-inverse text-[10px] font-bold uppercase tracking-wider shadow-lg">
                      <Sparkles className="w-3 h-3" />
                      Best Value
                    </span>
                  </div>

                  <div className="space-y-5 pt-2">
                    <div>
                      <h3 className="text-lg font-bold t-ink-strong">30-Day Pro</h3>
                      <p className="text-xs t-ink-muted mt-1">For everyday coding &amp; research</p>
                    </div>
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-4xl font-extrabold t-ink-strong tracking-tight">{formatPaidTierPrice(passPrices.thirtyDay)}</span>
                      <span className="text-xs t-ink-faint font-medium">one-time</span>
                    </div>

                    <ul className="space-y-2.5 pt-4 border-t t-rule text-[13px] t-ink">
                      <li className="flex items-center gap-2.5"><Check className="w-4 h-4 t-ink-strong shrink-0" strokeWidth={2.5} /> 30 days of full access</li>
                      <li className="flex items-center gap-2.5"><Check className="w-4 h-4 t-ink-strong shrink-0" strokeWidth={2.5} /> Unlimited messages</li>
                      <li className="flex items-center gap-2.5"><Check className="w-4 h-4 t-ink-strong shrink-0" strokeWidth={2.5} /> All models &amp; themes</li>
                      <li className="flex items-center gap-2.5"><Check className="w-4 h-4 t-ink-strong shrink-0" strokeWidth={2.5} /> Priority routing</li>
                      <li className="flex items-center gap-2.5"><Check className="w-4 h-4 t-ink-strong shrink-0" strokeWidth={2.5} /> Auto-blur privacy</li>
                    </ul>
                  </div>

                  {/* Contact Buttons */}
                  <div className="space-y-2">
                    {CONTACT_LINKS.map((contact) => (
                      <a
                        key={contact.label}
                        href={contact.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full py-2.5 rounded-xl t-ink-strong-fill hover:bg-[var(--theme-ink)] t-ink-inverse text-xs font-semibold flex items-center justify-center gap-2 transition-all"
                      >
                        <contact.icon className="w-3.5 h-3.5" />
                        <span>{contact.label}</span>
                        <span className="opacity-70 font-normal">{contact.handle}</span>
                      </a>
                    ))}
                  </div>
                </div>
              </div>
            </section>

            {/* Comparison Table */}
            <section className="space-y-5">
              <h2 className="text-lg font-bold t-ink-strong tracking-tight">Free vs Paid</h2>

              <div className="overflow-x-auto rounded-2xl border t-rule t-panel-4-glass-30">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b t-rule t-panel-4-glass-60">
                      <th className="py-3.5 px-5 text-[11px] font-semibold uppercase tracking-wider t-ink-muted">Feature</th>
                      <th className="py-3.5 px-5 text-[11px] font-semibold uppercase tracking-wider t-ink-faint">Free</th>
                      <th className="py-3.5 px-5 text-[11px] font-semibold uppercase tracking-wider t-ink-strong">Paid</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--theme-rule)]">
                    {COMPARISON_ROWS.map((row, idx) => (
                      <tr key={idx} className="hover:bg-[var(--theme-panel-4)]/40 transition-colors">
                        <td className="py-3 px-5 font-medium text-[13px] t-ink">{row.feature}</td>
                        <td className="py-3 px-5 text-[13px] t-ink-faint">{row.free}</td>
                        <td className="py-3 px-5 text-[13px] font-medium t-ink-strong">{row.paid}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* What's Included */}
            <section className="space-y-5">
              <div>
                <h2 className="text-lg font-bold t-ink-strong tracking-tight">What&apos;s included</h2>
                <p className="text-xs t-ink-muted mt-1">Every pass — 7-day or 30-day — gets everything below.</p>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {FEATURE_LIST.map((feat) => (
                  <article
                    key={feat.title}
                    className="rounded-2xl border t-rule t-panel-4-glass-60 p-5 transition-all hover:border-[var(--theme-rule-strong)] hover:bg-[var(--theme-panel-4)]/70"
                  >
                    <h3 className="text-sm font-semibold leading-snug t-ink-strong">{feat.title}</h3>
                    <p className="mt-1.5 text-xs leading-relaxed t-ink-muted">{feat.description}</p>
                  </article>
                ))}
              </div>
            </section>

            {/* Contact Footer */}
            <footer className="pt-8 border-t t-rule space-y-4 sm:space-y-0 sm:flex sm:items-center sm:justify-between">
              <div className="flex items-center gap-2 text-xs t-ink-faint">
                <Shield className="w-4 h-4 shrink-0" />
                <span>No recurring charges. Codes activate on redemption.</span>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {CONTACT_LINKS.map((contact) => (
                  <a
                    key={contact.label}
                    href={contact.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs t-ink-muted hover:text-[var(--theme-ink-strong)] transition-colors"
                  >
                    <contact.icon className="w-3.5 h-3.5" />
                    <span>{contact.handle}</span>
                    <ExternalLink className="w-2.5 h-2.5 t-ink-faint" />
                  </a>
                ))}
              </div>
            </footer>
          </div>
        )}
      </main>
    </div>
  );
}

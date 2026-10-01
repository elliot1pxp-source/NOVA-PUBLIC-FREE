"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Shield, AlertTriangle } from "lucide-react";

/**
 * Admin login. On success /api/admin/validate sets a signed HttpOnly session
 * cookie, so the raw ADMIN_KEY is never persisted in the browser.
 */
export default function AdminLoginPage() {
  const router = useRouter();
  const [key, setKey] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const handleLogin = async () => {
    if (!key.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ key }),
      });

      if (response.ok) {
        router.replace("/gihreheiedjvdkvhdkjpp1");
        router.refresh();
        return;
      }

      setError(
        response.status === 429
          ? "Too many attempts. Try again later."
          : "Invalid key",
      );
    } catch {
      setError("Failed to verify key. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="admin-control-room min-h-screen text-[var(--admin-ink)] flex items-center justify-center p-4 selection:bg-[var(--admin-panel-raised)]">
      <div className="w-full max-w-sm rounded-2xl bg-[color-mix(in_srgb,var(--admin-panel)_90%,transparent)] border-[var(--admin-rule)] p-8 shadow-2xl backdrop-blur-xl">
        <div className="flex justify-center mb-6">
          <div className="p-3 rounded-xl bg-[var(--admin-panel-raised)] border-[var(--admin-rule)] text-[var(--admin-ink)]">
            <Shield className="w-7 h-7" />
          </div>
        </div>

        <div className="text-center space-y-1 mb-6">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[var(--admin-panel-raised)] border-[var(--admin-rule)] text-[var(--admin-muted)] text-[10px] font-mono uppercase tracking-wider mb-1">
            Admin Gateway
          </div>
          <h1 className="text-xl font-bold text-[var(--admin-ink)] tracking-tight">NOVA Control Room</h1>
          <p className="text-xs text-[var(--admin-muted)]">
            Enter your administrative credentials to continue
          </p>
        </div>

        <label htmlFor="admin-key" className="sr-only">
          Admin key
        </label>
        <input
          id="admin-key"
          type="password"
          value={key}
          autoComplete="current-password"
          onChange={(e) => {
            setKey(e.target.value);
            setError("");
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") handleLogin();
          }}
          placeholder="Enter admin key..."
          className="w-full bg-[var(--admin-input-bg)] border-[var(--admin-rule)] rounded-xl px-4 py-3 text-sm text-[var(--admin-ink)] placeholder-[var(--admin-faint)] focus:outline-none focus:border-[var(--admin-ink)] transition-all mb-3 font-mono"
        />

        {error && (
          <div
            role="alert"
            className="p-2.5 rounded-lg bg-[var(--admin-danger-bg)] border-[var(--admin-danger-rule)] text-xs text-[var(--admin-red)] mb-3 flex items-center gap-2"
          >
            <AlertTriangle aria-hidden className="w-3.5 h-3.5 shrink-0 text-[var(--admin-red)]" />
            <span>{error}</span>
          </div>
        )}

        <button
          type="button"
          onClick={handleLogin}
          disabled={busy || !key.trim()}
          className="w-full px-4 py-3 rounded-xl bg-[var(--admin-ink)] hover:bg-[var(--admin-primary-hover)] disabled:opacity-50 disabled:hover:bg-[var(--admin-ink)] text-[var(--admin-ink-inverse)] text-xs font-semibold tracking-wide transition-all active:scale-95 shadow-sm"
        >
          {busy ? "Authenticating…" : "Authenticate"}
        </button>
      </div>
    </div>
  );
}

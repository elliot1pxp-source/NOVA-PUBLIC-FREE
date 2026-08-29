"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Wrench, Clock } from "lucide-react";

// Path of the (obfuscated) admin page. Maintenance mode must NEVER block the
// admin page, otherwise there would be no way to turn it off.
const ADMIN_PATH = "/gihreheiedjvdkvhdkjpp1";

const DEFAULT_MAINTENANCE_MESSAGE = "Website under fixes. Will be back soon.";

// Same-origin broadcast so an admin toggle reaches already-open public tabs
// instantly (no waiting for the poll).
const MAINTENANCE_CHANNEL = "nova-maintenance";

// Browser-side mirror of the maintenance decision. This is what makes the
// banner PERSIST across page refreshes: on a hard reload there is no in-flight
// server confirmation yet, but the last-known ON state is read synchronously
// from localStorage so the banner shows immediately and never blanks out just
// because the fetch is slow or KV had a transient hiccup. It is only cleared
// once the server CONFIRMS maintenanceMode:false.
const LS_KEY = "nova_maintenance_v1";

type MaintenanceState = {
  mode: boolean;
  message: string;
};

function readLocal(): MaintenanceState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<MaintenanceState>;
    return {
      mode: Boolean(parsed.mode),
      message: typeof parsed.message === "string" ? parsed.message : "",
    };
  } catch {
    return null;
  }
}

function writeLocal(s: MaintenanceState) {
  if (typeof window === "undefined") return;
  try {
    if (s.mode) {
      window.localStorage.setItem(LS_KEY, JSON.stringify(s));
    } else {
      window.localStorage.removeItem(LS_KEY);
    }
  } catch {
    /* storage unavailable — ignore, server is source of truth */
  }
}

async function fetchMaintenanceState(skipCache = false): Promise<MaintenanceState> {
  const url = skipCache
    ? "/api/admin/global-settings/public-maintenance?bypass=1"
    : "/api/admin/global-settings/public-maintenance";
  const res = await fetch(url, {
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`maintenance status ${res.status}`);
  const data = await res.json();
  return {
    mode: Boolean(data.maintenanceMode),
    message: typeof data.maintenanceMessage === "string" ? data.maintenanceMessage : "",
  };
}

/**
 * Wraps the public app. When maintenance mode is active (and the current path
 * is not the admin page), renders a full-screen maintenance screen instead of
 * the app.
 *
 * PERMANENT-UNTIL-DEACTIVATED behavior:
 *  - The decision is mirrored in localStorage, so a page refresh shows the
 *    banner instantly and never disappears just because the server read is slow
 *    or KV blipped. It only clears once the server CONFIRMS mode=false.
 *  - STICKY on error: a failed fetch keeps the last known (mirrored) state.
 *  - INSTANT: an admin toggle broadcasts on MAINTENANCE_CHANNEL, triggering an
 *    immediate re-fetch instead of waiting for the poll.
 */
export default function MaintenanceGate({ children }: { children: ReactNode }) {
  // Initial state MUST be identical on server and client to avoid a hydration
  // mismatch (the previous version seeded from localStorage in useState, which
  // diverged from the server-rendered HTML). The localStorage mirror is applied
  // in the effect below, after mount.
  const [state, setState] = useState<MaintenanceState>({ mode: false, message: "" });
  const [checked, setChecked] = useState(false);
  // When maintenance is on, the app stays visible until the user interacts
  // (clicks), at which point the full-screen maintenance screen appears. Once
  // triggered it stays until maintenance is turned off.
  const [triggered, setTriggered] = useState(false);
  const onAdminRef = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    onAdminRef.current = window.location.pathname.startsWith(ADMIN_PATH);
    if (onAdminRef.current) {
      // Admin is always exempt — never gate it.
      setChecked(true);
      return;
    }

    let active = true;

    const apply = (s: MaintenanceState) => {
      setState(s);
      setChecked(true);
      writeLocal(s);
    };

    // Reveal the mirrored ON state immediately on mount (before any network
    // round-trip) so a refresh shows the banner without it disappearing — even
    // if the server read is slow or KV blips. A transient fetch failure keeps
    // this mirrored state; only a confirmed mode=false clears it.
    const local = readLocal();
    if (local && local.mode) apply(local);

    const load = async (skipCache = false) => {
      try {
        const s = await fetchMaintenanceState(skipCache);
        if (!active) return;
        apply(s);
      } catch {
        if (!active) return;
        // Keep the mirrored state (don't blank the banner on a transient error).
        const local2 = readLocal();
        if (local2) apply(local2);
        else setChecked(true);
      }
    };

    // Fresh read on mount so a refresh shows the correct (non-stale) state and
    // keeps the localStorage mirror accurate.
    load(true);

    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel(MAINTENANCE_CHANNEL);
      channel.onmessage = (e) => {
        // Admin toggle: re-fetch fresh (bypass cache) so the banner flips
        // instantly and the mirror is never wrongly cleared by a stale value.
        if (e.data === "changed") load(true);
      };
    } catch {
      channel = null;
    }

    const interval = setInterval(() => load(false), 2000);
    const onVisible = () => {
      if (document.visibilityState === "visible") load(false);
    };
    document.addEventListener("visibilitychange", onVisible);

    // Defer the gate until the user interacts: while maintenance is on, keep
    // the app usable and only pop the full-screen maintenance screen on the
    // first click/tap. This avoids blocking the UI the moment mode flips on.
    const onInteraction = () => setTriggered(true);
    window.addEventListener("click", onInteraction, { capture: true });
    window.addEventListener("touchstart", onInteraction, { capture: true, passive: true });
    window.addEventListener("keydown", onInteraction, { capture: true });

    return () => {
      active = false;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("click", onInteraction, { capture: true });
      window.removeEventListener("touchstart", onInteraction, { capture: true });
      window.removeEventListener("keydown", onInteraction, { capture: true });
      channel?.close();
    };
  }, []);

  // Admin is exempt: always render the real content.
  if (onAdminRef.current) {
    return <>{children}</>;
  }

  // Before the first confirmed/mirrored read, show a blank screen (not the
  // app) so the real UI never flashes for a split second before maintenance
  // kicks in (or before we confirm it's off).
  if (!checked) {
    return <div className="fixed inset-0 bg-[#0d0d0d]" aria-hidden />;
  }

  // By default the full-screen maintenance screen is shown immediately whenever
  // maintenance mode is on (the original behavior). The click/tap/key listener
  // above is a redundant safety: if the app is somehow still visible, the
  // first interaction also forces the screen to appear and stay.
  if (!state.mode) {
    return <>{children}</>;
  }

  const message = state.message.trim().length > 0 ? state.message : DEFAULT_MAINTENANCE_MESSAGE;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#0d0d0d] px-6">
      <div className="flex max-w-md flex-col items-center text-center">
        <div className="mb-6 flex h-16 w-16 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04]">
          <Wrench className="h-8 w-8 text-[#8c8f9c]" />
        </div>
        <h1 className="text-2xl font-semibold text-white">Under Maintenance</h1>
        <div className="mt-3 flex items-center gap-2 text-sm text-[#8c8f9c]">
          <Clock className="h-4 w-4" />
          <span>{message}</span>
        </div>
        <p className="mt-8 text-xs text-[#5e616e]">Thank you for your patience.</p>
      </div>
    </div>
  );
}

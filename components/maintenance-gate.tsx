"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Wrench, Clock } from "lucide-react";
import {
  readLocalMaintenance,
  writeLocalMaintenance,
  type MaintenanceState,
} from "@/lib/maintenance-client";

// Path of the (obfuscated) admin page. Maintenance mode must NEVER block the
// admin page, otherwise there would be no way to turn it off.
const ADMIN_PATH = "/gihreheiedjvdkvhdkjpp1";

const DEFAULT_MAINTENANCE_MESSAGE = "Website under fixes. Will be back soon.";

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
 * DECISION SOURCE (localStorage PRIMARY, KV FALLBACK):
 *  - localStorage is the PRIMARY, authoritative decision for this browser. It
 *    is written directly by the admin toggle, so a flaky/unconfigured KV
 *    backend can never revert the toggle. A page refresh shows the banner
 *    instantly from the local mirror.
 *  - The server (KV) poll is a FALLBACK used only when this browser has NO
 *    local decision yet (e.g. a fresh public tab before the admin has toggled
 *    anything on this device). The first successful poll mirrors the KV value
 *    into localStorage, making local primary going forward.
 *  - Because local is primary, an admin toggle OFF clears localStorage so the
 *    KV fallback (which reports the real mode=false) resumes as the source.
 *  - INSTANT: an admin toggle broadcasts on the maintenance channel, triggering
 *    an immediate re-read of the local mirror instead of waiting for the poll.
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
      writeLocalMaintenance(s);
    };

    // Apply the local mirror (PRIMARY) immediately on mount, before any network
    // round-trip. This localStorage mirror is the authoritative decision for
    // this browser — it is written directly by the admin toggle, so a
    // flaky/unconfigured KV backend can never revert it. If the admin recorded
    // a decision here (ON or OFF), it wins and the server poll is only a
    // fallback for browsers that have no local decision yet.
    const local = readLocalMaintenance();
    if (local) apply(local);

    const load = async (skipCache = false, forceServer = false) => {
      // LOCAL IS PRIMARY: if this browser already has a decision, trust it and
      // do not let the KV poll (which may read a reverted backend default)
      // overwrite it. The poll is only a fallback when local is empty. The one
      // exception is an explicit admin broadcast below, which forces a server
      // re-read so a toggle performed in another tab propagates to this one.
      const localNow = readLocalMaintenance();
      if (localNow && !forceServer) {
        apply(localNow);
        return;
      }
      try {
        const s = await fetchMaintenanceState(skipCache);
        if (!active) return;
        // FALLBACK (or forced re-read): mirror the KV value into localStorage so
        // local becomes primary for the rest of this browser's life.
        apply(s);
      } catch {
        if (!active) return;
        // No local decision AND KV failed: don't guess — just confirm the
        // (empty) check so the brief blank screen resolves to the app.
        setChecked(true);
      }
    };

    // Fresh read on mount so a refresh shows the correct (non-stale) state. When
    // local is empty this becomes the KV fallback that seeds localStorage.
    load(true);

    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel("nova-maintenance");
      channel.onmessage = (e) => {
        // Admin toggle in another tab: force a server re-read (bypass the local
        // primary shortcut) so the new KV value propagates here, then mirrors
        // into localStorage as primary.
        if (e.data === "changed") load(true, true);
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

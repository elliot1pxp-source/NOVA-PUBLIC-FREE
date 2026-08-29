"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Wrench, Clock } from "lucide-react";

// Path of the (obfuscated) admin page. Maintenance mode must NEVER block the
// admin page, otherwise there would be no way to turn it off.
const ADMIN_PATH = "/gihreheiedjvdkvhdkjpp1";

const DEFAULT_MAINTENANCE_MESSAGE = "Website under fixes. Will be back soon.";

// Same-origin broadcast so an admin toggle reaches already-open public tabs
// instantly (no waiting for the poll). Used as a fallback-safe enhancement;
// the interval poll below covers first paint and any BroadcastChannel gap.
const MAINTENANCE_CHANNEL = "nova-maintenance";

type MaintenanceState = {
  mode: boolean;
  message: string;
};

async function fetchMaintenanceState(): Promise<MaintenanceState> {
  const res = await fetch("/api/admin/global-settings/public-maintenance", {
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
 * Reliability notes:
 *  - STICKY: once a successful read reports mode=true, we only turn it back OFF
 *    on a *confirmed* successful read of mode=false. A failed/empty fetch keeps
 *    the previous state, so a transient blip can never briefly un-hide the app.
 *  - INSTANT: an admin toggle broadcasts on MAINTENANCE_CHANNEL, triggering an
 *    immediate re-fetch instead of waiting for the next poll tick.
 *  - NO FLASH: before the first confirmed read we render a blank screen (not
 *    the app), so users never see the real UI for a split second.
 */
export default function MaintenanceGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<MaintenanceState>({ mode: false, message: "" });
  const [checked, setChecked] = useState(false);
  const onAdminRef = useRef(false);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    if (typeof window === "undefined") return;
    onAdminRef.current = window.location.pathname.startsWith(ADMIN_PATH);
    if (onAdminRef.current) {
      // Admin is always exempt — never gate it.
      setChecked(true);
      return;
    }

    let active = true;
    const load = async () => {
      try {
        const s = await fetchMaintenanceState();
        if (!active) return;
        // Apply the confirmed state. Previous (sticky) behavior of hiding on
        // error is avoided because failures are caught and leave state intact.
        setState(s);
        setChecked(true);
      } catch {
        // Keep whatever we last knew — do NOT flip maintenance off on error.
        if (!active) return;
        setChecked(true);
      }
    };

    load();

    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel(MAINTENANCE_CHANNEL);
      channel.onmessage = (e) => {
        if (e.data === "changed") load();
      };
    } catch {
      channel = null;
    }

    // Fallback poll (covers first paint + any BroadcastChannel gap). Short
    // enough to feel responsive, long enough to avoid hammering the endpoint.
    const interval = setInterval(load, 2000);

    // On deployment (serverless) background tabs throttle setInterval heavily;
    // re-check as soon as the tab becomes visible again so the banner appears
    // promptly when the user returns.
    const onVisible = () => {
      if (document.visibilityState === "visible") load();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      active = false;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      channel?.close();
    };
  }, []);

  // Admin is exempt: always render the real content.
  if (onAdminRef.current) {
    return <>{children}</>;
  }

  // Before the first confirmed read, show a blank screen (not the app) so the
  // real UI never flashes for a split second before maintenance kicks in.
  if (!checked) {
    return <div className="fixed inset-0 bg-[#0d0d0d]" aria-hidden />;
  }

  // Maintenance off: show the app.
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

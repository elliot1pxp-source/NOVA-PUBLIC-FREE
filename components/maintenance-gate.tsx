"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Wrench, Clock } from "lucide-react";

// Path of the (obfuscated) admin page. Maintenance mode must NEVER block the
// admin page, otherwise there would be no way to turn it off.
const ADMIN_PATH = "/gihreheiedjvdkvhdkjpp1";

const DEFAULT_MAINTENANCE_MESSAGE =
  "Website under fixes. Will be back soon.";

type MaintenanceState = {
  mode: boolean;
  message: string;
};

async function fetchMaintenanceState(): Promise<MaintenanceState> {
  try {
    const res = await fetch("/api/admin/global-settings/public-maintenance", {
      cache: "no-store",
    });
    if (!res.ok) return { mode: false, message: "" };
    const data = await res.json();
    return {
      mode: Boolean(data.maintenanceMode),
      message: typeof data.maintenanceMessage === "string" ? data.maintenanceMessage : "",
    };
  } catch {
    return { mode: false, message: "" };
  }
}

/**
 * Wraps the public app. When maintenance mode is active (and the current path
 * is not the admin page), renders a full-screen maintenance screen instead of
 * the app. Polls periodically so toggling it in admin takes effect within a
 * few seconds without a manual refresh.
 */
export default function MaintenanceGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<MaintenanceState>({ mode: false, message: "" });
  const [checked, setChecked] = useState(false);
  const [onAdmin, setOnAdmin] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const isAdmin = window.location.pathname.startsWith(ADMIN_PATH);
    setOnAdmin(isAdmin);

    let active = true;
    const load = async () => {
      const s = await fetchMaintenanceState();
      if (active) {
        setState(s);
        setChecked(true);
      }
    };
    load();
    // Re-poll so the banner appears/disappears shortly after an admin toggle.
    const interval = setInterval(load, 5000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, []);

  // While loading or on the admin route, always render the real content.
  if (!checked || onAdmin || !state.mode) {
    return <>{children}</>;
  }

  const message = state.message.trim().length > 0 ? state.message : DEFAULT_MAINTENANCE_MESSAGE;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#0d0d0d] px-6">
      <div className="flex max-w-md flex-col items-center text-center">
        <div className="mb-6 flex h-16 w-16 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04]">
          <Wrench className="h-8 w-8 text-[#8c8f9c]" />
        </div>
        <h1 className="text-2xl font-semibold text-white">
          Under Maintenance
        </h1>
        <div className="mt-3 flex items-center gap-2 text-sm text-[#8c8f9c]">
          <Clock className="h-4 w-4" />
          <span>{message}</span>
        </div>
        <p className="mt-8 text-xs text-[#5e616e]">
          Thank you for your patience.
        </p>
      </div>
    </div>
  );
}

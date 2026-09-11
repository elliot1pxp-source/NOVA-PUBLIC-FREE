"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Wrench, Clock } from "lucide-react";
import {
  readLocalMaintenance,
  writeLocalMaintenance,
  type MaintenanceState,
} from "@/lib/maintenance-client";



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


export default function MaintenanceGate({ children }: { children: ReactNode }) {
  
  
  
  
  const [state, setState] = useState<MaintenanceState>({ mode: false, message: "" });
  const [checked, setChecked] = useState(false);
  
  
  
  const [triggered, setTriggered] = useState(false);
  const onAdminRef = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    onAdminRef.current = window.location.pathname.startsWith(ADMIN_PATH);
    if (onAdminRef.current) {
      
      setChecked(true);
      return;
    }

    let active = true;

    const apply = (s: MaintenanceState) => {
      setState(s);
      setChecked(true);
      writeLocalMaintenance(s);
    };

    
    
    
    
    
    
    const local = readLocalMaintenance();
    if (local) apply(local);

    const load = async (skipCache = false, forceServer = false) => {
      
      
      
      
      
      const localNow = readLocalMaintenance();
      if (localNow && !forceServer) {
        apply(localNow);
        return;
      }
      try {
        const s = await fetchMaintenanceState(skipCache);
        if (!active) return;
        
        
        apply(s);
      } catch {
        if (!active) return;
        
        
        setChecked(true);
      }
    };

    
    
    load(true);

    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel("nova-maintenance");
      channel.onmessage = (e) => {
        
        
        
        if (e.data === "changed") load(true, true);
      };
    } catch {
      channel = null;
    }

    
    
    
    const onInteraction = () => setTriggered(true);
    window.addEventListener("click", onInteraction, { capture: true });
    window.addEventListener("touchstart", onInteraction, { capture: true, passive: true });
    window.addEventListener("keydown", onInteraction, { capture: true });

    return () => {
      active = false;
      window.removeEventListener("click", onInteraction, { capture: true });
      window.removeEventListener("touchstart", onInteraction, { capture: true });
      window.removeEventListener("keydown", onInteraction, { capture: true });
      channel?.close();
    };
  }, []);

  
  if (onAdminRef.current) {
    return <>{children}</>;
  }

  
  
  
  if (!checked) {
    return <div className="fixed inset-0 bg-[#0d0d0d]" aria-hidden />;
  }

  
  
  
  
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

"use client";
import { getClientId } from "@/lib/storage";


const PAID_TIER_KEY = "nova_paid_tier_v1";
const SERVER_MODE_KEY = "nova_server_mode_v1";

export type ServerMode = "global" | "paid";


export type PaidTierData = {
  code: string;
  expiresAt: string;
  verified: boolean;
};


export function getPaidTierData(): PaidTierData | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PAID_TIER_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as PaidTierData;
    
    if (new Date(data.expiresAt) <= new Date()) {
      clearPaidTierData(false);
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

export function setPaidTierData(data: PaidTierData) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PAID_TIER_KEY, JSON.stringify(data));
  } catch {
    
  }
  notifyPaidTierChange();
}

export function clearPaidTierData(notify = true) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(PAID_TIER_KEY);
  } catch {
    
  }
  if (notify) notifyPaidTierChange();
}

export function getPaidTierClientId(): string {
  
  
  
  return getClientId();
}

export function getPaidTierExpiryDate(): Date | null {
  const data = getPaidTierData();
  if (!data) return null;
  return new Date(data.expiresAt);
}

export function isPaidUser(): boolean {
  return getPaidTierData() !== null;
}



export const PAID_TIER_DIALOG_EVENT = "nova:open-paid-tier-dialog";
export const PAID_TIER_CHANGE_EVENT = "nova:paid-tier-change";

function notifyPaidTierChange() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(PAID_TIER_CHANGE_EVENT));
}

export function openPaidTierDialog() {
  if (typeof window === "undefined") return;
  if (window.location.pathname !== "/paid-tier") {
    window.history.pushState({ ...window.history.state, novaOverlay: true }, "", "/paid-tier");
  }
  window.dispatchEvent(new CustomEvent(PAID_TIER_DIALOG_EVENT));
}

export async function refreshPaidTierStatus(): Promise<boolean> {
  if (typeof window === "undefined") return false;

  const paidData = getPaidTierData();
  if (!paidData) {
    setServerMode("global");
    return false;
  }

  try {
    const response = await fetch("/api/paid-tier/status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: paidData.code, clientId: getPaidTierClientId() }),
    });

    const data = await response.json();

    if (data.valid && data.data) {
      const expiry = new Date(data.data.expiresAt);
      if (expiry > new Date()) {
        setPaidTierData({
          code: data.data.code,
          expiresAt: data.data.expiresAt,
          verified: true,
        });
        setServerMode("paid");
        return true;
      }
    }

    clearPaidTierData();
    setServerMode("global");
    return false;
  } catch {
    const expiry = new Date(paidData.expiresAt);
    if (expiry > new Date()) {
      setServerMode("paid");
      return true;
    }

    clearPaidTierData();
    setServerMode("global");
    return false;
  }
}


export function getServerMode(): ServerMode {
  if (typeof window === "undefined") return "global";
  try {
    const mode = window.localStorage.getItem(SERVER_MODE_KEY);
    if (mode === "paid" || mode === "global") return mode;
    return "global";
  } catch {
    return "global";
  }
}

export function setServerMode(mode: ServerMode) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SERVER_MODE_KEY, mode);
  } catch {
    
  }
}

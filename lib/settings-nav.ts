"use client";

/*
 * Overlay navigation without a route change.
 *
 * Settings and Paid Tier are full-screen overlays that live on top of the main
 * chat shell. They have real URLs (`/settings`, `/paid-tier`) but the main page
 * must stay mounted so chat state is never reloaded. We therefore update the URL
 * with `history.pushState` (the same pattern the app already uses for chat URLs)
 * and let the shell open/close the overlay from the URL.
 */

export const OPEN_SETTINGS_EVENT = "nova:open-settings-dialog";

function isOverlayPath(pathname: string): boolean {
  return pathname === "/settings" || pathname === "/paid-tier";
}

export function openSettingsDialog() {
  if (typeof window === "undefined") return;
  if (window.location.pathname !== "/settings") {
    window.history.pushState({ ...window.history.state, novaOverlay: true }, "", "/settings");
  }
  window.dispatchEvent(new Event(OPEN_SETTINGS_EVENT));
}

/*
 * Close the current overlay. If this tab opened the overlay (pushState), step
 * back to the previous URL so the browser Back button and the in-app Back stay
 * in sync; otherwise replace with the chat root.
 */
export function closeOverlay(returnPath = "/") {
  if (typeof window === "undefined") return;
  if (window.history.state && (window.history.state as { novaOverlay?: boolean }).novaOverlay) {
    window.history.back();
    return;
  }
  if (isOverlayPath(window.location.pathname)) {
    window.history.pushState({}, "", returnPath);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }
}
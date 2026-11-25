"use client";

import { useEffect, useLayoutEffect } from "react";
import { closeThemeChannel, getThemeBacklightEnabled, useTheme } from "@/lib/theme";
import { DEFAULT_APP_CONTENT_WIDTH, loadAppContentWidth, loadAppFontChoice, loadAppUiScale, loadHighContrast, loadReduceMotion } from "@/lib/storage";
import { applyAppContentWidth, applyAppFontChoice } from "@/lib/appearance";

/**
 * Zero-output mount point for the theme store.
 *
 * Two jobs, both of which have to happen on every route (`/`, `/chat/[id]` and
 * the admin console share one root layout):
 *
 * 1. `useTheme()` adopts the stored theme in a layout effect. That also
 *    re-applies `data-theme` on <html>, which React's dev Strict Mode remount
 *    strips back to the attributes it manages from JSX. Without this the theme
 *    silently reverts in `next dev` only. Documented under "Re-applying
 *    attributes in development" in
 *    node_modules/next/dist/docs/01-app/02-guides/preventing-flash-before-hydration.md
 *
 * 2. `data-theme-motion` turns on the cross-fade. It is deliberately not
 *    set by the pre-paint script: if it were, the switch from the default
 *    palette to the stored one would animate on every page load instead of
 *    landing before the first paint.
 */
export function ThemeBoot() {
  useTheme();

  useLayoutEffect(() => {
    document.documentElement.style.setProperty("--app-ui-scale", String(loadAppUiScale()));
    applyAppFontChoice(loadAppFontChoice());
    applyAppContentWidth(loadAppContentWidth() || DEFAULT_APP_CONTENT_WIDTH);
    document.documentElement.setAttribute(
      "data-theme-backlight",
      getThemeBacklightEnabled() ? "on" : "off"
    );
    if (loadReduceMotion()) {
      document.documentElement.setAttribute("data-reduce-motion", "true");
    }
    if (loadHighContrast()) {
      document.documentElement.setAttribute("data-high-contrast", "true");
    }
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    if (!root.hasAttribute("data-theme-motion")) {
      root.setAttribute("data-theme-motion", "");
    }
    return () => {
      closeThemeChannel();
    };
  }, []);

  return null;
}

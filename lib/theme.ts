"use client";

import { useCallback, useLayoutEffect, useSyncExternalStore } from "react";

/**
 * Theme registry and store.
 *
 * ── How to add a new theme ────────────────────────────────────────────────────
 * ONE edit: append an entry to `THEMES` below. Nothing else has to change.
 *
 * The switcher renders whatever the registry contains, so a new entry gets a
 * row and a live preview swatch immediately. `applyTheme()` then writes that
 * entry's `tokens` onto <html> as inline custom properties, so the palette
 * applies with no stylesheet rule of its own. There is deliberately no
 * `[data-theme="…"]` block to add to app/globals.css — that file only holds
 * the shared token vocabulary (`@property` registrations and the `.t-*`
 * utilities that consume them), never per-theme data.
 *
 * ── `tokens` vs `swatch` ──────────────────────────────────────────────────────
 * `tokens` is the live palette: the real `--theme-*` values written to the DOM.
 * Omit any token and it simply keeps whatever the previous theme left behind, so
 * a theme only needs to declare what it actually wants to change.
 *
 * `swatch` is a nine-colour mirror used to paint the preview tile for a theme
 * that is not currently applied. It must match the corresponding `tokens`
 * entries or the preview lies about the theme. Because the preview only ever
 * receives these values as inline styles on a throwaway element, it can never
 * disagree with what `applyTheme()` actually writes.
 */
export type ThemeScheme = "dark" | "light";

export type ThemeSwatch = {
  /** Page canvas. */
  canvas: string;
  /** Sidebar drawer / composer surface. */
  surface: string;
  /** Dialog + popover surface. */
  panel: string;
  /** Message bubble fill. */
  bubble: string;
  /** Code block fill. */
  code: string;
  /** Primary body ink. */
  ink: string;
  /** Secondary ink. */
  muted: string;
  /** Interactive accent. */
  accent: string;
  /** Hairline border. */
  rule: string;
};

/**
 * Partial `--theme-*` map. Keys may be written with or without the
 * `--theme-` prefix, so both of these are valid and equivalent:
 *
 *   tokens: { "--theme-canvas": "#101010", accent: "#ffc799" }
 */
export type ThemeTokens = Record<string, string>;

export type ThemeDefinition<T extends string = string> = {
  id: T;
  label: string;
  scheme: ThemeScheme;
  swatch: ThemeSwatch;
  tokens: ThemeTokens;
};

export const THEMES = [
  {
    id: "dark",
    label: "Dark",
    scheme: "dark",
    swatch: {
      canvas: "#0d0d0d",
      surface: "#0a0a0c",
      panel: "#1e1e22",
      bubble: "#1e1e1e",
      code: "#111115",
      ink: "#f4f4f5",
      muted: "#8c8f9c",
      accent: "#4a6cf7",
      rule: "#2a2a2a",
    },
    tokens: {
      "--theme-accent": "#4a6cf7",
      "--theme-bubble-user": "#1e1e1e",
      "--theme-canvas": "#0d0d0d",
      "--theme-canvas-deep": "#0d0d0d",
      "--theme-code": "#111115",
      "--theme-ink": "#f4f4f5",
      "--theme-ink-muted": "#8c8f9c",
      "--theme-panel": "#1e1e22",
      "--theme-rule": "#2a2a2a",
      "--theme-surface": "#0a0a0c",
    },
  },
  {
    id: "light",
    label: "Light",
    scheme: "light",
    swatch: {
      canvas: "#f6f7f9",
      surface: "#ffffff",
      panel: "#ffffff",
      bubble: "#f4f5f8",
      code: "#f4f5f8",
      ink: "#1c1d21",
      muted: "#5d6270",
      accent: "#3a56d0",
      rule: "#e0e3e9",
    },
    tokens: {
      "--theme-accent": "#3a56d0",
      "--theme-accent-hover": "#2f4bc4",
      "--theme-accent-ink": "#3552c8",
      "--theme-accent-soft": "rgb(59 91 219 / 0.12)",
      "--theme-amber": "#985206",
      "--theme-amber-hover": "#824904",
      "--theme-amber-soft": "rgb(163 91 6 / 0.12)",
      "--theme-badge-fill": "rgb(226 232 240 / 0.90)",
      "--theme-badge-ink": "#334155",
      "--theme-badge-rule": "rgb(71 85 105 / 0.80)",
      "--theme-bubble-ai": "#f4f5f8",
      "--theme-bubble-ink": "#1b1c20",
      "--theme-bubble-rule": "#dde1e8",
      "--theme-bubble-user": "#f4f5f8",
      "--theme-canvas": "#f6f7f9",
      "--theme-canvas-alt": "#eceef2",
      "--theme-canvas-deep": "#ffffff",
      "--theme-canvas-far": "#e5e8ee",
      "--theme-code": "#f4f5f8",
      "--theme-code-chip": "#e6e9ef",
      "--theme-code-chip-hover": "#d9dde6",
      "--theme-code-chip-ink": "#075985",
      "--theme-code-ink": "#1f2024",
      "--theme-code-ink-muted": "#636978",
      "--theme-code-rule": "#dde1e8",
      "--theme-code-toolbar": "#e8ebf0",
      "--theme-danger": "#d92d20",
      "--theme-danger-deep": "rgb(254 226 226 / 0.70)",
      "--theme-danger-deep-ink": "#991b1b",
      "--theme-danger-deep-rule": "rgb(153 27 27 / 0.85)",
      "--theme-danger-glow": "rgb(217 45 32 / 0.35)",
      "--theme-danger-hover": "#b42318",
      "--theme-danger-ink": "#a8201a",
      "--theme-danger-rule": "rgb(180 35 24 / 0.85)",
      "--theme-danger-rule-quiet": "#a8201a",
      "--theme-danger-soft": "rgb(217 45 32 / 0.06)",
      "--theme-danger-soft-quiet": "rgb(217 45 32 / 0.06)",
      "--theme-diagram-cluster": "rgb(16 18 26 / 0.035)",
      "--theme-diagram-cluster-line": "rgb(16 18 26 / 0.10)",
      "--theme-diagram-line": "#828895",
      "--theme-diagram-node": "#ffffff",
      "--theme-dot": "rgb(16 18 26 / 0.85)",
      "--theme-dot-dim": "rgb(16 18 26 / 0.66)",
      "--theme-dot-soft": "rgb(16 18 26 / 0.70)",
      "--theme-elevated": "#ffffff",
      "--theme-glow": "rgb(16 18 26 / 0.10)",
      "--theme-glow-strong": "rgb(16 18 26 / 0.18)",
      "--theme-ink": "#1c1d21",
      "--theme-ink-cool": "#5b6070",
      "--theme-ink-dim": "#5d6270",
      "--theme-ink-faint": "#6a7080",
      "--theme-ink-faint-soft": "#585d69",
      "--theme-ink-ghost": "#969cab",
      "--theme-ink-inverse": "#ffffff",
      "--theme-ink-muted": "#5d6270",
      "--theme-ink-note": "#5f6470",
      "--theme-ink-on-accent": "#ffffff",
      "--theme-ink-quiet": "#666b76",
      "--theme-ink-soft": "#3f434d",
      "--theme-ink-strong": "#000000",
      "--theme-ink-strong-hover": "rgb(16 18 26 / 0.10)",
      "--theme-ink-subtle": "#848a99",
      "--theme-ink-trace": "#6a7080",
      "--theme-input": "rgb(16 18 26 / 0.04)",
      "--theme-input-focus": "rgb(16 18 26 / 0.55)",
      "--theme-input-ink": "#101114",
      "--theme-input-rule": "rgb(16 18 26 / 0.14)",
      "--theme-overlay": "rgb(255 255 255 / 0.97)",
      "--theme-panel": "#ffffff",
      "--theme-panel-2": "#fbfbfc",
      "--theme-panel-3": "#eef0f4",
      "--theme-panel-4": "#f5f6f9",
      "--theme-panel-5": "#fafafb",
      "--theme-placeholder": "#707683",
      "--theme-rail-active": "#dc2626",
      "--theme-rail-chip": "#e5e5e5",
      "--theme-rail-mark": "#737373",
      "--theme-rail-mark-hover": "#525252",
      "--theme-rail-mark-soft": "rgb(87 87 87 / 0.70)",
      "--theme-rail-muted": "#525252",
      "--theme-rail-muted-hover": "#171717",
      "--theme-rule": "#e0e3e9",
      "--theme-rule-soft": "rgb(16 18 26 / 0.10)",
      "--theme-rule-strong": "#848a99",
      "--theme-scrim": "rgb(28 30 38 / 0.45)",
      "--theme-scrim-bottom": "#ffffff",
      "--theme-scrim-bottom-alt": "#e5e8ee",
      "--theme-scrim-soft": "rgb(28 30 38 / 0.32)",
      "--theme-scrim-top": "#ffffff",
      "--theme-scrim-top-alt": "#eceef2",
      "--theme-selection-soft": "rgb(217 45 32 / 0.22)",
      "--theme-selection-soft-alt": "rgb(71 85 105 / 0.25)",
      "--theme-shadow": "rgb(16 18 26 / 0.20)",
      "--theme-shadow-2xl": "rgb(16 18 26 / 0.10)",
      "--theme-shadow-banner": "rgb(16 18 26 / 0.12)",
      "--theme-shadow-lg": "rgb(16 18 26 / 0.26)",
      "--theme-shadow-sm": "rgb(16 18 26 / 0.14)",
      "--theme-shadow-soft": "rgb(16 18 26 / 0.08)",
      "--theme-shadow-xl": "rgb(16 18 26 / 0.32)",
      "--theme-shadow-xs": "rgb(16 18 26 / 0.12)",
      "--theme-sky": "#0284c7",
      "--theme-sky-fill": "rgb(224 242 254 / 0.70)",
      "--theme-sky-ink": "rgb(3 105 161 / 0.95)",
      "--theme-sky-ink-strong": "#0c4a6e",
      "--theme-sky-rule": "rgb(2 132 199 / 0.30)",
      "--theme-sky-rule-strong": "rgb(2 132 199 / 0.45)",
      "--theme-sky-soft": "rgb(2 132 199 / 0.12)",
      "--theme-sky-soft-hover": "rgb(2 132 199 / 0.20)",
      "--theme-stroke-ink": "rgb(16 18 26 / 0.55)",
      "--theme-success": "#0d7049",
      "--theme-success-deep": "rgb(220 252 231 / 0.70)",
      "--theme-success-deep-icon": "#047857",
      "--theme-success-deep-ink": "#065f46",
      "--theme-success-deep-ink-strong": "#064e3b",
      "--theme-success-deep-rule": "rgb(6 95 70 / 0.75)",
      "--theme-success-rule": "rgb(15 122 82 / 0.85)",
      "--theme-success-soft": "rgb(15 122 82 / 0.10)",
      "--theme-surface": "#ffffff",
      "--theme-sweep": "rgb(16 18 26 / 1)",
      "--theme-sweep-dim": "rgb(16 18 26 / 0.20)",
      "--theme-table-head": "#eef0f4",
      "--theme-thought-ink": "#5a5f6b",
      "--theme-tint-wash": "rgb(217 45 32 / 0.08)",
      "--theme-tint-wash-strong": "rgb(217 45 32 / 0.22)",
      "--theme-tip-bg": "rgb(255 255 255 / 0.98)",
      "--theme-tip-ink": "#1c1d21",
      "--theme-tip-rule": "rgb(16 18 26 / 0.12)",
    },
  },
  {
    id: "ocean",
    label: "Ocean",
    scheme: "dark",
    swatch: {
      canvas: "#07191d",
      surface: "#0a1e23",
      panel: "#123037",
      bubble: "#12352f",
      code: "#0b2025",
      ink: "#e5f5f2",
      muted: "#8eaaa8",
      accent: "#45c9b5",
      rule: "#21464a",
    },
    tokens: {
      "--theme-accent": "#45c9b5",
      "--theme-accent-hover": "#66ddca",
      "--theme-accent-ink": "#77e2d2",
      "--theme-accent-soft": "rgb(69 201 181 / 0.16)",
      "--theme-bubble-ai": "#11292d",
      "--theme-bubble-ink": "#d4e9e7",
      "--theme-bubble-rule": "#21464a",
      "--theme-bubble-user": "#12352f",
      "--theme-canvas": "#07191d",
      "--theme-canvas-alt": "#0b2329",
      "--theme-canvas-deep": "#061317",
      "--theme-canvas-far": "#0f3038",
      "--theme-code": "#0b2025",
      "--theme-code-chip": "#18373b",
      "--theme-code-chip-hover": "#21464a",
      "--theme-code-ink": "#e1f0ee",
      "--theme-code-ink-muted": "#88a7a5",
      "--theme-code-rule": "#21464a",
      "--theme-code-toolbar": "#102b30",
      "--theme-elevated": "#102a30",
      "--theme-glow": "rgb(69 201 181 / 0.15)",
      "--theme-glow-strong": "rgb(69 201 181 / 0.40)",
      "--theme-ink": "#e5f5f2",
      "--theme-ink-cool": "#c1dedb",
      "--theme-ink-dim": "#b6cecb",
      "--theme-ink-faint": "#658180",
      "--theme-ink-faint-soft": "#799795",
      "--theme-ink-ghost": "#3e5e60",
      "--theme-ink-inverse": "#07191d",
      "--theme-ink-muted": "#8eaaa8",
      "--theme-ink-note": "#a2bfbc",
      "--theme-ink-quiet": "#8eaaa8",
      "--theme-ink-strong": "#f5fffd",
      "--theme-ink-subtle": "#49686a",
      "--theme-ink-trace": "#658180",
      "--theme-input": "rgb(207 241 235 / 0.05)",
      "--theme-input-ink": "#f5fffd",
      "--theme-input-rule": "rgb(207 241 235 / 0.14)",
      "--theme-overlay": "rgb(7 25 29 / 0.97)",
      "--theme-panel": "#123037",
      "--theme-panel-2": "#0d252a",
      "--theme-panel-3": "#15353b",
      "--theme-panel-4": "#10292e",
      "--theme-panel-5": "#0b2227",
      "--theme-placeholder": "#799795",
      "--theme-rail-active": "#45c9b5",
      "--theme-rail-chip": "#18373b",
      "--theme-rail-mark-hover": "#d4f5ef",
      "--theme-rail-muted-hover": "#e5f5f2",
      "--theme-rule": "#21464a",
      "--theme-rule-soft": "rgb(207 241 235 / 0.10)",
      "--theme-rule-strong": "#3b666a",
      "--theme-scrim-bottom": "#061317",
      "--theme-scrim-bottom-alt": "#0f3038",
      "--theme-scrim-top": "#061317",
      "--theme-scrim-top-alt": "#0b2329",
      "--theme-selection-soft": "rgb(69 201 181 / 0.28)",
      "--theme-shadow": "rgb(0 0 0 / 0.58)",
      "--theme-shadow-2xl": "rgb(0 0 0 / 0.30)",
      "--theme-shadow-lg": "rgb(0 0 0 / 0.82)",
      "--theme-shadow-sm": "rgb(0 0 0 / 0.42)",
      "--theme-shadow-soft": "rgb(0 0 0 / 0.20)",
      "--theme-shadow-xl": "rgb(0 0 0 / 0.90)",
      "--theme-surface": "#0a1e23",
      "--theme-tint-wash": "rgb(69 201 181 / 0.10)",
      "--theme-tint-wash-strong": "rgb(69 201 181 / 0.18)",
      "--theme-tip-bg": "rgb(13 37 42 / 0.98)",
      "--theme-tip-ink": "#e5f5f2",
      "--theme-tip-rule": "rgb(207 241 235 / 0.14)",
    },
  },
  {
    id: "forest",
    label: "Forest",
    scheme: "dark",
    swatch: {
      canvas: "#111a14",
      surface: "#142019",
      panel: "#202d23",
      bubble: "#20382a",
      code: "#151f18",
      ink: "#edf4eb",
      muted: "#a0b09f",
      accent: "#8acb86",
      rule: "#34483a",
    },
    tokens: {
      "--theme-accent": "#8acb86",
      "--theme-accent-hover": "#a1dda0",
      "--theme-accent-ink": "#a8e1a3",
      "--theme-accent-soft": "rgb(138 203 134 / 0.16)",
      "--theme-bubble-ai": "#1a2920",
      "--theme-bubble-ink": "#dce8d9",
      "--theme-bubble-rule": "#34483a",
      "--theme-bubble-user": "#20382a",
      "--theme-canvas": "#111a14",
      "--theme-canvas-alt": "#17221a",
      "--theme-canvas-deep": "#0d1510",
      "--theme-canvas-far": "#1d2b20",
      "--theme-code": "#151f18",
      "--theme-code-chip": "#2a3a2d",
      "--theme-code-chip-hover": "#374c3a",
      "--theme-code-ink": "#e6f0e3",
      "--theme-code-ink-muted": "#94a694",
      "--theme-code-rule": "#34483a",
      "--theme-code-toolbar": "#202d23",
      "--theme-elevated": "#1c2a20",
      "--theme-glow": "rgb(138 203 134 / 0.14)",
      "--theme-glow-strong": "rgb(138 203 134 / 0.38)",
      "--theme-ink": "#edf4eb",
      "--theme-ink-cool": "#cbd8c8",
      "--theme-ink-dim": "#c0ceb9",
      "--theme-ink-faint": "#748775",
      "--theme-ink-faint-soft": "#849684",
      "--theme-ink-ghost": "#4c614e",
      "--theme-ink-inverse": "#111a14",
      "--theme-ink-muted": "#a0b09f",
      "--theme-ink-note": "#afbea9",
      "--theme-ink-quiet": "#a0b09f",
      "--theme-ink-strong": "#fbfff9",
      "--theme-ink-subtle": "#596d5b",
      "--theme-ink-trace": "#748775",
      "--theme-input": "rgb(227 241 223 / 0.05)",
      "--theme-input-ink": "#fbfff9",
      "--theme-input-rule": "rgb(227 241 223 / 0.14)",
      "--theme-overlay": "rgb(17 26 20 / 0.97)",
      "--theme-panel": "#202d23",
      "--theme-panel-2": "#18241b",
      "--theme-panel-3": "#26362a",
      "--theme-panel-4": "#1a281e",
      "--theme-panel-5": "#17231a",
      "--theme-placeholder": "#849684",
      "--theme-rail-active": "#8acb86",
      "--theme-rail-chip": "#2a3a2d",
      "--theme-rail-mark-hover": "#d9f0d6",
      "--theme-rail-muted-hover": "#edf4eb",
      "--theme-rule": "#34483a",
      "--theme-rule-soft": "rgb(227 241 223 / 0.10)",
      "--theme-rule-strong": "#526d57",
      "--theme-scrim-bottom": "#0d1510",
      "--theme-scrim-bottom-alt": "#1d2b20",
      "--theme-scrim-top": "#0d1510",
      "--theme-scrim-top-alt": "#17221a",
      "--theme-selection-soft": "rgb(138 203 134 / 0.28)",
      "--theme-shadow": "rgb(0 0 0 / 0.58)",
      "--theme-shadow-2xl": "rgb(0 0 0 / 0.30)",
      "--theme-shadow-lg": "rgb(0 0 0 / 0.82)",
      "--theme-shadow-sm": "rgb(0 0 0 / 0.42)",
      "--theme-shadow-soft": "rgb(0 0 0 / 0.20)",
      "--theme-shadow-xl": "rgb(0 0 0 / 0.90)",
      "--theme-surface": "#142019",
      "--theme-tint-wash": "rgb(138 203 134 / 0.09)",
      "--theme-tint-wash-strong": "rgb(138 203 134 / 0.17)",
      "--theme-tip-bg": "rgb(24 36 27 / 0.98)",
      "--theme-tip-ink": "#edf4eb",
      "--theme-tip-rule": "rgb(227 241 223 / 0.14)",
    },
  },
  {
    id: "rose",
    label: "Rose",
    scheme: "light",
    swatch: {
      canvas: "#fdeff3",
      surface: "#fff8fa",
      panel: "#ffffff",
      bubble: "#f7d5de",
      code: "#f7e2e8",
      ink: "#2b1620",
      muted: "#6d4f5b",
      accent: "#b3175b",
      rule: "#e0bcc8",
    },
    tokens: {
      "--theme-accent": "#b3175b",
      "--theme-accent-hover": "#96104a",
      "--theme-accent-ink": "#96104a",
      "--theme-accent-soft": "rgb(179 23 91 / 0.14)",
      "--theme-amber": "#985206",
      "--theme-amber-hover": "#824904",
      "--theme-amber-soft": "rgb(163 91 6 / 0.12)",
      "--theme-badge-fill": "rgb(247 213 222 / 0.92)",
      "--theme-badge-ink": "#5a2338",
      "--theme-badge-rule": "rgb(122 47 76 / 0.55)",
      "--theme-bubble-ai": "#fff8fa",
      "--theme-bubble-ink": "#301720",
      "--theme-bubble-rule": "#e0bcc8",
      "--theme-bubble-user": "#f7d5de",
      "--theme-canvas": "#fdeff3",
      "--theme-canvas-alt": "#f8dde4",
      "--theme-canvas-deep": "#fff7f9",
      "--theme-canvas-far": "#f0c9d4",
      "--theme-code": "#f7e2e8",
      "--theme-code-chip": "#eec7d2",
      "--theme-code-chip-hover": "#e3b2c1",
      "--theme-code-chip-ink": "#075985",
      "--theme-code-ink": "#301720",
      "--theme-code-ink-muted": "#6d4f5b",
      "--theme-code-rule": "#e0bcc8",
      "--theme-code-toolbar": "#f0d0da",
      "--theme-danger": "#d92d20",
      "--theme-danger-deep": "rgb(254 226 226 / 0.70)",
      "--theme-danger-deep-ink": "#991b1b",
      "--theme-danger-deep-rule": "rgb(153 27 27 / 0.85)",
      "--theme-danger-glow": "rgb(217 45 32 / 0.35)",
      "--theme-danger-hover": "#b42318",
      "--theme-danger-ink": "#a8201a",
      "--theme-danger-rule": "rgb(180 35 24 / 0.85)",
      "--theme-danger-rule-quiet": "#a8201a",
      "--theme-danger-soft": "rgb(217 45 32 / 0.06)",
      "--theme-danger-soft-quiet": "rgb(217 45 32 / 0.06)",
      "--theme-diagram-cluster": "rgb(16 18 26 / 0.035)",
      "--theme-diagram-cluster-line": "rgb(16 18 26 / 0.10)",
      "--theme-diagram-line": "#828895",
      "--theme-diagram-node": "#ffffff",
      "--theme-dot": "rgb(16 18 26 / 0.85)",
      "--theme-dot-dim": "rgb(16 18 26 / 0.66)",
      "--theme-dot-soft": "rgb(16 18 26 / 0.70)",
      "--theme-elevated": "#ffffff",
      "--theme-glow": "rgb(179 23 91 / 0.12)",
      "--theme-glow-strong": "rgb(179 23 91 / 0.22)",
      "--theme-ink": "#2b1620",
      "--theme-ink-cool": "#5b6070",
      "--theme-ink-dim": "#5d6270",
      "--theme-ink-faint": "#8b6572",
      "--theme-ink-faint-soft": "#585d69",
      "--theme-ink-ghost": "#b8949f",
      "--theme-ink-inverse": "#ffffff",
      "--theme-ink-muted": "#6d4f5b",
      "--theme-ink-note": "#5f6470",
      "--theme-ink-on-accent": "#ffffff",
      "--theme-ink-quiet": "#666b76",
      "--theme-ink-soft": "#3f434d",
      "--theme-ink-strong": "#1c0b12",
      "--theme-ink-strong-hover": "rgb(16 18 26 / 0.10)",
      "--theme-ink-subtle": "#a87f8d",
      "--theme-ink-trace": "#6a7080",
      "--theme-input": "rgb(80 20 44 / 0.045)",
      "--theme-input-focus": "rgb(16 18 26 / 0.55)",
      "--theme-input-ink": "#2b1620",
      "--theme-input-rule": "rgb(80 20 44 / 0.16)",
      "--theme-overlay": "rgb(255 248 250 / 0.98)",
      "--theme-panel": "#ffffff",
      "--theme-panel-2": "#fff1f5",
      "--theme-panel-3": "#f6d3dd",
      "--theme-panel-4": "#fbe3ea",
      "--theme-panel-5": "#fff5f8",
      "--theme-placeholder": "#7d5f6b",
      "--theme-rail-active": "#b3175b",
      "--theme-rail-chip": "#eec7d2",
      "--theme-rail-mark": "#737373",
      "--theme-rail-mark-hover": "#525252",
      "--theme-rail-mark-soft": "rgb(87 87 87 / 0.70)",
      "--theme-rail-muted": "#525252",
      "--theme-rail-muted-hover": "#171717",
      "--theme-rule": "#e0bcc8",
      "--theme-rule-soft": "rgb(80 20 44 / 0.12)",
      "--theme-rule-strong": "#b98d9c",
      "--theme-scrim": "rgb(28 30 38 / 0.45)",
      "--theme-scrim-bottom": "#fff7f9",
      "--theme-scrim-bottom-alt": "#f0c9d4",
      "--theme-scrim-soft": "rgb(28 30 38 / 0.32)",
      "--theme-scrim-top": "#fff7f9",
      "--theme-scrim-top-alt": "#f8dde4",
      "--theme-selection-soft": "rgb(179 23 91 / 0.24)",
      "--theme-selection-soft-alt": "rgb(71 85 105 / 0.25)",
      "--theme-shadow": "rgb(80 20 44 / 0.22)",
      "--theme-shadow-2xl": "rgb(80 20 44 / 0.12)",
      "--theme-shadow-banner": "rgb(16 18 26 / 0.12)",
      "--theme-shadow-lg": "rgb(80 20 44 / 0.28)",
      "--theme-shadow-sm": "rgb(80 20 44 / 0.16)",
      "--theme-shadow-soft": "rgb(80 20 44 / 0.10)",
      "--theme-shadow-xl": "rgb(80 20 44 / 0.34)",
      "--theme-shadow-xs": "rgb(16 18 26 / 0.12)",
      "--theme-sky": "#0284c7",
      "--theme-sky-fill": "rgb(224 242 254 / 0.70)",
      "--theme-sky-ink": "rgb(3 105 161 / 0.95)",
      "--theme-sky-ink-strong": "#0c4a6e",
      "--theme-sky-rule": "rgb(2 132 199 / 0.30)",
      "--theme-sky-rule-strong": "rgb(2 132 199 / 0.45)",
      "--theme-sky-soft": "rgb(2 132 199 / 0.12)",
      "--theme-sky-soft-hover": "rgb(2 132 199 / 0.20)",
      "--theme-stroke-ink": "rgb(16 18 26 / 0.55)",
      "--theme-success": "#0d7049",
      "--theme-success-deep": "rgb(220 252 231 / 0.70)",
      "--theme-success-deep-icon": "#047857",
      "--theme-success-deep-ink": "#065f46",
      "--theme-success-deep-ink-strong": "#064e3b",
      "--theme-success-deep-rule": "rgb(6 95 70 / 0.75)",
      "--theme-success-rule": "rgb(15 122 82 / 0.85)",
      "--theme-success-soft": "rgb(15 122 82 / 0.10)",
      "--theme-surface": "#fff8fa",
      "--theme-sweep": "rgb(16 18 26 / 1)",
      "--theme-sweep-dim": "rgb(16 18 26 / 0.20)",
      "--theme-table-head": "#eef0f4",
      "--theme-thought-ink": "#5a5f6b",
      "--theme-tint-wash": "rgb(179 23 91 / 0.10)",
      "--theme-tint-wash-strong": "rgb(179 23 91 / 0.26)",
      "--theme-tip-bg": "rgb(255 248 250 / 0.98)",
      "--theme-tip-ink": "#2b1620",
      "--theme-tip-rule": "rgb(80 20 44 / 0.14)",
    },
  },
  {
    id: "cyberpunk",
    label: "Cyberpunk",
    scheme: "dark",
    swatch: {
      canvas: "#0b0a1a",
      surface: "#12102a",
      panel: "#1c1a3a",
      bubble: "#231f47",
      code: "#0f0d22",
      ink: "#f2f0ff",
      muted: "#9a8fd4",
      accent: "#00f0ff",
      rule: "#38326b",
    },
    tokens: {
      "--theme-accent": "#00f0ff",
      "--theme-accent-hover": "#5cf7ff",
      "--theme-accent-ink": "#00d5e6",
      "--theme-accent-soft": "rgb(0 240 255 / 0.16)",
      "--theme-amber": "#ffd60a",
      "--theme-amber-soft": "rgb(255 214 10 / 0.14)",
      "--theme-badge-fill": "rgb(35 32 74 / 0.85)",
      "--theme-badge-ink": "#b9f7ff",
      "--theme-badge-rule": "rgb(0 240 255 / 0.40)",
      "--theme-bubble-ai": "#1a1838",
      "--theme-bubble-ink": "#e6e3ff",
      "--theme-bubble-rule": "#38326b",
      "--theme-bubble-user": "#231f47",
      "--theme-canvas": "#0b0a1a",
      "--theme-canvas-alt": "#0f0e24",
      "--theme-canvas-deep": "#080716",
      "--theme-canvas-far": "#141230",
      "--theme-code": "#0f0d22",
      "--theme-code-chip": "#262152",
      "--theme-code-chip-hover": "#322b6b",
      "--theme-code-ink": "#e8e6ff",
      "--theme-code-ink-muted": "#8b81c4",
      "--theme-code-rule": "#38326b",
      "--theme-code-toolbar": "#191636",
      "--theme-danger": "#ff4d6d",
      "--theme-danger-glow": "rgb(255 45 120 / 0.60)",
      "--theme-danger-hover": "#ff2f55",
      "--theme-danger-rule": "rgb(255 77 109 / 0.30)",
      "--theme-danger-soft": "rgb(255 77 109 / 0.12)",
      "--theme-elevated": "#1a1840",
      "--theme-glow": "rgb(0 240 255 / 0.20)",
      "--theme-glow-strong": "rgb(0 240 255 / 0.50)",
      "--theme-ink": "#f2f0ff",
      "--theme-ink-cool": "#d3ceff",
      "--theme-ink-dim": "#b9b3e6",
      "--theme-ink-faint": "#6b619f",
      "--theme-ink-faint-soft": "#7b72b4",
      "--theme-ink-ghost": "#453e72",
      "--theme-ink-inverse": "#0b0a1a",
      "--theme-ink-muted": "#9a8fd4",
      "--theme-ink-note": "#a8a1dd",
      "--theme-ink-quiet": "#9a8fd4",
      "--theme-ink-strong": "#ffffff",
      "--theme-ink-subtle": "#4f4780",
      "--theme-ink-trace": "#6b619f",
      "--theme-input": "rgb(0 240 255 / 0.05)",
      "--theme-input-ink": "#ffffff",
      "--theme-input-rule": "rgb(0 240 255 / 0.16)",
      "--theme-overlay": "rgb(11 10 26 / 0.97)",
      "--theme-panel": "#1c1a3a",
      "--theme-panel-2": "#151334",
      "--theme-panel-3": "#221f45",
      "--theme-panel-4": "#181634",
      "--theme-panel-5": "#14122c",
      "--theme-placeholder": "#7b72b4",
      "--theme-rail-active": "#00f0ff",
      "--theme-rail-chip": "#262152",
      "--theme-rail-mark": "#6b619f",
      "--theme-rail-mark-hover": "#c9c3ff",
      "--theme-rail-mark-soft": "rgb(107 97 159 / 0.70)",
      "--theme-rail-muted": "#9a8fd4",
      "--theme-rail-muted-hover": "#e6e3ff",
      "--theme-rule": "#38326b",
      "--theme-rule-soft": "rgb(0 240 255 / 0.10)",
      "--theme-rule-strong": "#5c54a0",
      "--theme-scrim-bottom": "#080716",
      "--theme-scrim-bottom-alt": "#141230",
      "--theme-scrim-top": "#080716",
      "--theme-scrim-top-alt": "#0f0e24",
      "--theme-selection-soft": "rgb(0 240 255 / 0.28)",
      "--theme-shadow": "rgb(0 0 0 / 0.62)",
      "--theme-shadow-2xl": "rgb(0 0 0 / 0.34)",
      "--theme-shadow-lg": "rgb(0 0 0 / 0.84)",
      "--theme-shadow-sm": "rgb(0 0 0 / 0.46)",
      "--theme-shadow-soft": "rgb(0 0 0 / 0.24)",
      "--theme-shadow-xl": "rgb(0 0 0 / 0.92)",
      "--theme-sky": "#00e5ff",
      "--theme-sky-fill": "rgb(0 229 255 / 0.14)",
      "--theme-sky-ink": "rgb(198 250 255 / 0.95)",
      "--theme-sky-ink-strong": "#e0feff",
      "--theme-sky-rule": "rgb(0 229 255 / 0.24)",
      "--theme-sky-rule-strong": "rgb(0 229 255 / 0.45)",
      "--theme-sky-soft": "rgb(0 229 255 / 0.16)",
      "--theme-sky-soft-hover": "rgb(0 229 255 / 0.26)",
      "--theme-success": "#4dff88",
      "--theme-success-rule": "rgb(77 255 136 / 0.26)",
      "--theme-success-soft": "rgb(77 255 136 / 0.12)",
      "--theme-surface": "#12102a",
      "--theme-tint-wash": "rgb(255 45 200 / 0.10)",
      "--theme-tint-wash-strong": "rgb(255 45 200 / 0.20)",
      "--theme-tip-bg": "rgb(21 19 52 / 0.98)",
      "--theme-tip-ink": "#f2f0ff",
      "--theme-tip-rule": "rgb(0 240 255 / 0.16)",
    },
  },
  {
    id: "tokyo-night",
    label: "Tokyo Night",
    scheme: "dark",
    swatch: {
      canvas: "#1a1b26",  // Deep midnight blue
      surface: "#16161e", // Darker sub-surface / sidebar
      panel: "#24283b",   // Cards, popovers, and dialogs
      bubble: "#292e42",  // Message bubbles
      code: "#13141c",    // Sunken code blocks
      ink: "#c0caf5",     // Luminous ice-blue text
      muted: "#565f89",   // Muted slate purple
      accent: "#7aa2f7",  // Electric sky blue
      rule: "#3b4261",    // Crisp hairline borders
    },
    tokens: {
      "--theme-accent": "#7aa2f7",
      "--theme-accent-hover": "#a3c1f8",
      "--theme-accent-ink": "#9abbfa",
      "--theme-accent-soft": "rgb(122 162 247 / 0.16)",
      "--theme-amber": "#e0af68",
      "--theme-amber-hover": "#eec49a",
      "--theme-amber-soft": "rgb(224 175 104 / 0.14)",
      "--theme-badge-fill": "rgb(41 46 66 / 0.88)",
      "--theme-badge-ink": "#c0caf5",
      "--theme-badge-rule": "rgb(122 162 247 / 0.40)",
      "--theme-bubble-ai": "#1f2333",
      "--theme-bubble-ink": "#c0caf5",
      "--theme-bubble-rule": "#3b4261",
      "--theme-bubble-user": "#292e42",
      "--theme-canvas": "#1a1b26",
      "--theme-canvas-alt": "#16161e",
      "--theme-canvas-deep": "#16161e",
      "--theme-canvas-far": "#1f2029",
      "--theme-code": "#13141c",
      "--theme-code-chip": "#292e42",
      "--theme-code-chip-hover": "#343b53",
      "--theme-code-ink": "#c0caf5",
      "--theme-code-ink-muted": "#787fa5",
      "--theme-code-rule": "#3b4261",
      "--theme-code-toolbar": "#1a1b26",
      "--theme-danger": "#f7768e",
      "--theme-danger-glow": "rgb(247 118 142 / 0.55)",
      "--theme-danger-hover": "#e8607a",
      "--theme-danger-ink": "#f98ca2",
      "--theme-danger-rule": "rgb(247 118 142 / 0.30)",
      "--theme-danger-soft": "rgb(247 118 142 / 0.12)",
      "--theme-elevated": "#24283b",
      "--theme-glow": "rgb(122 162 247 / 0.16)",
      "--theme-glow-strong": "rgb(122 162 247 / 0.42)",
      "--theme-ink": "#c0caf5",
      "--theme-ink-cool": "#c8d0f5",
      "--theme-ink-dim": "#a9b1d8",
      "--theme-ink-faint": "#7982b0",
      "--theme-ink-faint-soft": "#6b74a3",
      "--theme-ink-ghost": "#565f89",
      "--theme-ink-inverse": "#1a1b26",
      "--theme-ink-muted": "#565f89",
      "--theme-ink-note": "#8b93bd",
      "--theme-ink-quiet": "#7982b0",
      "--theme-ink-strong": "#e6ecff",
      "--theme-ink-subtle": "#6b74a3",
      "--theme-ink-trace": "#565f89",
      "--theme-input": "rgb(192 202 245 / 0.05)",
      "--theme-input-ink": "#c0caf5",
      "--theme-input-rule": "rgb(192 202 245 / 0.14)",
      "--theme-overlay": "rgb(22 22 30 / 0.97)",
      "--theme-panel": "#24283b",
      "--theme-panel-2": "#1a1b26",
      "--theme-panel-3": "#292e42",
      "--theme-panel-4": "#1e2130",
      "--theme-panel-5": "#1b1c28",
      "--theme-placeholder": "#565f89",
      "--theme-rail-active": "#7aa2f7",
      "--theme-rail-chip": "#292e42",
      "--theme-rail-mark": "#565f89",
      "--theme-rail-mark-hover": "#c0caf5",
      "--theme-rail-mark-soft": "rgb(86 95 137 / 0.70)",
      "--theme-rail-muted": "#9aa2c0",
      "--theme-rail-muted-hover": "#e6ecff",
      "--theme-rule": "#3b4261",
      "--theme-rule-soft": "rgb(192 202 245 / 0.10)",
      "--theme-rule-strong": "#565f89",
      "--theme-scrim": "rgb(0 0 0 / 0.70)",
      "--theme-scrim-bottom": "#16161e",
      "--theme-scrim-bottom-alt": "#1f2029",
      "--theme-scrim-soft": "rgb(0 0 0 / 0.60)",
      "--theme-scrim-top": "#16161e",
      "--theme-scrim-top-alt": "#1f2029",
      "--theme-selection-soft": "rgb(122 162 247 / 0.28)",
      "--theme-shadow": "rgb(0 0 0 / 0.60)",
      "--theme-shadow-2xl": "rgb(0 0 0 / 0.32)",
      "--theme-shadow-lg": "rgb(0 0 0 / 0.82)",
      "--theme-shadow-sm": "rgb(0 0 0 / 0.44)",
      "--theme-shadow-soft": "rgb(0 0 0 / 0.22)",
      "--theme-shadow-xl": "rgb(0 0 0 / 0.92)",
      "--theme-sky": "#7dcfff",
      "--theme-sky-fill": "rgb(125 207 255 / 0.16)",
      "--theme-sky-ink": "rgb(125 207 255 / 0.95)",
      "--theme-sky-ink-strong": "#cceeff",
      "--theme-sky-rule": "rgb(125 207 255 / 0.28)",
      "--theme-sky-rule-strong": "rgb(125 207 255 / 0.50)",
      "--theme-sky-soft": "rgb(125 207 255 / 0.16)",
      "--theme-sky-soft-hover": "rgb(125 207 255 / 0.26)",
      "--theme-success": "#9ece6a",
      "--theme-success-rule": "rgb(158 206 106 / 0.28)",
      "--theme-success-soft": "rgb(158 206 106 / 0.12)",
      "--theme-surface": "#16161e",
      "--theme-tint-wash": "rgb(122 162 247 / 0.10)",
      "--theme-tint-wash-strong": "rgb(122 162 247 / 0.20)",
      "--theme-tip-bg": "rgb(26 27 38 / 0.98)",
      "--theme-tip-ink": "#c0caf5",
      "--theme-tip-rule": "rgb(192 202 245 / 0.14)",
    },
  },
  {
    id: "vesper",
    label: "Vesper",
    scheme: "dark",
    swatch: {
      canvas: "#101010",  // Pitch dark canvas
      surface: "#161616", // Subtle sidebar lift
      panel: "#1e1e1e",   // Elevated cards and modals
      bubble: "#262626",  // Chat message fills
      code: "#0a0a0a",    // Recessed code block background
      ink: "#ffffff",     // Pure crisp white text
      muted: "#7f7f7f",   // Neutral mid-tone grey
      accent: "#ffc799",  // Signature warm amber glow
      rule: "#2a2a2a",    // Hairline dividers
    },
    tokens: {
      "--theme-accent": "#ffc799",
      "--theme-accent-hover": "#ffd7b1",
      "--theme-accent-ink": "#ffd0a1",
      "--theme-accent-soft": "rgb(255 199 153 / 0.16)",
      "--theme-amber": "#ffc799",
      "--theme-amber-hover": "#ffd7b1",
      "--theme-amber-soft": "rgb(255 199 153 / 0.14)",
      "--theme-badge-fill": "rgb(38 38 38 / 0.88)",
      "--theme-badge-ink": "#ffffff",
      "--theme-badge-rule": "rgb(255 199 153 / 0.40)",
      "--theme-bubble-ai": "#1c1c1c",
      "--theme-bubble-ink": "#ffffff",
      "--theme-bubble-rule": "#2a2a2a",
      "--theme-bubble-user": "#262626",
      "--theme-canvas": "#101010",
      "--theme-canvas-alt": "#161616",
      "--theme-canvas-deep": "#0a0a0a",
      "--theme-canvas-far": "#1c1c1c",
      "--theme-code": "#0a0a0a",
      "--theme-code-chip": "#262626",
      "--theme-code-chip-hover": "#333333",
      "--theme-code-ink": "#ffffff",
      "--theme-code-ink-muted": "#8c8c8c",
      "--theme-code-rule": "#2a2a2a",
      "--theme-code-toolbar": "#161616",
      "--theme-danger": "#ff6b6b",
      "--theme-danger-glow": "rgb(255 107 107 / 0.55)",
      "--theme-danger-hover": "#f05050",
      "--theme-danger-ink": "#ff8080",
      "--theme-danger-rule": "rgb(255 107 107 / 0.30)",
      "--theme-danger-soft": "rgb(255 107 107 / 0.12)",
      "--theme-elevated": "#1e1e1e",
      "--theme-glow": "rgb(255 199 153 / 0.14)",
      "--theme-glow-strong": "rgb(255 199 153 / 0.40)",
      "--theme-ink": "#ffffff",
      "--theme-ink-cool": "#e6e6e6",
      "--theme-ink-dim": "#c4c4c4",
      "--theme-ink-faint": "#9a9a9a",
      "--theme-ink-faint-soft": "#8c8c8c",
      "--theme-ink-ghost": "#7a7a7a",
      "--theme-ink-inverse": "#101010",
      "--theme-ink-muted": "#7f7f7f",
      "--theme-ink-note": "#b0b0b0",
      "--theme-ink-quiet": "#9a9a9a",
      "--theme-ink-strong": "#ffffff",
      "--theme-ink-subtle": "#8c8c8c",
      "--theme-ink-trace": "#7f7f7f",
      "--theme-input": "rgb(255 255 255 / 0.05)",
      "--theme-input-ink": "#ffffff",
      "--theme-input-rule": "rgb(255 255 255 / 0.13)",
      "--theme-overlay": "rgb(16 16 16 / 0.97)",
      "--theme-panel": "#1e1e1e",
      "--theme-panel-2": "#1a1a1a",
      "--theme-panel-3": "#262626",
      "--theme-panel-4": "#202020",
      "--theme-panel-5": "#181818",
      "--theme-placeholder": "#7f7f7f",
      "--theme-rail-active": "#ffc799",
      "--theme-rail-chip": "#262626",
      "--theme-rail-mark": "#7f7f7f",
      "--theme-rail-mark-hover": "#ffffff",
      "--theme-rail-mark-soft": "rgb(127 127 127 / 0.70)",
      "--theme-rail-muted": "#a0a0a0",
      "--theme-rail-muted-hover": "#ffffff",
      "--theme-rule": "#2a2a2a",
      "--theme-rule-soft": "rgb(255 255 255 / 0.10)",
      "--theme-rule-strong": "#4a4a4a",
      "--theme-scrim": "rgb(0 0 0 / 0.72)",
      "--theme-scrim-bottom": "#0a0a0a",
      "--theme-scrim-bottom-alt": "#1c1c1c",
      "--theme-scrim-soft": "rgb(0 0 0 / 0.62)",
      "--theme-scrim-top": "#0a0a0a",
      "--theme-scrim-top-alt": "#161616",
      "--theme-selection-soft": "rgb(255 199 153 / 0.26)",
      "--theme-shadow": "rgb(0 0 0 / 0.62)",
      "--theme-shadow-2xl": "rgb(0 0 0 / 0.34)",
      "--theme-shadow-lg": "rgb(0 0 0 / 0.84)",
      "--theme-shadow-sm": "rgb(0 0 0 / 0.46)",
      "--theme-shadow-soft": "rgb(0 0 0 / 0.24)",
      "--theme-shadow-xl": "rgb(0 0 0 / 0.92)",
      "--theme-sky": "#8fd3f4",
      "--theme-sky-fill": "rgb(143 211 244 / 0.16)",
      "--theme-sky-ink": "rgb(143 211 244 / 0.95)",
      "--theme-sky-ink-strong": "#cfeaf9",
      "--theme-sky-rule": "rgb(143 211 244 / 0.28)",
      "--theme-sky-rule-strong": "rgb(143 211 244 / 0.48)",
      "--theme-sky-soft": "rgb(143 211 244 / 0.16)",
      "--theme-sky-soft-hover": "rgb(143 211 244 / 0.26)",
      "--theme-success": "#a6e3a1",
      "--theme-success-rule": "rgb(166 227 161 / 0.28)",
      "--theme-success-soft": "rgb(166 227 161 / 0.12)",
      "--theme-surface": "#161616",
      "--theme-tint-wash": "rgb(255 199 153 / 0.10)",
      "--theme-tint-wash-strong": "rgb(255 199 153 / 0.20)",
      "--theme-tip-bg": "rgb(22 22 22 / 0.98)",
      "--theme-tip-ink": "#ffffff",
      "--theme-tip-rule": "rgb(255 255 255 / 0.14)",
    },
  },
  {
    id: "flexoki",
    label: "Flexoki",
    scheme: "light",
    swatch: {
      canvas: "#fffcf0",
      surface: "#f2f0e5",
      panel: "#fffcf0",
      bubble: "#e6e4d9",
      code: "#f2f0e5",
      ink: "#100f0f",
      muted: "#6f6e69",
      accent: "#205ea6",
      rule: "#cecdc3",
    },
    tokens: {
      "--theme-accent": "#205ea6",
      "--theme-accent-hover": "#1a4d87",
      "--theme-accent-ink": "#1a4d87",
      "--theme-accent-soft": "rgb(32 94 166 / 0.12)",
      "--theme-amber": "#ad8301",
      "--theme-amber-hover": "#8a6701",
      "--theme-amber-soft": "rgb(173 131 1 / 0.12)",
      "--theme-badge-fill": "rgb(230 228 217 / 0.92)",
      "--theme-badge-ink": "#100f0f",
      "--theme-badge-rule": "rgb(16 15 15 / 0.20)",
      "--theme-bubble-ai": "#f2f0e5",
      "--theme-bubble-ink": "#100f0f",
      "--theme-bubble-rule": "#cecdc3",
      "--theme-bubble-user": "#e6e4d9",
      "--theme-canvas": "#fffcf0",
      "--theme-canvas-alt": "#f2f0e5",
      "--theme-canvas-deep": "#ffffff",
      "--theme-canvas-far": "#e6e4d9",
      "--theme-code": "#f2f0e5",
      "--theme-code-chip": "#dad8ce",
      "--theme-code-chip-hover": "#cecdc3",
      "--theme-code-chip-ink": "#1c6b64",
      "--theme-code-ink": "#100f0f",
      "--theme-code-ink-muted": "#6f6e69",
      "--theme-code-rule": "#cecdc3",
      "--theme-code-toolbar": "#e6e4d9",
      "--theme-danger": "#af3029",
      "--theme-danger-deep": "rgb(175 48 41 / 0.10)",
      "--theme-danger-deep-ink": "#90241f",
      "--theme-danger-deep-rule": "rgb(175 48 41 / 0.30)",
      "--theme-danger-glow": "rgb(175 48 41 / 0.30)",
      "--theme-danger-hover": "#90241f",
      "--theme-danger-ink": "#90241f",
      "--theme-danger-rule": "rgb(175 48 41 / 0.30)",
      "--theme-danger-rule-quiet": "#90241f",
      "--theme-danger-soft": "rgb(175 48 41 / 0.08)",
      "--theme-danger-soft-quiet": "rgb(175 48 41 / 0.08)",
      "--theme-elevated": "#fffcf0",
      "--theme-glow": "rgb(32 94 166 / 0.10)",
      "--theme-glow-strong": "rgb(32 94 166 / 0.18)",
      "--theme-ink": "#100f0f",
      "--theme-ink-cool": "#403e3c",
      "--theme-ink-dim": "#575653",
      "--theme-ink-faint": "#878580",
      "--theme-ink-faint-soft": "#878580",
      "--theme-ink-ghost": "#cecdc3",
      "--theme-ink-inverse": "#fffcf0",
      "--theme-ink-muted": "#6f6e69",
      "--theme-ink-note": "#6f6e69",
      "--theme-ink-quiet": "#878580",
      "--theme-ink-strong": "#000000",
      "--theme-ink-subtle": "#b7b5ac",
      "--theme-ink-trace": "#b7b5ac",
      "--theme-input": "rgb(16 15 15 / 0.04)",
      "--theme-input-focus": "rgb(16 15 15 / 0.45)",
      "--theme-input-ink": "#100f0f",
      "--theme-input-rule": "rgb(16 15 15 / 0.12)",
      "--theme-overlay": "rgb(255 252 240 / 0.98)",
      "--theme-panel": "#fffcf0",
      "--theme-panel-2": "#fffcf0",
      "--theme-panel-3": "#e6e4d9",
      "--theme-panel-4": "#dad8ce",
      "--theme-panel-5": "#f2f0e5",
      "--theme-placeholder": "#878580",
      "--theme-rail-active": "#205ea6",
      "--theme-rail-chip": "#dad8ce",
      "--theme-rule": "#cecdc3",
      "--theme-rule-soft": "rgb(16 15 15 / 0.10)",
      "--theme-rule-strong": "#878580",
      "--theme-scrim": "rgb(16 15 15 / 0.40)",
      "--theme-scrim-bottom": "#ffffff",
      "--theme-scrim-bottom-alt": "#e6e4d9",
      "--theme-scrim-soft": "rgb(16 15 15 / 0.28)",
      "--theme-scrim-top": "#ffffff",
      "--theme-scrim-top-alt": "#f2f0e5",
      "--theme-selection-soft": "rgb(32 94 166 / 0.20)",
      "--theme-shadow": "rgb(16 15 15 / 0.16)",
      "--theme-shadow-2xl": "rgb(16 15 15 / 0.08)",
      "--theme-shadow-banner": "rgb(16 15 15 / 0.10)",
      "--theme-shadow-lg": "rgb(16 15 15 / 0.22)",
      "--theme-shadow-sm": "rgb(16 15 15 / 0.10)",
      "--theme-shadow-soft": "rgb(16 15 15 / 0.06)",
      "--theme-shadow-xl": "rgb(16 15 15 / 0.28)",
      "--theme-shadow-xs": "rgb(16 15 15 / 0.10)",
      "--theme-sky": "#24837b",
      "--theme-sky-fill": "rgb(36 131 123 / 0.12)",
      "--theme-sky-ink": "rgb(3 105 101 / 0.95)",
      "--theme-sky-ink-strong": "#1c6b64",
      "--theme-sky-rule": "rgb(36 131 123 / 0.28)",
      "--theme-sky-rule-strong": "rgb(36 131 123 / 0.45)",
      "--theme-sky-soft": "rgb(36 131 123 / 0.12)",
      "--theme-sky-soft-hover": "rgb(36 131 123 / 0.20)",
      "--theme-stroke-ink": "rgb(16 15 15 / 0.55)",
      "--theme-success": "#66800b",
      "--theme-success-deep": "rgb(102 128 11 / 0.12)",
      "--theme-success-deep-icon": "#66800b",
      "--theme-success-deep-ink": "#4d5f08",
      "--theme-success-deep-ink-strong": "#3d4a06",
      "--theme-success-deep-rule": "rgb(102 128 11 / 0.30)",
      "--theme-success-rule": "rgb(102 128 11 / 0.30)",
      "--theme-success-soft": "rgb(102 128 11 / 0.10)",
      "--theme-surface": "#f2f0e5",
      "--theme-table-head": "#e6e4d9",
      "--theme-tint-wash": "rgb(32 94 166 / 0.07)",
      "--theme-tint-wash-strong": "rgb(32 94 166 / 0.18)",
      "--theme-tip-bg": "rgb(255 252 240 / 0.98)",
      "--theme-tip-ink": "#100f0f",
      "--theme-tip-rule": "rgb(16 15 15 / 0.12)",
    },
  },
  {
    id: "everforest",
    label: "Everforest",
    scheme: "dark",
    swatch: {
      canvas: "#2d353b",
      surface: "#232a2e",
      panel: "#343f44",
      bubble: "#3d484d",
      code: "#2d353b",
      ink: "#d3c6aa",
      muted: "#859289",
      accent: "#a7c080",
      rule: "#475258",
    },
    tokens: {
      "--theme-accent": "#a7c080",
      "--theme-accent-hover": "#bccf9b",
      "--theme-accent-ink": "#bccf9b",
      "--theme-accent-soft": "rgb(167 192 128 / 0.16)",
      "--theme-amber": "#dbbc7f",
      "--theme-amber-hover": "#e5cb98",
      "--theme-amber-soft": "rgb(219 188 127 / 0.14)",
      "--theme-badge-fill": "rgb(61 72 77 / 0.85)",
      "--theme-badge-ink": "#d3c6aa",
      "--theme-badge-rule": "rgb(211 198 170 / 0.30)",
      "--theme-bubble-ai": "#343f44",
      "--theme-bubble-ink": "#d3c6aa",
      "--theme-bubble-rule": "#475258",
      "--theme-bubble-user": "#3d484d",
      "--theme-canvas": "#2d353b",
      "--theme-canvas-alt": "#343f44",
      "--theme-canvas-deep": "#232a2e",
      "--theme-canvas-far": "#3d484d",
      "--theme-code": "#2d353b",
      "--theme-code-chip": "#3d484d",
      "--theme-code-chip-hover": "#475258",
      "--theme-code-ink": "#d3c6aa",
      "--theme-code-ink-muted": "#9da9a0",
      "--theme-code-rule": "#475258",
      "--theme-code-toolbar": "#343f44",
      "--theme-danger": "#e67e80",
      "--theme-danger-deep": "rgb(90 54 56 / 0.35)",
      "--theme-danger-deep-ink": "#f08d8f",
      "--theme-danger-deep-rule": "rgb(230 126 128 / 0.40)",
      "--theme-danger-glow": "rgb(230 126 128 / 0.55)",
      "--theme-danger-hover": "#f08d8f",
      "--theme-danger-ink": "#f08d8f",
      "--theme-danger-rule": "rgb(230 126 128 / 0.30)",
      "--theme-danger-soft": "rgb(230 126 128 / 0.12)",
      "--theme-elevated": "#3d484d",
      "--theme-glow": "rgb(167 192 128 / 0.12)",
      "--theme-glow-strong": "rgb(167 192 128 / 0.34)",
      "--theme-ink": "#d3c6aa",
      "--theme-ink-cool": "#cdd5cb",
      "--theme-ink-dim": "#c2b99f",
      "--theme-ink-faint": "#859289",
      "--theme-ink-faint-soft": "#859289",
      "--theme-ink-ghost": "#6a7468",
      "--theme-ink-inverse": "#232a2e",
      "--theme-ink-muted": "#859289",
      "--theme-ink-note": "#b6ad93",
      "--theme-ink-quiet": "#9da9a0",
      "--theme-ink-strong": "#e5dcc6",
      "--theme-ink-subtle": "#7a8478",
      "--theme-ink-trace": "#859289",
      "--theme-input": "rgb(211 198 170 / 0.05)",
      "--theme-input-ink": "#e5dcc6",
      "--theme-input-rule": "rgb(211 198 170 / 0.14)",
      "--theme-overlay": "rgb(35 42 46 / 0.97)",
      "--theme-panel": "#343f44",
      "--theme-panel-2": "#2d353b",
      "--theme-panel-3": "#3d484d",
      "--theme-panel-4": "#303a40",
      "--theme-panel-5": "#2b3439",
      "--theme-placeholder": "#859289",
      "--theme-rail-active": "#a7c080",
      "--theme-rail-chip": "#3d484d",
      "--theme-rail-mark": "#7a8478",
      "--theme-rail-mark-hover": "#b7c1b3",
      "--theme-rail-mark-soft": "rgb(122 132 120 / 0.70)",
      "--theme-rail-muted": "#9da9a0",
      "--theme-rail-muted-hover": "#d3c6aa",
      "--theme-rule": "#475258",
      "--theme-rule-soft": "rgb(211 198 170 / 0.10)",
      "--theme-rule-strong": "#5f6b6e",
      "--theme-scrim-bottom": "#232a2e",
      "--theme-scrim-bottom-alt": "#3d484d",
      "--theme-scrim-top": "#232a2e",
      "--theme-scrim-top-alt": "#343f44",
      "--theme-selection-soft": "rgb(167 192 128 / 0.26)",
      "--theme-shadow": "rgb(0 0 0 / 0.54)",
      "--theme-shadow-2xl": "rgb(0 0 0 / 0.26)",
      "--theme-shadow-lg": "rgb(0 0 0 / 0.78)",
      "--theme-shadow-sm": "rgb(0 0 0 / 0.38)",
      "--theme-shadow-soft": "rgb(0 0 0 / 0.18)",
      "--theme-shadow-xl": "rgb(0 0 0 / 0.88)",
      "--theme-sky": "#7fbbb3",
      "--theme-sky-fill": "rgb(127 187 179 / 0.14)",
      "--theme-sky-ink": "rgb(183 214 210 / 0.95)",
      "--theme-sky-ink-strong": "#cfe7e3",
      "--theme-sky-rule": "rgb(127 187 179 / 0.24)",
      "--theme-sky-rule-strong": "rgb(127 187 179 / 0.44)",
      "--theme-sky-soft": "rgb(127 187 179 / 0.14)",
      "--theme-sky-soft-hover": "rgb(127 187 179 / 0.24)",
      "--theme-success": "#a7c080",
      "--theme-success-deep": "rgb(66 80 56 / 0.35)",
      "--theme-success-deep-icon": "#a7c080",
      "--theme-success-deep-ink": "#bccf9b",
      "--theme-success-deep-ink-strong": "#d3e0b6",
      "--theme-success-deep-rule": "rgb(167 192 128 / 0.35)",
      "--theme-success-rule": "rgb(167 192 128 / 0.30)",
      "--theme-success-soft": "rgb(167 192 128 / 0.12)",
      "--theme-surface": "#232a2e",
      "--theme-tint-wash": "rgb(167 192 128 / 0.09)",
      "--theme-tint-wash-strong": "rgb(167 192 128 / 0.17)",
      "--theme-tip-bg": "rgb(45 53 59 / 0.98)",
      "--theme-tip-ink": "#d3c6aa",
      "--theme-tip-rule": "rgb(211 198 170 / 0.14)",
    },
  },
{
    id: "claude",
    label: "Claude",
    scheme: "light",
    swatch: {
      canvas: "#faf9f5",
      surface: "#f4f3ee",
      panel: "#ffffff",
      bubble: "#f0ebd8",
      code: "#ece7d8",
      ink: "#141413",
      muted: "#706961",
      accent: "#d97757",
      rule: "#e3dcce",
    },
    tokens: {
      "--theme-accent": "#d97757",
      "--theme-accent-hover": "#c56445",
      "--theme-accent-ink": "#b8573a",
      "--theme-accent-soft": "rgb(217 119 87 / 0.14)",
      "--theme-amber": "#d97757",
      "--theme-amber-hover": "#c56445",
      "--theme-amber-soft": "rgb(217 119 87 / 0.12)",
      "--theme-badge-fill": "rgb(240 235 216 / 0.90)",
      "--theme-badge-ink": "#141413",
      "--theme-badge-rule": "rgb(227 220 206 / 0.80)",
      "--theme-bubble-ai": "#ffffff",
      "--theme-bubble-ink": "#141413",
      "--theme-bubble-rule": "#e3dcce",
      "--theme-bubble-user": "#f0ebd8",
      "--theme-canvas": "#faf9f5",
      "--theme-canvas-alt": "#f3efe6",
      "--theme-canvas-deep": "#ffffff",
      "--theme-canvas-far": "#e8e2d4",
      "--theme-code": "#ece7d8",
      "--theme-code-chip": "#e2dccf",
      "--theme-code-chip-hover": "#d7d0c2",
      "--theme-code-chip-ink": "#d97757",
      "--theme-code-ink": "#141413",
      "--theme-code-ink-muted": "#706961",
      "--theme-code-rule": "#e3dcce",
      "--theme-code-toolbar": "#e6e0d2",
      "--theme-danger": "#d92d20",
      "--theme-danger-deep": "rgb(254 226 226 / 0.70)",
      "--theme-danger-deep-ink": "#991b1b",
      "--theme-danger-deep-rule": "rgb(153 27 27 / 0.85)",
      "--theme-danger-glow": "rgb(217 45 32 / 0.35)",
      "--theme-danger-hover": "#b42318",
      "--theme-danger-ink": "#a8201a",
      "--theme-danger-rule": "rgb(180 35 24 / 0.85)",
      "--theme-danger-rule-quiet": "#a8201a",
      "--theme-danger-soft": "rgb(217 45 32 / 0.06)",
      "--theme-danger-soft-quiet": "rgb(217 45 32 / 0.06)",
      "--theme-diagram-cluster": "rgb(20 20 19 / 0.035)",
      "--theme-diagram-cluster-line": "rgb(20 20 19 / 0.10)",
      "--theme-diagram-line": "#706961",
      "--theme-diagram-node": "#ffffff",
      "--theme-dot": "rgb(20 20 19 / 0.85)",
      "--theme-dot-dim": "rgb(20 20 19 / 0.66)",
      "--theme-dot-soft": "rgb(20 20 19 / 0.70)",
      "--theme-elevated": "#ffffff",
      "--theme-glow": "rgb(217 119 87 / 0.12)",
      "--theme-glow-strong": "rgb(217 119 87 / 0.25)",
      "--theme-ink": "#141413",
      "--theme-ink-cool": "#534f4a",
      "--theme-ink-dim": "#5d5852",
      "--theme-ink-faint": "#706961",
      "--theme-ink-faint-soft": "#5d5852",
      "--theme-ink-ghost": "#a09a90",
      "--theme-ink-inverse": "#ffffff",
      "--theme-ink-muted": "#706961",
      "--theme-ink-note": "#5d5852",
      "--theme-ink-on-accent": "#ffffff",
      "--theme-ink-quiet": "#706961",
      "--theme-ink-soft": "#3b3834",
      "--theme-ink-strong": "#141413",
      "--theme-ink-strong-hover": "rgb(20 20 19 / 0.10)",
      "--theme-ink-subtle": "#8a8479",
      "--theme-ink-trace": "#706961",
      "--theme-input": "rgb(20 20 19 / 0.04)",
      "--theme-input-focus": "rgb(20 20 19 / 0.55)",
      "--theme-input-ink": "#141413",
      "--theme-input-rule": "rgb(20 20 19 / 0.14)",
      "--theme-overlay": "rgb(250 249 245 / 0.98)",
      "--theme-panel": "#ffffff",
      "--theme-panel-2": "#f7f5ef",
      "--theme-panel-3": "#ebd7ce",
      "--theme-panel-4": "#f3eee6",
      "--theme-panel-5": "#fbf9f4",
      "--theme-placeholder": "#8a8479",
      "--theme-rail-active": "#d97757",
      "--theme-rail-chip": "#ece7d8",
      "--theme-rail-mark": "#706961",
      "--theme-rail-mark-hover": "#141413",
      "--theme-rail-mark-soft": "rgb(112 105 97 / 0.70)",
      "--theme-rail-muted": "#706961",
      "--theme-rail-muted-hover": "#141413",
      "--theme-rule": "#e3dcce",
      "--theme-rule-soft": "rgb(20 20 19 / 0.10)",
      "--theme-rule-strong": "#9e9688",
      "--theme-scrim": "rgb(20 20 19 / 0.45)",
      "--theme-scrim-bottom": "#faf9f5",
      "--theme-scrim-bottom-alt": "#e8e2d4",
      "--theme-scrim-soft": "rgb(20 20 19 / 0.32)",
      "--theme-scrim-top": "#faf9f5",
      "--theme-scrim-top-alt": "#f3efe6",
      "--theme-selection-soft": "rgb(217 119 87 / 0.22)",
      "--theme-selection-soft-alt": "rgb(112 105 97 / 0.25)",
      "--theme-shadow": "rgb(20 20 19 / 0.20)",
      "--theme-shadow-2xl": "rgb(20 20 19 / 0.10)",
      "--theme-shadow-banner": "rgb(20 20 19 / 0.12)",
      "--theme-shadow-lg": "rgb(20 20 19 / 0.26)",
      "--theme-shadow-sm": "rgb(20 20 19 / 0.14)",
      "--theme-shadow-soft": "rgb(20 20 19 / 0.08)",
      "--theme-shadow-xl": "rgb(20 20 19 / 0.32)",
      "--theme-shadow-xs": "rgb(20 20 19 / 0.12)",
      "--theme-sky": "#6a9bcc",
      "--theme-sky-fill": "rgb(106 155 204 / 0.14)",
      "--theme-sky-ink": "#4a7ba8",
      "--theme-sky-ink-strong": "#2a5b88",
      "--theme-sky-rule": "rgb(106 155 204 / 0.30)",
      "--theme-sky-rule-strong": "rgb(106 155 204 / 0.45)",
      "--theme-sky-soft": "rgb(106 155 204 / 0.12)",
      "--theme-sky-soft-hover": "rgb(106 155 204 / 0.20)",
      "--theme-stroke-ink": "rgb(20 20 19 / 0.55)",
      "--theme-success": "#788c5d",
      "--theme-success-deep": "rgb(220 252 231 / 0.70)",
      "--theme-success-deep-icon": "#047857",
      "--theme-success-deep-ink": "#065f46",
      "--theme-success-deep-ink-strong": "#064e3b",
      "--theme-success-deep-rule": "rgb(6 95 70 / 0.75)",
      "--theme-success-rule": "rgb(120 140 93 / 0.85)",
      "--theme-success-soft": "rgb(120 140 93 / 0.10)",
      "--theme-surface": "#f4f3ee",
      "--theme-sweep": "rgb(20 20 19 / 1)",
      "--theme-sweep-dim": "rgb(20 20 19 / 0.20)",
      "--theme-table-head": "#f0ebd8",
      "--theme-thought-ink": "#706961",
      "--theme-tint-wash": "rgb(217 119 87 / 0.08)",
      "--theme-tint-wash-strong": "rgb(217 119 87 / 0.22)",
      "--theme-tip-bg": "rgb(250 249 245 / 0.98)",
      "--theme-tip-ink": "#141413",
      "--theme-tip-rule": "rgb(20 20 19 / 0.12)",
    },
  },
  {
    id: "virus",
    label: "Virus",
    scheme: "dark",
    swatch: {
      canvas: "#080d0a",
      surface: "#101713",
      panel: "#15201a",
      bubble: "#1b2921",
      code: "#121d17",
      ink: "#e3f6ec",
      muted: "#587865",
      accent: "#00e676",
      rule: "#1e3326",
    },
    tokens: {
      "--theme-accent": "#00e676",
      "--theme-accent-hover": "#00c853",
      "--theme-accent-ink": "#69f0ae",
      "--theme-accent-soft": "rgb(0 230 118 / 0.15)",
      "--theme-amber": "#ff9100",
      "--theme-amber-hover": "#ffab40",
      "--theme-amber-soft": "rgb(255 145 0 / 0.15)",
      "--theme-badge-fill": "rgb(27 41 33 / 0.90)",
      "--theme-badge-ink": "#e3f6ec",
      "--theme-badge-rule": "rgb(30 51 38 / 0.80)",
      "--theme-bubble-ai": "#121d17",
      "--theme-bubble-ink": "#e3f6ec",
      "--theme-bubble-rule": "#1e3326",
      "--theme-bubble-user": "#1b2921",
      "--theme-canvas": "#080d0a",
      "--theme-canvas-alt": "#0c140f",
      "--theme-canvas-deep": "#050806",
      "--theme-canvas-far": "#111c16",
      "--theme-code": "#121d17",
      "--theme-code-chip": "#1a2920",
      "--theme-code-chip-hover": "#22362a",
      "--theme-code-chip-ink": "#00e676",
      "--theme-code-ink": "#e3f6ec",
      "--theme-code-ink-muted": "#587865",
      "--theme-code-rule": "#1e3326",
      "--theme-code-toolbar": "#16241c",
      "--theme-danger": "#ff1744",
      "--theme-danger-deep": "rgb(255 23 68 / 0.20)",
      "--theme-danger-deep-ink": "#ff8a80",
      "--theme-danger-deep-rule": "rgb(255 23 68 / 0.60)",
      "--theme-danger-glow": "rgb(255 23 68 / 0.40)",
      "--theme-danger-hover": "#ff5252",
      "--theme-danger-ink": "#ff5252",
      "--theme-danger-rule": "rgb(255 23 68 / 0.50)",
      "--theme-danger-rule-quiet": "#ff1744",
      "--theme-danger-soft": "rgb(255 23 68 / 0.10)",
      "--theme-danger-soft-quiet": "rgb(255 23 68 / 0.10)",
      "--theme-diagram-cluster": "rgb(0 230 118 / 0.05)",
      "--theme-diagram-cluster-line": "rgb(0 230 118 / 0.20)",
      "--theme-diagram-line": "#587865",
      "--theme-diagram-node": "#15201a",
      "--theme-dot": "rgb(0 230 118 / 0.85)",
      "--theme-dot-dim": "rgb(0 230 118 / 0.50)",
      "--theme-dot-soft": "rgb(0 230 118 / 0.30)",
      "--theme-elevated": "#15201a",
      "--theme-glow": "rgb(0 230 118 / 0.18)",
      "--theme-glow-strong": "rgb(0 230 118 / 0.35)",
      "--theme-ink": "#e3f6ec",
      "--theme-ink-cool": "#b0d8c2",
      "--theme-ink-dim": "#8ebf9f",
      "--theme-ink-faint": "#587865",
      "--theme-ink-faint-soft": "#446150",
      "--theme-ink-ghost": "#324a3c",
      "--theme-ink-inverse": "#080d0a",
      "--theme-ink-muted": "#587865",
      "--theme-ink-note": "#8ebf9f",
      "--theme-ink-on-accent": "#080d0a",
      "--theme-ink-quiet": "#587865",
      "--theme-ink-soft": "#b0d8c2",
      "--theme-ink-strong": "#ffffff",
      "--theme-ink-strong-hover": "rgb(227 246 236 / 0.12)",
      "--theme-ink-subtle": "#446150",
      "--theme-ink-trace": "#587865",
      "--theme-input": "rgb(0 230 118 / 0.06)",
      "--theme-input-focus": "rgb(0 230 118 / 0.20)",
      "--theme-input-ink": "#e3f6ec",
      "--theme-input-rule": "rgb(0 230 118 / 0.25)",
      "--theme-overlay": "rgb(8 13 10 / 0.95)",
      "--theme-panel": "#15201a",
      "--theme-panel-2": "#1a2820",
      "--theme-panel-3": "#22352a",
      "--theme-panel-4": "#121e17",
      "--theme-panel-5": "#0d1510",
      "--theme-placeholder": "#446150",
      "--theme-rail-active": "#00e676",
      "--theme-rail-chip": "#1a2920",
      "--theme-rail-mark": "#587865",
      "--theme-rail-mark-hover": "#e3f6ec",
      "--theme-rail-mark-soft": "rgb(88 120 101 / 0.70)",
      "--theme-rail-muted": "#587865",
      "--theme-rail-muted-hover": "#e3f6ec",
      "--theme-rule": "#1e3326",
      "--theme-rule-soft": "rgb(0 230 118 / 0.12)",
      "--theme-rule-strong": "#2a4a37",
      "--theme-scrim": "rgb(0 0 0 / 0.75)",
      "--theme-scrim-bottom": "#080d0a",
      "--theme-scrim-bottom-alt": "#111c16",
      "--theme-scrim-soft": "rgb(0 0 0 / 0.50)",
      "--theme-scrim-top": "#080d0a",
      "--theme-scrim-top-alt": "#0c140f",
      "--theme-selection-soft": "rgb(0 230 118 / 0.25)",
      "--theme-selection-soft-alt": "rgb(0 229 255 / 0.20)",
      "--theme-shadow": "rgb(0 0 0 / 0.50)",
      "--theme-shadow-2xl": "rgb(0 0 0 / 0.80)",
      "--theme-shadow-banner": "rgb(0 0 0 / 0.60)",
      "--theme-shadow-lg": "rgb(0 0 0 / 0.65)",
      "--theme-shadow-sm": "rgb(0 0 0 / 0.35)",
      "--theme-shadow-soft": "rgb(0 0 0 / 0.25)",
      "--theme-shadow-xl": "rgb(0 0 0 / 0.75)",
      "--theme-shadow-xs": "rgb(0 0 0 / 0.30)",
      "--theme-sky": "#00e5ff",
      "--theme-sky-fill": "rgb(0 229 255 / 0.15)",
      "--theme-sky-ink": "#18ffff",
      "--theme-sky-ink-strong": "#84ffff",
      "--theme-sky-rule": "rgb(0 229 255 / 0.35)",
      "--theme-sky-rule-strong": "rgb(0 229 255 / 0.50)",
      "--theme-sky-soft": "rgb(0 229 255 / 0.12)",
      "--theme-sky-soft-hover": "rgb(0 229 255 / 0.22)",
      "--theme-stroke-ink": "rgb(0 230 118 / 0.40)",
      "--theme-success": "#00e676",
      "--theme-success-deep": "rgb(0 230 118 / 0.18)",
      "--theme-success-deep-icon": "#69f0ae",
      "--theme-success-deep-ink": "#b9f6ca",
      "--theme-success-deep-ink-strong": "#ffffff",
      "--theme-success-deep-rule": "rgb(0 230 118 / 0.50)",
      "--theme-success-rule": "rgb(0 230 118 / 0.60)",
      "--theme-success-soft": "rgb(0 230 118 / 0.12)",
      "--theme-surface": "#101713",
      "--theme-sweep": "rgb(0 230 118 / 1)",
      "--theme-sweep-dim": "rgb(0 230 118 / 0.25)",
      "--theme-table-head": "#121d17",
      "--theme-thought-ink": "#8ebf9f",
      "--theme-tint-wash": "rgb(0 230 118 / 0.08)",
      "--theme-tint-wash-strong": "rgb(0 230 118 / 0.22)",
      "--theme-tip-bg": "rgb(16 23 19 / 0.98)",
      "--theme-tip-ink": "#e3f6ec",
      "--theme-tip-rule": "rgb(0 230 118 / 0.20)",
    },
  },
  
] as const satisfies readonly ThemeDefinition[];

export type ThemeId = (typeof THEMES)[number]["id"];

export const DEFAULT_THEME: ThemeId = "dark";

/** Attribute on <html> that selects the palette. */
export const THEME_ATTRIBUTE = "data-theme";

/**
 * Matches the repo's `nova_*_v1` key convention. `clearAllChats()` and
 * `clearClientCaches()` only remove `nova_messages_v1_*`, `nova_files_v1_*` and
 * `nova-edit-branches:` keys, so a theme survives both.
 */
export const THEME_STORAGE_KEY = "nova_theme_v1";

/** Cross-tab sync channel. Mirrors `MAINTENANCE_CHANNEL` in lib/maintenance-client.ts. */
export const THEME_CHANNEL = "nova-theme";

/** In-tab event bus for zero-latency component sync. */
const THEME_CHANGE_EVENT = "nova-theme-change";

const THEME_IDS: readonly string[] = THEMES.map((theme) => theme.id);
const THEME_ID_SET: ReadonlySet<string> = new Set(THEME_IDS);

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === "string" && THEME_ID_SET.has(value);
}

export function getThemeDefinition(id: string): ThemeDefinition | null {
  return THEMES.find((theme) => theme.id === id) ?? null;
}

/**
 * Reads the stored theme, whitelisting against `THEMES` so a stale or
 * hand-edited value falls back to the default — the same guard
 * `getServerMode()` in lib/paid-tier.ts applies.
 */
export function getTheme(): string {
  if (typeof window === "undefined") return DEFAULT_THEME;
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (isThemeId(stored)) return stored;
    return DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

/** No-ops on an unknown id, and never throws in private-mode browsers. */
export function setTheme(id: string): boolean {
  if (typeof window === "undefined") return false;
  if (!isThemeId(id)) return false;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, id);
  } catch {
    // Storage unavailable; the DOM change in applyTheme() still lands.
  }
  return true;
}

/**
 * The per-theme values the pre-paint script needs, in registry order.
 */
type ThemeRuntimeEntry = {
  id: string;
  scheme: ThemeScheme;
  canvas: string;
  /** Normalised to full `--theme-*` names so the inline script can assign directly. */
  tokens: Record<string, string>;
};

const THEME_RUNTIME: readonly ThemeRuntimeEntry[] = THEMES.map((theme) => ({
  id: theme.id,
  scheme: theme.scheme,
  canvas: theme.swatch.canvas,
  tokens: normalizeTokens(theme.tokens),
}));

/** `accent` → `--theme-accent`; an already-prefixed key is left alone. */
function normalizeTokens(tokens: ThemeTokens): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(tokens)) {
    out[key.startsWith("--") ? key : `--theme-${key}`] = value;
  }
  return out;
}

/** Every `--theme-*` name any theme declares, so stale ones can be cleared. */
const ALL_THEME_TOKENS: readonly string[] = Array.from(
  new Set(THEME_RUNTIME.flatMap((entry) => Object.keys(entry.tokens)))
);

const SWITCHING_ATTRIBUTE = "data-theme-switching";

/** Backstop on top of the real cross-fade length, in ms. */
const SWITCH_WINDOW_PADDING_MS = 160;

let switchWindowTimer: number | null = null;

function parseDurationToMs(value: string): number {
  const trimmed = value.trim();
  const num = Number.parseFloat(trimmed);
  if (!Number.isFinite(num)) return 0;
  return trimmed.endsWith("ms") ? num : num * 1000;
}

/**
 * Arms `data-theme-switching` for the length of the cross-fade.
 */
function armSwitchWindow(): void {
  const root = document.documentElement;

  const declared = window
    .getComputedStyle(root)
    .transitionDuration.split(",")
    .map(parseDurationToMs)
    .reduce((max, duration) => Math.max(max, duration), 0);

  if (declared <= 0) {
    if (switchWindowTimer !== null) {
      window.clearTimeout(switchWindowTimer);
      switchWindowTimer = null;
    }
    root.removeAttribute(SWITCHING_ATTRIBUTE);
    return;
  }

  root.setAttribute(SWITCHING_ATTRIBUTE, "");
  if (switchWindowTimer !== null) window.clearTimeout(switchWindowTimer);

  const windowMs = Math.max(declared + SWITCH_WINDOW_PADDING_MS, 200);
  switchWindowTimer = window.setTimeout(() => {
    root.removeAttribute(SWITCHING_ATTRIBUTE);
    switchWindowTimer = null;
  }, windowMs);
}

/**
 * Points <html> at `id`, writes that theme's tokens, and keeps mobile browser
 * chrome in step.
 *
 * Every `--theme-*` name the registry knows about is written on each switch,
 * including clearing the ones this theme does not declare. Without that, a
 * token a theme omits would keep the previous theme's value and leak across.
 */
export function applyTheme(id: string): void {
  if (typeof document === "undefined") return;
  if (!isThemeId(id)) return;

  const entry = THEME_RUNTIME[THEME_IDS.indexOf(id)];
  if (!entry) return;

  const root = document.documentElement;
  armSwitchWindow();
  root.setAttribute(THEME_ATTRIBUTE, entry.id);
  root.style.colorScheme = entry.scheme;

  for (const token of ALL_THEME_TOKENS) {
    if (token in entry.tokens) root.style.setProperty(token, entry.tokens[token]);
    else root.style.removeProperty(token);
  }

  const metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  for (const meta of metas) {
    meta.setAttribute("content", entry.canvas);
  }
}

/**
 * Pre-paint source. Inlined into <head> so `data-theme` and the theme's tokens
 * are on <html> before the browser paints the first frame. Without this the
 * stored theme would only apply after hydration, flashing the default palette.
 */
function themeInitScriptSource(): string {
  const entries = JSON.stringify(
    THEME_RUNTIME.map((entry) => [entry.id, entry.scheme, entry.canvas, entry.tokens])
  );
  const allTokens = JSON.stringify(ALL_THEME_TOKENS);
  const fallbackIndex = Math.max(0, THEME_IDS.indexOf(DEFAULT_THEME));
  return (
    "(function(){try{" +
    "var t=" +
    entries +
    ",k=" +
    JSON.stringify(THEME_STORAGE_KEY) +
    ",a=" +
    JSON.stringify(THEME_ATTRIBUTE) +
    ",n=" +
    allTokens +
    ";" +
    "var s=null;try{s=localStorage.getItem(k)}catch(x){}" +
    "var i=t.map(function(e){return e[0]}).indexOf(s);if(i<0)i=" +
    fallbackIndex +
    ";" +
    "var d=document.documentElement,e=t[i],v=e[3];" +
    "d.setAttribute(a,e[0]);d.style.colorScheme=e[1];" +
    "for(var f=0;f<n.length;f++){var p=n[f];" +
    "if(Object.prototype.hasOwnProperty.call(v,p)){d.style.setProperty(p,v[p])}" +
    "else{d.style.removeProperty(p)}}" +
    'var m=document.querySelectorAll(\'meta[name="theme-color"]\');' +
    "for(var b=0;b<m.length;b++){m[b].setAttribute('content',e[2])}" +
    "}catch(e){}})();"
  );
}

export const THEME_INIT_SCRIPT = themeInitScriptSource();

export type UseThemeResult = {
  theme: string;
  setTheme: (id: string) => void;
  themes: readonly ThemeDefinition[];
};

let broadcastChannel: BroadcastChannel | null = null;

function getBroadcastChannel(): BroadcastChannel | null {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return null;
  if (!broadcastChannel) {
    try {
      broadcastChannel = new BroadcastChannel(THEME_CHANNEL);
    } catch {
      return null;
    }
  }
  return broadcastChannel;
}

export function closeThemeChannel(): void {
  if (broadcastChannel) {
    try {
      broadcastChannel.close();
    } catch {
      // ignore
    }
    broadcastChannel = null;
  }
}

/**
 * Subscribes `useSyncExternalStore` to local event updates, cross-tab storage
 * events, and BroadcastChannel messages.
 */
function subscribeTheme(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};

  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === THEME_STORAGE_KEY) {
      callback();
    }
  };

  const onCustomEvent = () => callback();

  window.addEventListener("storage", onStorage);
  window.addEventListener(THEME_CHANGE_EVENT, onCustomEvent);

  const channel = getBroadcastChannel();
  if (channel) {
    channel.addEventListener("message", onCustomEvent);
  }

  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(THEME_CHANGE_EVENT, onCustomEvent);
    if (channel) {
      channel.removeEventListener("message", onCustomEvent);
    }
  };
}

function getThemeSnapshot(): string {
  return getTheme();
}

function getServerThemeSnapshot(): string {
  return DEFAULT_THEME;
}

/**
 * SSR-safe theme hook powered by React 18 `useSyncExternalStore`.
 */
export function useTheme(): UseThemeResult {
  const theme = useSyncExternalStore(
    subscribeTheme,
    getThemeSnapshot,
    getServerThemeSnapshot
  );

  // Re-applies data-theme on client mount / updates to protect against Dev Mode StrictMode remounts.
  useLayoutEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const select = useCallback((id: string) => {
    if (!isThemeId(id)) return;
    setTheme(id);
    applyTheme(id);

    // Notify other components in the same tab immediately
    window.dispatchEvent(new Event(THEME_CHANGE_EVENT));

    // Broadcast across tabs
    const channel = getBroadcastChannel();
    if (channel) {
      try {
        channel.postMessage(id);
      } catch {
        // ignore
      }
    }
  }, []);

  return { theme, setTheme: select, themes: THEMES };
}
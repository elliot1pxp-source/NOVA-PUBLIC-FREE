"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { Check, LockKeyhole, Sun, SunDim } from "lucide-react";
import { cn } from "@/lib/utils";
import { useFocusTrap } from "@/lib/use-focus-trap";
import { getThemeBacklightEnabled, hasPaidThemeAccess, isFreeTheme, setThemeBacklightEnabled, useTheme, type ThemeDefinition } from "@/lib/theme";
import { openPaidTierDialog } from "@/lib/paid-tier";

type Props = {
  open: boolean;
  onClose: () => void;
  /** The button the panel is anchored to. Measured on open and on every scroll/resize. */
  anchorRef: React.RefObject<HTMLElement | null>;
  className?: string;
  /** Optional so a caller can wire `aria-controls` on its trigger to this panel. */
  id?: string;
};

const PANEL_WIDTH = 268;
const ANCHOR_GAP = 8;
const VIEWPORT_MARGIN = 8;
const FALLBACK_HEIGHT = 310;

/**
 * `originX` / `originY` are the transform-origin on the panel, measured from
 * the trigger so the panel scales out of the button rather than out of its own
 * centre. `fromY` is the starting travel offset, signed by which side of the
 * trigger the panel landed on.
 */
type Placement = {
  left: number;
  top: number;
  originX: number;
  originY: string;
  fromY: number;
};

/**
 * Registry-driven theme picker rendered as a floating window.
 *
 * It owns no theme state of its own — `useTheme()` is the single source of truth
 * — and it hardcodes no theme ids, labels or colours, so a new entry in
 * `THEMES` shows up here as a new row with no change to this file.
 *
 * The panel is portalled to `document.body` and positioned from the trigger's
 * `getBoundingClientRect()`. An absolutely-positioned dropdown inside the
 * sidebar would be clipped by the sidebar's `overflow-hidden` inner wrapper,
 * which is a recurring bug class in this repo (see nova-ui-motion).
 */
export function ThemeSwitcher({ open, onClose, anchorRef, className, id }: Props) {
  const { theme, setTheme, themes } = useTheme();
  const orderedThemes = [
    ...themes.filter((entry) => entry.id === "dark" || entry.id === "light"),
    ...themes.filter((entry) => entry.id === "cyberpunk"),
    ...themes.filter((entry) => entry.id !== "dark" && entry.id !== "light" && entry.id !== "cyberpunk"),
  ];
  const isPaid = hasPaidThemeAccess();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const generatedId = useId();
  const panelId = id ?? generatedId;
  const [mounted, setMounted] = useState(false);
  const [placement, setPlacement] = useState<Placement | null>(null);
  const [cursorId, setCursorId] = useState(theme);
  const [backlightEnabled, setBacklightEnabled] = useState(true);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    setBacklightEnabled(getThemeBacklightEnabled());
  }, []);

  // Hooks run before the early return below, so these stay unconditional.
  useFocusTrap(panelRef, open && mounted);

  useEffect(() => {
    if (open) setCursorId(theme);
  }, [open, theme]);

  useEffect(() => {
    if (!open || !mounted) return;
    // `useFocusTrap` lands focus on the first focusable node, which is only the
    // right option when the applied theme happens to come first in the
    // registry. Re-home it on the applied option; `onFocus` keeps the roving
    // cursor in step from there.
    panelRef.current
      ?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')
      ?.focus();
  }, [open, mounted]);

  const place = useCallback(() => {
    const anchor = anchorRef.current;
    const panel = panelRef.current;
    if (!anchor || !panel) return;

    const rect = anchor.getBoundingClientRect();
    const height = panel.offsetHeight || FALLBACK_HEIGHT;

    // Prefer opening above the trigger (it lives in the footer), and flip below
    // when there is not enough room above.
    let top = rect.top - ANCHOR_GAP - height;
    let side: "above" | "below" = "above";
    if (top < VIEWPORT_MARGIN) {
      top = Math.min(rect.bottom + ANCHOR_GAP, window.innerHeight - height - VIEWPORT_MARGIN);
      side = "below";
    }

    const left = Math.min(
      Math.max(VIEWPORT_MARGIN, rect.left),
      Math.max(VIEWPORT_MARGIN, window.innerWidth - PANEL_WIDTH - VIEWPORT_MARGIN)
    );

    // Anchor the transform-origin to the trigger: the point on the panel edge
    // nearest the button's centre, so the panel grows off the button instead of
    // scaling out of its own middle. Clamped so a flush-edge trigger still
    // yields a valid origin rather than one outside the panel.
    const originX = Math.min(
      PANEL_WIDTH,
      Math.max(0, rect.left + rect.width / 2 - left)
    );
    // Above the trigger the panel rises into place, so it starts a little low;
    // below the trigger it descends, so it starts a little high.
    const originY = side === "above" ? "100%" : "0%";
    const fromY = side === "above" ? 6 : -6;

    // Capture-phase scroll fires for every scrollable descendant, including the
    // message list behind the panel, so bail out when nothing actually moved
    // instead of re-rendering on every frame.
    setPlacement((current) =>
      current &&
      current.left === left &&
      current.top === top &&
      current.originX === originX &&
      current.originY === originY &&
      current.fromY === fromY
        ? current
        : { left, top, originX, originY, fromY }
    );
  }, [anchorRef]);

  // Measured after the first paint-free layout pass so the panel never appears
  // at the wrong offset. `visibility: hidden` still generates a box, so the
  // height used above is the real one.
  useLayoutEffect(() => {
    if (!open) {
      setPlacement(null);
      return;
    }
    place();
  }, [open, place, themes.length]);

  useEffect(() => {
    if (!open) return;

    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        place();
      });
    };

    // Capture phase so the drawer scrolling underneath cannot swallow these.
    window.addEventListener("scroll", schedule, { capture: true, passive: true });
    window.addEventListener("resize", schedule);

    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule, { capture: true });
      window.removeEventListener("resize", schedule);
    };
  }, [open, place]);

  useEffect(() => {
    if (!open) return;

    // Capture-phase pointerdown, matching components/tooltip-dismissal.tsx: a
    // click on the trigger itself is handled by the trigger, so only close when
    // the press landed outside both the panel and its anchor.
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (panelRef.current?.contains(target)) return;
      if (anchorRef.current?.contains(target)) return;
      onClose();
    };

    document.addEventListener("pointerdown", handlePointerDown, true);
    return () => document.removeEventListener("pointerdown", handlePointerDown, true);
  }, [open, onClose, anchorRef]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open || !mounted) return null;

  // Arrow keys move the *cursor* only. Browsing a swatch must not repaint the
  // page; Enter or a click applies.
  const focusOption = (id: string) => {
    setCursorId(id);
    panelRef.current?.querySelector<HTMLElement>(`[data-theme-option="${id}"]`)?.focus();
  };

  const moveCursor = (delta: number) => {
    const index = orderedThemes.findIndex((entry) => entry.id === cursorId);
    const next = orderedThemes[(index + delta + orderedThemes.length) % orderedThemes.length];
    if (next) focusOption(next.id);
  };

  const onPanelKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    switch (event.key) {
      case "ArrowDown":
      case "ArrowRight":
        event.preventDefault();
        moveCursor(1);
        break;
      case "ArrowUp":
      case "ArrowLeft":
        event.preventDefault();
        moveCursor(-1);
        break;
      case "Home":
        event.preventDefault();
        focusOption(orderedThemes[0]?.id ?? theme);
        break;
      case "End":
        event.preventDefault();
        focusOption(orderedThemes[orderedThemes.length - 1]?.id ?? theme);
        break;
      default:
        break;
    }
  };

  return createPortal(
    <div
      ref={panelRef}
      id={panelId}
      role="dialog"
      aria-label="Theme selection"
      style={{
        left: placement?.left ?? 0,
        top: placement?.top ?? 0,
        width: PANEL_WIDTH,
        maxHeight: "calc(100dvh - 16px)",
        // Laid out but not yet painted: `place()` runs in a layout effect above.
        visibility: placement ? "visible" : "hidden",
        "--theme-panel-origin-x": `${placement?.originX ?? PANEL_WIDTH / 2}px`,
        "--theme-panel-origin-y": placement?.originY ?? "100%",
        "--theme-panel-from-y": `${placement?.fromY ?? 6}px`,
      } as CSSProperties}
      className={cn(
        "t-panel-2 t-rule-soft t-shadow-lg fixed z-[60] flex flex-col overflow-hidden rounded-2xl p-1.5 theme-panel-in",
        className
      )}
    >
      <div className="px-2.5 pt-1.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.16em] t-ink-faint select-none">
        Theme
      </div>
      <div role="radiogroup" aria-label="Theme" onKeyDown={onPanelKeyDown} className="min-h-0 overflow-y-auto overscroll-contain">
        {orderedThemes.map((entry) => (
          <ThemeOption
            key={entry.id}
            entry={entry}
            applied={entry.id === theme}
            locked={!isPaid && !isFreeTheme(entry.id)}
            tabbable={entry.id === cursorId}
            onFocus={() => setCursorId(entry.id)}
            onSelect={() => {
              setCursorId(entry.id);
              if (!isPaid && !isFreeTheme(entry.id)) {
                onClose();
                openPaidTierDialog();
                return;
              }
              setTheme(entry.id);
            }}
          />
        ))}
      </div>
      <div className="mt-1 shrink-0 border-t t-rule-soft pt-1">
        <button
          type="button"
          role="switch"
          aria-checked={backlightEnabled}
          onClick={() => {
            const next = !backlightEnabled;
            setBacklightEnabled(next);
            setThemeBacklightEnabled(next);
          }}
          className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-[color-mix(in_srgb,var(--theme-ink)_8%,transparent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-accent)]"
        >
          {backlightEnabled ? <Sun className="h-4 w-4 shrink-0 t-ink-muted" aria-hidden="true" /> : <SunDim className="h-4 w-4 shrink-0 t-ink-muted" aria-hidden="true" />}
          <span className="min-w-0 flex-1 text-xs font-medium t-ink-soft">Backlight</span>
          <span className={cn("relative h-[18px] w-8 shrink-0 rounded-full border transition-colors", backlightEnabled ? "border-[var(--theme-accent)] bg-[var(--theme-accent)]" : "t-rule-soft bg-[color-mix(in_srgb,var(--theme-ink)_12%,transparent)]")}>
            <span className={cn("absolute top-0.5 h-3 w-3 rounded-full bg-white shadow-sm transition-transform", backlightEnabled ? "translate-x-[17px]" : "translate-x-0.5")} />
          </span>
        </button>
      </div>
    </div>,
    document.body
  );
}

function previewVars(entry: ThemeDefinition): CSSProperties {
  const s = entry.swatch;
  return {
    "--preview-canvas": s.canvas,
    "--preview-surface": s.surface,
    "--preview-panel": s.panel,
    "--preview-bubble": s.bubble,
    "--preview-code": s.code,
    "--preview-ink": s.ink,
    "--preview-muted": s.muted,
    "--preview-accent": s.accent,
    "--preview-rule": s.rule,
  } as CSSProperties;
}

function ThemeOption({
  entry,
  applied,
  locked,
  tabbable,
  onFocus,
  onSelect,
}: {
  entry: ThemeDefinition;
  applied: boolean;
  locked: boolean;
  tabbable: boolean;
  onFocus: () => void;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={applied}
      aria-disabled={locked}
      data-theme-option={entry.id}
      tabIndex={tabbable ? 0 : -1}
      onFocus={onFocus}
      onClick={onSelect}
      className={cn(
        "w-full flex items-center gap-2.5 px-2 py-2 rounded-xl text-xs transition-colors text-left",
        applied ? "t-active t-ink-strong" : "t-ink-soft hover:bg-[color-mix(in_srgb,var(--theme-ink)_10%,transparent)] hover:text-[var(--theme-ink-strong)]",
        locked && "opacity-80"
      )}
    >
      <span className="t-preview h-8 w-12" style={previewVars(entry)} aria-hidden="true">
        <span className="t-preview__rail" />
        <span className="t-preview__accent" />
        <span className="t-preview__ink" />
        <span className="t-preview__muted" />
        <span className="t-preview__bubble" />
        <span className="t-preview__bubble t-preview__bubble--ai" />
        <span className="t-preview__code" />
      </span>

      <span className="min-w-0 flex-1">
        <span className="truncate font-medium">{entry.label}</span>
      </span>

      {locked ? <LockKeyhole className="w-3.5 h-3.5 shrink-0 t-ink-muted" /> : applied && <Check className="w-3.5 h-3.5 shrink-0 t-ink-muted" />}
    </button>
  );
}

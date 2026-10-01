"use client";

import { useContext, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { getThemeDefinition, useTheme } from "@/lib/theme";

import { StreamingContext } from "./chat-message";

type Props = {
  code: string;
};




const UNSAFE_NODE_CHARS = /[()[\]{}:;#=<>|@]/;

/**
 * Mermaid paints its own palette into the SVG, so a CSS theme switch cannot
 * reach it — `.mermaid-output` only re-skins the parts it has `!important`
 * rules for. `themeVariables` therefore has to be fed real colour values read
 * off the live tokens, and mermaid has to be re-initialised on a theme change.
 *
 * The second member of each pair is the literal this component hardcoded before
 * the theme layer existed, used verbatim whenever a token cannot be read (SSR,
 * or `getComputedStyle` throwing). That keeps dark mode byte-identical to the
 * old behaviour.
 */
const DIAGRAM_TOKEN_FALLBACKS = {
  background: "#0d0d0d",
  primaryColor: "#1a1a1e",
  primaryTextColor: "#e8e8e8",
  primaryBorderColor: "#4a6cf7",
  secondaryColor: "#141418",
  tertiaryColor: "#111115",
  edgeLabelBackground: "#0d0d0d",
  lineColor: "#6b7280",
} as const;

/**
 * Resolves once the theme cross-fade on `<html>` has finished.
 *
 * `--theme-*` is registered with `@property`, which is what makes it
 * interpolatable, and `html[data-theme][data-theme-motion]` then transitions it
 * for 180ms. `getComputedStyle` during a transition returns the *interpolated*
 * value, so a read taken from the effect that runs immediately after
 * `applyTheme()` flips `data-theme` sees a colour that is mostly still the old
 * palette. Mermaid bakes `themeVariables` into the SVG at `initialize()` time
 * and only re-reads them when the theme *signature* changes, so that stale
 * value would stick: the diagram would stay dark in light mode while the
 * `.mermaid-output` CSS rules around it tracked the theme.
 *
 * The wait is driven by the transitions themselves rather than by a timer, so it
 * is correct in every case without knowing the duration:
 *
 *   - a normal switch        -> awaits the running `--theme-*` transitions
 *   - `prefers-reduced-motion` (the reduced-motion block sets `transition: none`)
 *                              -> no transitions exist, resolves on the next tick
 *   - before hydration (`data-theme-motion` not yet set by `ThemeBoot`)
 *                              -> no transitions exist, resolves on the next tick
 *   - a switch to the same theme -> nothing transitions, resolves immediately
 *
 * `CSSTransition` is feature-detected; where it is missing we fall back to a
 * delay read from the root's own computed `transition-duration` plus a margin,
 * so the constant below can never drift out of step with the stylesheet.
 */
const THEME_CROSSFADE_FALLBACK_MS = 360;

function fallbackCrossfadeMs(): number {
  if (typeof window === "undefined") return THEME_CROSSFADE_FALLBACK_MS;
  const declared = getComputedStyle(document.documentElement).transitionDuration;
  const longest = declared
    .split(",")
    .map((value) => Number.parseFloat(value))
    .filter((value) => Number.isFinite(value))
    .reduce((max, value) => Math.max(max, value), 0);
  // Seconds -> ms, plus enough slack for the final frame to be committed.
  return Math.max(THEME_CROSSFADE_FALLBACK_MS, Math.round(longest * 1000) + 80);
}

function whenThemeSettled(): Promise<void> {
  if (typeof document === "undefined") return Promise.resolve();
  const root = document.documentElement;
  const canInspect =
    typeof (root as any).getAnimations === "function" && typeof CSSTransition !== "undefined";
  if (!canInspect) {
    return new Promise((resolve) => setTimeout(resolve, fallbackCrossfadeMs()));
  }
  const running = root
    .getAnimations()
    .filter(
      (animation): animation is CSSTransition =>
        animation instanceof CSSTransition && animation.transitionProperty.startsWith("--theme-")
    );
  if (running.length === 0) return Promise.resolve();
  return Promise.all(running.map((animation) => animation.finished.catch(() => undefined))).then(
    () => undefined
  );
}

/** SSR-safe read of a `--theme-*` custom property off `<html>`. */
function readThemeToken(token: string, fallback: string): string {
  if (typeof window === "undefined" || typeof document === "undefined") return fallback;
  try {
    const value = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
    return value || fallback;
  } catch {
    return fallback;
  }
}

function buildDiagramThemeVariables(isDark: boolean) {
  return {
    darkMode: isDark,
    background: readThemeToken("--theme-canvas", DIAGRAM_TOKEN_FALLBACKS.background),
    primaryColor: readThemeToken("--theme-diagram-node", DIAGRAM_TOKEN_FALLBACKS.primaryColor),
    primaryTextColor: readThemeToken("--theme-code-ink", DIAGRAM_TOKEN_FALLBACKS.primaryTextColor),
    primaryBorderColor: readThemeToken("--theme-accent", DIAGRAM_TOKEN_FALLBACKS.primaryBorderColor),
    secondaryColor: readThemeToken("--theme-panel-4", DIAGRAM_TOKEN_FALLBACKS.secondaryColor),
    tertiaryColor: readThemeToken("--theme-code", DIAGRAM_TOKEN_FALLBACKS.tertiaryColor),
    fontFamily: "Inter, sans-serif",
    fontSize: "11px",
    roundRadius: 8,
    edgeLabelBackground: readThemeToken("--theme-canvas", DIAGRAM_TOKEN_FALLBACKS.edgeLabelBackground),
    lineColor: readThemeToken("--theme-diagram-line", DIAGRAM_TOKEN_FALLBACKS.lineColor),
  };
}

const FLOWCHART_HEADER = /^(flowchart|graph)\b/i;
const VALID_DIRECTIONS = ["tb", "td", "bt", "rl", "lr"];

const stripFences = (raw: string): string => {
  const code = raw.trim();
  const fence = code.match(/^```(?:mermaid)?\s*\n([\s\S]*?)(?:\n```)?$/i);
  return fence ? fence[1].trim() : code;
};

const isFlowchart = (raw: string): boolean =>
  FLOWCHART_HEADER.test(stripFences(raw).split("\n", 1)[0].trim().toLowerCase());

const quoteLabel = (s: string): string => {
  const t = s.trim();
  if (!t) return t;
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return t;
  }
  return `"${t.replace(/"/g, "&quot;")}"`;
};


function sanitizeMermaidCode(raw: string): string {
  const code = stripFences(raw);
  const firstLine = code.split("\n", 1)[0].trim().toLowerCase();
  if (!FLOWCHART_HEADER.test(firstLine)) return raw;

  const quoteInner = (inner: string): string => {
    const t = inner.trim();
    if (!t) return inner;
    if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
      return inner;
    }
    
    if (t.startsWith("[") || t.startsWith("(") || t.startsWith("{")) return inner;
    if (UNSAFE_NODE_CHARS.test(t)) {
      if (t.includes('"') && !t.includes("'")) return `'${t}'`;
      if (t.includes("'") && !t.includes('"')) return `"${t}"`;
      return `"${t.replace(/"/g, "&quot;")}"`;
    }
    return inner;
  };

  const out = code
    .split("\n")
    .map((line) => {
      let l = line.replace(
        /(\b[A-Za-z_][\w-]*\s*)(\[)([^\]\n]*?)(\])/g,
        (_m, id, open, inner, close) => id + open + quoteInner(inner) + close
      );
      l = l.replace(
        /(\b[A-Za-z_][\w-]*\s*)(\{)([^\}\n]*?)(\})/g,
        (_m, id, open, inner, close) => id + open + quoteInner(inner) + close
      );
      l = l.replace(
        /(\b[A-Za-z_][\w-]*\s*)(\()([^)\n]*?)(\))/g,
        (_m, id, open, inner, close) => id + open + quoteInner(inner) + close
      );
      return l;
    })
    .join("\n");

  
  
  const headerFix = out.replace(
    /^(flowchart|graph)\b(\s+(\w+))?/i,
    (_m, kw, _sp, dir) =>
      `${kw} ${dir && VALID_DIRECTIONS.includes(dir.toLowerCase()) ? dir.toUpperCase() : "TD"}`
  );

  return headerFix;
}


function repairFlowchart(raw: string): string {
  const code = stripFences(raw);
  if (!isFlowchart(code)) return raw;

  const lines = code.split("\n").map((l) => l.trim()).filter(Boolean);
  const hm = lines[0].match(/^(flowchart|graph)\b(\s+(\w+))?/i);
  const dir = hm && hm[3] && VALID_DIRECTIONS.includes(hm[3].toLowerCase())
    ? hm[3].toUpperCase()
    : "TD";
  const out: string[] = [`${hm ? hm[1] : "flowchart"} ${dir}`];

  const JUNK = /^[\d\s&|+*\-=/]+$/;
  let counter = 0;
  let prev: string | null = null;

  const pushNode = (label: string) => {
    const clean = label.replace(/[[\](){}]/g, "").trim();
    if (!clean || JUNK.test(clean)) return;
    const id = `N${counter++}`;
    out.push(`${id}[${quoteLabel(clean)}]`);
    if (prev) out.push(`${prev} --> ${id}`);
    prev = id;
  };

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (JUNK.test(line.replace(/[>\-]/g, ""))) continue;

    
    const bm = line.match(/[\[({]([^\[\]{}()]*)[)\]}]/);
    if (bm) {
      pushNode(bm[1]);
      continue;
    }

    
    const cleaned = line
      .replace(/^[>\-]+/, "")
      .replace(/^[\w-]*\]/, "")
      .replace(/[[\](){}]/g, "")
      .trim();
    pushNode(cleaned);
  }

  return out.join("\n");
}


function buildFallbackFlowchart(raw: string): string {
  const code = stripFences(raw);
  const lines = code.split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return raw;

  const out: string[] = ["flowchart TD"];
  const JUNK = /^[\d\s&|+*\-=/]+$/;
  let counter = 0;
  let prev: string | null = null;

  const pushNode = (label: string) => {
    const clean = label.replace(/[[\](){}]/g, "").trim();
    if (!clean || JUNK.test(clean)) return;
    const id = `N${counter++}`;
    out.push(`${id}[${quoteLabel(clean)}]`);
    if (prev) out.push(`${prev} --> ${id}`);
    prev = id;
  };

  for (const line of lines) {
    if (JUNK.test(line.replace(/[>\-]/g, ""))) continue;

    
    
    const bm = line.match(/[\[({]([^\[\]{}()]*)[)\]}]/);
    if (bm) {
      pushNode(bm[1]);
      continue;
    }

    const cleaned = line
      .replace(/^[>\-]+/, "")
      .replace(/^[\w-]*\]/, "")
      .replace(/[[\](){}]/g, "")
      .trim();
    pushNode(cleaned);
  }

  return out.join("\n");
}


export function MermaidDiagram({ code }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showRaw, setShowRaw] = useState(false);

  
  const isStreaming = useContext(StreamingContext);

  // Mermaid bakes its palette in at initialize() time, so the render effect
  // below is keyed on the theme and re-initialises + re-renders on a switch.
  const { theme } = useTheme();
  const isDark = (getThemeDefinition(theme)?.scheme ?? "dark") === "dark";

  
  
  const codeKey = code.trim();

  
  
  
  
  
  
  
  const [debouncedKey, setDebouncedKey] = useState(codeKey);

  useEffect(() => {
    
    
    if (isStreaming) {
      setSvg(null);
      setError(null);
      setShowRaw(true);
      return;
    }

    const t = setTimeout(() => setDebouncedKey(codeKey), 400);
    return () => clearTimeout(t);
  }, [codeKey, isStreaming]);

  useEffect(() => {
    
    if (isStreaming) return;

    let cancelled = false;

    
    if (!debouncedKey) {
      setSvg(null);
      setError(null);
      setShowRaw(true);
      return;
    }

    
    setSvg(null);
    setError(null);
    setShowRaw(false);

    async function render() {
      try {
        // Every `--theme-*` read below has to happen *after* the cross-fade has
        // settled — see whenThemeSettled(). Reading earlier bakes an
        // interpolated (old-palette) value into the SVG and it never recovers.
        await whenThemeSettled();

        // A newer render superseded this one while we were waiting. Bailing here
        // matters: `mermaid.initialize` is global and stamps `__initialized`
        // below, so initialising with the wrong palette would make the effect
        // that supersedes us skip its own re-initialisation.
        if (cancelled) return;

        const mermaidModule = await import("mermaid");
        const mermaid = mermaidModule.default;
        
        
        
        
        // Stamped with the theme it was initialized for, so a theme switch
        // re-initializes exactly once instead of being skipped by the old
        // boolean flag.
        // Mermaid spells its light theme "default"; "light" is not a valid id.
        const themeSignature = isDark ? "dark" : "light";
        const mermaidTheme = isDark ? "dark" : "default";
        if ((mermaid as any).__initialized !== themeSignature) {
          mermaid.initialize({
            startOnLoad: false,
            suppressErrorRendering: true, 
            theme: mermaidTheme,
            themeVariables: buildDiagramThemeVariables(isDark),
            securityLevel: "loose",
            flowchart: {
              useMaxWidth: true,
              htmlLabels: true,
              curve: "basis",
              nodeSpacing: 20,
              rankSpacing: 25,
              padding: 8,
            },
          });
          (mermaid as any).__initialized = themeSignature;
        }

        const renderOnce = async (src: string) => {
          
          
          await mermaid.parse(src, { suppressErrors: true }).catch(() => {
            throw new Error("Incomplete or invalid syntax");
          });

          const rid = `mermaid-${Math.random().toString(36).slice(2, 10)}`;
          return mermaid.render(rid, src);
        };

        try {
          const { svg } = await renderOnce(code);
          if (!cancelled) {
            setSvg(svg);
            setError(null);
            setShowRaw(false);
          }
        } catch (renderErr) {
          
          const fixed = sanitizeMermaidCode(code);
          if (fixed !== code.trim() && fixed !== code) {
            try {
              const { svg: fixedSvg } = await renderOnce(fixed);
              if (!cancelled) {
                setSvg(fixedSvg);
                setError(null);
                setShowRaw(false);
              }
              return;
            } catch {
              
            }
          }

          
          
          const repaired = repairFlowchart(code);
          if (repaired !== code.trim() && repaired !== code) {
            try {
              const { svg: repairedSvg } = await renderOnce(repaired);
              if (!cancelled) {
                setSvg(repairedSvg);
                setError(null);
                setShowRaw(false);
              }
              return;
            } catch {
              
            }
          }

          
          
          
          const fallback = buildFallbackFlowchart(code);
          if (fallback !== code.trim() && fallback !== code) {
            try {
              const { svg: fallbackSvg } = await renderOnce(fallback);
              if (!cancelled) {
                setSvg(fallbackSvg);
                setError(null);
                setShowRaw(false);
              }
              return;
            } catch {
              
            }
          }

          
          
          if (!cancelled) {
            setError(null);
            setShowRaw(true);
          }
        }
      } catch (err) {
        if (!cancelled) {
          
          setSvg(null);
          setShowRaw(true);
        }
      }
    }

    render();
    return () => {
      cancelled = true;
    };
  }, [debouncedKey, isDark]);

  return (
    <div
      className={cn(
        "w-full rounded-2xl t-rule-soft t-elevated-glass p-3 sm:p-4 backdrop-blur-2xl"
      )}
    >
      {svg ? (
        <div
          className="mermaid-output overflow-x-auto [&>svg]:min-w-[640px] [&>svg]:block [&>svg]:mx-auto"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : showRaw ? (
        <div className="flex flex-col items-center gap-1.5 text-center">
          <span className="t-ink-muted text-[11px] font-medium">
            Diagram source
          </span>
          <pre className="text-[10px] t-ink-cool font-mono whitespace-pre-wrap break-words max-w-full t-fill-03 t-rule-soft rounded-lg p-2.5">
            {code}
          </pre>
        </div>
      ) : (
        <div className="flex items-center justify-center py-4">
          <div className="h-5 w-5 animate-spin rounded-full border-2 t-accent-rule border-t-transparent" />
        </div>
      )}
    </div>
  );
}
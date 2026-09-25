"use client";

import { useContext, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

import { StreamingContext } from "./chat-message";

type Props = {
  code: string;
};




const UNSAFE_NODE_CHARS = /[()[\]{}:;#=<>|@]/;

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
        const mermaidModule = await import("mermaid");
        const mermaid = mermaidModule.default;
        
        
        
        
        if (!(mermaid as any).__initialized) {
          mermaid.initialize({
            startOnLoad: false,
            suppressErrorRendering: true, 
            theme: "dark",
            themeVariables: {
              darkMode: true,
              background: "#0d0d0d",
              primaryColor: "#1a1a1e",
              primaryTextColor: "#e8e8e8",
              primaryBorderColor: "#4a6cf7",
              secondaryColor: "#141418",
              tertiaryColor: "#111115",
              fontFamily: "Inter, sans-serif",
              fontSize: "11px",
              
              roundRadius: 8,
              
              edgeLabelBackground: "#0d0d0d",
              lineColor: "#6b7280",
            },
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
          (mermaid as any).__initialized = true;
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
  }, [debouncedKey]);

  return (
    <div
      className={cn(
        "w-full rounded-2xl border border-white/10 bg-[#0d0d11]/95 p-3 sm:p-4 backdrop-blur-2xl"
      )}
    >
      {svg ? (
        <div
          className="mermaid-output overflow-x-auto [&>svg]:min-w-[640px] [&>svg]:block [&>svg]:mx-auto"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      ) : showRaw ? (
        <div className="flex flex-col items-center gap-1.5 text-center">
          <span className="text-[#8c8f9c] text-[11px] font-medium">
            Diagram source
          </span>
          <pre className="text-[10px] text-[#c1c5d0] font-mono whitespace-pre-wrap break-words max-w-full bg-white/[0.03] border border-white/10 rounded-lg p-2.5">
            {code}
          </pre>
        </div>
      ) : (
        <div className="flex items-center justify-center py-4">
          <div className="h-5 w-5 animate-spin rounded-full border-2 border-[#4a6cf7] border-t-transparent" />
        </div>
      )}
    </div>
  );
}
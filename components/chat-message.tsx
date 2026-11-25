"use client";

import { ChatFlowDiagram } from "@/components/chat-flow-diagram";
import { MermaidDiagram } from "@/components/mermaid-diagram";
import { NeuralNetworkDiagram } from "@/components/neural-network-diagram";
import { isSupportedBuiltInAgentToolName, runPythonInBrowser } from "@/lib/browser-agent-tools";
import { hasMeaningfulThoughtText, sanitizeThoughtText } from "@/lib/thought-utils";
import { cn } from "@/lib/utils";
import { UIMessage } from "ai";
import {
    Check,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    Copy,
    Download,
    ExternalLink,
    FileText,
    MoveVertical,
    Pencil,
    RotateCcw,
    Search,
    Terminal
} from "lucide-react";
import {
    createContext,
    memo,
    useContext,
    useEffect,
    useMemo,
    useRef,
    useState,
    type CSSProperties,
    type TouchEvent,
    type WheelEvent,
} from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

export type AgentActivityLog = {
  id: string;
  tool: string;
  command: string;
  status: "running" | "done" | "error";
  stdout: string;
  stderr: string;
  logs: string;
  error?: string;
};

type Props = {
  message: UIMessage;
  agentActivities?: AgentActivityLog[];
  onAgentCommandAction?: (toolCallId: string, action: "taking-too-long" | "abort") => void;
  onRegenerate?: () => void;
  onEdit?: (messageId: string, newText: string) => void;
  isStreaming?: boolean;
  blurText?: boolean;
  interrupted?: "text";
  disableActions?: boolean;
  animateIn?: boolean;
  branchInfo?: { current: number; total: number };
  onBranchNav?: (direction: "prev" | "next") => void;
  showThinkingContext?: boolean;
  onOpenAttachment?: (file: { name: string; mimeType: string; dataUrl: string }) => void;
};

type WebSearchResult = {
  url?: string;
  title?: string;
  snippet?: string;
};

function messageText(message: UIMessage) {
  return message.parts
    .filter((p): p is { type: "text"; text: string } => p.type === "text")
    .map((p) => p.text)
    .join("");
}


function useThrottledValue<T>(value: T, active: boolean, intervalMs = 200): T {
  const [displayed, setDisplayed] = useState<T>(value);
  const latestRef = useRef(value);
  const lastEmitRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  latestRef.current = value;

  useEffect(() => {
    if (!active) {
      setDisplayed(value);
      return;
    }

    const now = Date.now();
    const elapsed = now - lastEmitRef.current;

    if (elapsed >= intervalMs) {
      lastEmitRef.current = now;
      setDisplayed(value);
    } else {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        lastEmitRef.current = Date.now();
        setDisplayed(latestRef.current);
      }, intervalMs - elapsed);
    }

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [value, active, intervalMs]);

  return displayed;
}

const SCROLL_BOTTOM_THRESHOLD = 24;

/**
 * Longest file body rendered inline. The card says so explicitly when a file
 * exceeds it, and Copy always copies the complete content - an earlier version
 * silently sliced the preview with no indication anything was missing.
 */
const PREVIEW_CHAR_LIMIT = 20_000;

/**
 * Drives Tailwind Typography's custom properties from the theme layer.
 *
 * `prose-invert` was the old way to keep prose legible on a dark canvas, but it
 * is a fixed light-on-dark palette: it inverts wrongly the moment the app runs
 * a light theme, and it cannot be re-pointed at `--theme-*`. Setting the
 * `--tw-prose-*` variables from the tokens keeps the rendered prose on-theme in
 * both modes and needs no change to `app/globals.css`.
 *
 * The `--tw-prose-invert-*` half is kept in step so the map stays correct if
 * `prose-invert` is ever reintroduced somewhere.
 *
 * Note: `@tailwindcss/typography` is not currently installed, so these
 * variables have no consumer today — every visible prose colour comes from the
 * explicit `components` overrides in `createMarkdownComponents()` below, which
 * are tokenised. The map is here so the prose surface is theme-reactive the
 * moment the plugin (or a hand-written `t-prose` class) lands.
 */
const PROSE_THEME_VARS = {
  "--tw-prose-body": "var(--theme-bubble-ink)",
  "--tw-prose-headings": "var(--theme-ink)",
  "--tw-prose-lead": "var(--theme-ink)",
  "--tw-prose-links": "var(--theme-accent)",
  "--tw-prose-bold": "var(--theme-ink-strong)",
  "--tw-prose-bold-links": "var(--theme-accent)",
  "--tw-prose-counters": "var(--theme-ink-muted)",
  "--tw-prose-bullets": "var(--theme-ink-muted)",
  "--tw-prose-hr": "var(--theme-rule)",
  "--tw-prose-quotes": "var(--theme-ink-muted)",
  "--tw-prose-quote-borders": "var(--theme-accent)",
  "--tw-prose-captions": "var(--theme-ink-faint)",
  "--tw-prose-code": "var(--theme-accent-ink)",
  "--tw-prose-pre-bg": "var(--theme-code)",
  "--tw-prose-pre-code": "var(--theme-code-ink)",
  "--tw-prose-pre-borders": "var(--theme-code-rule)",
  "--tw-prose-th-borders": "var(--theme-rule)",
  "--tw-prose-td-borders": "var(--theme-rule)",
  "--tw-prose-invert-body": "var(--theme-bubble-ink)",
  "--tw-prose-invert-headings": "var(--theme-ink)",
  "--tw-prose-invert-lead": "var(--theme-ink)",
  "--tw-prose-invert-links": "var(--theme-accent)",
  "--tw-prose-invert-bold": "var(--theme-ink-strong)",
  "--tw-prose-invert-bold-links": "var(--theme-accent)",
  "--tw-prose-invert-counters": "var(--theme-ink-muted)",
  "--tw-prose-invert-bullets": "var(--theme-ink-muted)",
  "--tw-prose-invert-hr": "var(--theme-rule)",
  "--tw-prose-invert-quotes": "var(--theme-ink-muted)",
  "--tw-prose-invert-quote-borders": "var(--theme-accent)",
  "--tw-prose-invert-captions": "var(--theme-ink-faint)",
  "--tw-prose-invert-code": "var(--theme-accent-ink)",
  "--tw-prose-invert-pre-bg": "var(--theme-code)",
  "--tw-prose-invert-pre-code": "var(--theme-code-ink)",
  "--tw-prose-invert-pre-borders": "var(--theme-code-rule)",
  "--tw-prose-invert-th-borders": "var(--theme-rule)",
  "--tw-prose-invert-td-borders": "var(--theme-rule)",
} as CSSProperties;





export const StreamingContext = createContext(false);






type CitationEntry = { url?: string; title?: string };
const CitationsContext = createContext<Record<number, CitationEntry>>({});







const CITATION_MARKER = /\[(\d{1,3})\](?!\()/g;
function linkifyCitations(text: string): string {
  if (!text.includes("[")) return text;
  const chunks = text.split(/(```[\s\S]*?```|`[^`\n]*`)/g);
  return chunks
    .map((chunk, i) =>
      
      
      i % 2 === 1 ? chunk : chunk.replace(CITATION_MARKER, (_m, n) => `[[${n}]](#cite-${n})`)
    )
    .join("");
}

const CODE_FILE_EXTENSIONS: Record<string, string> = {
  javascript: "js",
  jsx: "jsx",
  typescript: "ts",
  tsx: "tsx",
  python: "py",
  bash: "sh",
  shell: "sh",
  json: "json",
  yaml: "yml",
  yml: "yml",
  html: "html",
  css: "css",
  scss: "scss",
  sql: "sql",
  markdown: "md",
  md: "md",
  go: "go",
  rust: "rs",
  java: "java",
  c: "c",
  cpp: "cpp",
  "c++": "cpp",
  php: "php",
  ruby: "rb",
  swift: "swift",
  kotlin: "kt",
  text: "txt",
};

/** Falls back to a generic name so the browser never saves a file called "undefined". */
function codeFileName(language: string): string {
  const key = (language || "").toLowerCase();
  const extension = CODE_FILE_EXTENSIONS[key] ?? (key ? key.replace(/[^a-z0-9]/g, "") : "txt");
  return `nova-snippet.${extension || "txt"}`;
}

function CodeBlock({ children, className }: { children: React.ReactNode; className?: string }) {
  const isStreaming = useContext(StreamingContext);
  const [copied, setCopied] = useState(false);
  const codeContainerRef = useRef<HTMLDivElement>(null);
  const shouldFollowCodeRef = useRef(true);
  const wasStreamingRef = useRef(false);
  const codeTouchStartYRef = useRef<number | null>(null);
  const match = /language-(\w+)/.exec(className || "");
  const language = match ? match[1] : "";
  const codeString = String(children).replace(/\n$/, "");
  const isPython = language.toLowerCase() === "python" || language.toLowerCase() === "py";
  const [runningPython, setRunningPython] = useState(false);
  const [pythonOutput, setPythonOutput] = useState<{ ok: boolean; stdout: string; stderr: string; error?: string } | null>(null);

  useEffect(() => {
    if (isStreaming && !wasStreamingRef.current) {
      shouldFollowCodeRef.current = true;
    }
    wasStreamingRef.current = isStreaming;
  }, [isStreaming]);

  useEffect(() => {
    if (!isStreaming || !shouldFollowCodeRef.current) return;

    const codeContainer = codeContainerRef.current;
    if (codeContainer) {
      codeContainer.scrollTop = codeContainer.scrollHeight;
    }
  }, [codeString, isStreaming]);

  const handleCodeScroll = () => {
    const codeContainer = codeContainerRef.current;
    if (!codeContainer) return;
    const distanceFromBottom =
      codeContainer.scrollHeight - codeContainer.scrollTop - codeContainer.clientHeight;
    shouldFollowCodeRef.current = distanceFromBottom <= SCROLL_BOTTOM_THRESHOLD;
  };

  const handleCodeWheel = (event: WheelEvent<HTMLDivElement>) => {
    
    if (event.deltaY < 0) {
      shouldFollowCodeRef.current = false;
    }
  };

  const handleCodeTouchStart = (event: TouchEvent<HTMLDivElement>) => {
    codeTouchStartYRef.current = event.touches[0]?.clientY ?? null;
  };

  const handleCodeTouchMove = (event: TouchEvent<HTMLDivElement>) => {
    const currentY = event.touches[0]?.clientY;
    const startY = codeTouchStartYRef.current;
    if (currentY !== undefined && startY !== null && currentY > startY) {
      shouldFollowCodeRef.current = false;
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(codeString);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
    }
  };

  /*
   * Downloads the snippet through a temporary object URL. The revocation is
   * deferred: revoking in the same tick as the click cancels the download
   * before the browser has read the blob, which silently produced no file.
   *
   * Deliberately silent on success - the browser's own download UI is the
   * feedback, so the button never changes appearance.
   */
  const handleSaveFile = () => {
    try {
      const blob = new Blob([codeString], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = codeFileName(language);
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
    }
  };

  const handleRunPython = async () => {
    if (!isPython || !codeString.trim()) return;
    setRunningPython(true);
    setPythonOutput(null);
    try {
      const result = await runPythonInBrowser(codeString, 60_000);
      setPythonOutput({
        ok: result.ok,
        stdout: result.stdout ?? "",
        stderr: result.stderr ?? "",
        error: result.error,
      });
    } catch (error) {
      setPythonOutput({
        ok: false,
        stdout: "",
        stderr: "",
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setRunningPython(false);
    }
  };

  return (
    <div className="relative my-2 sm:my-3 rounded-lg sm:rounded-xl t-code-rule t-code overflow-hidden max-w-full shadow-md">
      {/* Top Header Bar */}
      <div className="flex items-center justify-between px-2.5 py-1 sm:px-3 sm:py-1.5 t-code-toolbar border-b t-code-rule text-[11px] sm:text-xs">
        {/* Copy + Save buttons on TOP LEFT */}
        <div className="flex items-center gap-1 sm:gap-1.5">
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1 sm:gap-1.5 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-md t-code-chip hover:bg-[var(--theme-code-chip-hover)] t-bubble-ink hover:text-[var(--theme-ink-strong)] transition-all text-[11px] sm:text-xs active:scale-95 select-none cursor-pointer"
          aria-label="Copy code"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 sm:w-3.5 sm:h-3.5 t-success" />
              <span className="t-success font-medium text-[10px] sm:text-[11px]">Copied!</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3 sm:w-3.5 sm:h-3.5 t-ink-dim" />
              <span className="text-[10px] sm:text-[11px]">Copy code</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={handleSaveFile}
          className="flex items-center gap-1 sm:gap-1.5 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-md t-code-chip hover:bg-[var(--theme-code-chip-hover)] t-bubble-ink hover:text-[var(--theme-ink-strong)] transition-all text-[11px] sm:text-xs active:scale-95 select-none cursor-pointer"
          aria-label="Save code as file"
        >
          <Download className="w-3 h-3 sm:w-3.5 sm:h-3.5 t-ink-dim" />
          <span className="text-[10px] sm:text-[11px]">Save file</span>
        </button>
        {isPython && (
          <button
            type="button"
            onClick={handleRunPython}
            disabled={runningPython}
            className="flex items-center gap-1 sm:gap-1.5 px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-md t-accent-soft t-accent-ink disabled:opacity-60 hover:bg-[color-mix(in_srgb,var(--theme-accent)_20%,transparent)] transition-all text-[11px] sm:text-xs active:scale-95 select-none cursor-pointer"
            aria-label="Run Python code"
          >
            <Terminal className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
            <span className="text-[10px] sm:text-[11px]">{runningPython ? "Running…" : "Run code"}</span>
          </button>
        )}
        </div>

        {/* Language Badge on TOP RIGHT */}
        <span className="font-mono text-[9px] sm:text-[10px] t-code-ink-muted uppercase tracking-wider font-semibold">
          {language || "code"}
        </span>
      </div>

      {/* Code Container */}
      <div
        ref={codeContainerRef}
        onScroll={handleCodeScroll}
        onWheel={handleCodeWheel}
        onTouchStart={handleCodeTouchStart}
        onTouchMove={handleCodeTouchMove}
        data-code-scroll
        className="max-w-full overflow-x-hidden max-h-[360px] sm:max-h-[480px] overflow-y-auto p-2.5 sm:p-4"
      >
        <pre className="m-0 max-w-full font-mono text-[11px] sm:text-xs leading-relaxed t-code-ink whitespace-pre-wrap break-all overflow-wrap-anywhere">
          <code className={`${className ?? ""} break-all`}>{codeString}</code>
        </pre>
      </div>
      {isPython && pythonOutput && (
        <div className="border-t t-code-rule bg-[color-mix(in_srgb,var(--theme-code-chip)_42%,transparent)] p-2.5 sm:p-3">
          <div className="mb-1 flex items-center justify-between gap-2 text-[10px] sm:text-[11px] t-code-ink-muted">
            <span>Python output</span>
            <span className={pythonOutput.ok ? "t-success" : "t-danger"}>{pythonOutput.ok ? "completed" : "failed"}</span>
          </div>
          {pythonOutput.stdout && (
            <pre className="mb-1 max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-[10px] sm:text-[11px] t-code-ink-muted">
              {pythonOutput.stdout}
            </pre>
          )}
          {pythonOutput.stderr && (
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-[10px] sm:text-[11px] t-danger">
              {pythonOutput.stderr}
            </pre>
          )}
          {!pythonOutput.ok && pythonOutput.error && (
            <p className="mt-1 text-[10px] sm:text-[11px] t-danger">{pythonOutput.error}</p>
          )}
        </div>
      )}
    </div>
  );
}

function createMarkdownComponents() {
  return {
  pre({ children }: any) {
    return <div className="max-w-full overflow-hidden my-1.5 sm:my-2">{children}</div>;
  },
  code({ node, inline, className, children, ...props }: any) {
    const match = /language-(\w+)/.exec(className || "");
    const isInline = inline ?? (!match && !String(children).includes("\n"));

    if (isInline) {
      return (
        <code
          className="t-code-chip px-1 sm:px-1.5 py-0.5 rounded t-code-chip-ink text-[11px] sm:text-xs font-mono break-words"
          {...props}
        >
          {children}
        </code>
      );
    }

    
    if (match) {
      const lang = match[1];
      if (lang === "diagram" || lang === "diagram-nn") {
        return <NeuralNetworkDiagram />;
      }
      if (lang === "diagram-chat-flow" || lang === "diagram-flow") {
        return <ChatFlowDiagram />;
      }
      if (lang === "mermaid") {
        return <MermaidDiagram code={String(children).replace(/\n$/, "")} />;
      }
    }

    return <CodeBlock className={className}>{children}</CodeBlock>;
  },
  p({ children }: any) {
    
    
    
    return <p className="mb-2 sm:mb-3 t-bubble-ink leading-relaxed">{children}</p>;
  },
  ul({ children }: any) {
    return <ul className="list-disc list-outside pl-5 mb-2 sm:mb-3 space-y-1 t-bubble-ink">{children}</ul>;
  },
  ol({ children }: any) {
    return <ol className="list-decimal list-outside pl-5 mb-2 sm:mb-3 space-y-1 t-bubble-ink">{children}</ol>;
  },
  li({ children }: any) {
    return <li className="t-bubble-ink leading-relaxed marker:text-current [&>p]:m-0">{children}</li>;
  },
  h1({ children }: any) {
    return <h1 className="text-lg sm:text-xl font-bold t-ink-strong mb-2 sm:mb-3 mt-3 sm:mt-4">{children}</h1>;
  },
  h2({ children }: any) {
    return <h2 className="text-base sm:text-lg font-semibold t-ink-strong mb-1.5 sm:mb-2 mt-2.5 sm:mt-3">{children}</h2>;
  },
  h3({ children }: any) {
    return <h3 className="text-sm sm:text-base font-semibold t-ink-strong mb-1.5 sm:mb-2 mt-2">{children}</h3>;
  },
  blockquote({ children }: any) {
    return (
      <blockquote className="border-l-2 t-accent-rule pl-3 sm:pl-4 my-2 sm:my-3 t-ink-quiet italic">
        {children}
      </blockquote>
    );
  },
  strong({ children }: any) {
    return <strong className="font-semibold t-ink-strong">{children}</strong>;
  },
  a({ href, children }: any) {
    
    const citations = useContext(CitationsContext);
    const citationMatch = typeof href === "string" && href.match(/^#cite-(\d+)$/);

    if (citationMatch) {
      const num = Number(citationMatch[1]);
      const result = citations[num];

      if (result?.url) {
        return (
          <a
            href={result.url}
            target="_blank"
            rel="noopener noreferrer"
            title={result.title}
            className="inline-flex items-center justify-center align-super mx-0.5 h-3.5 min-w-[1.1rem] px-1 rounded-full t-accent-soft t-accent-ink text-[9px] sm:text-[10px] font-medium leading-none no-underline hover:bg-[color-mix(in_srgb,var(--theme-accent)_30%,transparent)] hover:text-[var(--theme-ink-strong)] transition-colors"
          >
            {num}
          </a>
        );
      }

      
      
      
      return (
        <span className="inline-flex items-center justify-center align-super mx-0.5 h-3.5 min-w-[1.1rem] px-1 rounded-full t-fill-05 t-code-ink-muted text-[9px] sm:text-[10px] font-medium leading-none">
          {num}
        </span>
      );
    }

    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="t-accent underline underline-offset-2 hover:text-[var(--theme-accent-hover)] transition-colors"
      >
        {children}
      </a>
    );
  },
  table({ children }: any) {
    return (
      <div className="overflow-x-auto my-2 sm:my-3 rounded-lg t-rule">
        <table className="w-full text-left text-[11px] sm:text-xs t-bubble-ink border-collapse min-w-full">
          {children}
        </table>
      </div>
    );
  },
  thead({ children }: any) {
    return <thead className="t-table-head t-ink-strong">{children}</thead>;
  },
  tbody({ children }: any) {
    return <tbody className="divide-y divide-[var(--theme-rule)]">{children}</tbody>;
  },
  tr({ children }: any) {
    return <tr className="hover:bg-[color-mix(in_srgb,var(--theme-table-head)_60%,transparent)] transition-colors">{children}</tr>;
  },
  th({ children }: any) {
    return (
      <th className="px-2.5 sm:px-3 py-2 font-semibold t-ink-strong whitespace-nowrap border-b t-rule">
        {children}
      </th>
    );
  },
  td({ children }: any) {
    return <td className="px-2.5 sm:px-3 py-2 align-top border-b t-rule last:border-b-0">{children}</td>;
  },
  };
}




const markdownComponents = createMarkdownComponents();


















const MARKDOWN_SEGMENT_CHARS = 1400;


const MARKDOWN_TAIL_TARGET = 1000;

const FENCE_LINE = /^(`{3,}|~{3,})/;

function isFenceLine(line: string) {
  return FENCE_LINE.test(line.trimStart());
}

function countFenceLines(text: string) {
  let count = 0;
  for (const line of text.split("\n")) {
    if (isFenceLine(line)) count++;
  }
  return count;
}




function splitMarkdownSegments(text: string): string[] {
  if (text.length <= MARKDOWN_SEGMENT_CHARS) return [text];

  const lines = text.split("\n");
  const segments: string[] = [];
  let buffer = "";
  let bufferLen = 0;
  let inFence = false;
  let inTable = false;

  const flush = () => {
    if (buffer.length > 0) {
      segments.push(buffer);
      buffer = "";
      bufferLen = 0;
    }
  };

  const isTableLine = (line: string) => {
    const trimmed = line.trimStart();
    return trimmed.startsWith("|") || /^\s*[-:|]+\s*$/.test(trimmed);
  };

  const addLine = (line: string, withNewline: boolean) => {
    const len = line.length + (withNewline ? 1 : 0);
    if (!inFence && !inTable && bufferLen > 0 && bufferLen + len > MARKDOWN_SEGMENT_CHARS) {
      flush();
    }
    buffer += line + (withNewline ? "\n" : "");
    bufferLen += len;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const withNewline = i < lines.length - 1;
    const isFence = isFenceLine(line);

    if (isFence) {
      addLine(line, withNewline);
      inFence = !inFence;
      continue;
    }

    // Track GFM tables: lines starting with | or separator rows like |---|---|
    const lineIsTable = isTableLine(line);
    if (!inFence && lineIsTable && !inTable) {
      inTable = true;
    } else if (inTable && !lineIsTable && !inFence) {
      inTable = false;
    }

    if (inFence || inTable || line.length <= MARKDOWN_SEGMENT_CHARS * 2) {
      addLine(line, withNewline);
      continue;
    }

    
    
    flush();
    let rest = line;
    while (rest.length > MARKDOWN_SEGMENT_CHARS) {
      const space = rest.lastIndexOf(" ", MARKDOWN_SEGMENT_CHARS);
      const at = space > MARKDOWN_SEGMENT_CHARS / 2 ? space : MARKDOWN_SEGMENT_CHARS;
      buffer += rest.slice(0, at) + "\n";
      flush();
      rest = rest.slice(at);
    }
    if (rest.length > 0) addLine(rest, withNewline);
  }

  flush();
  return segments;
}




/**
 * Fix inline tables the model outputs without newlines between rows.
 * Detects patterns like "| A | B | C | | x | y | z |" on a single line
 * and reformats into proper GFM table with header separator row.
 * Only processes lines outside code fences.
 */
function getTableColumnCount(line: string): number {
  const trimmed = line.trim();
  if (!trimmed.includes("|")) return 0;
  const cells = trimmed.split("|").slice(1, -1);
  return cells.filter((cell) => cell.trim().length > 0).length;
}

function isMalformedTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("|")) return false;
  if (trimmed.includes("-")) return false;
  return /^\|[\s|]*\|*$/.test(trimmed);
}

function preprocessMarkdown(text: string): string {
  const lines = text.split("\n");
  let inFence = false;
  const result: string[] = [];

  for (const line of lines) {
    if (isFenceLine(line)) {
      inFence = !inFence;
      result.push(line);
      continue;
    }
    if (inFence) {
      result.push(line);
      continue;
    }

    const previousLine = result[result.length - 1];
    if (previousLine && isMalformedTableSeparator(line)) {
      const columnCount = getTableColumnCount(previousLine);
      if (columnCount > 0) {
        result.push("|" + " --- |".repeat(columnCount));
        continue;
      }
    }

    // Detect an inline table: a line with 6+ pipe characters (at least 2 rows × 3 cols)
    // that contains multiple "| ... |" row patterns
    const pipeCount = (line.match(/\|/g) || []).length;
    if (pipeCount >= 6) {
      // Try to split into table rows: look for "| ... |" followed by another "| ... |"
      // Match rows like "| a | b | c |"
      const rowPattern = /\|(?:[^|]+\|){2,}/g;
      let match;
      let lastIndex = 0;
      const rawMatches: string[] = [];
      
      // Extract all potential row matches
      while ((match = rowPattern.exec(line)) !== null) {
        // Only consider if the match starts near where the last one ended
        // (allowing for some whitespace/text between)
        if (rawMatches.length === 0 || match.index - lastIndex <= 3) {
          rawMatches.push(match[0]);
          lastIndex = match.index + match[0].length;
        }
      }

      if (rawMatches.length >= 2) {
        // Count columns from first row
        const firstRow = rawMatches[0];
        const colCount = (firstRow.match(/\|/g) || []).length - 1;
        
        // Build separator row
        const separator = "|" + " --- |".repeat(colCount);
        
        // Get any text before the first pipe
        const prefixIdx = line.indexOf("|");
        const prefix = line.slice(0, prefixIdx).trim();
        
        if (prefix) {
          result.push(prefix);
          result.push("");
        }
        
        // Push header row
        result.push(rawMatches[0]);
        result.push(separator);
        // Push remaining data rows
        for (let i = 1; i < rawMatches.length; i++) {
          result.push(rawMatches[i]);
        }
        continue;
      }
    }

    result.push(line);
  }

  return result.join("\n");
}

const MarkdownSegment = memo(function MarkdownSegment({
  text,
  components,
}: {
  text: string;
  
  components: any;
}) {
  const processed = useMemo(() => preprocessMarkdown(text), [text]);
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
      {processed}
    </ReactMarkdown>
  );
});

const StreamingMarkdown = memo(
  function StreamingMarkdown({
    text,
    isStreaming,
  }: {
    text: string;
    isStreaming: boolean;
  }) {
  
  
  const { segments, tail, tailIsPlainText } = useMemo(() => {
    const all = splitMarkdownSegments(text);

    if (!isStreaming) {
      return { segments: all, tail: "", tailIsPlainText: false };
    }

    
    
    
    let end = 0;
    let count = 0;
    if (text.length > MARKDOWN_TAIL_TARGET + MARKDOWN_SEGMENT_CHARS) {
      for (const segment of all) {
        const nextEnd = end + segment.length;
        if (text.length - nextEnd < MARKDOWN_TAIL_TARGET) break;
        end = nextEnd;
        count++;
      }
    } else {
      count = all.length;
      end = text.length;
    }

    const committed = count > 0 ? all.slice(0, count) : [];
    const tailText = text.slice(end);

    
    
    
    
    const settledFenceOpen = countFenceLines(text.slice(0, end)) % 2 === 1;

    return {
      segments: committed,
      tail: tailText,
      tailIsPlainText: settledFenceOpen,
    };
  }, [text, isStreaming]);

  return (
    <StreamingContext.Provider value={isStreaming}>
      <div className="relative">
        {segments.map((segment, index) => (
          <MarkdownSegment key={index} text={segment} components={markdownComponents} />
        ))}
        {tail && !tailIsPlainText && (
          <MarkdownSegment text={tail} components={markdownComponents} />
        )}
        {tail && tailIsPlainText && (
          <StreamingTail text={tail} isStreaming={isStreaming} />
        )}
      </div>
    </StreamingContext.Provider>
  );
},




(prev: { text: string; isStreaming: boolean }, next: { text: string; isStreaming: boolean }) =>
  prev.text === next.text && prev.isStreaming === next.isStreaming
);



function StreamingTail({ text, isStreaming }: { text: string; isStreaming: boolean }) {
  const prevLengthRef = useRef(0);
  const ANIMATED_CHARS = 200; 

  
  const newChars = useMemo(() => {
    if (!isStreaming) return [];
    const prevLen = prevLengthRef.current;
    const newLen = text.length;
    if (newLen <= prevLen) return [];
    const start = Math.max(prevLen, newLen - ANIMATED_CHARS);
    return text.slice(start, newLen).split("").map((ch, i) => ({ ch, index: start + i }));
  }, [text, isStreaming]);

  
  const prefixText = useMemo(() => {
    if (!isStreaming) return text;
    const prevLen = prevLengthRef.current;
    const newLen = text.length;
    if (newLen <= prevLen) return text;
    const animStart = Math.max(prevLen, newLen - ANIMATED_CHARS);
    return text.slice(0, animStart);
  }, [text, isStreaming]);

  
  useEffect(() => {
    prevLengthRef.current = text.length;
  }, [text]);

  return (
    <span className="streaming-tail whitespace-pre-wrap break-words">
      {prefixText && <span>{prefixText}</span>}
      {newChars.map(({ ch, index }) => (
        <span
          key={index}
          className="streaming-char streaming-char-new"
        >
          {ch === " " ? "\u00A0" : ch}
        </span>
      ))}
      {isStreaming && <span className="streaming-cursor" aria-hidden="true" />}
    </span>
  );
}

function ThoughtStream({ text, isStreaming }: { text: string; isStreaming: boolean }) {
  const bottomRef = useRef<HTMLDivElement>(null);

  /* Auto-scroll to the bottom as new tokens arrive */
  useEffect(() => {
    if (isStreaming && bottomRef.current) {
      bottomRef.current.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [text, isStreaming]);

  if (!hasMeaningfulThoughtText(text)) return null;

  return (
    <div className="max-h-64 overflow-y-auto">
      <p className="whitespace-pre-wrap break-words">{text}</p>
      <div ref={bottomRef} />
    </div>
  );
}

type ThoughtActivity = {
  id: string;
  label: string;
  detail: string;
  status: "running" | "done" | "error";
  result?: string;
};

function compactThoughtActivityText(value: unknown, limit = 180): string {
  if (typeof value !== "string") return "";
  const compact = value.replace(/\s+/g, " ").trim();
  if (compact.length <= limit) return compact;
  return `${compact.slice(0, limit - 1)}…`;
}

function thoughtActivitiesFromParts(
  parts: UIMessage["parts"],
  agentActivities: AgentActivityLog[] = []
): ThoughtActivity[] {
  const activities: ThoughtActivity[] = [];

  for (const part of parts as any[]) {
    if (part?.type === "data-search") {
      const data = part.data ?? {};
      const searchStatus = data.status;
      const status: ThoughtActivity["status"] = searchStatus === "error" ? "error" :
        searchStatus === "done" ? "done" : "running";
      const label = searchStatus === "scraping"
        ? "Reading search results"
        : searchStatus === "done"
          ? data.scraped ? "Web pages read" : "Web search complete"
          : searchStatus === "error"
            ? "Web search failed"
            : "Searching the web";
      const details = [
        typeof data.query === "string" ? data.query : "",
        Array.isArray(data.results) ? `${data.results.length} result${data.results.length === 1 ? "" : "s"}` : "",
      ].filter(Boolean).join(" · ");
      const result = compactThoughtActivityText(data.error);
      activities.push({
        id: `search:${String(part.id ?? activities.length)}`,
        label,
        detail: compactThoughtActivityText(details),
        status,
        ...(result ? { result } : {}),
      });
      continue;
    }

    if (!isAgentToolPart(part) || part?.type === "data-agent" || isWebSearchToolPart(part)) continue;

    const toolName = agentToolNameOf(part, part.input ?? part.output ?? {});
    if (toolName === "runCommand") continue;
    const toolCallId = typeof part.toolCallId === "string" ? part.toolCallId : `${toolName}:${activities.length}`;
    const activity = agentActivities.find((candidate) => candidate.id === toolCallId);
    const data = part.output ?? part.input ?? {};
    const failed = activity?.status === "error" || part.state === "output-error" || data.ok === false;
    const finished = activity?.status === "done" || part.state === "output-available";
    const status: ThoughtActivity["status"] = failed ? "error" : finished ? "done" : "running";
    const labels: Record<string, string> = {
      listWorkspace: "Listed workspace",
      searchFiles: "Searched workspace files",
      readFile: "Read file",
      writeFile: "Wrote file",
      readFileRange: "Read file range",
      getFileInfo: "Checked file info",
      fileExists: "Checked file path",
      getWorkspaceInfo: "Checked workspace",
      createDirectory: "Created directory",
      summarizeDirectory: "Summarized directory",
    };
    const detailValue = toolName === "searchFiles"
      ? part.input?.query ?? data.query
      : part.input?.path ?? data.path ?? activity?.command;
    const detail = compactThoughtActivityText(detailValue);
    const resultValue = activity?.error || activity?.logs || data.error || data.stdout || data.content;
    const result = compactThoughtActivityText(resultValue);
    activities.push({
      id: `agent:${toolCallId}`,
      label: labels[toolName] ?? `Used ${toolName}`,
      detail,
      status,
      ...(result ? { result } : {}),
    });
  }

  return activities.slice(-6);
}

function ThoughtBlock({
  data,
  activities = [],
  blurText = false,
}: {
  data: any;
  activities?: ThoughtActivity[];
  blurText?: boolean;
}) {
  const status = data?.status;
  const seconds = data?.seconds;
  const isThinking = status === "thinking";
  const [open, setOpen] = useState(true);
  const thoughtText = sanitizeThoughtText(data?.text);
  const hasThoughtText = hasMeaningfulThoughtText(thoughtText);

  const [elapsed, setElapsed] = useState(0);
  const startRef = useRef<number | null>(null);

  useEffect(() => {
    if (isThinking) {
      setOpen(true);
      if (startRef.current === null) {
        startRef.current = Date.now();
        setElapsed(0);
      }
      const id = setInterval(() => {
        if (startRef.current !== null) {
          setElapsed(Math.floor((Date.now() - startRef.current) / 1000));
        }
      }, 1000);
      return () => clearInterval(id);
    } else {
      startRef.current = null;
    }
  }, [isThinking]);

  if (!hasThoughtText && activities.length === 0) return null;

  const displaySeconds = isThinking ? elapsed : seconds ?? 1;

  const headerLabel = isThinking
    ? `${displaySeconds > 0 ? "DeepThinking" : "Thinking"}... ${displaySeconds}s`
    : status === "error"
      ? "Thinking (unavailable)"
      : `Thought for ${displaySeconds} second${displaySeconds === 1 ? "" : "s"}`;

  return (
    <div className="mb-2.5 sm:mb-3 min-w-0 rounded-lg overflow-hidden border t-line-15 t-fill-025">
      {/* Header row — always a clickable toggle */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 w-full text-left px-3 py-2 sm:px-3.5 sm:py-2.5 select-none group transition-colors hover:t-fill-035"
      >
        <span className={cn(
          "text-[11px] sm:text-xs font-medium flex-1",
          isThinking ? "t-ink-dim" : "t-thought-ink"
        )}>
          {headerLabel}
        </span>
        <ChevronDown
          className={cn(
            "w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0 transition-transform duration-200 t-ink-trace",
            open && "rotate-180"
          )}
        />
      </button>

      {open && (
        <div className="border-t t-line-15 px-3 py-2.5 sm:px-3.5 sm:py-3 text-[11px] sm:text-xs t-ink-note leading-relaxed animate-in fade-in slide-in-from-top-2 duration-200 min-w-0 overflow-hidden">
          {hasThoughtText && (
            <div
              data-message-text
              className={cn(
                "transition-[filter] duration-300 ease-out motion-reduce:transition-none",
                blurText && "blur-[5px]"
              )}
            >
              <ThoughtStream text={thoughtText} isStreaming={isThinking} />
            </div>
          )}
          {activities.length > 0 && (
            <div
              data-message-text
              className={cn(
                "space-y-2 transition-[filter] duration-300 ease-out motion-reduce:transition-none",
                hasThoughtText && "mt-3 border-t t-line-10 pt-2.5",
                blurText && "blur-[5px]"
              )}
            >
              <div className="text-[10px] font-semibold uppercase tracking-[0.12em] t-ink-muted">Activity</div>
              {activities.map((activity) => (
                <div key={activity.id} className="min-w-0">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate font-medium t-ink-note">{activity.label}</span>
                    <span className={cn(
                      "ml-auto shrink-0 text-[9px] uppercase tracking-[0.1em]",
                      activity.status === "error" ? "t-danger" : activity.status === "done" ? "t-accent" : "t-ink-muted"
                    )}>
                      {activity.status === "error" ? "Failed" : activity.status === "done" ? "Done" : "Running"}
                    </span>
                  </div>
                  {activity.detail && <div className="mt-0.5 break-words font-mono text-[10px] t-ink-muted">{activity.detail}</div>}
                  {activity.result && <div className="mt-0.5 break-words text-[10px] t-ink-muted">{activity.result}</div>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}


function isWebSearchToolPart(part: any): boolean {
  if (!part || typeof part.type !== "string") return false;
  return (
    part.type === "tool-webSearch" ||
    part.type === "tool-scrapeWeb" ||
    (part.type === "dynamic-tool" &&
      (part.toolName === "webSearch" || part.toolName === "scrapeWeb"))
  );
}

function isAgentToolPart(part: any): boolean {
  if (!part || typeof part.type !== "string") return false;
  return (
    part.type === "data-agent" ||
    part.type === "tool-listWorkspace" ||
    part.type === "tool-searchFiles" ||
    part.type === "tool-runCommand" ||
    part.type === "tool-readFile" ||
    part.type === "tool-writeFile" ||
    (part.type === "dynamic-tool" && isSupportedBuiltInAgentToolName(part.toolName)) ||
    (part.type.startsWith("tool-") && isSupportedBuiltInAgentToolName(part.type.replace(/^tool-/, "")))
  );
}

function isWebScrapeToolPart(part: any): boolean {
  return (
    part?.type === "tool-scrapeWeb" ||
    (part?.type === "dynamic-tool" && part.toolName === "scrapeWeb")
  );
}

function fileExtension(path: string): string {
  const name = path.split("/").pop() ?? path;
  const dot = name.lastIndexOf(".");
  if (dot <= 0 || dot === name.length - 1) return "file";
  return name.slice(dot + 1).toLowerCase().slice(0, 8);
}

function fileNameOf(path: string): string {
  return path.split("/").filter(Boolean).pop() ?? path;
}

function agentFileDirectory(path: string): string {
  const segments = path.split("/").filter(Boolean);
  segments.pop();
  return segments.length > 0 ? `${segments.join("/")}/` : "";
}

/**
 * File reads and writes get their own card instead of reusing the terminal
 * row: the user cares about *which file* changed and wants the content they
 * can copy back out, which is what a generic stdout preview is bad at.
 */
function parseLikelyFileCardText(text: string): { path: string; content: string } | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  const lines = trimmed.split(/\r?\n/);
  const firstLine = lines[0].trim();
  const fileName = firstLine.replace(/:$/, "").trim();

  if (!fileName || /\s/.test(fileName)) return null;
  if (!/\.[A-Za-z0-9]+$/.test(fileName)) return null;
  if (fileName.length > 200) return null;

  const content = lines.slice(1).join("\n").trim();
  if (!content || content.length < 8) return null;

  return { path: fileName, content };
}

function isLikelyFileCardText(text: string): boolean {
  if (!text || !text.trim()) return false;
  const trimmed = text.trim();
  if (trimmed.includes("```")) return false;

  const lines = trimmed.split(/\r?\n/);
  if (lines.length < 2) return false;

  const firstLine = lines[0].trim().replace(/:$/, "");
  if (!firstLine || /\s/.test(firstLine)) return false;
  if (!/\.[A-Za-z0-9]+$/.test(firstLine)) return false;

  const nextLines = lines.slice(1).join("\n").trim();
  return nextLines.length >= 8 && !/^\s*(\d+\.|[-*] )/.test(nextLines);
}

function AgentFilePanel({
  path,
  mode,
  status,
  content,
  error,
}: {
  path: string;
  mode: "write" | "read";
  status: string;
  content: string;
  error?: string;
}) {
  const [showContent, setShowContent] = useState(mode === "read");
  const [copied, setCopied] = useState(false);
  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
    }
  };

  /*
   * Same deferred-revocation download as the code card: revoking the object
   * URL in the same tick as the click cancels the download before the browser
   * reads the blob. The file keeps its real name and extension here, since the
   * path is already known. Silent on success, as the browser shows its own
   * download UI.
   */
  const handleSaveFile = () => {
    try {
      const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = fileNameOf(path);
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
    }
  };

  const isPythonFile = /\.py(\.i)?$/i.test(path);
  const [pythonRunning, setPythonRunning] = useState(false);
  const [pythonResult, setPythonResult] = useState<{ ok: boolean; stdout: string; stderr: string; error?: string } | null>(null);
  const handleRunPythonFile = async () => {
    if (!isPythonFile || !content.trim()) return;
    setPythonRunning(true);
    setPythonResult(null);
    try {
      const result = await runPythonInBrowser(content, 60_000);
      setPythonResult({
        ok: result.ok,
        stdout: result.stdout ?? "",
        stderr: result.stderr ?? "",
        error: result.error,
      });
    } catch (error) {
      setPythonResult({
        ok: false,
        stdout: "",
        stderr: "",
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setPythonRunning(false);
    }
  };

  return (
    <div className="relative min-w-0 w-full overflow-hidden rounded-xl border t-rule t-panel-2">
      <div className="flex items-center gap-2 border-b t-rule px-2.5 py-1.5 sm:px-3 sm:py-2">
        <FileText className="h-3.5 w-3.5 shrink-0 t-ink-quiet" />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-mono text-[11px] sm:text-xs t-ink-strong" title={path}>
            {fileNameOf(path)}
          </span>
          {agentFileDirectory(path) && (
            <span className="truncate font-mono text-[10px] t-ink-faint">{agentFileDirectory(path)}</span>
          )}
        </div>
        <span className="shrink-0 rounded-md t-fill-10 px-1.5 py-0.5 font-mono text-[10px] uppercase t-code-ink-muted">
          {fileExtension(path)}
        </span>
        <span className="shrink-0 text-[10px] uppercase tracking-[0.12em] t-ink-muted">
          {mode === "write" ? "wrote" : "read"} · {status}
        </span>
      </div>

      {content ? (
        <>
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 sm:px-3">
            <button
              type="button"
              onClick={handleCopy}
              className="flex items-center gap-1.5 rounded-md t-code-chip px-2 py-1 text-[11px] t-ink-dim hover:bg-[var(--theme-code-chip-hover)] hover:t-ink-strong transition-all active:scale-95"
              aria-label="Copy file content"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 t-success" />
                  <span className="text-[10px] font-medium t-success">Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  <span className="text-[10px]">Copy</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleSaveFile}
              className="flex items-center gap-1 rounded-md t-code-chip px-2 py-1 text-[11px] t-ink-dim hover:bg-[var(--theme-code-chip-hover)] hover:t-ink-strong transition-all active:scale-95"
              aria-label="Save file to disk"
            >
              <Download className="h-3 w-3 t-ink-dim" />
              <span className="text-[10px]">Save file</span>
            </button>
            {isPythonFile && (
              <button
                type="button"
                onClick={handleRunPythonFile}
                disabled={pythonRunning}
                className="flex items-center gap-1 rounded-md t-accent-soft t-accent-ink px-2 py-1 text-[11px] disabled:opacity-60 hover:bg-[color-mix(in_srgb,var(--theme-accent)_20%,transparent)] transition-all active:scale-95"
                aria-label="Run Python file"
              >
                <Terminal className="h-3 w-3" />
                <span className="text-[10px]">{pythonRunning ? "Running…" : "Run code"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowContent((open) => !open)}
              aria-expanded={showContent}
              className="flex items-center gap-1 rounded-md px-2 py-1 text-[10px] t-ink-muted hover:bg-[color-mix(in_srgb,var(--theme-ink)_6%,transparent)] hover:t-ink-strong transition-colors"
            >
              <span>{showContent ? (mode === "read" ? "Hide content" : "Hide preview") : mode === "read" ? "Show content" : "Preview"}</span>
              <ChevronDown className={cn("h-3 w-3 transition-transform", showContent && "rotate-180")} />
            </button>
          </div>
          {showContent && (
            <>
              <pre className="max-h-64 overflow-auto border-t t-code-rule px-2.5 py-2 font-mono text-[10px] sm:text-[11px] leading-relaxed whitespace-pre-wrap break-words t-code-ink-muted">
                {content.length > PREVIEW_CHAR_LIMIT
                  ? `${content.slice(0, PREVIEW_CHAR_LIMIT)}\n\n… ${content.length - PREVIEW_CHAR_LIMIT} more characters — use Copy for the full file.`
                  : content}
              </pre>
            </>
          )}
        </>
      ) : (
        <p className="px-2.5 py-1.5 text-[10px] t-ink-faint sm:px-3">
          {status === "running" || status === "loading" ? "Working…" : "No preview available."}
        </p>
      )}

      {pythonResult && (
        <div className="border-t t-line-10 px-2.5 py-2 text-[10px] sm:px-3">
          <div className="mb-1 flex items-center justify-between gap-2 t-code-ink-muted">
            <span>Python output</span>
            <span className={pythonResult.ok ? "t-success" : "t-danger"}>{pythonResult.ok ? "completed" : "failed"}</span>
          </div>
          {pythonResult.stdout && (
            <pre className="mb-1 max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-[10px] leading-relaxed t-code-ink-muted">
              {pythonResult.stdout}
            </pre>
          )}
          {pythonResult.stderr && (
            <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-[10px] leading-relaxed t-danger">
              {pythonResult.stderr}
            </pre>
          )}
          {!pythonResult.ok && pythonResult.error && (
            <p className="mt-1 break-words t-danger">{pythonResult.error}</p>
          )}
        </div>
      )}
      {error && (
        <p className="border-t t-line-10 px-2.5 py-1.5 text-[10px] break-words t-danger sm:px-3">{error}</p>
      )}
    </div>
  );
}

function agentToolNameOf(part: any, data: any): string {
  if (typeof data?.tool === "string" && data.tool) return data.tool;
  if (typeof part?.toolName === "string" && part.toolName) return part.toolName;
  /*
   * Static tool parts are typed `tool-<name>` and do NOT carry `toolName`, so
   * without this the tool resolved to "agent" and file actions fell through to
   * the terminal row instead of the file card.
   */
  const match = /^tool-(.+)$/.exec(String(part?.type ?? ""));
  return match ? match[1] : "agent";
}

function AgentActionPanel({
  part,
  activity,
  onAgentCommandAction,
}: {
  part: any;
  activity?: AgentActivityLog;
  onAgentCommandAction?: Props["onAgentCommandAction"];
}) {
  const [showLogs, setShowLogs] = useState(false);
  const [showCommandOptions, setShowCommandOptions] = useState(false);
  const isDataPart = part?.type === "data-agent";
  const data = isDataPart ? part.data ?? {} : part.output ?? part.input ?? {};
  const toolName = agentToolNameOf(part, data);
  const status = activity?.status ?? (isDataPart
    ? data.status ?? "running"
    : part.state === "output-error"
      ? "error"
      : part.state === "output-available"
        ? part.output?.ok === false ? "error" : "done"
        : part.state === "input-streaming"
          ? "loading"
          : "running");
  const label =
    toolName === "listWorkspace"
      ? "workspace list"
      : toolName === "searchFiles"
        ? "workspace search"
        : toolName === "runCommand"
          ? "command"
          : toolName === "readFile"
            ? "file read"
            : toolName === "writeFile"
              ? "file write"
              : "action";

  const commandText = activity?.command || (
    typeof data.command === "string"
      ? data.command
      : typeof data.path === "string"
        ? data.path
        : typeof data.cwd === "string"
          ? data.cwd
          : "");
  const stdout = typeof data.stdout === "string" ? data.stdout : "";
  const stderr = typeof data.stderr === "string" ? data.stderr : "";
  const outputText = activity?.logs ?? [stdout, stderr, data.content].filter((value) => typeof value === "string" && value).join("\n");
  const errorText = activity?.error ?? (typeof data.error === "string" ? data.error : typeof part.errorText === "string" ? part.errorText : "");

  /*
   * `writeFile` results echo `{ path, ok }` and never include the content, so
   * the card falls back to the tool input to show what was written. `readFile`
   * results carry the file content directly.
   */
  const filePath = activity?.command || (typeof data.path === "string" ? data.path : "");
  const fileMode = toolName === "writeFile" ? "write" : toolName === "readFile" ? "read" : null;
  if (fileMode && filePath) {
    const fileContent =
      typeof data.content === "string" && data.content
        ? data.content
        : typeof part.input?.content === "string"
          ? part.input.content
          : typeof activity?.logs === "string" && activity.logs
            ? activity.logs
            : "";
    return (
      <AgentFilePanel
        path={filePath}
        mode={fileMode}
        status={status}
        content={fileContent}
        error={status === "error" ? errorText : undefined}
      />
    );
  }

  const hasLogs = Boolean(outputText || errorText || status === "running" || status === "loading");

  return (
    <div className="relative min-w-0 w-full rounded-xl border t-line-15 t-fill-05 px-2.5 py-2 text-[11px] sm:text-xs">
      <div className="flex min-w-0 items-center gap-1.5 font-medium t-ink-strong">
        <Terminal className="h-3.5 w-3.5" />
        <span className="truncate">Agent {label}</span>
        <span className="shrink-0 text-[10px] uppercase tracking-[0.12em] t-ink-muted">{status}</span>
        {hasLogs && (
          <button
            type="button"
            onClick={() => setShowLogs((open) => !open)}
            aria-expanded={showLogs}
            className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-[10px] t-ink-muted hover:bg-[color-mix(in_srgb,var(--theme-ink)_6%,transparent)] hover:t-ink-strong"
          >
            <span>{showLogs ? "Hide logs" : "Show logs"}</span>
            <ChevronDown className={cn("h-3 w-3 transition-transform", showLogs && "rotate-180")} />
          </button>
        )}
        {toolName === "runCommand" &&
          (status === "running" || status === "loading") &&
          typeof part.toolCallId === "string" &&
          onAgentCommandAction && (
            <div className="relative shrink-0">
              <button
                type="button"
                onClick={() => setShowCommandOptions((open) => !open)}
                aria-expanded={showCommandOptions}
                className="inline-flex items-center gap-1 rounded-md border t-line-15 px-2 py-1 text-[10px] t-ink-muted hover:t-ink-strong"
              >
                Abort
                <ChevronDown className={cn("h-3 w-3 transition-transform", showCommandOptions && "rotate-180")} />
              </button>
              {showCommandOptions && (
                <div className="absolute right-0 top-full z-30 mt-1 flex min-w-36 flex-col overflow-hidden rounded-lg border t-line-20 t-panel-3 p-1 shadow-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setShowCommandOptions(false);
                      onAgentCommandAction(part.toolCallId, "taking-too-long");
                    }}
                    className="rounded-md px-2.5 py-2 text-left text-[11px] t-ink-strong hover:t-fill-10"
                  >
                    Taking too long
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowCommandOptions(false);
                      onAgentCommandAction(part.toolCallId, "abort");
                    }}
                    className="rounded-md px-2.5 py-2 text-left text-[11px] t-danger hover:t-fill-10"
                  >
                    Abort
                  </button>
                </div>
              )}
            </div>
          )}
      </div>
      {commandText && (
        <div className="mt-1 overflow-x-auto font-mono text-[10px] sm:text-[11px] t-code-ink-muted whitespace-pre-wrap break-words">
          {commandText}
        </div>
      )}
      {showLogs && (
        <pre className="mt-2 max-h-56 overflow-auto border-t t-line-10 pt-2 font-mono text-[10px] sm:text-[11px] leading-relaxed whitespace-pre-wrap break-words t-code-ink-muted">
          {outputText || errorText || "Waiting for output…"}
        </pre>
      )}
      {status === "error" && errorText && !showLogs && (
        <p className="mt-1 break-words text-[10px] t-danger">{errorText}</p>
      )}
    </div>
  );
}

function SearchResultsPanel({ results }: { results: WebSearchResult[] }) {
  const [open, setOpen] = useState(false);

  if (results.length === 0) return null;

  return (
    <div className="relative min-w-0">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex items-center gap-1.5 rounded-md p-1 text-[11px] t-code-ink-muted transition-colors hover:bg-[color-mix(in_srgb,var(--theme-ink)_4%,transparent)] hover:text-[var(--theme-ink-soft)]"
        aria-expanded={open}
        aria-label="Show web search results"
      >
        <Search className="h-3 w-3" />
        <span>{results.length} source{results.length === 1 ? "" : "s"}</span>
        <ChevronDown className={cn("h-3 w-3 transition-transform duration-200", open && "rotate-180")} />
      </button>

      {open && (
        <div className="absolute left-0 bottom-full z-30 mb-1.5 grid w-[min(90vw,32rem)] max-w-[calc(100vw-2rem)] gap-1.5 rounded-lg t-rule-soft t-panel-2 p-2.5 t-shadow-sm opacity-100 sm:max-w-xl">
          {results.map((result, index) => (
            <div key={`${result.url ?? result.title ?? "source"}-${index}`} className="min-w-0 text-[11px] leading-relaxed">
              {result.url ? (
                <a
                  href={result.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex max-w-full items-center gap-1 t-bubble-ink hover:text-[var(--theme-ink-strong)] hover:underline"
                >
                  <span className="truncate">[{index + 1}] {result.title || result.url}</span>
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </a>
              ) : (
                <span className="t-ink-dim">[{index + 1}] {result.title || "Web source"}</span>
              )}
              {result.snippet && <p className="mt-0.5 t-code-ink-muted">{result.snippet}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}






function Attachment({
  part,
  onOpenAttachment,
}: {
  part: any;
  onOpenAttachment?: (file: { name: string; mimeType: string; dataUrl: string }) => void;
}) {
  const isImage = typeof part.mediaType === "string" && part.mediaType.startsWith("image/");
  if (isImage) {
    return (
      
      <img
        src={part.url}
        alt={part.filename || "attachment"}
        className="max-w-[160px] max-h-[160px] sm:max-w-[220px] sm:max-h-[220px] rounded-lg t-rule object-cover transition-transform hover:scale-[1.02]"
      />
    );
  }
  return (
    <button
      type="button"
      onClick={() => {
        if (typeof part.mediaType !== "string") return;
        onOpenAttachment?.({
          name: typeof part.filename === "string" ? part.filename : "file",
          mimeType: part.mediaType,
          dataUrl: typeof part.url === "string" ? part.url : "",
        });
      }}
      aria-label={`Preview attached file ${part.filename || "file"}`}
      className="flex max-w-full cursor-pointer items-center gap-1.5 rounded-lg t-code t-code-rule px-2.5 py-1.5 text-left text-[11px] t-bubble-ink transition-colors hover:bg-[var(--theme-code-toolbar)] sm:gap-2 sm:px-3 sm:py-2 sm:text-xs"
    >
      <FileText className="w-3.5 h-3.5 sm:w-4 sm:h-4 t-ink-quiet" />
      <span className="truncate max-w-[120px] sm:max-w-[160px]">{part.filename || "file"}</span>
    </button>
  );
}

function ChatMessageInner({
  message,
  agentActivities,
  onAgentCommandAction,
  onRegenerate,
  onEdit,
  isStreaming,
  blurText = false,
  interrupted,
  disableActions,
  animateIn = true,
  branchInfo,
  onBranchNav,
  showThinkingContext = false,
  onOpenAttachment,
}: Props) {
  const isUser = message.role === "user";
  const [copied, setCopied] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editHeight, setEditHeight] = useState<number | null>(null);
  const editTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const editResizeStartRef = useRef<{ y: number; height: number } | null>(null);
  const [editValue, setEditValue] = useState(() => messageText(message));

  useEffect(() => {
    if (!isEditing) {
      const next = messageText(message);
      
      
      
      
      setEditValue((prev) => (prev === next ? prev : next));
    }
  }, [message, isEditing]);

  
  
  
  
  
  const renderedMessage = useThrottledValue(message, Boolean(isStreaming), 200);

  const fileParts = renderedMessage.parts.filter((p) => p.type === "file");
  const searchParts = renderedMessage.parts.filter((p) => p.type === "data-search");
  const toolParts = renderedMessage.parts.filter(isWebSearchToolPart);
  const agentLogParts = useMemo(() => {
    const statusParts = renderedMessage.parts.filter((part: any) => part?.type === "data-agent");
    const dynamicToolParts = renderedMessage.parts.filter(isAgentToolPart).filter((part: any) => part?.type !== "data-agent");
    const seen = new Set<string>();
    const filtered = [...statusParts, ...dynamicToolParts].filter((part: any) => {
      const key = typeof part?.toolCallId === "string" && part.toolCallId
        ? `${part.toolCallId}:${part.type === "data-agent" ? part.data?.status ?? "status" : "result"}`
        : part?.type === "data-agent"
          ? `${part.type}:${part.data?.tool ?? "agent"}:${part.data?.status ?? "done"}:${part.data?.command ?? part.data?.path ?? ""}`
          : `${part.type}:${agentToolNameOf(part, part?.output ?? part?.input ?? {})}:${part?.output?.path ?? ""}:${part?.output?.command ?? ""}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    /*
     * Collapse repeated FINISHED actions on the same file. The model often
     * reads the same file twice in a turn (once to inspect, once to answer),
     * and `toolCallId` differs per call so both cards survived - the duplicate
     * `local-free-tier.ts` read seen in the UI.
     *
     * The LAST settled action for a file wins, not the first: if the agent
     * wrote a file and then corrected it, the card the user sees must be the
     * current content. In-progress cards are never collapsed, and different
     * files always stay distinct.
     */
    const settledKeys = new Map<string, number>();
    filtered.forEach((part: any, index: number) => {
      if (part?.type === "data-agent") return;
      const state = part.state;
      if (state !== "output-available" && state !== "output-error") return;
      const toolName = agentToolNameOf(part, part.output ?? part.input ?? {});
      if (toolName !== "readFile" && toolName !== "writeFile") return;
      settledKeys.set(`${toolName}:${part.output?.path ?? part.input?.path ?? ""}`, index);
    });
    /*
     * Collapse only CONSECUTIVE identical commands. Two separate runs of
     * `python script.py` that happen to produce the same output must both
     * show — only a literal back-to-back retry is a true duplicate.
     *
     * Walk the finished runCommand parts in order; if an entry is identical
     * to the one immediately after it (same command text + same result),
     * suppress the earlier one. The last in any consecutive run survives.
     */
    const finishedRunCommands = filtered
      .map((part: any, filteredIndex: number) => ({ part, filteredIndex }))
      .filter(({ part }) => {
        if (part?.type === "data-agent") return false;
        const s = part.state;
        if (s !== "output-available" && s !== "output-error") return false;
        return agentToolNameOf(part, part.output ?? part.input ?? {}) === "runCommand";
      });

    const suppressedCommandIndices = new Set<number>();
    for (let i = 0; i < finishedRunCommands.length - 1; i++) {
      const cur = finishedRunCommands[i];
      const nxt = finishedRunCommands[i + 1];
      // Only suppress if they are adjacent in the filtered array
      if (nxt.filteredIndex !== cur.filteredIndex + 1) continue;
      const cmdOf = (p: any) =>
        typeof p.input?.command === "string" ? p.input.command :
        typeof p.output?.command === "string" ? p.output.command : "";
      const resOf = (p: any) =>
        p.output?.ok === false
          ? `err:${p.output?.error ?? ""}`
          : `ok:${p.output?.stdout ?? ""}`;
      if (cmdOf(cur.part) && cmdOf(cur.part) === cmdOf(nxt.part) && resOf(cur.part) === resOf(nxt.part)) {
        suppressedCommandIndices.add(cur.filteredIndex);
      }
    }
    return filtered.filter((part: any, index: number) => {
      if (part?.type === "data-agent") return true;
      const state = part.state;
      if (state !== "output-available" && state !== "output-error") return true;
      const toolName = agentToolNameOf(part, part.output ?? part.input ?? {});
      if (toolName === "readFile" || toolName === "writeFile") {
        const key = `${toolName}:${part.output?.path ?? part.input?.path ?? ""}`;
        return settledKeys.get(key) === index;
      }
      if (toolName === "runCommand") {
        return !suppressedCommandIndices.has(index);
      }
      return true;
    });
  }, [renderedMessage.parts]);

  const scrapeToolParts = toolParts.filter(isWebScrapeToolPart);

  const scrapedResults = useMemo<WebSearchResult[]>(() => {
    const candidates = [
      ...scrapeToolParts.flatMap((part: any) =>
        Array.isArray(part?.output?.results) ? part.output.results : []
      ),
      ...searchParts.flatMap((part: any) =>
        part?.data?.scraped && Array.isArray(part.data.results) ? part.data.results : []
      ),
    ];
    const seen = new Set<string>();
    return candidates.filter((result: WebSearchResult) => {
      const key = result.url || `${result.title ?? ""}:${result.snippet ?? ""}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return Boolean(result.url || result.title || result.snippet);
    });
  }, [searchParts, scrapeToolParts]);

  const citationResults = useMemo(() => {
    const map: Record<number, CitationEntry> = {};
    scrapedResults.forEach((r: any, i: number) => {
      const sequentialNumber = i + 1;
      const originalNumber = Number.isInteger(r?.searchIndex) ? r.searchIndex : sequentialNumber;
      map[sequentialNumber] = { url: r?.url, title: r?.title };
      if (originalNumber !== sequentialNumber) {
        map[originalNumber] = { url: r?.url, title: r?.title };
      }
    });
    return map;
  }, [scrapedResults]);

  const webSearchResults = useMemo<WebSearchResult[]>(() => {
    return scrapedResults;
  }, [scrapedResults]);
  const thoughtActivities = useMemo(
    () => thoughtActivitiesFromParts(renderedMessage.parts, agentActivities),
    [agentActivities, renderedMessage.parts]
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(messageText(message));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      
    }
  };

  const handleEditSave = () => {
    const trimmed = editValue.trim();
    if (!trimmed) return;
    setIsEditing(false);
    setEditHeight(null);
    onEdit?.(message.id, trimmed);
  };

  const handleEditCancel = () => {
    setEditValue(messageText(message));
    setIsEditing(false);
    setEditHeight(null);
  };

  const showActions = isUser || !isStreaming;

  return (
    <div
      data-chat-message
      className={cn(
        "flex gap-2.5 sm:gap-4 w-full max-w-[var(--app-content-width,48rem)] mx-auto py-2.5 sm:py-4 transition-all duration-300",
        animateIn && !isUser && "nova-message-enter--assistant",
        animateIn && isUser && "nova-message-enter--user",
        isUser ? "flex-row-reverse" : "flex-row"
      )}
    >
      
      <div className={cn("flex flex-col gap-1.5 sm:gap-2 min-w-0 w-full", isUser ? (isEditing ? "items-end max-w-[95vw] ml-auto" : "items-end max-w-[70%] ml-auto") : "items-start flex-1")}>
        {fileParts.length > 0 && (
          <div className={cn("flex flex-wrap gap-1.5 sm:gap-2", isUser && "justify-end")}>
            {fileParts.map((part, i) => (
              <Attachment key={i} part={part} onOpenAttachment={onOpenAttachment} />
            ))}
          </div>
        )}

        {isUser && isEditing ? (
          <div
            className="relative w-[min(88vw,36rem)] md:w-[min(65vw,36rem)] min-w-[200px] max-w-[90vw] t-bubble-user t-bubble-rule rounded-xl sm:rounded-2xl rounded-tr-sm px-4 py-3 sm:px-6 sm:py-4 t-ink-strong shadow-lg animate-in fade-in duration-200"
          >
            <div>
              <textarea
                ref={editTextareaRef}
                autoFocus
                value={editValue}
                onChange={(e) => setEditValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    handleEditSave();
                  }
                  if (e.key === "Escape") handleEditCancel();
                }}
                rows={Math.min(10, Math.max(2, editValue.split("\n").length))}
                style={editHeight ? { height: `${editHeight}px` } : undefined}
                className="w-full min-h-24 max-h-[65vh] overflow-y-auto bg-transparent pb-7 text-xs sm:text-sm leading-relaxed t-input-ink resize-none focus:outline-none"
              />
              <button
                type="button"
                aria-label="Resize editor height"
                title="Drag to resize editor height"
                onPointerDown={(event) => {
                  const textarea = editTextareaRef.current;
                  if (!textarea) return;
                  event.preventDefault();
                  event.currentTarget.setPointerCapture(event.pointerId);
                  const rect = textarea.getBoundingClientRect();
                  editResizeStartRef.current = { y: event.clientY, height: rect.height };
                }}
                onPointerMove={(event) => {
                  const start = editResizeStartRef.current;
                  if (!start) return;
                  const maxHeight = Math.max(96, window.innerHeight * 0.65);
                  setEditHeight(Math.min(maxHeight, Math.max(96, start.height + event.clientY - start.y)));
                }}
                onPointerUp={() => { editResizeStartRef.current = null; }}
                onPointerCancel={() => { editResizeStartRef.current = null; }}
                onKeyDown={(event) => {
                  if (!["ArrowUp", "ArrowDown"].includes(event.key)) return;
                  event.preventDefault();
                  const rect = editTextareaRef.current?.getBoundingClientRect();
                  if (!rect) return;
                  const delta = event.shiftKey ? 48 : 24;
                  setEditHeight(Math.min(window.innerHeight * 0.65, Math.max(96, rect.height + (event.key === "ArrowDown" ? delta : -delta))));
                }}
                className="absolute bottom-0 left-0 z-10 flex h-8 w-8 touch-none cursor-ns-resize items-center justify-center rounded-md t-ink-muted hover:bg-[color-mix(in_srgb,var(--theme-ink)_10%,transparent)] hover:text-[var(--theme-ink-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-accent)]"
              >
                <MoveVertical className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex items-center justify-end gap-2 sm:gap-3 mt-3">
              <button
                onClick={handleEditCancel}
                className="px-3 py-1.5 rounded-md text-xs sm:text-sm t-ink-dim hover:text-[var(--theme-ink-strong)] hover:bg-[var(--theme-rule)] transition-all duration-150 active:scale-95"
              >
                Cancel
              </button>
              <button
                onClick={handleEditSave}
                className="px-3 py-1.5 rounded-md text-xs sm:text-sm t-ink-strong-fill t-ink-inverse hover:bg-[var(--theme-ink-strong-hover)] transition-all duration-150 active:scale-95"
              >
                Save
              </button>
            </div>
          </div>
        ) : (
          <div
            className={cn(
              "text-xs sm:text-sm leading-relaxed min-w-0",
              isUser
                ? "relative w-fit max-w-full t-bubble-user t-bubble-rule rounded-xl sm:rounded-2xl rounded-tr-sm px-3.5 py-2.5 sm:px-4 sm:py-3 t-ink-strong t-shadow-xs overflow-hidden break-words"
                : "w-full t-bubble-ink prose prose-xs sm:prose-sm max-w-none overflow-visible"
            )}
            style={PROSE_THEME_VARS}
          >
            {renderedMessage.parts.map((part, index) => {
              if (!isUser && part.type === "data-thought") {
                if (!showThinkingContext) return null;
                const data = (part as any).data;
                if (!hasMeaningfulThoughtText(data?.text) && thoughtActivities.length === 0) return null;
                return (
                  <div key={`thought-${index}`} className="w-full">
                    <ThoughtBlock data={data} activities={thoughtActivities} blurText={blurText} />
                  </div>
                );
              }

              if (part.type === "text") {
                if (isUser) {
                  return (
                    <span
                      key={index}
                      data-message-text
                      className={cn(
                        "whitespace-pre-wrap transition-[filter] duration-300 ease-out motion-reduce:transition-none",
                        blurText && "blur-[5px]"
                      )}
                    >
                      {part.text}
                    </span>
                  );
                }

                if (isLikelyFileCardText(part.text)) {
                  const fileCard = parseLikelyFileCardText(part.text);
                  if (fileCard) {
                    return (
                      <div key={index} className="w-full">
                        <AgentFilePanel
                          path={fileCard.path}
                          mode="read"
                          status="done"
                          content={fileCard.content}
                        />
                      </div>
                    );
                  }
                }

                return (
                  <div
                    key={index}
                    data-message-text
                    className={cn(
                      "transition-[filter] duration-300 ease-out motion-reduce:transition-none",
                      blurText && "blur-[5px]"
                    )}
                  >
                    <CitationsContext.Provider value={citationResults}>
                      <StreamingMarkdown
                        text={linkifyCitations(part.text)}
                        isStreaming={Boolean(isStreaming)}
                      />
                    </CitationsContext.Provider>
                  </div>
                );
              }

              if (!isUser && (part.type === "data-agent" || isAgentToolPart(part))) {
                if (!agentLogParts.includes(part as any)) return null;
                const toolCallId = "toolCallId" in part ? (part as any).toolCallId : undefined;
                return (
                  <div
                    key={toolCallId ?? `${part.type}-${index}`}
                    className={cn(
                      "mt-1 w-full transition-[filter] duration-300 ease-out motion-reduce:transition-none",
                      blurText && "blur-[5px]"
                    )}
                  >
                    <AgentActionPanel
                      part={part}
                      activity={toolCallId ? agentActivities?.find((activity) => activity.id === toolCallId) : undefined}
                      onAgentCommandAction={onAgentCommandAction}
                    />
                  </div>
                );
              }

              return null;
            })}
          </div>
        )}

        {!isEditing && showActions && (
          <div className={cn("flex items-center gap-1 t-ink-trace animate-in fade-in duration-200", isUser ? "justify-end" : "justify-start")}>
            <button
                onClick={handleCopy}
                className="p-1 sm:p-1.5 rounded-md hover:bg-[var(--theme-panel-3)] hover:text-[var(--theme-bubble-ink)] transition-all duration-150 active:scale-90"
                aria-label="Copy message"
              >
                {copied ? <Check className="w-3 h-3 sm:w-3.5 sm:h-3.5 t-accent scale-110 transition-transform" /> : <Copy className="w-3 h-3 sm:w-3.5 sm:h-3.5" />}
              </button>

            {isUser && onEdit && (
              <button
                onClick={() => {
                  setEditHeight(null);
                  setIsEditing(true);
                }}
                disabled={disableActions}
                className="p-1 sm:p-1.5 rounded-md hover:bg-[var(--theme-panel-3)] hover:text-[var(--theme-bubble-ink)] transition-all duration-150 active:scale-90 disabled:opacity-40 disabled:pointer-events-none"
                aria-label="Edit message"
              >
                <Pencil className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              </button>
            )}

            {!isUser && onRegenerate && (
              <button
                onClick={onRegenerate}
                disabled={disableActions}
                className="p-1 sm:p-1.5 rounded-md hover:bg-[var(--theme-panel-3)] hover:text-[var(--theme-bubble-ink)] transition-all duration-150 active:scale-90 disabled:opacity-40 disabled:pointer-events-none"
                aria-label="Regenerate response"
              >
                <RotateCcw className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              </button>
            )}

            {!isUser && !isStreaming && webSearchResults.length > 0 && (
              <SearchResultsPanel results={webSearchResults} />
            )}

            {!isUser && interrupted === "text" && (
              <span className="ml-1 text-[11px] sm:text-xs t-danger font-medium select-none animate-in fade-in duration-200">
                You stopped the response
              </span>
            )}

            {branchInfo && branchInfo.total > 1 && (
              <div className="flex items-center gap-0.5 select-none">
                <button
                  onClick={() => onBranchNav?.("prev")}
                  disabled={disableActions || branchInfo.current <= 1}
                  className="p-1 sm:p-1.5 rounded-md hover:bg-[var(--theme-panel-3)] hover:text-[var(--theme-bubble-ink)] transition-all duration-150 active:scale-90 disabled:opacity-40 disabled:pointer-events-none"
                  aria-label="Previous version"
                >
                  <ChevronLeft className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                </button>
                <span className="text-[10px] sm:text-[11px] t-ink-trace font-medium tabular-nums whitespace-nowrap">
                  {branchInfo.current} / {branchInfo.total}
                </span>
                <button
                  onClick={() => onBranchNav?.("next")}
                  disabled={disableActions || branchInfo.current >= branchInfo.total}
                  className="p-1 sm:p-1.5 rounded-md hover:bg-[var(--theme-panel-3)] hover:text-[var(--theme-bubble-ink)] transition-all duration-150 active:scale-90 disabled:opacity-40 disabled:pointer-events-none"
                  aria-label="Next version"
                >
                  <ChevronRight className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}















const ChatMessage = memo(ChatMessageInner, (prev, next) => {
  const biPrev = prev.branchInfo;
  const biNext = next.branchInfo;
  const branchInfoEqual =
    (biPrev === undefined || biPrev === null) &&
    (biNext === undefined || biNext === null)
      ? true
      : biPrev?.current === biNext?.current && biPrev?.total === biNext?.total;

  return (
    prev.message === next.message &&
    prev.agentActivities === next.agentActivities &&
    prev.onAgentCommandAction === next.onAgentCommandAction &&
    prev.isStreaming === next.isStreaming &&
    prev.blurText === next.blurText &&
    prev.interrupted === next.interrupted &&
    prev.disableActions === next.disableActions &&
    prev.animateIn === next.animateIn &&
    prev.showThinkingContext === next.showThinkingContext &&
    prev.onOpenAttachment === next.onOpenAttachment &&
    branchInfoEqual
  );
});

export { ChatMessage };

export function TypingIndicator({
  isAnalyzingDocuments = false,
  isSearchingWeb = false,
  isDeepThinking = false,
  isActivelyStreaming = false,
  hasReceivedContent = false,
}: {
  isAnalyzingDocuments?: boolean;
  isSearchingWeb?: boolean;
  isDeepThinking?: boolean;
  isActivelyStreaming?: boolean;
  hasReceivedContent?: boolean;
}) {
  const label = isActivelyStreaming
    ? "Responding..."
    : hasReceivedContent
      ? "Waiting..."
      : isDeepThinking
        ? "DeepThinking..."
        : isAnalyzingDocuments
          ? "File Analysing..."
          : isSearchingWeb
            ? "Searching web..."
            : "Thinking...";

  return (
    <div className="flex w-full max-w-[var(--app-content-width,48rem)] mx-auto mt-1 sm:mt-2 py-1.5 animate-in fade-in duration-200">
      <div
        className="typing-indicator flex w-fit max-w-full min-w-0 items-center gap-1.5 rounded-full t-line-08 t-fill-045 px-2.5 py-1.5 t-shadow-soft sm:gap-2 sm:px-3 sm:py-2"
        role="status"
        aria-label={label}
      >
        <span className="typing-indicator-pulse h-1.5 w-1.5 rounded-full bg-[var(--theme-dot-soft)]" aria-hidden="true" />
        <span className="typing-indicator-dots flex items-center gap-1" aria-hidden="true">
          <span className="typing-indicator-dot" />
          <span className="typing-indicator-dot" />
          <span className="typing-indicator-dot" />
        </span>
        <span className="typing-indicator-label whitespace-nowrap">{label}</span>
      </div>
    </div>
  );
}

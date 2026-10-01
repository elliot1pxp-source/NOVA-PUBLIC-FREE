"use client";

import { cn } from "@/lib/utils";

type NodeVariant = "primary" | "secondary" | "accent" | "muted";

const VARIANT_STYLES: Record<NodeVariant, string> = {
  primary: "t-diagram-node border-[var(--theme-accent)]/50 t-ink-strong",
  secondary: "t-diagram-node border-[var(--theme-accent)]/40 t-ink-strong",
  accent: "t-diagram-node border-[var(--theme-accent-ink)]/50 t-ink-strong",
  muted: "t-panel-4 border t-rule-soft t-ink-muted",
};

function Node({
  children,
  variant = "primary",
  className,
}: {
  children: React.ReactNode;
  variant?: NodeVariant;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border px-3 py-2 text-xs font-medium t-shadow-xs",
        VARIANT_STYLES[variant],
        className
      )}
    >
      {children}
    </div>
  );
}

function Arrow({ label }: { label?: string }) {
  return (
    <div className="flex flex-col items-center t-accent">
      <div className="h-4 w-0.5 bg-[color-mix(in_srgb,var(--theme-accent)_60%,transparent)]" />
      <div className="h-0 w-0 border-l-[5px] border-r-[5px] border-t-[7px] border-l-transparent border-r-transparent border-t-[var(--theme-accent)]" />
      {label && <span className="mt-0.5 text-[9px] t-ink-muted">{label}</span>}
    </div>
  );
}

function BranchArrow() {
  return (
    <div className="flex justify-center">
      <div className="flex h-6 w-6 items-center justify-center rounded-full t-accent-soft t-accent">
        <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
          <path d="M12 5v14M5 12l7 7 7-7" />
        </svg>
      </div>
    </div>
  );
}

export function ChatFlowDiagram() {
  return (
    <div className="w-full rounded-2xl border t-rule-soft t-elevated-glass p-4 sm:p-6 backdrop-blur-2xl">
      <div className="mb-3 flex items-center gap-2">
        <div className="h-2 w-2 rounded-full t-accent-fill" />
        <span className="text-xs font-semibold t-ink-strong">Request Flow</span>
      </div>

      <div className="flex flex-col items-center gap-2">
        <Node variant="primary">User types</Node>
        <Arrow label="ChatInput" />
        <Node variant="primary">ChatView.handleSubmit()</Node>
        <Arrow label="POST /api/chat" />
        <Node variant="primary">messages, model, deepThink, webSearch</Node>

        <div className="w-full max-w-md">
          <BranchArrow />
          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col items-center gap-2">
              <Node variant="secondary">File scan subcall</Node>
              <Arrow label="extraction" />
              <Node variant="secondary">Normalized messages</Node>
            </div>
            <div className="flex flex-col items-center gap-2">
              <Node variant="secondary">tool(webSearch)</Node>
              <Arrow label="/api/search" />
              <Node variant="secondary">SearXNG results → citations</Node>
            </div>
          </div>
        </div>

        <Arrow label="merge" />
        <Node variant="accent">streamTextWithFallback</Node>
        <Arrow label="DeepThink reasoning" />
        <Node variant="accent">writer.write(data-thought/search/file)</Node>
        <Arrow label="render" />
        <Node variant="primary">ChatMessage segments + blocks</Node>

        <div className="w-full max-w-md">
          <BranchArrow />
          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col items-center gap-2">
              <Node variant="muted">localStorage</Node>
            </div>
            <div className="flex flex-col items-center gap-2">
              <Node variant="muted">/api/history</Node>
            </div>
          </div>
          <div className="flex justify-center text-[9px] t-ink-muted">Debounced save</div>
        </div>
      </div>
    </div>
  );
}
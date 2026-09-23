"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Clock, AlertTriangle, Trash2 } from "lucide-react";
import { getAdminKey } from "@/lib/paid-tier";
import { cn } from "@/lib/utils";

type ModelMap = Record<string, string>;

type GlobalSettings = {
  MAIN_BASED_URL_KEY?: string;
  FALLBACK_API_KEY?: string;
  MAIN_BASED_URL?: string;
  FALLBACK_BASED_URL?: string;
  useFallbackAsPrimary?: boolean;
  PRIMARY_MODELS?: ModelMap;
  FALLBACK_MODELS?: ModelMap;
  SYSTEM_PROMPT?: string;
};

type GlobalSettingsHistoryEntry = {
  id: string;
  timestamp: string;
  label: string;
  changedBy: string;
  before: GlobalSettings;
  after: GlobalSettings;
  changes: Record<string, { before: any; after: any }>;
};

const formatHistoryValue = (value: any): string => {
  if (value === null || value === undefined) return "(not set)";
  if (typeof value === "string") return value || "(empty)";
  if (typeof value === "boolean" || typeof value === "number") return String(value);
  return JSON.stringify(value, null, 2);
};

const COLLAPSE_LENGTH = 200;

const ValuePanel = ({
  value,
  isExpanded,
  onToggleExpand,
}: {
  value: any;
  isExpanded: boolean;
  onToggleExpand: () => void;
}) => {
  const formatted = formatHistoryValue(value);
  const needsCollapse = formatted.length > COLLAPSE_LENGTH;

  return (
    <>
      <pre className="whitespace-pre-wrap break-words text-[11px] leading-5 font-mono text-neutral-300">
        {needsCollapse && !isExpanded ? `${formatted.slice(0, COLLAPSE_LENGTH)}…` : formatted}
      </pre>
      {needsCollapse && (
        <button
          type="button"
          onClick={onToggleExpand}
          className="text-xs text-neutral-400 hover:text-white mt-1 underline"
        >
          {isExpanded ? "Show Less" : "Expand Full Value"}
        </button>
      )}
    </>
  );
};

export default function GlobalSettingsHistoryPage() {
  const [history, setHistory] = useState<GlobalSettingsHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedValues, setExpandedValues] = useState<Set<string>>(new Set());
  const [deletingSet, setDeletingSet] = useState<Set<string>>(new Set());

  const toggleExpand = (id: string, key: string, type: "before" | "after") =>
    setExpandedValues((prev) => {
      const next = new Set(prev);
      const token = `${id}-${key}-${type}`;
      if (next.has(token)) {
        next.delete(token);
      } else {
        next.add(token);
      }
      return next;
    });

  const isExpanded = (id: string, key: string, type: "before" | "after") =>
    expandedValues.has(`${id}-${key}-${type}`);

  const handleDelete = async (id: string) => {
    setDeletingSet((prev) => new Set(prev).add(id));
    try {
      const response = await fetch(`/api/admin/global-settings/history`, {
        method: "DELETE",
        cache: "no-store",
        headers: {
          Authorization: `Bearer ${getAdminKey()}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ id }),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Failed to delete entry");
      }

      setHistory((prev) => prev.filter((entry) => entry.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setDeletingSet((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  useEffect(() => {
    const loadHistory = async () => {
      const adminKey = getAdminKey();
      if (!adminKey) {
        setError("Admin authentication required. Please sign in from the admin panel.");
        setLoading(false);
        return;
      }

      try {
        const response = await fetch("/api/admin/global-settings/history", {
          cache: "no-store",
          headers: {
            Authorization: `Bearer ${adminKey}`,
          },
        });
        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || "Failed to load history");
        }

        setHistory(data.history ?? []);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    };

    void loadHistory();
  }, []);

  return (
    <div className="min-h-screen bg-[#090a0f] text-neutral-100 selection:bg-neutral-800">
      <header className="sticky top-0 z-40 bg-[#090a0f]/90 backdrop-blur-md border-b border-neutral-800/80 px-6 sm:px-12 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Link
            href="/gihreheiedjvdkvhdkjpp1"
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-neutral-900 hover:bg-neutral-800 text-neutral-400 hover:text-white border border-neutral-800 text-xs font-medium transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Control Room</span>
          </Link>
          <div className="h-4 w-px bg-neutral-800 hidden sm:block" />
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-widest text-neutral-400 hidden sm:inline-block">
              Audit Logs
            </span>
          </div>
        </div>
      </header>

      <main className="max-w-5xl w-full mx-auto px-6 sm:px-12 py-10 sm:py-14 space-y-10">
        <div className="space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-md bg-neutral-900 border border-neutral-800 text-neutral-300 text-xs font-mono">
            <span>AUDIT LOG</span>
            <span>•</span>
            <span>SETTINGS HISTORY</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
            Configuration Change History
          </h1>
          <p className="text-base text-neutral-400 max-w-2xl leading-relaxed">
            Detailed chronological record of modified runtime endpoints, prompt changes, and access keys.
          </p>
        </div>

        {loading ? (
          <div className="rounded-2xl bg-neutral-900/40 border border-neutral-800 p-8 text-xs text-neutral-400 font-mono">
            Loading configuration history…
          </div>
        ) : error ? (
          <div className="rounded-2xl bg-red-950/40 border border-red-500/30 p-6 text-xs text-red-300 flex items-center gap-3">
            <AlertTriangle className="w-5 h-5 text-red-400 shrink-0" />
            <span>{error}</span>
          </div>
        ) : history.length === 0 ? (
          <div className="rounded-2xl bg-neutral-900/40 border border-neutral-800 p-8 text-center text-xs text-neutral-500">
            No history entries found. Save global settings from the admin panel to create audit records.
          </div>
        ) : (
          <div className="space-y-4">
            {history.map((entry) => (
              <div key={entry.id} className="rounded-2xl bg-neutral-900/40 border border-neutral-800 p-6 space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="text-sm font-semibold text-white">{entry.label || "Global settings updated"}</h2>
                    <p className="text-xs text-neutral-500 mt-0.5">{new Date(entry.timestamp).toLocaleString()} · {entry.changedBy}</p>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <div className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-800 bg-neutral-900 px-3 py-1 text-xs font-mono text-neutral-400">
                      <Clock className="w-3.5 h-3.5" />
                      {Object.keys(entry.changes).length} change{Object.keys(entry.changes).length === 1 ? "" : "s"}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDelete(entry.id)}
                      disabled={deletingSet.has(entry.id)}
                      className="p-2 rounded-lg text-neutral-400 hover:text-red-400 hover:bg-neutral-800 transition-colors disabled:opacity-40"
                      title="Delete this history entry"
                      aria-label="Delete history entry"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="space-y-3 pt-2">
                  {Object.entries(entry.changes).map(([key, change]) => (
                    <div key={key} className="rounded-xl bg-neutral-950 border border-neutral-800/80 p-4 space-y-2">
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-semibold font-mono text-neutral-200">{key}</p>
                        <span className="text-[10px] uppercase font-mono tracking-wider text-neutral-500">Modified</span>
                      </div>
                      <div className="grid gap-3 md:grid-cols-2">
                        <div className="rounded-lg bg-neutral-900/80 border border-neutral-800 p-3 text-xs">
                          <div className="text-[11px] font-semibold text-neutral-500 uppercase font-mono tracking-wider mb-1.5">Before</div>
                          <ValuePanel
                            value={change.before}
                            isExpanded={isExpanded(entry.id, key, "before")}
                            onToggleExpand={() => toggleExpand(entry.id, key, "before")}
                          />
                        </div>
                        <div className="rounded-lg bg-neutral-900/80 border border-neutral-800 p-3 text-xs">
                          <div className="text-[11px] font-semibold text-neutral-400 uppercase font-mono tracking-wider mb-1.5">After</div>
                          <ValuePanel
                            value={change.after}
                            isExpanded={isExpanded(entry.id, key, "after")}
                            onToggleExpand={() => toggleExpand(entry.id, key, "after")}
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}

"use client";

import { ThemeSwitcher } from "@/components/theme-switcher";
import { DEVELOPER_MODE } from "@/lib/developer-mode";
import { getPaidTierData, getServerMode, openPaidTierDialog } from "@/lib/paid-tier";
import { ModelSettings, clearClientCaches, loadHideChatTitles, loadMessages, type AgentModePreference } from "@/lib/storage";
import { useFocusTrap } from "@/lib/use-focus-trap";
import { useIsMobile } from "@/lib/use-is-mobile";
import { cn } from "@/lib/utils";
import {
    Crown,
    Ghost,
    List,
    MoreHorizontal,
    Palette,
    PanelLeftClose,
    PanelLeftOpen,
    Pencil,
    Pin,
    PinOff,
    Plus,
    Search,
    Settings,
    Trash2,
    X,
} from "lucide-react";
import Image from "next/image";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useId, useRef, useState } from "react";

const SettingsDialog = dynamic(
  () => import("@/components/settings-dialog").then((module) => module.SettingsDialog),
  { loading: () => null },
);
export type Chat = {
  id: string;
  title: string;
  createdAt: Date;
  pinned?: boolean;
};




export let sidebarHistoryOpenPersist = false;

type Props = {
  chats: Chat[];
  activeChatId: string | null;
  onNewChat: () => void;
  temporaryMode: boolean;
  onToggleTemporary: () => void;
  onSelectChat: (id: string) => void;
  onTogglePin: (id: string) => void;
  onRenameChat: (id: string, title: string) => void;
  onDeleteChat: (id: string) => void;
  onDeleteAllChats: () => void;
  modelSettings: ModelSettings;
  onUpdateModelSettings: (settings: ModelSettings) => void;
  agentModePreference: AgentModePreference;
  onAgentModeChange: (mode: AgentModePreference) => void;
  
  historyOpen: boolean;
  onHistoryOpenChange: (open: boolean) => void;
};

/**
 * Shared confirmation modal for the two destructive sidebar flows.
 *
 * Both copies previously set `aria-modal="true"` but only dismissed on a
 * backdrop click, so Escape did nothing and focus could wander into the page
 * behind. This variant traps Tab, closes on Escape, and restores focus.
 */
function ConfirmModal({
  open,
  onClose,
  title,
  body,
  confirmLabel,
  onConfirm,
  confirmClassName,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  body: string;
  confirmLabel: string;
  onConfirm: () => void;
  confirmClassName?: string;
}) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(panelRef, open);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center t-scrim backdrop-blur-md px-4 animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        ref={panelRef}
        className="relative w-full max-w-sm overflow-hidden rounded-2xl t-panel-glass t-rule-soft p-6 t-shadow-lg backdrop-blur-2xl animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-1 text-base font-semibold t-ink-strong">{title}</div>
        <p className="mb-6 text-sm leading-relaxed t-ink-muted">{body}</p>
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full t-fill-05 px-4 py-2 text-sm font-medium t-ink-soft hover:bg-[color-mix(in_srgb,var(--theme-ink)_10%,transparent)] hover:text-[var(--theme-ink-strong)] transition-all active:scale-95"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={cn(
              "px-4 py-2 text-sm font-semibold transition-all active:scale-95",
              confirmClassName
            )}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

function groupChats(chats: Chat[]) {
  const pinned = chats.filter((c) => c.pinned);
  const now = new Date();
  const today: Chat[] = [];
  const yesterday: Chat[] = [];
  const sevenDays: Chat[] = [];
  const older: Chat[] = [];

  chats
    .filter((c) => !c.pinned)
    .forEach((c) => {
      const diff = (now.getTime() - c.createdAt.getTime()) / (1000 * 60 * 60 * 24);
      if (diff < 1) today.push(c);
      else if (diff < 2) yesterday.push(c);
      else if (diff <= 7) sevenDays.push(c);
      else older.push(c);
    });

  return { pinned, today, yesterday, sevenDays, older };
}

function ChatItem({
  chat,
  isActive,
  onClick,
  menuOpen,
  onToggleMenu,
  onTogglePin,
  onRename,
  onDelete,
  isMobile = false,
  selectionMode = false,
  isSelected = false,
  onToggleSelection,
  renaming = false,
  renameValue = "",
  onRenameValueChange,
  onRenameCommit,
  onRenameCancel,
  renameInputRef,
  hideChatTitles = false,
}: {
  chat: Chat;
  isActive: boolean;
  onClick: () => void;
  menuOpen: boolean;
  onToggleMenu: () => void;
  onTogglePin: () => void;
  onRename: () => void;
  onDelete: () => void;
  isMobile?: boolean;
  selectionMode?: boolean;
  isSelected?: boolean;
  onToggleSelection?: () => void;
  renaming?: boolean;
  renameValue?: string;
  onRenameValueChange?: (value: string) => void;
  onRenameCommit?: () => void;
  onRenameCancel?: () => void;
  renameInputRef?: React.RefObject<HTMLInputElement | null>;
  hideChatTitles?: boolean;
}) {
  return (
    <div className="relative group px-1 my-0.5 flex items-stretch">
      {/*
        The row used to be a single <button> with a role="button" <span>
        nested inside it for the overflow menu. Nested interactive content is
        invalid HTML and screen readers announce it as one control, so the
        menu is now a sibling <button> inside a flex row that renders
        identically.
      */}
      {renaming ? (
        <input
          ref={renameInputRef}
          value={renameValue}
          onChange={(e) => onRenameValueChange?.(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              onRenameCommit?.();
            } else if (e.key === "Escape") {
              e.preventDefault();
              onRenameCancel?.();
            }
          }}
          onBlur={onRenameCommit}
          aria-label="Chat title"
          maxLength={200}
          className="min-w-0 flex-1 t-panel-3 t-line-25 rounded-2xl px-3.5 py-2.5 text-xs font-medium t-input-ink outline-none"
        />
      ) : (
      <button
        type="button"
        onClick={() => {
          if (selectionMode && onToggleSelection) {
            onToggleSelection();
            return;
          }
          onClick();
        }}
        className={cn(
          "relative min-w-0 flex-1 text-left px-3.5 py-2.5 rounded-2xl text-xs font-medium transition-all duration-200 flex items-center gap-2.5 select-none",
          selectionMode
            ? isSelected
              ? "t-fill-10 t-ink-strong font-semibold"
              : "t-ink-muted hover:bg-[color-mix(in_srgb,var(--theme-ink)_4%,transparent)] hover:text-[var(--theme-ink-strong)]"
            : isActive
              ? "t-fill-10 t-ink-strong font-semibold"
              : "t-ink-muted hover:bg-[color-mix(in_srgb,var(--theme-ink)_4%,transparent)] hover:text-[var(--theme-ink-strong)]"
        )}
      >
        {selectionMode && (
          <span className="flex-shrink-0 mr-0.5">
            <span
              className={cn(
                "inline-flex h-4 w-4 items-center justify-center rounded border text-[10px]",
                isSelected
                  ? "t-ink-strong-fill t-ink-inverse border-[var(--theme-ink-strong)]"
                  : "t-line-20 text-transparent"
              )}
            >
              ✓
            </span>
          </span>
        )}

        <span className="min-w-0 flex-1 truncate leading-snug">{hideChatTitles && !renaming ? "Chat" : chat.title}</span>
      </button>
      )}

      {!selectionMode && !renaming && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleMenu();
          }}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-label={`Options for ${hideChatTitles ? "private chat" : chat.title}`}
          className={cn(
            "absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-lg flex-shrink-0 transition-all duration-200 hover:bg-[color-mix(in_srgb,var(--theme-ink)_10%,transparent)] hover:text-[var(--theme-ink-strong)]",
            isMobile
              ? "opacity-100"
              : menuOpen
                ? "opacity-100 t-fill-10 t-ink-strong"
                : "opacity-0 group-hover:opacity-70 focus-visible:opacity-100"
          )}
        >
          <MoreHorizontal className="w-3.5 h-3.5" />
        </button>
      )}

      {menuOpen && (
        <div className="absolute right-2 top-9 z-30 w-44 rounded-2xl t-panel-2-glass backdrop-blur-2xl t-rule-soft t-shadow p-1.5 animate-in fade-in slide-in-from-top-1 duration-150">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRename();
            }}
            className="w-full flex items-center gap-2.5 px-2.5 py-1.5 text-xs t-ink-soft hover:bg-[color-mix(in_srgb,var(--theme-ink)_10%,transparent)] hover:text-[var(--theme-ink-strong)] rounded-xl transition-colors font-medium"
          >
            <Pencil className="w-3.5 h-3.5 t-ink-muted" />
            Rename
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onTogglePin();
            }}
            className="w-full flex items-center gap-2.5 px-2.5 py-1.5 text-xs t-ink-soft hover:bg-[color-mix(in_srgb,var(--theme-ink)_10%,transparent)] hover:text-[var(--theme-ink-strong)] rounded-xl transition-colors font-medium"
          >
            {chat.pinned ? (
              <>
                <PinOff className="w-3.5 h-3.5 t-ink-muted" />
                Unpin
              </>
            ) : (
              <>
                <Pin className="w-3.5 h-3.5 t-ink-muted" />
                Pin
              </>
            )}
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            className="w-full flex items-center gap-2.5 px-2.5 py-1.5 text-xs t-danger hover:bg-[color-mix(in_srgb,var(--theme-danger)_12%,transparent)] rounded-xl transition-colors mt-1 font-medium"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete
          </button>
        </div>
      )}
    </div>
  );
}

function SectionLabel({ label, count }: { label: string; count?: number }) {
  return (
    <div className="px-3 pt-4 pb-1.5 flex items-center justify-between select-none">
      <span className="text-[10px] font-semibold uppercase tracking-[0.16em] t-ink-faint">{label}</span>
      {count !== undefined && count > 0 && (
        <span className="text-[10px] font-mono t-ink-subtle t-fill-04 px-1.5 py-0.2 rounded-md">{count}</span>
      )}
    </div>
  );
}

const SIDEBAR_WIDTH_KEY = "nova_sidebar_width_v1";
const MIN_SIDEBAR_WIDTH = 320;
const DEFAULT_SIDEBAR_WIDTH = 320;
const MAX_SIDEBAR_WIDTH = 0.5;

export function NovaSidebar({
  chats,
  activeChatId,
  onNewChat,
  temporaryMode,
  onToggleTemporary,
  onSelectChat,
  onTogglePin,
  onRenameChat,
  onDeleteChat,
  onDeleteAllChats,
  modelSettings,
  onUpdateModelSettings,
  agentModePreference,
  onAgentModeChange,
  historyOpen,
  onHistoryOpenChange,
}: Props) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  /*
   * Renaming used to shell out to window.prompt(), which is blocked in most
   * in-app browsers, cannot be styled, and drops the user into a separate
   * native dialog. Renaming is now an inline input on the row itself.
   */
  const [renamingChatId, setRenamingChatId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [hideChatTitles, setHideChatTitles] = useState(loadHideChatTitles);
  useEffect(() => {
    const update = (event: Event) => setHideChatTitles(Boolean((event as CustomEvent<boolean>).detail));
    window.addEventListener("nova:hide-chat-titles", update);
    return () => window.removeEventListener("nova:hide-chat-titles", update);
  }, []);
  /*
   * Agent mode cannot be enabled without a working local companion. The
   * composer dispatches `nova:agent-blocked` with the reason; it is surfaced
   * here as a dialog (owned by the sidebar, which renders the modals) instead of
   * inline text under the toggle.
   */
  const [agentSetupNotice, setAgentSetupNotice] = useState("");
  useEffect(() => {
    const showAgentNotice = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      if (typeof detail === "string" && detail.trim()) setAgentSetupNotice(detail);
    };
    window.addEventListener("nova:agent-blocked", showAgentNotice);
    return () => window.removeEventListener("nova:agent-blocked", showAgentNotice);
  }, []);
  const [themeOpen, setThemeOpen] = useState(false);
  const themeButtonRef = useRef<HTMLButtonElement | null>(null);
  const [deletePendingChatId, setDeletePendingChatId] = useState<string | null>(null);
  const [bulkDeletePending, setBulkDeletePending] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedChatIds, setSelectedChatIds] = useState<Set<string>>(new Set());
  const isMobile = useIsMobile();
  const [sidebarWidth, setSidebarWidth] = useState<number>(DEFAULT_SIDEBAR_WIDTH);
  const [mobileSidebarWidth, setMobileSidebarWidth] = useState(280);
  const [isResizing, setIsResizing] = useState(false);
  const isResizingRef = useRef(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(SIDEBAR_WIDTH_KEY);
      if (saved) {
        const parsed = parseInt(saved, 10);
        if (!isNaN(parsed) && parsed >= MIN_SIDEBAR_WIDTH && parsed <= window.innerWidth * MAX_SIDEBAR_WIDTH) {
          setSidebarWidth(parsed);
        }
      }
    } catch {
      // ignore
    }
  }, []);

  const handleResizeStart = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    setIsResizing(true);
    isResizingRef.current = true;
    document.body.style.cursor = isMobile ? "ew-resize" : "col-resize";
    document.body.style.userSelect = "none";

    const handlePointerMove = (moveEvent: PointerEvent) => {
      if (!isResizingRef.current) return;
      const minWidth = isMobile ? 240 : MIN_SIDEBAR_WIDTH;
      const maxWidth = isMobile
        ? Math.max(minWidth, window.innerWidth * 0.9)
        : Math.max(MIN_SIDEBAR_WIDTH, window.innerWidth * MAX_SIDEBAR_WIDTH);
      const newWidth = Math.min(Math.max(moveEvent.clientX, minWidth), maxWidth);
      if (isMobile) setMobileSidebarWidth(newWidth);
      else setSidebarWidth(newWidth);
    };

    const stopResizing = (upEvent: PointerEvent) => {
      if (!isResizingRef.current) return;
      isResizingRef.current = false;
      setIsResizing(false);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", stopResizing);
      window.removeEventListener("pointercancel", stopResizing);

      if (!isMobile) {
        const maxWidth = Math.max(MIN_SIDEBAR_WIDTH, window.innerWidth * MAX_SIDEBAR_WIDTH);
        const finalWidth = Math.min(Math.max(upEvent.clientX, MIN_SIDEBAR_WIDTH), maxWidth);
        try {
          localStorage.setItem(SIDEBAR_WIDTH_KEY, String(finalWidth));
        } catch {
          // ignore
        }
      }
    };

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", stopResizing);
    window.addEventListener("pointercancel", stopResizing);
  }, [isMobile]);

  useEffect(() => {
    return () => {
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, []);

  useEffect(() => {
    sidebarHistoryOpenPersist = historyOpen;
  }, [historyOpen]);

  
  
  

  const groups = groupChats(chats);
  
  
  
  
  
  
  
  const themePanelId = useId();
  const [sidebarMounted, setSidebarMounted] = useState(false);
  useEffect(() => setSidebarMounted(true), []);
  const isPaidTierActive = sidebarMounted && getServerMode() === "paid" && getPaidTierData() !== null;
  const tierLabel = isPaidTierActive ? "Paid Tier" : "Free Tier";

  const openHistoryWithSearch = () => {
    onHistoryOpenChange(true);
    setSearchOpen(true);
    setMenuOpenId(null);
  };

  const openHistoryAndReset = () => {
    onHistoryOpenChange(true);
    setSearchOpen(false);
    setMenuOpenId(null);
  };

  const confirmDeleteChat = (chatId: string) => {
    setDeletePendingChatId(chatId);
    setMenuOpenId(null);
  };

  const commitRename = () => {
    const chatId = renamingChatId;
    if (!chatId) return;
    const title = renameValue.trim();
    // Treat an empty or unchanged title as a cancel rather than letting the
    // chat end up nameless.
    if (title) onRenameChat(chatId, title);
    setRenamingChatId(null);
  };

  const cancelRename = () => {
    setRenamingChatId(null);
  };

  // Focus and select the whole title so typing replaces it.
  useEffect(() => {
    if (!renamingChatId) return;
    const input = renameInputRef.current;
    if (!input) return;
    input.focus();
    input.select();
  }, [renamingChatId]);

  const cancelDelete = () => {
    setDeletePendingChatId(null);
  };

  const submitDeleteChat = () => {
    if (!deletePendingChatId) return;
    onDeleteChat(deletePendingChatId);
    setDeletePendingChatId(null);
  };

  const enterSelectionMode = () => {
    setSelectionMode(true);
    setSelectedChatIds(new Set());
    setSearchOpen(false);
  };

  const exitSelectionMode = () => {
    setSelectionMode(false);
    setSelectedChatIds(new Set());
  };

  const toggleChatSelection = (chatId: string) => {
    setSelectedChatIds((prev) => {
      const next = new Set(prev);
      if (next.has(chatId)) next.delete(chatId);
      else next.add(chatId);
      return next;
    });
  };

  const deselectAll = () => {
    setSelectedChatIds(new Set());
  };

  const bulkDeleteSelected = () => {
    if (selectedChatIds.size === 0) return;
    setBulkDeletePending(true);
  };

  const cancelBulkDelete = () => {
    setBulkDeletePending(false);
  };

  const submitBulkDelete = () => {
    if (selectedChatIds.size === 0) return;
    selectedChatIds.forEach((id) => {
      if (id !== activeChatId) onDeleteChat(id);
    });
    onDeleteChat(activeChatId ?? "");
    setBulkDeletePending(false);
    exitSelectionMode();
  };

  const bulkTogglePinSelected = () => {
    if (selectedChatIds.size === 0) return;
    selectedChatIds.forEach((id) => onTogglePin(id));
    exitSelectionMode();
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        onNewChat();
        openHistoryAndReset();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onNewChat]);

  useEffect(() => {
    if (!menuOpenId) return;
    const close = () => setMenuOpenId(null);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [menuOpenId]);

  
  
  useEffect(() => {
    if (!historyOpen) return;
    if (!isMobile) return;
    // Lock background scroll while the history drawer covers the viewport.
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [historyOpen, isMobile]);

  const queryTerms = searchQuery.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const filtered = queryTerms.length
    ? chats.filter((chat) => {
        const title = chat.title.toLocaleLowerCase();
        if (queryTerms.every((term) => title.includes(term))) return true;
        const messages = loadMessages<any>(chat.id);
        const content = messages.map((message) => {
          if (!Array.isArray(message?.parts)) return "";
          return message.parts.map((part: any) => {
            if (part?.type === "text") return part.text ?? "";
            if (part?.type === "data-thought") return part.data?.text ?? "";
            if (typeof part?.input === "string" || typeof part?.output === "string") return `${part.input ?? ""} ${part.output ?? ""}`;
            if (part?.input || part?.output) {
              try { return JSON.stringify(part.input ?? part.output); } catch { return ""; }
            }
            return "";
          }).join(" ");
        }).join(" ").toLocaleLowerCase();
        return queryTerms.every((term) => content.includes(term));
      })
    : null;

  const renderList = (list: Chat[]) =>
    list.map((chat) => (
      <ChatItem
        key={chat.id}
        hideChatTitles={hideChatTitles}
        chat={chat}
        isActive={chat.id === activeChatId}
        isMobile={isMobile}
        selectionMode={selectionMode}
        isSelected={selectedChatIds.has(chat.id)}
        onToggleSelection={() => toggleChatSelection(chat.id)}
        onClick={() => {
          if (selectionMode) return;
          onSelectChat(chat.id);
          // Selecting a chat on mobile should dismiss the drawer, since it
          // covers the conversation the user just picked.
          if (isMobile) {
            onHistoryOpenChange(false);
          }
        }}
        menuOpen={!selectionMode && menuOpenId === chat.id}
        onToggleMenu={() => {
          if (selectionMode) return;
          setMenuOpenId((id) => (id === chat.id ? null : chat.id));
        }}
        onTogglePin={() => {
          onTogglePin(chat.id);
          setMenuOpenId(null);
        }}
        onRename={() => {
          const current = chats.find((c) => c.id === chat.id);
          setRenameValue(current?.title ?? "");
          setRenamingChatId(chat.id);
          setMenuOpenId(null);
        }}
        onDelete={() => {
          confirmDeleteChat(chat.id);
        }}
        renaming={renamingChatId === chat.id}
        renameValue={renameValue}
        onRenameValueChange={setRenameValue}
        onRenameCommit={commitRename}
        onRenameCancel={cancelRename}
        renameInputRef={renameInputRef}
      />
    ));

  return (
    <>
      {}
      {!historyOpen && (
        <div className="fixed left-4 top-4 z-40 flex items-center gap-1 animate-in fade-in duration-200">
          <div className="relative flex items-center gap-1 rounded-full t-surface-glass-90 t-line-15 p-1 t-shadow-2xl backdrop-blur-2xl">
            <button
              onClick={() => {
                onHistoryOpenChange(true);
                setSearchOpen(false);
                setMenuOpenId(null);
              }}
              className="flex h-8 w-8 items-center justify-center rounded-full t-ink-muted transition-colors hover:bg-[color-mix(in_srgb,var(--theme-ink)_10%,transparent)] hover:text-[var(--theme-ink-strong)]"
              aria-label="Open sidebar"
              data-tooltip="Open sidebar"
              data-tooltip-placement="bottom"
              data-tooltip-align="start"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
            <button
              onClick={openHistoryWithSearch}
              className="hidden h-8 w-8 items-center justify-center rounded-full t-ink-muted transition-colors hover:bg-[color-mix(in_srgb,var(--theme-ink)_10%,transparent)] hover:text-[var(--theme-ink-strong)] md:flex"
              aria-label="Search chats"
              data-tooltip="Search chats"
              data-tooltip-placement="bottom"
              data-tooltip-align="start"
            >
              <Search className="w-4 h-4" />
            </button>
            <button
              onClick={() => {
                onNewChat();
                openHistoryAndReset();
              }}
              className="hidden h-8 w-8 items-center justify-center rounded-full t-ink-muted transition-colors hover:bg-[color-mix(in_srgb,var(--theme-ink)_10%,transparent)] hover:text-[var(--theme-ink-strong)] md:flex"
              aria-label="New chat"
              data-tooltip="New chat"
              data-tooltip-placement="bottom"
              data-tooltip-align="start"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {}
      {isMobile && (
        <div
          aria-hidden="true"
          className={cn(
            "fixed inset-0 t-scrim-soft backdrop-blur-sm z-30 md:hidden transition-opacity duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]",
            historyOpen ? "opacity-100" : "pointer-events-none opacity-0"
          )}
          onClick={() => onHistoryOpenChange(false)}
        />
      )}

      {/* Main Sidebar Panel */}
      <aside
        style={{
          width: historyOpen ? (isMobile ? `min(${mobileSidebarWidth}px, 90vw)` : `${sidebarWidth}px`) : "0px",
          minWidth: historyOpen ? (isMobile ? `min(${mobileSidebarWidth}px, 90vw)` : `${sidebarWidth}px`) : "0px",
          maxWidth: isMobile ? "90vw" : "50vw",
        }}
        className={cn(
          "fixed md:relative inset-y-0 left-0 z-40 md:z-30 flex flex-col h-full t-surface-glass md:bg-[color-mix(in_srgb,var(--theme-surface)_90%,transparent)] border-r t-rule-soft backdrop-blur-xl will-change-[width,transform] select-none transform-gpu",
          isResizing ? "transition-none" : "transition-[width,min-width,translate,opacity] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]",
          historyOpen
            ? "translate-x-0 opacity-100"
            : "-translate-x-full md:translate-x-0 opacity-0 md:opacity-100 overflow-hidden border-none"
        )}
      >
        <div
          className={cn(
            "flex flex-col h-full w-full transition-opacity duration-200 ease-out",
            historyOpen ? "overflow-visible" : "overflow-hidden",
            historyOpen ? "opacity-100 delay-100" : "opacity-0 pointer-events-none"
          )}
        >
          {}
          {selectionMode ? (
            <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-3 flex-shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="relative group/logo">
                  <Image src="/nova-logo.png" alt="NOVA" width={28} height={28} loading="eager" className="relative rounded-lg" />
                </div>
                <span className="t-ink-strong font-semibold text-sm tracking-wide">
                  Selected {selectedChatIds.size}
                </span>
              </div>

              <div className="flex items-center gap-1">
                <button
                  onClick={deselectAll}
                  className="px-2.5 py-1.5 rounded-lg text-[10px] font-semibold t-ink-soft hover:text-[var(--theme-ink-strong)] hover:bg-[color-mix(in_srgb,var(--theme-ink)_10%,transparent)] transition-colors"
                >
                  Deselect all
                </button>
                <button
                  onClick={exitSelectionMode}
                  className="p-1.5 rounded-lg t-ink-muted hover:text-[var(--theme-ink-strong)] hover:bg-[color-mix(in_srgb,var(--theme-ink)_10%,transparent)] transition-colors"
                  aria-label="Close selection"
                  data-tooltip="Close selection"
                  data-tooltip-placement="bottom"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-3 flex-shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="relative group/logo">
                  <Image src="/nova-logo.png" alt="NOVA" width={28} height={28} loading="eager" className="relative rounded-lg" />
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <span className="whitespace-nowrap t-ink-strong font-semibold text-sm tracking-wide">NOVA</span>
                  {/* Free/Paid is paywall status; with no paywall there is no
                      status worth showing. */}
                  {DEVELOPER_MODE ? null : (
                    <span
                      className={cn(
                        "shrink-0 whitespace-nowrap text-[9px] font-bold px-1.5 py-0.5 rounded-md tracking-wider",
                        isPaidTierActive
                          ? "t-amber t-amber-soft-15"
                          : "t-ink-strong-90 t-fill-15"
                      )}
                    >
                      {tierLabel}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  onClick={() => setSearchOpen((v) => !v)}
                  className={cn(
                    "p-1.5 rounded-lg hover:text-[var(--theme-ink-strong)] hover:bg-[color-mix(in_srgb,var(--theme-ink)_10%,transparent)] transition-colors",
                    searchOpen ? "t-fill-10 t-ink-strong" : "t-ink-muted"
                  )}
                  aria-label="Search chats"
                  data-tooltip="Search chats"
                  data-tooltip-placement="bottom"
                >
                  <Search className="w-4 h-4" />
                </button>
                <button
                  onClick={enterSelectionMode}
                  className="p-1.5 rounded-lg t-ink-muted hover:text-[var(--theme-ink-strong)] hover:bg-[color-mix(in_srgb,var(--theme-ink)_10%,transparent)] transition-colors"
                  aria-label="Select chats"
                  data-tooltip="Select chats"
                  data-tooltip-placement="bottom"
                >
                  <List className="w-4 h-4" />
                </button>
                <button
                  onClick={() => {
                    onHistoryOpenChange(false);
                    setSearchOpen(false);
                    setMenuOpenId(null);
                  }}
                  className="p-1.5 rounded-lg t-ink-muted hover:text-[var(--theme-ink-strong)] hover:bg-[color-mix(in_srgb,var(--theme-ink)_10%,transparent)] transition-opacity"
                  aria-label="Close chat history"
                  data-tooltip="Close sidebar"
                  data-tooltip-placement="bottom"
                >
                  <PanelLeftClose className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {}
          <div className="px-3 pt-1 pb-2 space-y-1 flex-shrink-0">
            <button
              onClick={() => {
                onNewChat();
                openHistoryAndReset();
              }}
              className="w-full flex items-center justify-between gap-2 whitespace-nowrap px-3.5 py-2.5 rounded-2xl t-fill-10 hover:bg-[color-mix(in_srgb,var(--theme-ink)_15%,transparent)] t-ink-strong text-xs font-semibold transition-all duration-200 active:scale-[0.98]"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex items-center justify-center w-5 h-5 rounded-lg t-ink-strong-fill t-ink-inverse font-bold">
                  <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                </div>
                <span className="whitespace-nowrap font-semibold t-ink-strong">New chat</span>
              </div>
              <span className="shrink-0 whitespace-nowrap text-[10px] t-ink-strong-70 font-mono t-fill-10 px-1.5 py-0.5 rounded-md">
                ⌘K
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                onToggleTemporary();
                if (isMobile) {
                  onHistoryOpenChange(false);
                  setSearchOpen(false);
                  setMenuOpenId(null);
                }
              }}
              className={cn(
                "w-full flex items-center justify-between gap-2 whitespace-nowrap px-3.5 py-2.5 rounded-xl text-xs font-medium transition-all duration-300 active:scale-[0.98]",
                temporaryMode
                  ? "t-fill-30 t-line-40 t-ink t-shadow-xs"
                  : "t-fill-03 t-line-05 t-ink-muted hover:bg-[color-mix(in_srgb,var(--theme-ink)_8%,transparent)] hover:text-[var(--theme-ink-strong)]"
              )}
              aria-pressed={temporaryMode}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <Ghost className={cn("w-4 h-4 transition-transform duration-300", temporaryMode ? "t-ink scale-110" : "t-ink-muted")} />
                <span className="truncate whitespace-nowrap font-medium">{temporaryMode ? "Temporary Mode Active" : "Temporary Chat"}</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span
                  className={cn(
                    "h-2 w-2 rounded-full transition-all duration-300",
                    temporaryMode ? "bg-[var(--theme-ink-muted)] ring-2 ring-[color-mix(in_srgb,var(--theme-ink-muted)_30%,transparent)] animate-pulse" : "t-ink-ghost"
                  )}
                />
              </span>
            </button>
          </div>

          {}
          {searchOpen && (
            <div className="px-3 pb-2 pt-1 flex-shrink-0 animate-in fade-in slide-in-from-top-1 duration-150">
              <div className="relative flex items-center">
                <Search className="w-3.5 h-3.5 t-ink-muted absolute left-3 pointer-events-none" />
                <input
                  autoFocus
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search history..."
                  className="w-full t-input focus:bg-[color-mix(in_srgb,var(--theme-ink)_8%,transparent)] rounded-xl pl-8 pr-7 py-1.5 text-xs t-input-ink t-placeholder focus:outline-none transition-colors"
                />
                {searchQuery && (
                  <button
                    onClick={() => setSearchQuery("")}
                    className="absolute right-2 t-ink-muted hover:text-[var(--theme-ink-strong)] p-0.5 rounded-md"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          )}

          {}
          <div className="relative flex-1 min-h-0 overflow-hidden">
          <nav className="h-full overflow-y-auto px-1 py-1 space-y-0.5">
            {filtered ? (
              filtered.length > 0 ? (
                renderList(filtered)
              ) : (
                <div className="px-4 py-8 text-center text-xs t-ink-faint">
                  No matching chats found
                </div>
              )
            ) : chats.length === 0 ? (
              <div className="px-4 py-12 text-center text-xs t-ink-faint flex flex-col items-center gap-2">
                <span>No conversation history yet</span>
              </div>
            ) : (
              <>
                {groups.pinned.length > 0 && (
                  <>
                    <SectionLabel label="Pinned" count={groups.pinned.length} />
                    {renderList(groups.pinned)}
                  </>
                )}
                {groups.today.length > 0 && (
                  <>
                    <SectionLabel label="Today" count={groups.today.length} />
                    {renderList(groups.today)}
                  </>
                )}
                {groups.yesterday.length > 0 && (
                  <>
                    <SectionLabel label="Yesterday" count={groups.yesterday.length} />
                    {renderList(groups.yesterday)}
                  </>
                )}
                {groups.sevenDays.length > 0 && (
                  <>
                    <SectionLabel label="7 Days" count={groups.sevenDays.length} />
                    {renderList(groups.sevenDays)}
                  </>
                )}
                {groups.older.length > 0 && (
                  <>
                    <SectionLabel label="Older" count={groups.older.length} />
                    {renderList(groups.older)}
                  </>
                )}
              </>
            )}
          </nav>
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 h-14 t-fade-bottom"
            aria-hidden="true"
          />
          </div>

          {}
          <div className="p-3 flex-shrink-0">
            {/*
              Both footers stay mounted and cross-fade in the same grid cell.
              A ternary swap remounted the buttons, which replayed their
              inherited `transition-colors` from the initial color — a visible
              flash when exiting selection mode.
            */}
            <div className="grid">
            <div
              className={cn(
                "col-start-1 row-start-1 transition-opacity duration-150",
                selectionMode ? "pointer-events-none opacity-0" : "opacity-100"
              )}
              aria-hidden={selectionMode}
            >
              <div className="space-y-0.5">
                {DEVELOPER_MODE ? null : (
                  <button
                    type="button"
                    onClick={openPaidTierDialog}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl t-ink-muted hover:text-[var(--theme-amber)] hover:bg-[color-mix(in_srgb,var(--theme-amber)_10%,transparent)] transition-colors text-xs font-medium"
                    aria-label="Paid Tier"
                  >
                    <Crown className="w-4 h-4" />
                    <span>Paid Tier</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl t-ink-muted hover:text-[var(--theme-ink-strong)] hover:bg-[color-mix(in_srgb,var(--theme-ink)_10%,transparent)] transition-colors text-xs font-medium"
                  aria-label="Settings"
                >
                  <Settings className="w-4 h-4" />
                  <span>Settings</span>
                </button>
                <button
                  type="button"
                  ref={themeButtonRef}
                  onClick={() => setThemeOpen((open) => !open)}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl t-ink-muted hover:text-[var(--theme-ink-strong)] hover:bg-[color-mix(in_srgb,var(--theme-ink)_10%,transparent)] transition-colors text-xs font-medium"
                  aria-label="Theme"
                  aria-haspopup="true"
                  aria-expanded={themeOpen}
                  aria-controls={themeOpen ? themePanelId : undefined}
                >
                  <Palette className="w-4 h-4" />
                  <span>Theme</span>
                </button>
              </div>
            </div>
            <div
              className={cn(
                "col-start-1 row-start-1 transition-opacity duration-150",
                selectionMode ? "opacity-100" : "pointer-events-none opacity-0"
              )}
              aria-hidden={!selectionMode}
            >
              <div className="flex items-center justify-center gap-0 rounded-xl t-fill-04 t-line-05 px-1 py-1">
                <button
                  onClick={bulkTogglePinSelected}
                  disabled={selectedChatIds.size === 0}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium t-ink-strong hover:bg-[color-mix(in_srgb,var(--theme-ink)_10%,transparent)] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Pin className="w-3.5 h-3.5" />
                  <span>Pin</span>
                </button>
                <div className="h-5 w-px t-fill-10 mx-0.5" />
                <button
                  onClick={bulkDeleteSelected}
                  disabled={selectedChatIds.size === 0}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium t-danger hover:bg-[var(--theme-danger-soft)] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              </div>
            </div>
            </div>
          </div>
        </div>

        {/* Sidebar resizer */}
        {historyOpen && (
          <div
            onPointerDown={handleResizeStart}
            className={cn(
              "absolute top-0 right-0 w-3 -mr-1.5 h-full cursor-ew-resize touch-none z-50 group transition-colors select-none",
              isResizing ? "t-fill-20" : "hover:bg-[color-mix(in_srgb,var(--theme-ink)_10%,transparent)]"
            )}
          >
            <div
              className={cn(
                "absolute top-1/2 right-0.5 -translate-y-1/2 w-0.5 h-8 rounded-full transition-all duration-200",
                isResizing
                  ? "t-fill-60 h-12"
                  : "t-fill-20 group-hover:bg-[color-mix(in_srgb,var(--theme-ink)_40%,transparent)] group-hover:h-10"
              )}
            />
          </div>
        )}
      </aside>

      {}
      {settingsOpen ? <SettingsDialog
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={modelSettings}
        onUpdateSettings={onUpdateModelSettings}
        agentModePreference={agentModePreference}
        onAgentModeChange={onAgentModeChange}
        onDeleteAllChats={onDeleteAllChats}
        onDeleteAllFiles={() => clearClientCaches()}
      /> : null}

      <ThemeSwitcher
        open={themeOpen}
        onClose={() => setThemeOpen(false)}
        anchorRef={themeButtonRef}
        id={themePanelId}
      />

      {}
      <ConfirmModal
        open={bulkDeletePending}
        onClose={cancelBulkDelete}
        title={`Delete the selected ${selectedChatIds.size} chats?`}
        body="Deleted chats can't be recovered."
        confirmLabel="Delete"
        onConfirm={submitBulkDelete}
        confirmClassName="rounded-full t-danger-fill hover:bg-[var(--theme-danger-hover)] px-4 py-2 text-sm font-semibold t-ink-on-accent transition-all active:scale-95 t-shadow-lg"
      />

      {}
      <ConfirmModal
        open={Boolean(deletePendingChatId)}
        onClose={cancelDelete}
        title="Delete this chat?"
        body="Deleted chats can't be recovered."
        confirmLabel="Delete"
        onConfirm={submitDeleteChat}
        confirmClassName="rounded-full t-danger-fill hover:bg-[var(--theme-danger-hover)] px-4 py-2 text-sm font-semibold t-ink-on-accent transition-all active:scale-95 t-shadow-lg"
      />

      {/*
        Agent mode is gated on a working local companion. This explains why the
        toggle did nothing and routes the user straight to the pairing controls
        instead of leaving them guessing.
      */}
      <ConfirmModal
        open={Boolean(agentSetupNotice)}
        onClose={() => setAgentSetupNotice("")}
        title="Local companion required"
        body={agentSetupNotice}
        confirmLabel="Open Settings"
        onConfirm={() => {
          setAgentSetupNotice("");
          setSettingsOpen(true);
        }}
        confirmClassName="rounded-full t-ink-strong-fill hover:bg-[var(--theme-ink)] px-4 py-2 text-sm font-semibold t-ink-inverse transition-all active:scale-95 t-shadow-lg"
      />
    </>
  );
}

"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import Image from "next/image";
import {
  Plus,
  Search,
  MoreHorizontal,
  Pin,
  PinOff,
  Settings,
  Trash2,
  Pencil,
  PanelLeftClose,
  PanelLeftOpen,
  X,
  Sparkles,
  Crown,
  List,
  Ghost,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useFocusTrap } from "@/lib/use-focus-trap";
import { SettingsDialog } from "@/components/settings-dialog";
import { ModelSettings, clearClientCaches } from "@/lib/storage";
import { getPaidTierData, getServerMode, openPaidTierDialog } from "@/lib/paid-tier";
import { useIsMobile } from "@/lib/use-is-mobile";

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-md px-4 animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        ref={panelRef}
        className="relative w-full max-w-sm overflow-hidden rounded-2xl bg-[#1e1e22]/95 border border-white/10 p-6 shadow-[0_20px_60px_rgba(0,0,0,0.9)] backdrop-blur-2xl animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-1 text-base font-semibold text-white">{title}</div>
        <p className="mb-6 text-sm leading-relaxed text-[#8c8f9c]">{body}</p>
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-white/5 px-4 py-2 text-sm font-medium text-[#ccc] hover:bg-white/10 hover:text-white transition-all active:scale-95"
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
          className="min-w-0 flex-1 bg-[#1e1e1e] border border-white/25 rounded-2xl px-3.5 py-2.5 text-xs font-medium text-white outline-none"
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
              ? "bg-white/10 text-white font-semibold"
              : "text-[#8c8f9c] hover:bg-white/[0.04] hover:text-white"
            : isActive
              ? "bg-white/10 text-white font-semibold"
              : "text-[#8c8f9c] hover:bg-white/[0.04] hover:text-white"
        )}
      >
        {selectionMode && (
          <span className="flex-shrink-0 mr-0.5">
            <span
              className={cn(
                "inline-flex h-4 w-4 items-center justify-center rounded border text-[10px]",
                isSelected
                  ? "bg-white text-black border-white"
                  : "border-white/20 text-transparent"
              )}
            >
              ✓
            </span>
          </span>
        )}

        <span className="min-w-0 flex-1 truncate leading-snug">{chat.title}</span>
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
          aria-label={`Options for ${chat.title}`}
          className={cn(
            "absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-lg flex-shrink-0 transition-all duration-200 hover:bg-white/10 hover:text-white",
            isMobile
              ? "opacity-100"
              : menuOpen
                ? "opacity-100 bg-white/10 text-white"
                : "opacity-0 group-hover:opacity-70 focus-visible:opacity-100"
          )}
        >
          <MoreHorizontal className="w-3.5 h-3.5" />
        </button>
      )}

      {menuOpen && (
        <div className="absolute right-2 top-9 z-30 w-44 rounded-2xl bg-[#121216]/95 backdrop-blur-2xl border border-white/10 shadow-[0_12px_40px_rgba(0,0,0,0.8)] p-1.5 animate-in fade-in slide-in-from-top-1 duration-150">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRename();
            }}
            className="w-full flex items-center gap-2.5 px-2.5 py-1.5 text-xs text-[#ccc] hover:bg-white/10 hover:text-white rounded-xl transition-colors font-medium"
          >
            <Pencil className="w-3.5 h-3.5 text-[#8c8f9c]" />
            Rename
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onTogglePin();
            }}
            className="w-full flex items-center gap-2.5 px-2.5 py-1.5 text-xs text-[#ccc] hover:bg-white/10 hover:text-white rounded-xl transition-colors font-medium"
          >
            {chat.pinned ? (
              <>
                <PinOff className="w-3.5 h-3.5 text-[#8c8f9c]" />
                Unpin
              </>
            ) : (
              <>
                <Pin className="w-3.5 h-3.5 text-[#8c8f9c]" />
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
            className="w-full flex items-center gap-2.5 px-2.5 py-1.5 text-xs text-rose-400 hover:bg-rose-950/40 rounded-xl transition-colors mt-1 font-medium"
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
      <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#5e616e]">{label}</span>
      {count !== undefined && count > 0 && (
        <span className="text-[10px] font-mono text-[#4a4d5a] bg-white/[0.04] px-1.5 py-0.2 rounded-md">{count}</span>
      )}
    </div>
  );
}

const SIDEBAR_WIDTH_KEY = "nova_sidebar_width_v1";
const MIN_SIDEBAR_WIDTH = 320;
const DEFAULT_SIDEBAR_WIDTH = 320;
const MAX_SIDEBAR_WIDTH = 480;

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
  const [deletePendingChatId, setDeletePendingChatId] = useState<string | null>(null);
  const [bulkDeletePending, setBulkDeletePending] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedChatIds, setSelectedChatIds] = useState<Set<string>>(new Set());
  const isMobile = useIsMobile();
  const [sidebarWidth, setSidebarWidth] = useState<number>(DEFAULT_SIDEBAR_WIDTH);
  const [isResizing, setIsResizing] = useState(false);
  const isResizingRef = useRef(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(SIDEBAR_WIDTH_KEY);
      if (saved) {
        const parsed = parseInt(saved, 10);
        if (!isNaN(parsed) && parsed >= MIN_SIDEBAR_WIDTH && parsed <= MAX_SIDEBAR_WIDTH) {
          setSidebarWidth(parsed);
        }
      }
    } catch {
      // ignore
    }
  }, []);

  const handleResizeStart = useCallback((e: React.MouseEvent) => {
    if (isMobile) return;
    e.preventDefault();
    setIsResizing(true);
    isResizingRef.current = true;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const handleMouseMove = (moveEvent: MouseEvent) => {
      if (!isResizingRef.current) return;
      const newWidth = Math.min(Math.max(moveEvent.clientX, MIN_SIDEBAR_WIDTH), MAX_SIDEBAR_WIDTH);
      setSidebarWidth(newWidth);
    };

    const handleMouseUp = (upEvent: MouseEvent) => {
      if (!isResizingRef.current) return;
      isResizingRef.current = false;
      setIsResizing(false);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      
      const finalWidth = Math.min(Math.max(upEvent.clientX, MIN_SIDEBAR_WIDTH), MAX_SIDEBAR_WIDTH);
      try {
        localStorage.setItem(SIDEBAR_WIDTH_KEY, String(finalWidth));
      } catch {
        // ignore
      }
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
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

  const toggleSelectAll = () => {
    const allIds = new Set(chats.map((c) => c.id));
    setSelectedChatIds(allIds);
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

  const filtered = searchQuery.trim()
    ? chats.filter((c) => c.title.toLowerCase().includes(searchQuery.toLowerCase()))
    : null;

  const renderList = (list: Chat[]) =>
    list.map((chat) => (
      <ChatItem
        key={chat.id}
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
          <div className="relative flex items-center gap-1 rounded-full bg-[#0a0a0c]/90 border border-white/15 p-1 shadow-2xl backdrop-blur-2xl">
            <button
              onClick={() => {
                onHistoryOpenChange(true);
                setSearchOpen(false);
                setMenuOpenId(null);
              }}
              className="flex h-8 w-8 items-center justify-center rounded-full text-[#8c8f9c] transition-colors hover:bg-white/10 hover:text-white"
              aria-label="Open sidebar"
              data-tooltip="Open sidebar"
              data-tooltip-placement="bottom"
              data-tooltip-align="start"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
            <button
              onClick={openHistoryWithSearch}
              className="hidden h-8 w-8 items-center justify-center rounded-full text-[#8c8f9c] transition-colors hover:bg-white/10 hover:text-white md:flex"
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
              className="hidden h-8 w-8 items-center justify-center rounded-full text-[#8c8f9c] transition-colors hover:bg-white/10 hover:text-white md:flex"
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
      {historyOpen && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-30 md:hidden animate-in fade-in duration-200"
          onClick={() => onHistoryOpenChange(false)}
        />
      )}

      {/* Main Sidebar Panel */}
      <aside
        style={{
          width: historyOpen ? (isMobile ? "280px" : `${sidebarWidth}px`) : "0px",
          minWidth: historyOpen ? (isMobile ? "280px" : `${sidebarWidth}px`) : "0px",
          maxWidth: isMobile ? "280px" : `${MAX_SIDEBAR_WIDTH}px`,
        }}
        className={cn(
          "fixed md:relative inset-y-0 left-0 z-40 md:z-30 flex flex-col h-full bg-[#0a0a0c]/95 md:bg-[#0a0a0c]/90 border-r border-white/10 backdrop-blur-xl will-change-[width,transform] select-none transform-gpu",
          isResizing ? "transition-none" : "transition-[width,min-width,transform,opacity] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]",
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
                <span className="text-white font-semibold text-sm tracking-wide">
                  Selected {selectedChatIds.size}
                </span>
              </div>

              <div className="flex items-center gap-1">
                <button
                  onClick={deselectAll}
                  className="px-2.5 py-1.5 rounded-lg text-[10px] font-semibold text-[#ccc] hover:text-white hover:bg-white/10 transition-colors"
                >
                  Deselect all
                </button>
                <button
                  onClick={exitSelectionMode}
                  className="p-1.5 rounded-lg text-[#8c8f9c] hover:text-white hover:bg-white/10 transition-colors"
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
                  <span className="whitespace-nowrap text-white font-semibold text-sm tracking-wide">NOVA</span>
                  <span
                    className={cn(
                      "shrink-0 whitespace-nowrap text-[9px] font-bold px-1.5 py-0.5 rounded-md tracking-wider",
                      isPaidTierActive
                        ? "text-amber-300 bg-amber-500/15"
                        : "text-white/90 bg-white/15"
                    )}
                  >
                    {tierLabel}
                  </span>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <button
                  onClick={() => setSearchOpen((v) => !v)}
                  className={cn(
                    "p-1.5 rounded-lg text-[#8c8f9c] hover:text-white hover:bg-white/10 transition-colors",
                    searchOpen && "bg-white/10 text-white"
                  )}
                  aria-label="Search chats"
                  data-tooltip="Search chats"
                  data-tooltip-placement="bottom"
                >
                  <Search className="w-4 h-4" />
                </button>
                <button
                  onClick={enterSelectionMode}
                  className="p-1.5 rounded-lg text-[#8c8f9c] hover:text-white hover:bg-white/10 transition-colors"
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
                  className="p-1.5 rounded-lg text-[#8c8f9c] hover:text-white hover:bg-white/10 transition-opacity"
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
              className="w-full flex items-center justify-between gap-2 whitespace-nowrap px-3.5 py-2.5 rounded-2xl bg-white/10 hover:bg-white/15 text-white text-xs font-semibold transition-all duration-200 active:scale-[0.98]"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex items-center justify-center w-5 h-5 rounded-lg bg-white text-black font-bold">
                  <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                </div>
                <span className="whitespace-nowrap font-semibold text-white">New chat</span>
              </div>
              <span className="shrink-0 whitespace-nowrap text-[10px] text-white/70 font-mono bg-white/10 px-1.5 py-0.5 rounded-md">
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
                  ? "bg-slate-700/30 border border-slate-500/40 text-slate-100 shadow-sm"
                  : "bg-white/[0.03] border border-white/[0.05] text-[#8c8f9c] hover:bg-white/[0.08] hover:text-white"
              )}
              aria-pressed={temporaryMode}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <Ghost className={cn("w-4 h-4 transition-transform duration-300", temporaryMode ? "text-slate-200 scale-110" : "text-[#8c8f9c]")} />
                <span className="truncate whitespace-nowrap font-medium">{temporaryMode ? "Temporary Mode Active" : "Temporary Chat"}</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span
                  className={cn(
                    "h-2 w-2 rounded-full transition-all duration-300",
                    temporaryMode ? "bg-slate-300 ring-2 ring-slate-400/30 animate-pulse" : "bg-[#454854]"
                  )}
                />
              </span>
            </button>
          </div>

          {}
          {searchOpen && (
            <div className="px-3 pb-2 pt-1 flex-shrink-0 animate-in fade-in slide-in-from-top-1 duration-150">
              <div className="relative flex items-center">
                <Search className="w-3.5 h-3.5 text-[#8c8f9c] absolute left-3 pointer-events-none" />
                <input
                  autoFocus
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search history..."
                  className="w-full bg-white/[0.05] focus:bg-white/[0.08] rounded-xl pl-8 pr-7 py-1.5 text-xs text-white placeholder-[#5e616e] focus:outline-none transition-colors"
                />
                {searchQuery && (
                  <button
                    onClick={() => setSearchQuery("")}
                    className="absolute right-2 text-[#8c8f9c] hover:text-white p-0.5 rounded-md"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          )}

          {}
          <div className="relative flex-1 min-h-0 overflow-hidden">
          <nav className="h-full overflow-y-auto px-1 py-1 space-y-0.5 scrollbar-thin scrollbar-thumb-white/10">
            {filtered ? (
              filtered.length > 0 ? (
                renderList(filtered)
              ) : (
                <div className="px-4 py-8 text-center text-xs text-[#5e616e]">
                  No matching chats found
                </div>
              )
            ) : chats.length === 0 ? (
              <div className="px-4 py-12 text-center text-xs text-[#5e616e] flex flex-col items-center gap-2">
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
            className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[#0a0a0c] via-[#0a0a0c]/80 to-transparent"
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
                <button
                  onClick={openPaidTierDialog}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-[#8c8f9c] hover:text-amber-400 hover:bg-amber-500/10 transition-colors text-xs font-medium"
                  aria-label="Paid Tier"
                >
                  <Crown className="w-4 h-4" />
                  <span>Paid Tier</span>
                </button>
                <button
                  onClick={() => setSettingsOpen(true)}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-[#8c8f9c] hover:text-white hover:bg-white/10 transition-colors text-xs font-medium"
                  aria-label="Settings"
                >
                  <Settings className="w-4 h-4" />
                  <span>Settings</span>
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
              <div className="flex items-center justify-center gap-0 rounded-xl bg-white/[0.04] border border-white/5 px-1 py-1">
                <button
                  onClick={bulkTogglePinSelected}
                  disabled={selectedChatIds.size === 0}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-white hover:bg-white/10 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Pin className="w-3.5 h-3.5" />
                  <span>Pin</span>
                </button>
                <div className="h-5 w-px bg-white/10 mx-0.5" />
                <button
                  onClick={bulkDeleteSelected}
                  disabled={selectedChatIds.size === 0}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium text-rose-400 hover:bg-rose-950/40 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              </div>
            </div>
            </div>
          </div>
        </div>

        {/* Resizer handle (Desktop only) */}
        {!isMobile && historyOpen && (
          <div
            onMouseDown={handleResizeStart}
            className={cn(
              "absolute top-0 right-0 w-2 -mr-1 h-full cursor-col-resize z-50 group transition-colors select-none",
              isResizing ? "bg-white/20" : "hover:bg-white/10"
            )}
          >
            <div
              className={cn(
                "absolute top-1/2 right-0.5 -translate-y-1/2 w-0.5 h-8 rounded-full transition-all duration-200",
                isResizing
                  ? "bg-white/60 h-12"
                  : "bg-white/20 group-hover:bg-white/40 group-hover:h-10"
              )}
            />
          </div>
        )}
      </aside>

      {}
      <SettingsDialog
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={modelSettings}
        onUpdateSettings={onUpdateModelSettings}
        onDeleteAllChats={onDeleteAllChats}
        onDeleteAllFiles={() => clearClientCaches()}
      />

      {}
      <ConfirmModal
        open={bulkDeletePending}
        onClose={cancelBulkDelete}
        title={`Delete the selected ${selectedChatIds.size} chats?`}
        body="Deleted chats can't be recovered."
        confirmLabel="Delete"
        onConfirm={submitBulkDelete}
        confirmClassName="rounded-full bg-[#ff5c5c] hover:bg-[#ff4a4a] px-4 py-2 text-sm font-semibold text-white transition-all active:scale-95 shadow-lg shadow-rose-950/50"
      />

      {}
      <ConfirmModal
        open={Boolean(deletePendingChatId)}
        onClose={cancelDelete}
        title="Delete this chat?"
        body="Deleted chats can't be recovered."
        confirmLabel="Delete"
        onConfirm={submitDeleteChat}
        confirmClassName="rounded-full bg-[#ff5c5c] hover:bg-[#ff4a4a] px-4 py-2 text-sm font-semibold text-white transition-all active:scale-95 shadow-lg shadow-rose-950/50"
      />
    </>
  );
}
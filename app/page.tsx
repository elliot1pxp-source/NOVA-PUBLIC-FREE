"use client";

import { ChatView } from "@/components/chat-view";
import { Chat, NovaSidebar, sidebarHistoryOpenPersist } from "@/components/nova-sidebar";
import { DEVELOPER_MODE } from "@/lib/developer-mode";
import { PAID_TIER_DIALOG_EVENT, refreshPaidTierStatus } from "@/lib/paid-tier";
import { fetchStatus } from "@/lib/status-cache";
import { applyTheme, DEFAULT_THEME, setThemeBacklightEnabled } from "@/lib/theme";
import {
    clearAllChats,
    clearTemporaryChatId,
    DEFAULT_MODEL_SETTINGS,
    DEFAULT_AGENT_MODE,
    deleteChat,
    getTemporaryChatId,
    initializeInactivityCleanup,
    loadAgentModePreference,
    loadChats,
    loadLastChatId,
    loadModelSettings,
    markChatTemporary,
    MODEL_KEYS,
    ModelParams,
    ModelSettings,
    reclaimOrphanedBranchSnapshots,
    saveAgentModePreference,
    saveChats,
    saveLastChatId,
    saveModelSettings,
    setTemporaryChatId,
    StoredChat,
    type AgentModePreference,
} from "@/lib/storage";
import { cn } from "@/lib/utils";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

const PaidTierDialog = dynamic(
  () => import("@/components/paid-tier-dialog").then((module) => module.PaidTierDialog),
  { loading: () => null },
);


type Model = "instant" | "expert" | "coding";

function generateId() {
  return Math.random().toString(36).slice(2, 10);
}

function toChat(s: StoredChat): Chat {
  return { id: s.id, title: s.title, createdAt: new Date(s.createdAt), pinned: s.pinned };
}

function toStored(c: Chat): StoredChat {
  return { id: c.id, title: c.title, createdAt: c.createdAt.toISOString(), pinned: c.pinned };
}

function dedupeChats(chats: Chat[]) {
  return Array.from(new Map(chats.map((chat) => [chat.id, chat])).values());
}

function isCopyableTarget(target: EventTarget | null) {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest("[data-chat-message]"));
}


const CHAT_URL_PREFIX = "/chat/";

function getChatIdFromUrl(): string | null {
  if (typeof window === "undefined") return null;
  const match = window.location.pathname.match(/^\/chat\/([^/]+)\/?$/);
  return match ? decodeURIComponent(match[1]) : null;
}

function chatUrlFor(chatId: string | null): string {
  return chatId ? `${CHAT_URL_PREFIX}${chatId}` : "/";
}

function updateChatUrl(chatId: string | null, replace = false) {
  if (typeof window === "undefined") return;
  const url = chatUrlFor(chatId);
  if (window.location.pathname === url) return;
  if (replace) {
    window.history.replaceState({}, "", url);
  } else {
    window.history.pushState({}, "", url);
  }
}

export default function Home() {
  const [isReady, setIsReady] = useState(false);
  const [chats, setChats] = useState<Chat[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [model, setModel] = useState<Model>("instant");
  const [modelSettings, setModelSettings] = useState<ModelSettings>(loadModelSettings);
  const [agentModePreference, setAgentModePreference] = useState<AgentModePreference>(loadAgentModePreference);
  const [pendingChatId, setPendingChatId] = useState<string>(() => generateId());
  const [temporaryMode, setTemporaryMode] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(sidebarHistoryOpenPersist);
  const pendingChatIdRef = useRef<string>(pendingChatId);
  const hydratedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;

    (() => {
      
      
      
      const inactivityCleanupRan = initializeInactivityCleanup();
      if (inactivityCleanupRan) {
        setModelSettings(DEFAULT_MODEL_SETTINGS);
        setAgentModePreference(DEFAULT_AGENT_MODE);
        document.documentElement.style.setProperty("--app-text-scale", "1");
        document.documentElement.style.setProperty("--app-ui-scale", "1");
        document.documentElement.removeAttribute("data-high-contrast");
        document.documentElement.removeAttribute("data-reduce-motion");
        setThemeBacklightEnabled(false);
        applyTheme(DEFAULT_THEME);
      }
      reclaimOrphanedBranchSnapshots();
      const staleTemporaryChatId = getTemporaryChatId();
      if (staleTemporaryChatId) {
        deleteChat(staleTemporaryChatId);
        clearTemporaryChatId();
      }
      const stored = loadChats();
      let uniqueChats: Chat[] = [];
      if (stored.length > 0) {
        uniqueChats = dedupeChats(stored.map(toChat));
        if (!cancelled) setChats(uniqueChats);
        if (uniqueChats.length !== stored.length) {
          saveChats(uniqueChats.map(toStored));
        }
      }
      
      
      
      
      const urlChatId = getChatIdFromUrl();
      const lastChatId = loadLastChatId();

      if (!cancelled) {
        if (urlChatId && uniqueChats.some((chat) => chat.id === urlChatId)) {
          setActiveChatId(urlChatId);
          saveLastChatId(urlChatId);
        } else if (lastChatId) {
          if (uniqueChats.some((chat) => chat.id === lastChatId)) {
            
            setActiveChatId(lastChatId);
            updateChatUrl(lastChatId, true);
          } else {
            
            
            pendingChatIdRef.current = lastChatId;
            setPendingChatId(lastChatId);
          }
        }
      }

      
      
      // Local chat state is enough to render the shell. Status checks run in a
      // separate effect and should not delay the first interactive screen.

      if (!cancelled) {
        hydratedRef.current = true;
        setIsReady(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  
  useEffect(() => {
    const handlePopState = () => {
      const urlChatId = getChatIdFromUrl();
      if (urlChatId && chats.some((chat) => chat.id === urlChatId)) {
        setActiveChatId(urlChatId);
      } else {
        setActiveChatId(null);
      }
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [chats]);

  useEffect(() => {
    if (!DEVELOPER_MODE) void refreshPaidTierStatus();
    
    
    
    
    void fetchStatus((status) => {
      if (!status?.thinkEffortDefaults) return;
      const defaults = status.thinkEffortDefaults;
      const current = loadModelSettings();
      const next = { ...current };
      let changed = false;
      MODEL_KEYS.forEach((key) => {
        const adminDefault = defaults[key];
        if (!adminDefault || next[key].thinkEffort === adminDefault) return;
        if (next[key].thinkEffort === DEFAULT_MODEL_SETTINGS[key].thinkEffort) {
          next[key] = { ...next[key], thinkEffort: adminDefault as ModelParams["thinkEffort"] };
          changed = true;
        }
      });
      if (changed) saveModelSettings(next);
    });
  }, []);

  useEffect(() => {
    if (!hydratedRef.current) return;
    saveChats(dedupeChats(chats).map(toStored));
  }, [chats]);

  useEffect(() => {
    saveAgentModePreference(agentModePreference);
  }, [agentModePreference]);

  
  
  
  const handleUpdateModelSettings = useCallback((newSettings: ModelSettings) => {
    setModelSettings(newSettings);
    saveModelSettings(newSettings);
  }, []);

  
  const [paidTierOpen, setPaidTierOpen] = useState(false);

  
  useEffect(() => {
    /* In developer mode nothing can open the dialog, so there is no point
       listening for the event at all. */
    if (DEVELOPER_MODE) return;
    const openDialog = () => setPaidTierOpen(true);
    window.addEventListener(PAID_TIER_DIALOG_EVENT, openDialog);
    return () => window.removeEventListener(PAID_TIER_DIALOG_EVENT, openDialog);
  }, []);

  const handleNewChat = useCallback(() => {
    
    
    
    if (activeChatId === null && !temporaryMode) return;

    if (temporaryMode) {
      deleteChat(activeChatId ?? pendingChatIdRef.current);
      clearTemporaryChatId();
      setTemporaryMode(false);
    }

    const nextId = generateId();
    pendingChatIdRef.current = nextId;
    setPendingChatId(nextId);
    
    
    saveLastChatId(nextId);
    setActiveChatId(null);
    updateChatUrl(null);
  }, [activeChatId, temporaryMode]);

  const handleToggleTemporary = useCallback(() => {
    if (temporaryMode) {
      deleteChat(activeChatId ?? pendingChatIdRef.current);
      clearTemporaryChatId();
      const nextId = generateId();
      pendingChatIdRef.current = nextId;
      setPendingChatId(nextId);
      setActiveChatId(null);
      saveLastChatId(nextId);
      updateChatUrl(null);
      setTemporaryMode(false);
      return;
    }

    const nextId = generateId();
    pendingChatIdRef.current = nextId;
    setPendingChatId(nextId);
    markChatTemporary(nextId);
    setActiveChatId(null);
    setTemporaryMode(true);
    setTemporaryChatId(nextId);
    updateChatUrl(null);
  }, [activeChatId, temporaryMode]);

  useEffect(() => {
    const discardTemporaryChat = () => {
      if (!temporaryMode) return;
      deleteChat(activeChatId ?? pendingChatIdRef.current);
      clearTemporaryChatId();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") discardTemporaryChat();
      if (document.visibilityState === "visible" && temporaryMode) {
        setTemporaryMode(false);
        const nextId = generateId();
        pendingChatIdRef.current = nextId;
        setPendingChatId(nextId);
        setActiveChatId(null);
        saveLastChatId(nextId);
        updateChatUrl(null, true);
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", discardTemporaryChat);
    window.addEventListener("beforeunload", discardTemporaryChat);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", discardTemporaryChat);
      window.removeEventListener("beforeunload", discardTemporaryChat);
    };
  }, [activeChatId, temporaryMode]);

  const handleSelectChat = useCallback((chatId: string) => {
    if (temporaryMode) {
      deleteChat(activeChatId ?? pendingChatIdRef.current);
      clearTemporaryChatId();
      setTemporaryMode(false);
    }
    setActiveChatId(chatId);
    saveLastChatId(chatId);
    updateChatUrl(chatId);
  }, [activeChatId, temporaryMode]);

  const handleFirstMessage = useCallback(
    (chatId: string, title: string, isTemporary = false) => {
      if (isTemporary) return;
      setChats((prev) => {
        const uniquePrev = dedupeChats(prev);
        const exists = uniquePrev.find((c) => c.id === chatId);
        if (exists) {
          return uniquePrev.map((c) => (c.id === chatId ? { ...c, title } : c));
        }
        return [{ id: chatId, title, createdAt: new Date() }, ...uniquePrev];
      });
      setActiveChatId(chatId);
      saveLastChatId(chatId);
      
      updateChatUrl(chatId);
    },
    []
  );

  const handleTogglePin = useCallback((chatId: string) => {
    setChats((prev) => prev.map((c) => (c.id === chatId ? { ...c, pinned: !c.pinned } : c)));
  }, []);

  const handleRenameChat = useCallback((chatId: string, title: string) => {
    const trimmedTitle = title.trim();
    if (!trimmedTitle) return;
    setChats((prev) =>
      prev.map((chat) =>
        chat.id === chatId ? { ...chat, title: trimmedTitle.slice(0, 100) } : chat
      )
    );
  }, []);

  const handleDeleteChat = useCallback((chatId: string) => {
    deleteChat(chatId);

    setChats((prev) => prev.filter((chat) => chat.id !== chatId));
    if (activeChatId !== chatId) return;

    const nextId = generateId();
    pendingChatIdRef.current = nextId;
    setPendingChatId(nextId);
    saveLastChatId(nextId);
    setActiveChatId(null);
    updateChatUrl(null);
  }, [activeChatId]);

  const handleDeleteAllChats = useCallback(() => {
    clearAllChats();
    
    setChats([]);
    setActiveChatId(null);
    const nextId = generateId();
    pendingChatIdRef.current = nextId;
    setPendingChatId(nextId);
    saveLastChatId(nextId);
    updateChatUrl(null);
  }, []);

  const currentChatId = activeChatId ?? pendingChatIdRef.current;

  
  
  
  
  
  const mountedChatIds = useMemo(() => {
    const ids = new Set(chats.map((c) => c.id));
    if (activeChatId === null) {
      ids.add(pendingChatIdRef.current);
    }
    return Array.from(ids);
  }, [chats, activeChatId, pendingChatId]);

  return (
    <>
      {isReady ? (
        <>
          <div
            className="app-shell flex h-screen w-full overflow-hidden t-canvas"
            onCopy={(event) => {
              if (!isCopyableTarget(event.target)) event.preventDefault();
            }}
            onDragStart={(event) => {
              if (event.target instanceof Element && event.target.closest("img")) {
                event.preventDefault();
              }
            }}
            onContextMenu={(event) => {
              if (event.target instanceof Element && event.target.closest("img")) {
                event.preventDefault();
              }
            }}
          >
            <NovaSidebar
              chats={chats}
              activeChatId={activeChatId}
              onNewChat={handleNewChat}
              temporaryMode={temporaryMode}
              onToggleTemporary={handleToggleTemporary}
              onSelectChat={handleSelectChat}
              onTogglePin={handleTogglePin}
              onRenameChat={handleRenameChat}
              onDeleteChat={handleDeleteChat}
              onDeleteAllChats={handleDeleteAllChats}
              modelSettings={modelSettings}
              onUpdateModelSettings={handleUpdateModelSettings}
              agentModePreference={agentModePreference}
              onAgentModeChange={setAgentModePreference}
              historyOpen={historyOpen}
              onHistoryOpenChange={setHistoryOpen}
            />
            <main className="flex flex-1 overflow-hidden">
              {mountedChatIds.map((chatId) => (
                <div
                  key={chatId}
                  className={cn("h-full w-full", chatId === currentChatId ? "" : "hidden")}
                >
                  <ChatView
                    chatId={chatId}
                    model={model}
                    modelSettings={modelSettings[model]}
                    onModelChange={setModel}
                    isActive={chatId === currentChatId}
                    onFirstMessage={(title) => handleFirstMessage(chatId, title, temporaryMode && chatId === currentChatId)}
                    temporaryMode={temporaryMode && chatId === currentChatId}
                    sidebarOpen={historyOpen}
                    agentModePreference={agentModePreference}
                  />
                </div>
              ))}
            </main>
          </div>
          {!DEVELOPER_MODE && paidTierOpen ? (
            <PaidTierDialog
              isOpen={paidTierOpen}
              onClose={() => setPaidTierOpen(false)}
            />
          ) : null}
        </>
      ) : null}
    </>
  );
}

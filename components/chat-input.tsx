"use client";

import { useRef, useEffect, useState, KeyboardEvent, ChangeEvent, ClipboardEvent, DragEvent } from "react";
import { 
  ArrowUp,
  Square,
  Paperclip, 
  X, 
  Maximize2,
  Minimize2,
  Brain, 
  Globe, 
  FileText, 
  AlertCircle,
  FolderOpen,
  Terminal
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ChatFile } from "@/lib/storage";
import { decodeTextAttachment, isNonTextMedia } from "@/lib/attachments";
import { createPortal } from "react-dom";

export type PendingAttachment =
  | { id: string; source: "file"; file: File; previewUrl: string }
  | { id: string; source: "existing"; existingFile: ChatFile; previewUrl: string };

export type MessageAttachmentPreview = {
  name: string;
  mimeType: string;
  dataUrl: string;
};

type FreeTierStatus = {
  count: number;
  limit?: number;
  remaining: number;
  blocked: boolean;
  blockedUntil?: string;
};


import { useCoarsePointer } from "@/lib/use-coarse-pointer";

const LONG_PASTE_THRESHOLD = 4000;
const CLIPBOARD_CONTENT_PATTERN = /^clipboard-content-(\d+)\.txt$/i;

function getAttachmentSidebarWidth(viewportWidth: number, expanded: boolean): number {
  if (viewportWidth < 960) return Math.min(expanded ? 680 : 420, viewportWidth);
  return Math.min(expanded ? 680 : 420, Math.floor(viewportWidth * (expanded ? 0.55 : 0.36)));
}

function clampAttachmentSidebarWidth(width: number, viewportWidth: number): number {
  return Math.min(Math.max(width, 320), Math.min(680, viewportWidth - 320));
}

function formatAttachmentSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

type ChatInputProps = {
  input: string;
  onInputChange: (value: string) => void;
  onSubmit: () => void;
  onStop: () => void | Promise<void>;
  isLoading: boolean;
  model: "instant" | "expert" | "coding";
  deepThink: boolean;
  onToggleDeepThink: () => void;
  requireThinkingExpert?: boolean;
  webSearch: boolean;
  onToggleWebSearch: () => void;
  agentMode: boolean;
  onToggleAgentMode: () => void;
  /** True while the companion readiness probe is in flight. */
  agentCheckPending?: boolean;
  
  webSearchDisabled?: boolean;
  attachments: PendingAttachment[];
  attachmentError?: string;
  onAddFiles: (files: FileList | null) => void;
  onRemoveAttachment: (id: string) => void;
  existingFiles?: ChatFile[];
  onAttachExistingFile?: (file: ChatFile) => void;
  freeTierStatus?: FreeTierStatus | null;
  showFreeTierUsage?: boolean;
  freeTierStatusError?: string;
  
  isPaidUser?: boolean;
  
  isEmpty?: boolean;
  messageAttachmentPreview?: MessageAttachmentPreview | null;
};

export function ChatInput({
  input,
  onInputChange,
  onSubmit,
  onStop,
  isLoading,
  model,
  deepThink,
  onToggleDeepThink,
  requireThinkingExpert = true,
  webSearch,
  onToggleWebSearch,
  agentMode,
  onToggleAgentMode,
  agentCheckPending = false,
  webSearchDisabled = false,
  attachments,
  attachmentError,
  onAddFiles,
  onRemoveAttachment,
  existingFiles = [],
  onAttachExistingFile,
  freeTierStatus = null,
  showFreeTierUsage = false,
  freeTierStatusError = "",
  isPaidUser = false,
  isEmpty = false,
  messageAttachmentPreview = null,
}: ChatInputProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isExistingFilesOpen, setIsExistingFilesOpen] = useState(false);
  const [isFileDragActive, setIsFileDragActive] = useState(false);
  const [previewAttachment, setPreviewAttachment] = useState<PendingAttachment | null>(null);
  const [previewText, setPreviewText] = useState("");
  const [isPreviewText, setIsPreviewText] = useState(false);
  const [previewError, setPreviewError] = useState("");
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewWidth, setPreviewWidth] = useState<number | null>(null);
  const [viewportWidth, setViewportWidth] = useState(0);
  const fileDragDepthRef = useRef(0);
  const clipboardChecksRef = useRef(new Set<string>());
  const clipboardSequenceRef = useRef(0);
  const previewWidthRef = useRef<number | null>(null);
  const isPreviewResizingRef = useRef(false);
  const hasCoarsePointer = useCoarsePointer();

  const defaultPreviewWidth = getAttachmentSidebarWidth(viewportWidth, false);
  const effectivePreviewWidth = viewportWidth < 960
    ? viewportWidth
    : clampAttachmentSidebarWidth(previewWidth ?? defaultPreviewWidth, viewportWidth);
  const isPreviewExpanded = effectivePreviewWidth > defaultPreviewWidth + 24;

  useEffect(() => {
    const updateViewportWidth = () => setViewportWidth(window.innerWidth);
    updateViewportWidth();
    window.addEventListener("resize", updateViewportWidth);
    return () => window.removeEventListener("resize", updateViewportWidth);
  }, []);

  useEffect(() => {
    if (!messageAttachmentPreview) return;

    const { name, mimeType, dataUrl } = messageAttachmentPreview;
    if (!dataUrl) return;
    const separatorIndex = dataUrl.indexOf(",");
    const payload = separatorIndex >= 0 ? dataUrl.slice(separatorIndex + 1) : "";
    let size = payload.length;
    if (/;base64/i.test(dataUrl.slice(0, separatorIndex))) {
      const padding = payload.endsWith("==") ? 2 : payload.endsWith("=") ? 1 : 0;
      size = Math.max(0, Math.floor(payload.length * 3 / 4) - padding);
    } else {
      try {
        size = new TextEncoder().encode(decodeURIComponent(payload)).length;
      } catch {
        size = payload.length;
      }
    }

    const existingFile: ChatFile = {
      id: `message-preview-${Date.now()}`,
      name,
      mimeType,
      size,
      dataUrl,
      createdAt: new Date().toISOString(),
    };
    setPreviewAttachment({
      id: existingFile.id,
      source: "existing",
      existingFile,
      previewUrl: dataUrl,
    });
  }, [messageAttachmentPreview]);

  useEffect(() => {
    previewWidthRef.current = previewWidth;
    if (!previewAttachment) return;

    const main = document.querySelector<HTMLElement>(".app-shell > main");
    if (main && window.innerWidth >= 960) {
      main.style.marginRight = `${clampAttachmentSidebarWidth(previewWidth ?? getAttachmentSidebarWidth(window.innerWidth, false), window.innerWidth)}px`;
    }
  }, [previewWidth, viewportWidth, previewAttachment]);

  useEffect(() => {
    if (!previewAttachment) return;

    const main = document.querySelector<HTMLElement>(".app-shell > main");
    if (!main) return;

    main.style.transition = "margin-right 240ms cubic-bezier(0.2, 0.75, 0.25, 1)";
    const updateDockedWidth = () => {
      main.style.marginRight = window.innerWidth >= 960
        ? `${clampAttachmentSidebarWidth(previewWidthRef.current ?? getAttachmentSidebarWidth(window.innerWidth, false), window.innerWidth)}px`
        : "0px";
    };
    updateDockedWidth();
    window.addEventListener("resize", updateDockedWidth);

    return () => {
      window.removeEventListener("resize", updateDockedWidth);
      main.style.marginRight = "";
      main.style.transition = "";
    };
  }, [previewAttachment]);

  const handlePreviewResize = (event: React.PointerEvent<HTMLDivElement>) => {
    if (viewportWidth < 960) return;
    event.preventDefault();
    isPreviewResizingRef.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    const main = document.querySelector<HTMLElement>(".app-shell > main");
    if (main) main.style.transition = "none";
    const nextWidth = clampAttachmentSidebarWidth(window.innerWidth - event.clientX, window.innerWidth);
    previewWidthRef.current = nextWidth;
    setPreviewWidth(nextWidth);
  };

  const handlePreviewResizeMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!isPreviewResizingRef.current) return;
    const nextWidth = clampAttachmentSidebarWidth(window.innerWidth - event.clientX, window.innerWidth);
    previewWidthRef.current = nextWidth;
    setPreviewWidth(nextWidth);
  };

  const handlePreviewResizeEnd = () => {
    if (!isPreviewResizingRef.current) return;
    isPreviewResizingRef.current = false;
    const main = document.querySelector<HTMLElement>(".app-shell > main");
    if (main) main.style.transition = "margin-right 240ms cubic-bezier(0.2, 0.75, 0.25, 1)";
  };

  const handlePreviewResizeKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const step = event.shiftKey ? 64 : 24;
    const currentWidth = previewWidth ?? defaultPreviewWidth;
    const nextWidth = clampAttachmentSidebarWidth(
      currentWidth + (event.key === "ArrowLeft" ? step : -step),
      window.innerWidth
    );
    previewWidthRef.current = nextWidth;
    setPreviewWidth(nextWidth);
  };
  

  
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 200)}px`;
  }, [input]);

  useEffect(() => {
    if (!previewAttachment) return;

    const name = previewAttachment.source === "file"
      ? previewAttachment.file.name
      : previewAttachment.existingFile.name;
    const mimeType = previewAttachment.source === "file"
      ? previewAttachment.file.type
      : previewAttachment.existingFile.mimeType;
    const isPdf = mimeType === "application/pdf" || name.toLowerCase().endsWith(".pdf");
    if (isPdf || isNonTextMedia(mimeType, name)) {
      setPreviewText("");
      setIsPreviewText(false);
      setPreviewError("");
      setIsPreviewLoading(false);
      return;
    }

    let cancelled = false;
    setPreviewText("");
    setIsPreviewText(false);
    setPreviewError("");
    setIsPreviewLoading(true);
    const readBuffer = previewAttachment.source === "file"
      ? previewAttachment.file.arrayBuffer()
      : fetch(previewAttachment.existingFile.dataUrl).then((response) => {
          if (!response.ok) throw new Error("Unable to read attachment");
          return response.arrayBuffer();
        });

    readBuffer.then(async (buffer) => {
      let content: string | null;
      if (/\.docx$/i.test(name)) {
        const mammoth = await import("mammoth");
        content = (await mammoth.extractRawText({ arrayBuffer: buffer })).value;
      } else {
        content = decodeTextAttachment(buffer);
      }
      if (content === null) throw new Error("Attachment is not readable text");
      if (!cancelled) {
        setPreviewText(content);
        setIsPreviewText(true);
      }
    }).catch(() => {
      if (!cancelled) setPreviewError("This file is binary or uses an unsupported text encoding.");
    }).finally(() => {
      if (!cancelled) setIsPreviewLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [previewAttachment]);

  useEffect(() => {
    if (!previewAttachment) return;
    const handlePreviewKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setPreviewAttachment(null);
    };
    document.addEventListener("keydown", handlePreviewKeyDown);
    return () => document.removeEventListener("keydown", handlePreviewKeyDown);
  }, [previewAttachment]);

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // On touch devices Enter inserts a newline and the user taps send;
    // otherwise Enter submits. Keyed on the input method, not the viewport.
    if (hasCoarsePointer) return;

    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      onSubmit();
    }
  };

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = event.clipboardData.files;
    if (files.length > 0) {
      event.preventDefault();
      onAddFiles(files);
      return;
    }

    const text = event.clipboardData.getData("text/plain");
    if (text.length < LONG_PASTE_THRESHOLD) return;
    event.preventDefault();
    void attachClipboardText(text);
  };

  const attachClipboardText = async (text: string) => {
    if (clipboardChecksRef.current.has(text)) return;
    clipboardChecksRef.current.add(text);

    try {
      const clipboardAttachments: Array<File | ChatFile> = [
        ...attachments.flatMap((attachment): Array<File | ChatFile> => {
          if (attachment.source === "file") {
            return CLIPBOARD_CONTENT_PATTERN.test(attachment.file.name) ? [attachment.file] : [];
          }
          return CLIPBOARD_CONTENT_PATTERN.test(attachment.existingFile.name)
            ? [attachment.existingFile]
            : [];
        }),
        ...existingFiles.filter((file) => CLIPBOARD_CONTENT_PATTERN.test(file.name)),
      ];

      const matchingContents = await Promise.all(clipboardAttachments.map(async (file) => {
        if (file instanceof File) return file.text();
        const response = await fetch(file.dataUrl);
        if (!response.ok) return "";
        return response.text();
      }));
      if (matchingContents.some((content) => content === text)) return;

      const existingSequence = clipboardAttachments.reduce((highest, file) => {
        const match = CLIPBOARD_CONTENT_PATTERN.exec(file.name);
        return match ? Math.max(highest, Number(match[1])) : highest;
      }, 0);
      const nextIndex = Math.max(clipboardSequenceRef.current, existingSequence) + 1;
      clipboardSequenceRef.current = nextIndex;
      const file = new File([text], `clipboard-content-${String(nextIndex).padStart(2, "0")}.txt`, {
        type: "text/plain",
      });
      const transfer = new DataTransfer();
      transfer.items.add(file);
      onAddFiles(transfer.files);
    } finally {
      clipboardChecksRef.current.delete(text);
    }
  };

  const handleDragEnter = (event: DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    fileDragDepthRef.current += 1;
    setIsFileDragActive(true);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    fileDragDepthRef.current = Math.max(0, fileDragDepthRef.current - 1);
    if (fileDragDepthRef.current === 0) setIsFileDragActive(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    fileDragDepthRef.current = 0;
    setIsFileDragActive(false);
    onAddFiles(event.dataTransfer.files);
  };

  const isBlocked = showFreeTierUsage && freeTierStatus?.blocked && !isPaidUser;
  const canSubmit = (input.trim().length > 0 || attachments.length > 0) && !isLoading && !isBlocked;
  const previewName = previewAttachment
    ? previewAttachment.source === "file" ? previewAttachment.file.name : previewAttachment.existingFile.name
    : "";
  const previewMimeType = previewAttachment
    ? previewAttachment.source === "file" ? previewAttachment.file.type : previewAttachment.existingFile.mimeType
    : "";
  const previewSize = previewAttachment
    ? previewAttachment.source === "file" ? previewAttachment.file.size : previewAttachment.existingFile.size
    : 0;
  const previewMimeLabel = previewMimeType.split("/").pop()?.toUpperCase() || "FILE";
  return (
    <div className="w-full max-w-[var(--app-content-width,48rem)] mx-auto flex flex-col gap-1.5 sm:gap-2">
      
      {attachmentError && (
        <div className="flex items-center gap-2 px-3 py-1.5 sm:px-4 sm:py-2 text-[11px] sm:text-xs t-danger t-danger-soft-quiet t-danger-rule-quiet rounded-xl">
          <AlertCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4 flex-shrink-0" />
          <span>{attachmentError}</span>
        </div>
      )}

      
      <div className="relative w-full">
        
        <div
          className="nova-composer-shell relative flex flex-col t-surface-glass border border-[color-mix(in_srgb,var(--theme-ink)_18%,transparent)] focus-within:border-[color-mix(in_srgb,var(--theme-ink)_30%,transparent)] rounded-[20px] sm:rounded-[26px] p-2 sm:p-3 transition-all duration-300"
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
        >
          {isFileDragActive && (
            <div className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-2 rounded-[inherit] border-2 border-dashed t-line-40 t-panel-4 backdrop-blur-sm pointer-events-none" role="status" aria-live="polite">
              <Paperclip className="h-5 w-5 t-ink-strong" aria-hidden="true" />
              <span className="text-sm font-semibold t-ink-strong">Drop files to attach</span>
            </div>
          )}
          
          
          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-1.5 sm:gap-2 px-1.5 pt-0.5 pb-2 sm:px-2 sm:pt-1 sm:pb-3 border-b t-rule-soft mb-1.5 sm:mb-2">
              {attachments.map((att) => {
                const name = att.source === "file" ? att.file.name : att.existingFile.name;
                const isImage = att.previewUrl && (att.source === "file" ? att.file.type.startsWith("image/") : att.existingFile.mimeType.startsWith("image/"));

                return (
                  <div
                    key={att.id}
                    className="group/chip relative flex items-center gap-1.5 sm:gap-2 t-fill-10 t-line-15 rounded-lg sm:rounded-xl p-1 pr-1.5 sm:p-1.5 sm:pr-2 text-[11px] sm:text-xs t-ink-strong transition hover:bg-[color-mix(in_srgb,var(--theme-ink)_15%,transparent)]"
                  >
                    <button
                      type="button"
                      onClick={() => setPreviewAttachment(att)}
                      aria-label={`Preview ${name}`}
                      className="flex min-w-0 items-center gap-1.5 sm:gap-2 text-left"
                    >
                      {isImage ? (
                        <img src={att.previewUrl} alt="" className="w-6 h-6 sm:w-7 sm:h-7 object-cover rounded-md sm:rounded-lg" />
                      ) : (
                        <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-md sm:rounded-lg t-fill-10 flex items-center justify-center">
                          <FileText className="w-3.5 h-3.5 sm:w-4 sm:h-4 t-ink-70" />
                        </div>
                      )}
                      <span className="max-w-[100px] sm:max-w-[130px] truncate font-medium">{name}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveAttachment(att.id)}
                      aria-label={`Remove ${name}`}
                      className="ml-0.5 p-0.5 rounded-full hover:bg-[color-mix(in_srgb,var(--theme-ink)_20%,transparent)] t-ink-60 hover:text-[var(--theme-ink-strong)] transition"
                    >
                      <X className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          
          <textarea
            ref={textareaRef}
            id="nova-composer"
            value={input}
            onChange={(e) => onInputChange(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            // The placeholder names the active model, but a placeholder is not
            // an accessible name and disappears on first keystroke.
            aria-label="Message NOVA"
            placeholder={`Message NOVA ${model === "instant" ? "Genereal" : model === "coding" ? "Coding" : "Expert"}...`}
            rows={1}
            className="w-full min-h-[40px] bg-transparent t-input-ink t-placeholder text-sm px-2 sm:px-3 py-2 sm:py-2.5 focus:outline-none resize-none max-h-[150px] sm:max-h-[180px] leading-relaxed"
          />

          
          <div className="flex items-center justify-between gap-2 pt-1 px-0.5 sm:px-1">
            
            <div className="flex items-center gap-1 sm:gap-1.5 flex-wrap">
              
              <button
                type="button"
                disabled={model === "expert" && requireThinkingExpert}
                onClick={onToggleDeepThink}
                className={cn(
                  "flex items-center gap-1 sm:gap-1.5 px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-full text-[10px] sm:text-xs font-semibold transition-all duration-300 border select-none",
                  model === "expert" && requireThinkingExpert
                    ? "t-fill-20 t-line-40 t-ink-strong opacity-90 cursor-not-allowed"
                    : deepThink
                      ? "t-fill-20 t-line-40 t-ink-strong"
                      : "t-fill-05 t-line-10 t-ink-muted hover:text-[var(--theme-ink-strong)] hover:bg-[color-mix(in_srgb,var(--theme-ink)_10%,transparent)] hover:border-[color-mix(in_srgb,var(--theme-ink)_20%,transparent)]"
                )}
              >
                <Brain className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                <span>DeepThink</span>
                {model === "expert" && requireThinkingExpert && (
                  <span className="ml-0.5 text-[9px] uppercase tracking-[0.12em] t-ink-70">Required</span>
                )}
              </button>

              
              <button
                type="button"
                onClick={webSearchDisabled ? undefined : onToggleWebSearch}
                disabled={webSearchDisabled}
                className={cn(
                  "flex items-center gap-1 sm:gap-1.5 px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-full text-[10px] sm:text-xs font-semibold transition-all duration-300 border select-none",
                  webSearchDisabled
                    ? "t-fill-03 t-line-05 t-ink-subtle cursor-not-allowed"
                    : webSearch
                      ? "t-fill-20 t-line-40 t-ink-strong"
                      : "t-fill-05 t-line-10 t-ink-muted hover:text-[var(--theme-ink-strong)] hover:bg-[color-mix(in_srgb,var(--theme-ink)_10%,transparent)] hover:border-[color-mix(in_srgb,var(--theme-ink)_20%,transparent)]"
                )}
              >
                <Globe className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                <span>Search</span>
              </button>

              <div className="flex items-center gap-1 rounded-full border t-line-15 p-0.5">
                <button
                  type="button"
                  onClick={() => agentMode && onToggleAgentMode()}
                  className={cn(
                    "px-2.5 py-1 rounded-full text-[10px] sm:text-xs font-semibold transition-all duration-200",
                    !agentMode
                      ? "t-fill-20 t-line-40 t-ink-strong"
                      : "t-ink-muted hover:text-[var(--theme-ink-strong)]"
                  )}
                >
                  Ask
                </button>
                <button
                  type="button"
                  onClick={() => !agentMode && onToggleAgentMode()}
                  disabled={agentCheckPending}
                  title={agentCheckPending ? "Checking the local companion…" : undefined}
                  className={cn(
                    "flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] sm:text-xs font-semibold transition-all duration-200",
                    agentMode
                      ? "t-fill-20 t-line-40 t-ink-strong"
                      : "t-ink-muted hover:text-[var(--theme-ink-strong)]",
                    agentCheckPending && "opacity-60 cursor-wait"
                  )}
                >
                  <Terminal className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                  <span>Agent</span>
                </button>
              </div>

              
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="p-1.5 sm:p-2 rounded-full t-ink-muted hover:text-[var(--theme-ink-strong)] hover:bg-[color-mix(in_srgb,var(--theme-ink)_10%,transparent)] transition duration-200"
                data-tooltip="Attach files"
                data-tooltip-placement="bottom"
                aria-label="Attach files"
              >
                <Paperclip className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e: ChangeEvent<HTMLInputElement>) => {
                  onAddFiles(e.target.files);
                  e.target.value = "";
                }}
              />

              
              {existingFiles.length > 0 && onAttachExistingFile && model === "instant" && (
                <div className="relative group/files">
                  <button
                    type="button"
                    onClick={() => setIsExistingFilesOpen((open) => !open)}
                    className="p-1.5 sm:p-2 rounded-full t-ink-muted hover:text-[var(--theme-ink-strong)] hover:bg-[color-mix(in_srgb,var(--theme-ink)_10%,transparent)] transition duration-200"
                    data-tooltip="Reuse existing chat files"
                    data-tooltip-placement="bottom"
                    aria-label="Reuse existing chat files"
                    aria-expanded={isExistingFilesOpen}
                    aria-haspopup="menu"
                  >
                    <FolderOpen className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  </button>

                  
                  <div
                    className={cn(
                      "absolute left-0 bottom-full flex-col t-panel-4 t-line-15 rounded-2xl p-2 z-50 min-w-[180px] sm:min-w-[200px] max-h-[180px] overflow-y-auto",
                      isExistingFilesOpen ? "flex" : "hidden group-hover/files:flex"
                    )}
                    role="menu"
                  >
                    <span className="text-[9px] sm:text-[10px] font-semibold t-ink-50 uppercase px-2 py-1">Recent Chat Files</span>
                    {existingFiles.map((file) => (
                      <button
                        key={file.id}
                        onClick={() => {
                          onAttachExistingFile(file);
                          setIsExistingFilesOpen(false);
                        }}
                        role="menuitem"
                        className="flex items-center gap-2 px-2 py-1.5 hover:bg-[color-mix(in_srgb,var(--theme-ink)_10%,transparent)] rounded-xl text-[11px] sm:text-xs t-ink-90 text-left truncate transition"
                      >
                        <FileText className="w-3.5 h-3.5 t-ink-60 flex-shrink-0" />
                        <span className="truncate">{file.name}</span>
                      </button>
                    ))}
                  </div>

                </div>
              )}
            </div>

            
            <div className="flex items-center gap-2">
              {showFreeTierUsage && !isPaidUser && (freeTierStatus || freeTierStatusError) && (
                <span
                  className={cn(
                    "text-[10px] sm:text-[11px] font-semibold whitespace-nowrap",
                    freeTierStatus?.blocked || freeTierStatusError ? "t-danger-ink" : "t-ink-muted"
                  )}
                >
                  {freeTierStatusError ? "Usage unavailable" : (() => {
                    if (!freeTierStatus) return "Usage unavailable";
                    const lim = freeTierStatus.limit ?? 20;
                    
                    if (lim === 0) {
                      return freeTierStatus.blocked
                        ? "∞/∞ — wait 3 hours"
                        : `${freeTierStatus.count}/∞`;
                    }
                    return freeTierStatus.blocked
                      ? `${lim}/${lim} — wait 3 hours`
                      : `${freeTierStatus.count}/${lim}`;
                  })()}
                </span>
              )}
              {isLoading ? (
                <button
                  type="button"
                  onClick={onStop}
                  className="p-2 sm:p-2.5 rounded-full t-fill-15 t-ink-strong t-line-20 hover:bg-[color-mix(in_srgb,var(--theme-ink)_25%,transparent)] hover:scale-105 active:scale-95 transition-all duration-200 flex items-center justify-center cursor-pointer"
                  aria-label="Stop generating"
                  data-tooltip="Stop generating"
                >
                  <Square className="w-4 h-4 sm:w-[18px] sm:h-[18px] fill-current" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onSubmit}
                  disabled={!canSubmit}
                  className={cn(
                    "p-2 sm:p-2.5 rounded-full transition-all duration-300 flex items-center justify-center",
                    canSubmit
                      ? "t-ink-strong-fill t-ink-inverse hover:scale-105 active:scale-95 cursor-pointer t-glow"
                      : "t-fill-10 t-ink-30 cursor-not-allowed"
                  )}
                  aria-label="Send message"
                  data-tooltip="Send message"
                >
                  <ArrowUp className="w-4 h-4 sm:w-[18px] sm:h-[18px] stroke-[2.5]" />
                </button>
              )}
            </div>
          </div>

          
        </div>
      </div>

      {previewAttachment && typeof document !== "undefined" && createPortal(
        <>
          <aside
            role="complementary"
            aria-label={`Attachment preview: ${previewName}`}
            className="fixed inset-y-0 right-0 z-[81] flex flex-col overflow-hidden border-l t-rule t-panel animate-in slide-in-from-right duration-200"
            style={{ width: `${effectivePreviewWidth}px` }}
          >
            <header className="relative flex min-h-[76px] shrink-0 items-center gap-3 border-b t-rule bg-[var(--theme-panel-2)] px-3.5 py-3 sm:px-4">
              <button
                type="button"
                onClick={() => setPreviewAttachment(null)}
                aria-label="Close attachment preview"
                data-tooltip="Close preview"
                className="flex h-9 w-9 flex-none items-center justify-center rounded-full t-ink-muted transition hover:text-[var(--theme-ink-strong)] hover:bg-[color-mix(in_srgb,var(--theme-ink)_10%,transparent)]"
              >
                <X className="h-4 w-4" />
              </button>
              <FileText className="h-4 w-4 shrink-0 t-code-ink-muted" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-[13px] font-semibold t-ink-strong">{previewName}</h2>
                <p className="mt-0.5 font-mono text-[10px] t-code-ink-muted">{previewMimeLabel} <span aria-hidden="true">/</span> {formatAttachmentSize(previewSize)}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const nextWidth = isPreviewExpanded
                    ? defaultPreviewWidth
                    : getAttachmentSidebarWidth(viewportWidth, true);
                  previewWidthRef.current = nextWidth;
                  setPreviewWidth(nextWidth);
                }}
                aria-label={isPreviewExpanded ? "Shrink attachment preview" : "Expand attachment preview"}
                aria-expanded={isPreviewExpanded}
                data-tooltip={isPreviewExpanded ? "Shrink preview" : "Expand preview"}
                className="ml-auto flex h-9 w-9 flex-none items-center justify-center rounded-full t-ink-muted transition hover:text-[var(--theme-ink-strong)] hover:bg-[color-mix(in_srgb,var(--theme-ink)_10%,transparent)]"
              >
                {isPreviewExpanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
              </button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain t-code">
              {previewError ? (
                <p className="border-b t-danger-rule-quiet t-danger-soft-quiet p-5 text-sm t-danger-ink" role="alert">{previewError}</p>
              ) : isPreviewLoading ? (
                <p className="border-b t-rule p-5 font-mono text-xs t-code-ink-muted" role="status">Loading attachment content…</p>
              ) : isPreviewText ? (
                <pre
                  data-chat-message
                  className="m-0 min-h-full p-4 font-mono text-[11px] leading-[1.75] t-code-ink whitespace-pre-wrap break-words sm:p-5 sm:text-xs select-text"
                >
                  {previewText}
                </pre>
              ) : (
                <p className="border-b t-rule p-5 font-mono text-xs t-code-ink-muted">This file type is excluded from text preview.</p>
              )}
            </div>
          </aside>,
          <div
            role="separator"
            aria-label="Resize attachment sidebar"
            aria-orientation="vertical"
            aria-valuemin={320}
            aria-valuemax={Math.min(680, Math.max(320, viewportWidth - 320))}
            aria-valuenow={effectivePreviewWidth}
            tabIndex={viewportWidth >= 960 ? 0 : -1}
            onPointerDown={handlePreviewResize}
            onPointerMove={handlePreviewResizeMove}
            onPointerUp={handlePreviewResizeEnd}
            onPointerCancel={handlePreviewResizeEnd}
            onKeyDown={handlePreviewResizeKeyDown}
            className="fixed inset-y-0 z-[82] hidden w-2 -translate-x-1/2 cursor-col-resize touch-none md:block"
            style={{ right: `${effectivePreviewWidth}px` }}
          >
            <span
              aria-hidden="true"
              className="absolute left-1/2 top-1/2 h-10 w-[2px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--theme-rule-strong)]"
            />
          </div>
        </>,
        document.body
      )}

      
      {!isEmpty && (
        <p className="text-[9px] sm:text-[11px] text-center t-ink-faint-soft font-medium tracking-wide">
          NOVA can make mistakes. Consider checking important information.
        </p>
      )}
    </div>
  );
}

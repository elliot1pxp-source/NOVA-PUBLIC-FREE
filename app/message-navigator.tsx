"use client";

import { useEffect, useRef, useState } from "react";

export interface NavItem {
  id: string;
  text: string;
  badge?: string;
}

interface MessageNavigatorProps {
  items: NavItem[];
  activeId?: string;
  onSelect: (id: string) => void;
}

export function MessageNavigator({
  items,
  activeId,
  onSelect,
}: MessageNavigatorProps) {
  const [isHovered, setIsHovered] = useState(false);
  const railRef = useRef<HTMLDivElement | null>(null);

  /*
   * The rail used to expand on mouse enter only, and its bars carried
   * `focus:outline-none` with no replacement — keyboard users could Tab to a
   * bar, see nothing, and had no way to reach the list view. Focus now counts
   * as "open", and Escape closes it.
   */
  useEffect(() => {
    if (!isHovered) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setIsHovered(false);
      // Return focus to the rail so focus never lands on a removed element.
      railRef.current?.focus();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isHovered]);

  if (!items || items.length === 0) return null;

  return (
    <div
      ref={railRef}
      tabIndex={0}
      role="navigation"
      aria-label="Jump to message"
      className="fixed right-2 sm:right-4 top-1/2 -translate-y-1/2 z-30 flex flex-col items-end rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[color-mix(in_srgb,var(--theme-ink-strong)_60%,transparent)]"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onFocus={() => setIsHovered(true)}
    >
      {}
      {!isHovered && (
        <div className="flex flex-col items-end gap-2.5 sm:gap-3.5 py-2 sm:py-3 px-1 cursor-pointer">
          {items.map((item) => {
            const isActive = item.id === activeId;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelect(item.id)}
                aria-label={item.text}
                aria-current={isActive ? "true" : undefined}
                className="group rounded-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[color-mix(in_srgb,var(--theme-ink-strong)_60%,transparent)]"
                data-tooltip={item.text}
              >
                <div
                  className={`h-[2px] sm:h-[2.5px] rounded-full transition-all duration-200 ${
                    isActive
                      ? "w-3 sm:w-3.5 t-rail-active t-shadow-danger-glow"
                      : "w-2 sm:w-2.5 t-rail-mark-soft hover:bg-[var(--theme-rail-mark-hover)] hover:w-3 sm:hover:w-3.5"
                  }`}
                />
              </button>
            );
          })}
        </div>
      )}

      
      {isHovered && (
        <div className="w-[220px] sm:w-[280px] max-h-[70vh] sm:max-h-[75vh] overflow-y-auto no-scrollbar t-panel-3-glass t-rule-soft rounded-xl sm:rounded-2xl p-3 sm:p-4 t-shadow-2xl backdrop-blur-xl transition-all duration-200 flex flex-col gap-1.5 sm:gap-2">
          {items.map((item) => {
            const isActive = item.id === activeId;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelect(item.id)}
                aria-current={isActive ? "true" : undefined}
                className="flex items-center justify-between w-full text-left group gap-2 py-1 px-1.5 sm:py-1.5 sm:px-2 rounded-lg transition-colors hover:bg-[color-mix(in_srgb,var(--theme-ink)_5%,transparent)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[color-mix(in_srgb,var(--theme-ink-strong)_60%,transparent)]"
              >
                <div className="flex items-center gap-1.5 sm:gap-2 truncate pr-1.5">
                  {item.badge && (
                    <span className="text-[9px] sm:text-[10px] t-rail-chip t-rail-muted px-1 sm:px-1.5 py-0.5 rounded font-mono shrink-0 t-line-05">
                      {item.badge}
                    </span>
                  )}
                  <span
                    className={`text-[11px] sm:text-xs truncate transition-colors ${
                      isActive
                        ? "t-ink-strong font-medium"
                        : "t-rail-muted group-hover:text-[var(--theme-rail-muted-hover)]"
                    }`}
                  >
                    {item.text}
                  </span>
                </div>

                
                <div
                  className={`h-[2px] sm:h-[2.5px] shrink-0 rounded-full transition-all duration-200 ${
                    isActive
                      ? "w-3 sm:w-3.5 t-rail-active t-shadow-danger-glow"
                      : "w-2 sm:w-2.5 t-rail-mark group-hover:bg-[var(--theme-rail-muted)]"
                  }`}
                />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
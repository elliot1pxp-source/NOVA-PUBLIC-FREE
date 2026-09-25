"use client";

import { useEffect } from "react";

function tooltipTarget(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element
    ? target.closest<HTMLElement>("[data-tooltip]")
    : null;
}

export function TooltipDismissal() {
  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      const target = tooltipTarget(event.target);
      if (!target) return;
      target.setAttribute("data-tooltip-dismissed", "");
      target.setAttribute("data-tooltip-dismiss-on-pointerleave", "");
    };

    const handlePointerOut = (event: PointerEvent) => {
      const target = tooltipTarget(event.target);
      if (!target?.hasAttribute("data-tooltip-dismiss-on-pointerleave")) return;
      if (event.relatedTarget instanceof Node && target.contains(event.relatedTarget)) return;
      target.removeAttribute("data-tooltip-dismissed");
      target.removeAttribute("data-tooltip-dismiss-on-pointerleave");
    };

    const handleKeyboardClick = (event: MouseEvent) => {
      if (event.detail !== 0) return;
      const target = tooltipTarget(event.target);
      if (!target) return;
      target.setAttribute("data-tooltip-dismissed", "");
      target.setAttribute("data-tooltip-dismiss-on-blur", "");
    };

    const handleFocusOut = (event: FocusEvent) => {
      const target = tooltipTarget(event.target);
      if (!target?.hasAttribute("data-tooltip-dismiss-on-blur")) return;
      target.removeAttribute("data-tooltip-dismissed");
      target.removeAttribute("data-tooltip-dismiss-on-blur");
    };

    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("pointerout", handlePointerOut, true);
    document.addEventListener("click", handleKeyboardClick, true);
    document.addEventListener("focusout", handleFocusOut, true);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("pointerout", handlePointerOut, true);
      document.removeEventListener("click", handleKeyboardClick, true);
      document.removeEventListener("focusout", handleFocusOut, true);
    };
  }, []);

  return null;
}
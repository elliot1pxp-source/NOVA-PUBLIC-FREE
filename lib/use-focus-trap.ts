"use client";

import { useEffect, type RefObject } from "react";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
  "[contenteditable='true']",
].join(", ");

/**
 * Traps Tab focus inside `ref` while `active`, and restores focus to whatever
 * was focused before on teardown.
 *
 * The settings and paid-tier surfaces set `aria-modal="true"` but previously
 * only dismissed on a backdrop click, so keyboard users could Tab straight out
 * of the dialog and into the page behind it — focus was invisible because those
 * screens also strip outlines. This closes both gaps: Tab cycles within the
 * dialog, and focus visibly returns to the trigger on close.
 */
export function useFocusTrap(ref: RefObject<HTMLElement | null>, active: boolean) {
  useEffect(() => {
    if (!active) return;

    const container = ref.current;
    if (!container) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;

    const focusables = () =>
      Array.from(
        container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
      ).filter(
        (el) =>
          el.offsetWidth > 0 ||
          el.offsetHeight > 0 ||
          el === document.activeElement
      );

    // Move focus into the dialog so the next Tab starts from the right place.
    const initial = focusables()[0] ?? container;
    if (!container.contains(document.activeElement)) {
      // Containers need tabindex=-1 to be programmatically focusable.
      if (!container.hasAttribute("tabindex")) container.setAttribute("tabindex", "-1");
      initial.focus();
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;

      const elements = focusables();
      if (elements.length === 0) {
        event.preventDefault();
        return;
      }

      const first = elements[0];
      const last = elements[elements.length - 1];
      const current = document.activeElement;

      if (event.shiftKey && (current === first || !container.contains(current))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && current === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      if (previouslyFocused && document.contains(previouslyFocused)) {
        previouslyFocused.focus();
      }
    };
  }, [ref, active]);
}

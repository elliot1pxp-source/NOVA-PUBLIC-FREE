"use client";

import { useEffect, useState } from "react";

/**
 * True when the primary pointer is coarse (touch), regardless of viewport.
 *
 * Used to decide whether Enter should submit a message or insert a newline.
 * That is a question about the *input method*, not the viewport, so it must not
 * be derived from a width breakpoint — a touch laptop with a small window
 * would otherwise be treated as mobile. This was previously an inline
 * `window.matchMedia(...)` call inside a keydown handler, which re-created the
 * MediaQueryList on every keypress.
 */
export function useCoarsePointer(): boolean {
  const [isCoarse, setIsCoarse] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mql = window.matchMedia("(pointer: coarse)");
    const update = () => setIsCoarse(mql.matches);
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, []);

  return isCoarse;
}

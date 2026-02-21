"use client";

import { useEffect, useRef } from "react";

/**
 * Calls `onEscape` when the Escape key is pressed.
 * Shared across all modal components to eliminate duplication.
 * Uses a ref to avoid re-attaching the listener when the callback changes.
 */
export function useEscapeKey(onEscape: () => void) {
  const callbackRef = useRef(onEscape);

  // Keep the ref in sync with the latest callback without re-attaching the listener
  useEffect(() => {
    callbackRef.current = onEscape;
  });

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopImmediatePropagation(); // Only topmost modal handles Escape
        callbackRef.current();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);
}

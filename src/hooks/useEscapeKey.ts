"use client";

import { useEffect, useRef } from "react";

/**
 * Global modal stack: each mounting modal pushes its callback ref, and the
 * topmost (last-pushed) callback wins when Escape is pressed.  This ensures
 * nested modals close in the correct order (most-recently-opened first).
 */
const escapeStack: Array<React.RefObject<(() => void) | null>> = [];

/** Shared keydown listener — attached once, fires the top of the stack. */
function globalEscapeHandler(e: KeyboardEvent) {
  if (e.key === "Escape" && escapeStack.length > 0) {
    e.stopImmediatePropagation();
    const top = escapeStack[escapeStack.length - 1];
    top.current?.();
  }
}

let listenerAttached = false;

/**
 * Calls `onEscape` when the Escape key is pressed.
 * Shared across all modal components to eliminate duplication.
 * Uses a stack-based approach: the most recently mounted modal handles Escape.
 */
export function useEscapeKey(onEscape: () => void) {
  const callbackRef = useRef<(() => void) | null>(onEscape);

  // Keep the ref in sync with the latest callback without re-attaching the listener
  useEffect(() => {
    callbackRef.current = onEscape;
  });

  useEffect(() => {
    // Attach the global listener once
    if (!listenerAttached) {
      document.addEventListener("keydown", globalEscapeHandler);
      listenerAttached = true;
    }

    // Push this modal onto the stack
    escapeStack.push(callbackRef);

    return () => {
      // Remove this modal from the stack (handles out-of-order unmounts)
      const idx = escapeStack.indexOf(callbackRef);
      if (idx !== -1) escapeStack.splice(idx, 1);

      // Detach global listener when no modals remain
      if (escapeStack.length === 0) {
        document.removeEventListener("keydown", globalEscapeHandler);
        listenerAttached = false;
      }
    };
  }, []);
}

"use client";

import { useEffect, useCallback } from "react";

/**
 * Calls `onEscape` when the Escape key is pressed.
 * Shared across all modal components to eliminate duplication.
 */
export function useEscapeKey(onEscape: () => void) {
  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === "Escape") onEscape();
    },
    [onEscape]
  );

  useEffect(() => {
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [handleKeyDown]);
}

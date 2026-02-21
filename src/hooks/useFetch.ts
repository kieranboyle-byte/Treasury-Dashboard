"use client";

import { useState, useEffect, useRef, useCallback } from "react";

interface UseFetchResult<T> {
  data: T | null;
  isLoading: boolean;
  error: string | null;
  refetch: () => void;
}

const FETCH_TIMEOUT_MS = 30_000; // 30 second timeout

/**
 * Reusable fetch hook with error handling, AbortController, and timeout.
 * Cancels in-flight requests when deps change or component unmounts.
 */
export function useFetch<T>(url: string | null): UseFetchResult<T> {
  const [data, setData] = useState<T | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const fetchCount = useRef(0);
  const cleanupRef = useRef<(() => void) | null>(null);

  const doFetch = useCallback(() => {
    // Cancel any in-flight request (from refetch or effect re-run)
    cleanupRef.current?.();

    if (!url) {
      setIsLoading(false);
      cleanupRef.current = null;
      return () => {};
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    const id = ++fetchCount.current;

    setIsLoading(true);
    setError(null);

    fetch(url, { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d: T) => {
        // Only apply if this is still the latest request
        if (id === fetchCount.current) {
          setData(d);
          setIsLoading(false);
        }
      })
      .catch((err) => {
        if (err.name === "AbortError") return; // Intentional abort or timeout
        if (id === fetchCount.current) {
          setError(err.message || "Failed to load data");
          setIsLoading(false);
        }
      })
      .finally(() => clearTimeout(timeoutId));

    const cleanup = () => { clearTimeout(timeoutId); controller.abort(); };
    cleanupRef.current = cleanup;
    return cleanup;
  }, [url]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetching external data is the intended use of effects
    const cleanup = doFetch();
    return cleanup;
  }, [doFetch]);

  const refetch = useCallback(() => {
    doFetch();
  }, [doFetch]);

  return { data, isLoading, error, refetch };
}

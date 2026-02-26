"use client";

import { useState, useEffect, useRef, useCallback } from "react";

interface UseFetchResult<T> {
  data: T | null;
  isLoading: boolean;
  error: string | null;
  refetch: () => void;
  /** Directly replace the cached data without re-fetching */
  mutate: (updater: T | ((prev: T | null) => T | null)) => void;
}

const FETCH_TIMEOUT_MS = 90_000; // 90 second timeout (forecast model can take ~30s on cold start)

/**
 * Reusable fetch hook with error handling, AbortController, and timeout.
 * Cancels in-flight requests when deps change or component unmounts.
 * On refetch, preserves the existing data to avoid UI flash.
 */
export function useFetch<T>(url: string | null): UseFetchResult<T> {
  const [data, setData] = useState<T | null>(null);
  const [isLoading, setIsLoading] = useState(url != null);
  const [error, setError] = useState<string | null>(null);
  const fetchCount = useRef(0);
  const cleanupRef = useRef<(() => void) | null>(null);
  const isInitialFetch = useRef(true);

  const doFetch = useCallback(() => {
    // Cancel any in-flight request (from refetch or effect re-run)
    cleanupRef.current?.();

    if (!url) {
      setIsLoading(false);
      cleanupRef.current = null;
      return () => {};
    }

    const controller = new AbortController();
    let timedOut = false;
    const timeoutId = setTimeout(() => { timedOut = true; controller.abort(); }, FETCH_TIMEOUT_MS);
    const id = ++fetchCount.current;

    setIsLoading(true);
    setError(null);

    // Only clear data on the very first fetch; subsequent refetches keep
    // the existing data visible to avoid UI flash (stale-while-revalidate).
    if (isInitialFetch.current) {
      setData(null);
      isInitialFetch.current = false;
    }

    fetch(url, { signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) {
          const body = await r.text().catch(() => "");
          throw new Error(body || `HTTP ${r.status}`);
        }
        return r.json();
      })
      .then((d: T) => {
        // Only apply if this is still the latest request
        if (id === fetchCount.current) {
          // Check for API-level error responses
          if (d && typeof d === "object" && "error" in d) {
            throw new Error((d as { error: string }).error);
          }
          setData(d);
          setIsLoading(false);
        }
      })
      .catch((err) => {
        if (err.name === "AbortError") {
          // Distinguish timeout abort from navigation/cleanup abort
          if (timedOut && id === fetchCount.current) {
            setError("Request timed out");
            setIsLoading(false);
          }
          return;
        }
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
    // Reset initial fetch flag when URL changes
    isInitialFetch.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetching external data is the intended use of effects
    const cleanup = doFetch();
    return cleanup;
  }, [doFetch]);

  const refetch = useCallback(() => {
    doFetch();
  }, [doFetch]);

  const mutate = useCallback((updater: T | ((prev: T | null) => T | null)) => {
    if (typeof updater === "function") {
      setData(updater as (prev: T | null) => T | null);
    } else {
      setData(updater);
    }
  }, []);

  return { data, isLoading, error, refetch, mutate };
}

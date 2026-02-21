/**
 * Simple in-memory TTL cache for API route responses with LRU eviction.
 * Prevents repeated BigQuery hits on page refreshes and tab switches.
 * Includes periodic cleanup of expired entries and max entry limit.
 */

interface CacheEntry<T> {
  data: T;
  expiry: number;
  lastAccess: number;
}

const store = new Map<string, CacheEntry<unknown>>();

const DEFAULT_TTL_MS = 60 * 60 * 1000; // 1 hour
const CLEANUP_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes
const MAX_ENTRIES = 500; // LRU eviction limit

/** Sweep expired entries from the cache */
export function sweepExpired(): number {
  const now = Date.now();
  let count = 0;
  for (const [key, entry] of store) {
    if (now > entry.expiry) {
      store.delete(key);
      count++;
    }
  }
  return count;
}

/** Evict least-recently-accessed entries when cache exceeds max size */
function evictIfNeeded(): void {
  if (store.size <= MAX_ENTRIES) return;

  // Sort by lastAccess ascending (oldest first) and evict excess
  const entries = [...store.entries()].sort(
    (a, b) => a[1].lastAccess - b[1].lastAccess
  );
  const toEvict = store.size - MAX_ENTRIES;
  for (let i = 0; i < toEvict; i++) {
    store.delete(entries[i][0]);
  }
}

// Background cleanup — runs every 5 minutes to remove expired entries.
// Guard ensures the interval is only started once even if the module is re-imported.
const g = globalThis as Record<string, unknown>;
/* istanbul ignore next -- module-level singleton guard; false branch only reachable on duplicate import in same process */
if (!g.__cache_sweep_started) {
  g.__cache_sweep_started = true;
  setInterval(sweepExpired, CLEANUP_INTERVAL_MS);
}

export function getCached<T>(key: string): T | null {
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiry) {
    store.delete(key);
    return null;
  }
  entry.lastAccess = Date.now();
  return entry.data as T;
}

export function setCache<T>(key: string, data: T, ttlMs: number = DEFAULT_TTL_MS): void {
  store.set(key, { data, expiry: Date.now() + ttlMs, lastAccess: Date.now() });
  evictIfNeeded();
}

/** Remove a single entry by key */
export function invalidateCache(key: string): boolean {
  return store.delete(key);
}

/** Remove all entries whose key starts with the given prefix */
export function invalidateCacheByPrefix(prefix: string): number {
  let count = 0;
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) {
      store.delete(key);
      count++;
    }
  }
  return count;
}

/** Remove all cached entries */
export function clearCache(): void {
  store.clear();
}

/** Current number of cache entries */
export function cacheSize(): number {
  return store.size;
}

/** Cache-Control header value for browser/CDN caching (1 hour, stale-while-revalidate 30 min) */
export const CACHE_HEADERS = {
  "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=1800",
};

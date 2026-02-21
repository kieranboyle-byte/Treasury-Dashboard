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

/** Evict least-recently-accessed entries when cache exceeds max size.
 *  Evicts down to 80% capacity to reduce eviction thrashing. */
function evictIfNeeded(): void {
  if (store.size <= MAX_ENTRIES) return;

  // Sort by lastAccess ascending (oldest first) and evict to 80% capacity
  const targetSize = Math.floor(MAX_ENTRIES * 0.8);
  const entries = [...store.entries()].sort(
    (a, b) => a[1].lastAccess - b[1].lastAccess
  );
  const toEvict = store.size - targetSize;
  for (let i = 0; i < toEvict && i < entries.length; i++) {
    store.delete(entries[i][0]);
  }
}

// Lazy cleanup: expired entries are swept during getCached() calls.
// No background setInterval — compatible with serverless environments
// where processes are ephemeral and timers prevent clean shutdown.

export function getCached<T>(key: string): T | null {
  // Lazy sweep: periodically clean expired entries on read access
  if (Math.random() < 0.05) sweepExpired(); // ~5% of reads trigger sweep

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

/** Cache-Control header — private, no-store for financial PII safety */
export const CACHE_HEADERS = {
  "Cache-Control": "private, no-store",
};

import {
  getCached,
  setCache,
  invalidateCache,
  invalidateCacheByPrefix,
  clearCache,
  sweepExpired,
  CACHE_HEADERS,
} from "@/lib/cache";

describe("cache", () => {
  afterEach(() => {
    clearCache();
  });

  it("returns null for uncached keys", () => {
    expect(getCached("nonexistent-key")).toBeNull();
  });

  it("stores and retrieves data", () => {
    setCache("test-store", { foo: "bar" });
    expect(getCached("test-store")).toEqual({ foo: "bar" });
  });

  it("returns null for expired entries", () => {
    setCache("expired", "data", 1); // 1ms TTL
    // Wait for expiry
    const start = Date.now();
    while (Date.now() - start < 5) {
      // busy wait 5ms
    }
    expect(getCached("expired")).toBeNull();
  });

  it("respects custom TTL", () => {
    setCache("ttl", "data", 60000); // 1 minute
    expect(getCached("ttl")).toBe("data");
  });

  it("CACHE_HEADERS has correct Cache-Control value", () => {
    expect(CACHE_HEADERS["Cache-Control"]).toContain("s-maxage=3600");
    expect(CACHE_HEADERS["Cache-Control"]).toContain("stale-while-revalidate");
  });

  describe("invalidateCache", () => {
    it("removes a specific key and returns true", () => {
      setCache("to-remove", "data");
      expect(invalidateCache("to-remove")).toBe(true);
      expect(getCached("to-remove")).toBeNull();
    });

    it("returns false for a key that does not exist", () => {
      expect(invalidateCache("missing")).toBe(false);
    });
  });

  describe("invalidateCacheByPrefix", () => {
    it("removes all entries matching the prefix", () => {
      setCache("cov:20", "a");
      setCache("cov:60", "b");
      setCache("dq:30", "c");
      const removed = invalidateCacheByPrefix("cov:");
      expect(removed).toBe(2);
      expect(getCached("cov:20")).toBeNull();
      expect(getCached("cov:60")).toBeNull();
      expect(getCached("dq:30")).toBe("c"); // untouched
    });

    it("returns 0 when no keys match", () => {
      setCache("dq:30", "c");
      expect(invalidateCacheByPrefix("bridge:")).toBe(0);
    });
  });

  describe("clearCache", () => {
    it("removes all entries", () => {
      setCache("a", 1);
      setCache("b", 2);
      setCache("c", 3);
      clearCache();
      expect(getCached("a")).toBeNull();
      expect(getCached("b")).toBeNull();
      expect(getCached("c")).toBeNull();
    });
  });

  describe("sweepExpired", () => {
    it("removes only expired entries", () => {
      setCache("fresh", "alive", 60000); // 1 minute
      setCache("stale", "dead", 1); // 1ms

      // Wait for the stale entry to expire
      const start = Date.now();
      while (Date.now() - start < 5) { /* busy wait */ }

      const swept = sweepExpired();
      expect(swept).toBe(1);
      expect(getCached("fresh")).toBe("alive");
      expect(getCached("stale")).toBeNull();
    });

    it("returns 0 when nothing is expired", () => {
      setCache("a", 1, 60000);
      setCache("b", 2, 60000);
      expect(sweepExpired()).toBe(0);
    });

    it("returns 0 on empty cache", () => {
      expect(sweepExpired()).toBe(0);
    });
  });
});

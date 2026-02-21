import { COVENANTS, getCovenantStatus, getCovenantByCode } from "@/lib/covenants";

describe("covenants", () => {
  describe("COVENANTS definitions", () => {
    it("should have 18 covenants (A-S, no D)", () => {
      expect(COVENANTS).toHaveLength(18);
    });

    it("every covenant should have required fields", () => {
      for (const cov of COVENANTS) {
        expect(cov.code).toBeTruthy();
        expect(cov.name).toBeTruthy();
        expect(cov.key).toMatch(/_pct$/);
        expect(cov.threshold).toBeGreaterThan(0);
        expect(cov.type).toBe("Max");
      }
    });

    it("should have unique codes", () => {
      const codes = COVENANTS.map((c) => c.code);
      expect(new Set(codes).size).toBe(codes.length);
    });

    it("should have unique keys", () => {
      const keys = COVENANTS.map((c) => c.key);
      expect(new Set(keys).size).toBe(keys.length);
    });

    it("should not include covenant D", () => {
      expect(COVENANTS.find((c) => c.code === "D")).toBeUndefined();
    });
  });

  describe("getCovenantStatus", () => {
    it("returns BREACH when actual exceeds threshold", () => {
      expect(getCovenantStatus(36, 35)).toBe("BREACH");
    });

    it("returns BREACH when actual equals threshold + epsilon", () => {
      expect(getCovenantStatus(35.01, 35)).toBe("BREACH");
    });

    it("returns TIGHT when within 3pp of threshold", () => {
      expect(getCovenantStatus(33, 35)).toBe("TIGHT");
      expect(getCovenantStatus(34, 35)).toBe("TIGHT");
      expect(getCovenantStatus(32.5, 35)).toBe("TIGHT");
    });

    it("returns OK when well below threshold", () => {
      // TIGHT margin = max(1, threshold * 0.15) = 5.25 for threshold 35
      expect(getCovenantStatus(0, 35)).toBe("OK");
      expect(getCovenantStatus(29, 35)).toBe("OK");
      expect(getCovenantStatus(29.74, 35)).toBe("OK");
    });

    it("returns TIGHT when exactly at threshold (headroom = 0)", () => {
      // At exact threshold, headroom=0 < tightMargin, so TIGHT not BREACH
      expect(getCovenantStatus(35, 35)).toBe("TIGHT");
    });
  });

  describe("getCovenantByCode", () => {
    it("returns the correct covenant for valid codes", () => {
      const covA = getCovenantByCode("A");
      expect(covA).toBeDefined();
      expect(covA!.name).toBe("TU Score < 550");
      expect(covA!.threshold).toBe(10);
    });

    it("returns undefined for invalid codes", () => {
      expect(getCovenantByCode("Z")).toBeUndefined();
      expect(getCovenantByCode("D")).toBeUndefined();
      expect(getCovenantByCode("")).toBeUndefined();
    });

    it("returns correct covenant for every defined code", () => {
      for (const cov of COVENANTS) {
        expect(getCovenantByCode(cov.code)).toBe(cov);
      }
    });
  });
});

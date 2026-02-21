import {
  MOCK_COVENANT_DATA,
  MOCK_BRIDGE_DATA,
  MOCK_DATES,
  generateMockDrilldown,
  generateMockKPIListing,
  generateMockTimeline,
  generateMockDataQuality,
} from "@/lib/mock-data";

describe("mock-data", () => {
  describe("MOCK_COVENANT_DATA", () => {
    it("should have 20 rows", () => {
      expect(MOCK_COVENANT_DATA).toHaveLength(20);
    });

    it("should be sorted most recent first", () => {
      for (let i = 0; i < MOCK_COVENANT_DATA.length - 1; i++) {
        expect(MOCK_COVENANT_DATA[i]._snapshot_date >= MOCK_COVENANT_DATA[i + 1]._snapshot_date).toBe(true);
      }
    });

    it("first row should be Feb 19", () => {
      expect(MOCK_COVENANT_DATA[0]._snapshot_date).toBe("2026-02-19");
    });

    it("last row should be Jan 31", () => {
      expect(MOCK_COVENANT_DATA[19]._snapshot_date).toBe("2026-01-31");
    });

    it("all rows should have valid percentage values", () => {
      for (const row of MOCK_COVENANT_DATA) {
        expect(row.a_pct).toBeGreaterThanOrEqual(0);
        expect(row.a_pct).toBeLessThan(100);
        expect(row.total_fundable_opb).toBeGreaterThan(0);
      }
    });
  });

  describe("MOCK_BRIDGE_DATA", () => {
    it("should have 28 rows (15 waterfall + 6 counts + 7 averages)", () => {
      expect(MOCK_BRIDGE_DATA).toHaveLength(28);
    });

    it("first row should be Opening BBL", () => {
      expect(MOCK_BRIDGE_DATA[0].line).toBe("Opening BBL");
      expect(MOCK_BRIDGE_DATA[0].sort).toBe(1);
    });

    it("should have Closing BBL at sort=15", () => {
      const closing = MOCK_BRIDGE_DATA.find((r) => r.sort === 15);
      expect(closing).toBeDefined();
      expect(closing!.line).toBe("Closing BBL");
    });

    it("opening + top-level movements should approximately equal closing", () => {
      const opening = MOCK_BRIDGE_DATA[0].total_bbl!;
      const closing = MOCK_BRIDGE_DATA.find((r) => r.sort === 15)!.total_bbl!;
      // Only include parent-level movement lines (sort 2-7, 11, 13, 14)
      // Sub-items (sort 8,9,10,12) are breakdowns of parents and double-count
      const parentSorts = new Set([2, 3, 4, 5, 6, 7, 11, 13, 14]);
      const movements = MOCK_BRIDGE_DATA
        .filter((r) => parentSorts.has(r.sort) && r.total_bbl !== null)
        .reduce((sum, r) => sum + r.total_bbl!, 0);
      // Opening + movements ≈ Closing (within rounding tolerance)
      expect(Math.abs(opening + movements - closing)).toBeLessThan(100);
    });
  });

  describe("MOCK_DATES", () => {
    it("should have 20 dates matching covenant data", () => {
      expect(MOCK_DATES).toHaveLength(20);
      expect(MOCK_DATES[0]).toBe("2026-02-19");
    });
  });

  describe("generateMockDrilldown", () => {
    it("returns 50 rows", () => {
      const rows = generateMockDrilldown("A", "2026-02-19");
      expect(rows).toHaveLength(50);
    });

    it("returns consistent results for same inputs (seeded)", () => {
      const rows1 = generateMockDrilldown("A", "2026-02-19");
      const rows2 = generateMockDrilldown("A", "2026-02-19");
      expect(rows1[0].agreement_number).toBe(rows2[0].agreement_number);
    });

    it("returns different results for different inputs", () => {
      const rows1 = generateMockDrilldown("A", "2026-02-19");
      const rows2 = generateMockDrilldown("B", "2026-02-19");
      // Very unlikely to be identical
      expect(rows1[0].agreement_number).not.toBe(rows2[0].agreement_number);
    });

    it("all SME covenants should have for_business=true", () => {
      for (const code of ["O", "P", "Q", "R", "S"]) {
        const rows = generateMockDrilldown(code, "2026-02-19");
        const allBusiness = rows.every((r) => r.for_business === true);
        expect(allBusiness).toBe(true);
      }
    });

    it("rows have valid structure", () => {
      const rows = generateMockDrilldown("A", "2026-02-19");
      for (const row of rows) {
        expect(row.agreement_number).toBeTruthy();
        expect(row.customer_number).toBeTruthy();
        expect(typeof row.transunion_score).toBe("number");
        expect(typeof row.fundable_receivables_balance).toBe("number");
        expect(row.fundable_receivables_balance).toBeGreaterThan(0);
      }
    });
  });

  describe("generateMockKPIListing", () => {
    it("returns 50 rows", () => {
      const rows = generateMockKPIListing("total_fundable_opb", "2026-02-19");
      expect(rows).toHaveLength(50);
    });

    it("rows have correct KPI listing structure", () => {
      const rows = generateMockKPIListing("total_fundable_opb", "2026-02-19");
      for (const row of rows) {
        expect(typeof row.bbl_retained).toBe("number");
        expect(typeof row.bbl_assetco).toBe("number");
        expect(typeof row.bbl_total).toBe("number");
        expect(typeof row.discounted_rv).toBe("number");
      }
    });
  });

  describe("generateMockTimeline", () => {
    it("returns 20 rows for canonical agreement", () => {
      const rows = generateMockTimeline("AGR-2025-00001", "2026-01-31", "2026-02-19");
      expect(rows).toHaveLength(20);
    });

    it("canonical agreement has a default and cure event", () => {
      const rows = generateMockTimeline("AGR-2025-00001", "2026-01-31", "2026-02-19");
      // Day 11 (index 10): advance_rate drops to 0
      expect(rows[10].advance_rate).toBe(0);
      expect(rows[10].not_defaulted_flag).toBe(0);
      // Day 16 (index 15): advance_rate back to 1
      expect(rows[15].advance_rate).toBe(1.0);
    });

    it("returns rows in chronological order", () => {
      const rows = generateMockTimeline("AGR-001", "2026-01-31", "2026-02-19");
      for (let i = 0; i < rows.length - 1; i++) {
        expect(rows[i]._snapshot_date <= rows[i + 1]._snapshot_date).toBe(true);
      }
    });
  });

  describe("generateMockDataQuality", () => {
    it("returns correct number of rows", () => {
      const rows = generateMockDataQuality(30);
      expect(rows).toHaveLength(30);
    });

    it("caps at 60 rows even if more days requested", () => {
      const rows = generateMockDataQuality(90);
      expect(rows).toHaveLength(60);
    });

    it("first row is most recent date", () => {
      const rows = generateMockDataQuality(10);
      expect(rows[0]._snapshot_date).toBe("2026-02-19");
    });

    it("rows have test columns as numbers", () => {
      const rows = generateMockDataQuality(5);
      for (const row of rows) {
        expect(typeof row._snapshot_date).toBe("string");
        // Check a known non-zero column
        expect(typeof row["interest_rate_50_plus"]).toBe("number");
      }
    });

    it("zero-base columns stay near zero", () => {
      const rows = generateMockDataQuality(42);
      const customerNumberValues = rows.map((r) => Number(r["customer_number"]));
      const maxVal = Math.max(...customerNumberValues);
      // customer_number has base=0, should stay very low
      expect(maxVal).toBeLessThan(10);
    });

    it("produces deterministic output (seeded)", () => {
      const rows1 = generateMockDataQuality(5);
      const rows2 = generateMockDataQuality(5);
      expect(rows1[0]["interest_rate_50_plus"]).toBe(rows2[0]["interest_rate_50_plus"]);
    });
  });
});

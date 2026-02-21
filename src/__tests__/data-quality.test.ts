import {
  DASHBOARD_COLUMNS,
  DQ_CATEGORIES,
  getCategoryForColumn,
  formatColumnName,
  getLineSeverity,
  getBadgeSeverity,
  SEVERITY_COLORS,
  BADGE_STYLES,
  computeDQKPIs,
} from "@/lib/data-quality";
import { DataQualityRow } from "@/types";

describe("data-quality", () => {
  describe("DASHBOARD_COLUMNS", () => {
    it("should have exactly 15 columns", () => {
      expect(DASHBOARD_COLUMNS).toHaveLength(15);
    });

    it("should contain no duplicates", () => {
      expect(new Set(DASHBOARD_COLUMNS).size).toBe(DASHBOARD_COLUMNS.length);
    });

    it("should contain transunion_score", () => {
      expect(DASHBOARD_COLUMNS).toContain("transunion_score");
    });

    it("should NOT contain hb_quilam_asset (too large)", () => {
      expect(DASHBOARD_COLUMNS).not.toContain("hb_quilam_asset");
    });

    it("should NOT contain interest_rate_50_plus", () => {
      expect(DASHBOARD_COLUMNS).not.toContain("interest_rate_50_plus");
    });
  });

  describe("DQ_CATEGORIES", () => {
    it("should have 8 categories", () => {
      expect(DQ_CATEGORIES).toHaveLength(8);
    });

    it("every category should have an id, name, and non-empty columns", () => {
      for (const cat of DQ_CATEGORIES) {
        expect(cat.id).toBeTruthy();
        expect(cat.name).toBeTruthy();
        expect(cat.columns.length).toBeGreaterThan(0);
      }
    });

    it("should have unique category IDs", () => {
      const ids = DQ_CATEGORIES.map((c) => c.id);
      expect(new Set(ids).size).toBe(ids.length);
    });
  });

  describe("getCategoryForColumn", () => {
    it("returns correct category for known columns", () => {
      expect(getCategoryForColumn("interest_rate_50_plus")).toBe("Quilam Tests");
      expect(getCategoryForColumn("customer_number")).toBe("Core Data");
      expect(getCategoryForColumn("fees_net_total_due")).toBe("Financial");
      expect(getCategoryForColumn("agreement_type")).toBe("Agreement");
      expect(getCategoryForColumn("arrears_history")).toBe("Arrears & Default");
      expect(getCategoryForColumn("nuts1")).toBe("Geography");
      expect(getCategoryForColumn("missing_business_info")).toBe("SME");
      expect(getCategoryForColumn("asset_graded_not_settled")).toBe("Asset Lifecycle");
    });

    it("returns Uncategorised for unknown columns", () => {
      expect(getCategoryForColumn("unknown_column")).toBe("Uncategorised");
      expect(getCategoryForColumn("")).toBe("Uncategorised");
    });
  });

  describe("formatColumnName", () => {
    it("uses special names for known columns", () => {
      expect(formatColumnName("transunion_score")).toBe("TransUnion Score Over 710 Below 0");
      expect(formatColumnName("tu_score_below_530")).toBe("TU Score Below 530 Not Renewal");
      expect(formatColumnName("interest_rate_50_plus")).toBe("Interest Rate > 50%");
      expect(formatColumnName("EPD_outstanding_principal_net")).toBe("EPD Outstanding Principal");
      expect(formatColumnName("bankruptcy_IVA")).toBe("Bankruptcy / IVA");
    });

    it("falls back to title case for unknown columns", () => {
      expect(formatColumnName("customer_number")).toBe("Customer Number");
    });

    it("applies acronym fixes", () => {
      const result = formatColumnName("some_sme_test");
      expect(result).toContain("SME");
    });

    it("handles HB prefix", () => {
      expect(formatColumnName("hb_origination_bal_test")).toBe("HB Origination Balance");
    });
  });

  describe("getLineSeverity", () => {
    it("returns green for 0", () => {
      expect(getLineSeverity(0)).toBe("green");
    });

    it("returns amber for 1-50", () => {
      expect(getLineSeverity(1)).toBe("amber");
      expect(getLineSeverity(25)).toBe("amber");
      expect(getLineSeverity(50)).toBe("amber");
    });

    it("returns red for >50", () => {
      expect(getLineSeverity(51)).toBe("red");
      expect(getLineSeverity(1000)).toBe("red");
    });
  });

  describe("getBadgeSeverity", () => {
    it("returns green for 0", () => {
      expect(getBadgeSeverity(0)).toBe("green");
    });

    it("returns amber for 1-10", () => {
      expect(getBadgeSeverity(1)).toBe("amber");
      expect(getBadgeSeverity(10)).toBe("amber");
    });

    it("returns red for >10", () => {
      expect(getBadgeSeverity(11)).toBe("red");
      expect(getBadgeSeverity(100)).toBe("red");
    });
  });

  describe("SEVERITY_COLORS and BADGE_STYLES", () => {
    it("should have entries for all severities", () => {
      for (const sev of ["green", "amber", "red"] as const) {
        expect(SEVERITY_COLORS[sev]).toBeTruthy();
        expect(BADGE_STYLES[sev]).toBeTruthy();
      }
    });

    it("SEVERITY_COLORS should be valid hex colors", () => {
      for (const color of Object.values(SEVERITY_COLORS)) {
        expect(color).toMatch(/^#[0-9a-fA-F]{6}$/);
      }
    });
  });

  describe("computeDQKPIs", () => {
    const testColumns = ["col_a", "col_b", "col_c"];

    it("handles empty data", () => {
      const result = computeDQKPIs([], testColumns);
      expect(result.totalTests).toBe(3);
      expect(result.testsWithFailures).toBe(0);
      expect(result.testsAtZero).toBe(3);
      expect(result.biggestMover).toBeNull();
    });

    it("counts failures and zeros correctly", () => {
      const data: DataQualityRow[] = [
        { _snapshot_date: "2026-02-19", col_a: 5, col_b: 0, col_c: 100 },
      ];
      const result = computeDQKPIs(data, testColumns);
      expect(result.totalTests).toBe(3);
      expect(result.testsWithFailures).toBe(2);
      expect(result.testsAtZero).toBe(1);
    });

    it("identifies biggest mover with 2+ days of data", () => {
      const data: DataQualityRow[] = [
        { _snapshot_date: "2026-02-19", col_a: 10, col_b: 50, col_c: 0 },
        { _snapshot_date: "2026-02-18", col_a: 5, col_b: 100, col_c: 0 },
      ];
      const result = computeDQKPIs(data, testColumns);
      expect(result.biggestMover).not.toBeNull();
      // col_b went from 100 to 50 = delta -50 (abs=50), col_a delta +5 (abs=5)
      expect(result.biggestMover!.column).toBe("col_b");
      expect(result.biggestMover!.delta).toBe(-50);
    });

    it("returns null biggestMover with only 1 day of data", () => {
      const data: DataQualityRow[] = [
        { _snapshot_date: "2026-02-19", col_a: 10, col_b: 50, col_c: 0 },
      ];
      const result = computeDQKPIs(data, testColumns);
      expect(result.biggestMover).toBeNull();
    });

    it("handles string values (BigQuery returns strings for large ints)", () => {
      const data: DataQualityRow[] = [
        { _snapshot_date: "2026-02-19", col_a: "207179" as unknown as number, col_b: 0, col_c: 0 },
      ];
      const result = computeDQKPIs(data, testColumns);
      expect(result.testsWithFailures).toBe(1);
    });
  });
});

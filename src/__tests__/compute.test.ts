import { computeKPIs, computeCovenantRows, getKPIValue } from "@/lib/compute";
import { CovenantSnapshot } from "@/types";

const SNAPSHOT: CovenantSnapshot = {
  _snapshot_date: "2026-02-19",
  total_fundable_opb: 83837861,
  total_discounted_rv: 35423975,
  sme_fundable: 3099201,
  largest_vendor: "Sony PlayStation Flex",
  c_pct: 3.2,
  e_pct: 110.22,
  a_pct: 4.98,
  b_pct: 21.26,
  f_pct: 41.47,
  g_pct: 42.25,
  h_pct: 0.6,
  i_pct: 51.58,
  j_pct: 4.2,
  k_pct: 1.32,
  l_pct: 1.99,
  m_pct: 14.49,
  n_pct: 0.11,
  o_pct: 3.7,
  p_pct: 8.56,
  q_pct: 18.67,
  r_pct: 28.71,
  s_pct: 10.65,
  bb_limit_retained: 5550990,
  bb_limit_assetco: 77625163,
  retained_total_ineligible: 609862,
  assetco_total_ineligible: 5812496,
};

const SNAPSHOT_2: CovenantSnapshot = {
  ...SNAPSHOT,
  _snapshot_date: "2026-02-18",
  a_pct: 4.97,
  b_pct: 21.26,
  i_pct: 51.47,
};

describe("compute", () => {
  describe("getKPIValue", () => {
    it("returns direct values for standard KPI keys", () => {
      expect(getKPIValue(SNAPSHOT, "total_fundable_opb")).toBe(83837861);
      expect(getKPIValue(SNAPSHOT, "sme_fundable")).toBe(3099201);
    });

    it("computes bb_limit_total as sum of retained + assetco", () => {
      expect(getKPIValue(SNAPSHOT, "bb_limit_total")).toBe(5550990 + 77625163);
    });

    it("computes total_ineligible as sum of retained + assetco ineligible", () => {
      expect(getKPIValue(SNAPSHOT, "total_ineligible")).toBe(609862 + 5812496);
    });
  });

  describe("computeKPIs", () => {
    it("returns 9 KPI cards", () => {
      const kpis = computeKPIs(SNAPSHOT);
      expect(kpis).toHaveLength(9);
    });

    it("all KPIs have required fields", () => {
      const kpis = computeKPIs(SNAPSHOT);
      for (const kpi of kpis) {
        expect(kpi.kpiKey).toBeTruthy();
        expect(kpi.label).toBeTruthy();
        expect(typeof kpi.value).toBe("number");
        expect(kpi.prefix).toBe("£");
      }
    });

    it("computes correct bb_limit_total", () => {
      const kpis = computeKPIs(SNAPSHOT);
      const bbTotal = kpis.find((k) => k.kpiKey === "bb_limit_total");
      expect(bbTotal!.value).toBe(5550990 + 77625163);
    });

    it("computes correct total_ineligible", () => {
      const kpis = computeKPIs(SNAPSHOT);
      const totalInel = kpis.find((k) => k.kpiKey === "total_ineligible");
      expect(totalInel!.value).toBe(609862 + 5812496);
    });
  });

  describe("computeCovenantRows", () => {
    const data = [SNAPSHOT, SNAPSHOT_2];

    it("returns 18 covenant rows", () => {
      const rows = computeCovenantRows(data, "2026-02-19");
      expect(rows).toHaveLength(18);
    });

    it("computes headroom correctly", () => {
      const rows = computeCovenantRows(data, "2026-02-19");
      const covA = rows.find((r) => r.code === "A");
      expect(covA!.actual).toBe(4.98);
      expect(covA!.threshold).toBe(10);
      expect(covA!.headroom).toBeCloseTo(5.02, 2);
      expect(covA!.status).toBe("OK");
    });

    it("marks breached covenants", () => {
      const rows = computeCovenantRows(data, "2026-02-19");
      const covI = rows.find((r) => r.code === "I");
      // i_pct=51.58 > threshold=50
      expect(covI!.status).toBe("BREACH");
    });

    it("marks tight covenants", () => {
      const rows = computeCovenantRows(data, "2026-02-19");
      const covS = rows.find((r) => r.code === "S");
      // s_pct=10.65 > threshold=10 => BREACH
      expect(covS!.status).toBe("BREACH");
    });

    it("generates sparkline data in chronological order", () => {
      const rows = computeCovenantRows(data, "2026-02-19");
      const covA = rows.find((r) => r.code === "A");
      expect(covA!.sparklineData).toHaveLength(2);
      // Chronological = reversed: Feb 18 first, then Feb 19
      expect(covA!.sparklineData[0].date).toBe("2026-02-18");
      expect(covA!.sparklineData[1].date).toBe("2026-02-19");
    });

    it("uses selected date snapshot", () => {
      const rows = computeCovenantRows(data, "2026-02-18");
      const covA = rows.find((r) => r.code === "A");
      expect(covA!.actual).toBe(4.97); // SNAPSHOT_2 value
    });

    it("falls back to first snapshot if selected date not found", () => {
      const rows = computeCovenantRows(data, "2099-01-01");
      const covA = rows.find((r) => r.code === "A");
      expect(covA!.actual).toBe(4.98); // SNAPSHOT (first) value
    });
  });
});

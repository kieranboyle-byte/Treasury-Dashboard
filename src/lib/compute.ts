import { CovenantSnapshot, KPICardData, CovenantRow } from "@/types";
import { COVENANTS, getCovenantStatus } from "./covenants";

/** Safely extract a numeric value from a snapshot field, returning 0 for non-numeric values */
function safeNum(val: unknown): number {
  return typeof val === "number" && Number.isFinite(val) ? val : 0;
}

export function getKPIValue(snapshot: CovenantSnapshot, kpiKey: string): number {
  switch (kpiKey) {
    case "bb_limit_total":
      return snapshot.bb_limit_retained + snapshot.bb_limit_assetco;
    case "total_ineligible":
      return snapshot.retained_total_ineligible + snapshot.assetco_total_ineligible;
    default:
      return safeNum(snapshot[kpiKey as keyof CovenantSnapshot]);
  }
}

export function computeKPIs(snapshot: CovenantSnapshot): KPICardData[] {
  return [
    { kpiKey: "total_fundable_opb", label: "Fundable OPB", value: snapshot.total_fundable_opb, prefix: "£" },
    { kpiKey: "bb_limit_retained", label: "BB Limit Retained", value: snapshot.bb_limit_retained, prefix: "£" },
    { kpiKey: "bb_limit_assetco", label: "BB Limit AssetCo", value: snapshot.bb_limit_assetco, prefix: "£" },
    { kpiKey: "bb_limit_total", label: "BB Limit Total", value: snapshot.bb_limit_retained + snapshot.bb_limit_assetco, prefix: "£" },
    { kpiKey: "total_discounted_rv", label: "Discounted RV", value: snapshot.total_discounted_rv, prefix: "£" },
    { kpiKey: "sme_fundable", label: "SME Fundable", value: snapshot.sme_fundable, prefix: "£" },
    { kpiKey: "retained_total_ineligible", label: "Retained Ineligible", value: snapshot.retained_total_ineligible, prefix: "£" },
    { kpiKey: "assetco_total_ineligible", label: "AssetCo Ineligible", value: snapshot.assetco_total_ineligible, prefix: "£" },
    { kpiKey: "total_ineligible", label: "Total Ineligible", value: snapshot.retained_total_ineligible + snapshot.assetco_total_ineligible, prefix: "£" },
  ];
}

export function computeCovenantRows(
  data: CovenantSnapshot[],
  selectedDate: string
): CovenantRow[] {
  if (data.length === 0) return [];
  const currentSnapshot =
    data.find((d) => d._snapshot_date === selectedDate) ?? data[0];
  const chronological = [...data].reverse();

  return COVENANTS.map((cov) => {
    const actual = safeNum(currentSnapshot[cov.key as keyof CovenantSnapshot]);
    const headroom = cov.threshold - actual;
    const status = getCovenantStatus(actual, cov.threshold);
    const sparklineData = chronological.map((d) => ({
      date: d._snapshot_date,
      value: safeNum(d[cov.key as keyof CovenantSnapshot]),
    }));

    // £ excess = (actual% - threshold%) / 100 × denominator base (e.g. total_fundable_opb)
    let excessGbp: number | null = null;
    if (status === "BREACH" && cov.denominator) {
      const base = safeNum(currentSnapshot[cov.denominator as keyof CovenantSnapshot]);
      if (base > 0) {
        excessGbp = (actual - cov.threshold) / 100 * base;
      }
    }

    return {
      code: cov.code,
      name: cov.name,
      actual,
      threshold: cov.threshold,
      headroom,
      status,
      sparklineData,
      excessGbp,
    };
  });
}

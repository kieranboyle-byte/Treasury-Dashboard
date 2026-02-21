import { CovenantSnapshot, KPICardData, CovenantRow } from "@/types";
import { COVENANTS, getCovenantStatus } from "./covenants";

export function getKPIValue(snapshot: CovenantSnapshot, kpiKey: string): number {
  switch (kpiKey) {
    case "bb_limit_total":
      return snapshot.bb_limit_retained + snapshot.bb_limit_assetco;
    case "total_ineligible":
      return snapshot.retained_total_ineligible + snapshot.assetco_total_ineligible;
    default:
      return snapshot[kpiKey as keyof CovenantSnapshot] as number;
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
  const currentSnapshot =
    data.find((d) => d._snapshot_date === selectedDate) ?? data[0];
  const chronological = [...data].reverse();

  return COVENANTS.map((cov) => {
    const actual = currentSnapshot[cov.key as keyof CovenantSnapshot] as number;
    const headroom = cov.threshold - actual;
    const status = getCovenantStatus(actual, cov.threshold);
    const sparklineData = chronological.map((d) => ({
      date: d._snapshot_date,
      value: d[cov.key as keyof CovenantSnapshot] as number,
    }));

    return {
      code: cov.code,
      name: cov.name,
      actual,
      threshold: cov.threshold,
      headroom,
      status,
      sparklineData,
    };
  });
}

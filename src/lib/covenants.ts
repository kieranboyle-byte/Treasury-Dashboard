import { CovenantDef, CovenantStatus } from "@/types";

export const COVENANTS: CovenantDef[] = [
  { code: "A", name: "TU Score < 550", key: "a_pct", threshold: 10, type: "Max" },
  { code: "B", name: "TU Score < 570", key: "b_pct", threshold: 32.5, type: "Max" },
  { code: "C", name: "Largest Vendor", key: "c_pct", threshold: 35, type: "Max" },
  { code: "E", name: "WA LTV Ratio", key: "e_pct", threshold: 125, type: "Max" },
  { code: "F", name: "Non-Phone Assets", key: "f_pct", threshold: 50, type: "Max" },
  { code: "G", name: "Discounted RV / OPB", key: "g_pct", threshold: 50, type: "Max" },
  { code: "H", name: "Exception Receivables", key: "h_pct", threshold: 5, type: "Max" },
  { code: "I", name: "Raylo RV Share", key: "i_pct", threshold: 50, type: "Max" },
  { code: "J", name: "Qualifying Equipment", key: "j_pct", threshold: 7.5, type: "Max" },
  { code: "K", name: "Qual.Eq + 1st Order + TU<600", key: "k_pct", threshold: 2.5, type: "Max" },
  { code: "L", name: "1-Month Term", key: "l_pct", threshold: 6, type: "Max" },
  { code: "M", name: "Console Assets", key: "m_pct", threshold: 20, type: "Max" },
  { code: "N", name: "TV Assets", key: "n_pct", threshold: 5, type: "Max" },
  { code: "O", name: "SME Receivables", key: "o_pct", threshold: 10, type: "Max" },
  { code: "P", name: "SME TU < 585", key: "p_pct", threshold: 10, type: "Max" },
  { code: "Q", name: "SME TU < 600", key: "q_pct", threshold: 25, type: "Max" },
  { code: "R", name: "SME TU<600 or >5 Deals", key: "r_pct", threshold: 30, type: "Max" },
  { code: "S", name: "SME > 5 Deals", key: "s_pct", threshold: 10, type: "Max" },
];

export function getCovenantStatus(actual: number, threshold: number): CovenantStatus {
  if (actual > threshold) return "BREACH";
  if (threshold - actual < 3) return "TIGHT";
  return "OK";
}

export function getCovenantByCode(code: string): CovenantDef | undefined {
  return COVENANTS.find((c) => c.code === code);
}

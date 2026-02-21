import { SearchRow, SearchGroupRow, SearchResponse, SearchFilters } from "@/types";

// ─── Mock dates (combining PPR-era and HB-era) ────────────────────────────────

const PPR_DATES = Array.from({ length: 20 }, (_, i) => {
  const d = new Date(2026, 1, 19 - i); // Feb 19 back to Jan 31
  return d.toISOString().split("T")[0];
});

const HB_DATES = Array.from({ length: 30 }, (_, i) => {
  const d = new Date(2025, 0, 31 - i); // Jan 31 back to Jan 2
  return d.toISOString().split("T")[0];
});

export const MOCK_SEARCH_DATES = [...PPR_DATES, ...HB_DATES];

// ─── Mock row generators ───────────────────────────────────────────────────────

const ASSETS = ["Phone", "Console", "Monitor", "TV", "Tablet"];
const MERCHANTS = ["Samsung", "Sony PlayStation Flex", "Apple", "Dyson", "Lenovo"];
const TERMS = [1, 12, 24, 36];
const MOVEMENT_TYPES = ["Origination", "Cancellation", "Default", "Cure", "Amortisation"];

/** Deterministic pseudo-random from seed */
function seededRandom(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807 + 0) % 2147483647;
    return s / 2147483647;
  };
}

function generateMockSearchRow(index: number, mode: "snapshot" | "movements"): SearchRow {
  const rand = seededRandom(index * 17 + 42);
  const asset = ASSETS[Math.floor(rand() * ASSETS.length)];
  const merchant = MERCHANTS[Math.floor(rand() * MERCHANTS.length)];
  const term = TERMS[Math.floor(rand() * TERMS.length)];
  const isBusiness = rand() > 0.7;
  const bbl = Math.round((rand() * 80000 + 5000) * 100) / 100;
  const principal = Math.round((rand() * 60000 + 3000) * 100) / 100;

  const row: SearchRow = {
    agreement_number: `AGR-${String(100000 + index).padStart(6, "0")}`,
    customer_number: `CUST-${String(50000 + Math.floor(rand() * 20000)).padStart(6, "0")}`,
    asset_category: asset,
    merchant_name: merchant,
    display_name: `${asset} ${merchant} ${term}m`,
    for_business: isBusiness,
    loan_term_months: term,
    advance_rate: rand() > 0.15 ? 1 : 0,
    fundable_flag: rand() > 0.2 ? 1 : 0,
    bbl_total: bbl,
    principal,
    transunion_score: Math.floor(rand() * 300 + 400),
  };

  if (mode === "movements") {
    row.movement_category = MOVEMENT_TYPES[Math.floor(rand() * MOVEMENT_TYPES.length)];
    row.bbl_change = Math.round((rand() * 20000 - 10000) * 100) / 100;
  }

  return row;
}

function buildMockGroups(rows: SearchRow[], groupBy?: string): SearchGroupRow[] {
  if (!groupBy || groupBy === "none") return [];

  const groups = new Map<string, { count: number; totalBbl: number }>();

  for (const row of rows) {
    let key: string;
    switch (groupBy) {
      case "asset_category": key = row.asset_category; break;
      case "loan_term_months": key = row.loan_term_months === 1 ? "Monthly Rolling" : `${row.loan_term_months}m`; break;
      case "for_business": key = row.for_business ? "Business" : "Consumer"; break;
      case "merchant_name": key = row.merchant_name; break;
      case "movement_category": key = row.movement_category ?? "Unknown"; break;
      default: key = "Unknown";
    }

    const existing = groups.get(key) ?? { count: 0, totalBbl: 0 };
    existing.count += 1;
    existing.totalBbl += row.bbl_total;
    groups.set(key, existing);
  }

  return Array.from(groups.entries())
    .map(([group, data]) => ({
      group,
      count: data.count,
      totalBbl: Math.round(data.totalBbl * 100) / 100,
      avgBbl: data.count > 0 ? Math.round((data.totalBbl / data.count) * 100) / 100 : 0,
    }))
    .sort((a, b) => b.totalBbl - a.totalBbl);
}

// ─── Public API ────────────────────────────────────────────────────────────────

export function generateMockSearchData(filters: SearchFilters): SearchResponse {
  const count = filters.mode === "snapshot" ? 50 : 30;
  let rows = Array.from({ length: count }, (_, i) =>
    generateMockSearchRow(i, filters.mode)
  );

  // Apply filters
  if (filters.assetCategory && filters.assetCategory !== "all") {
    rows = rows.filter((r) => r.asset_category === filters.assetCategory);
  }
  if (filters.loanTerm && filters.loanTerm !== "all") {
    rows = rows.filter((r) => r.loan_term_months === parseInt(filters.loanTerm!, 10));
  }
  if (filters.forBusiness && filters.forBusiness !== "all") {
    rows = rows.filter((r) => r.for_business === (filters.forBusiness === "true"));
  }
  if (filters.fundable && filters.fundable !== "all") {
    rows = rows.filter((r) => r.fundable_flag === (filters.fundable === "true" ? 1 : 0));
  }
  if (filters.merchant && filters.merchant.trim()) {
    const q = filters.merchant.trim().toLowerCase();
    rows = rows.filter((r) => r.merchant_name.toLowerCase().includes(q));
  }
  if (filters.mode === "movements" && filters.movement && filters.movement !== "all") {
    rows = rows.filter((r) => r.movement_category === filters.movement);
  }

  const totalBbl = rows.reduce((sum, r) => sum + r.bbl_total, 0);
  const groups = buildMockGroups(rows, filters.groupBy);

  return {
    mode: filters.mode,
    rows,
    groups,
    totalCount: rows.length,
    totalBbl: Math.round(totalBbl * 100) / 100,
  };
}

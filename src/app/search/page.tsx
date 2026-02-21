"use client";

import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { SearchGroupRow, SearchResponse } from "@/types";
import ComingSoon from "@/components/ComingSoon";
import ErrorBanner from "@/components/ErrorBanner";
import { Spinner } from "@/components/Spinner";
import { useEntity } from "@/contexts/EntityContext";
import { formatDisplayDate, formatCurrencyCompact, formatCurrency, formatCount } from "@/lib/formatters";

// ─── Constants ─────────────────────────────────────────────────────────────────

const PAGE_SIZE = 25;
const MERCHANT_DEBOUNCE_MS = 400;

const MOVEMENT_OPTIONS = [
  { value: "all", label: "All Movements" },
  { value: "Origination", label: "Originations" },
  { value: "Cancellation", label: "Cancellations" },
  { value: "Default", label: "Defaults" },
  { value: "Cure", label: "Cures" },
  { value: "Amortisation", label: "Amortisation" },
];

const TERM_OPTIONS = [
  { value: "all", label: "All Terms" },
  { value: "1", label: "Monthly Rolling" },
  { value: "12", label: "12 months" },
  { value: "24", label: "24 months" },
  { value: "36", label: "36 months" },
];

const BUSINESS_OPTIONS = [
  { value: "all", label: "All" },
  { value: "true", label: "Business" },
  { value: "false", label: "Consumer" },
];

const FUNDABLE_OPTIONS = [
  { value: "all", label: "All" },
  { value: "true", label: "Fundable Only" },
  { value: "false", label: "Ineligible Only" },
];

const GROUP_BY_OPTIONS = [
  { value: "none", label: "No Grouping" },
  { value: "asset_category", label: "Asset Category" },
  { value: "loan_term_months", label: "Loan Term" },
  { value: "for_business", label: "Business / Consumer" },
  { value: "merchant_name", label: "Merchant" },
  { value: "movement_category", label: "Movement Type" },
];

type SortField = "agreement_number" | "asset_category" | "merchant_name" | "for_business" | "loan_term_months" | "bbl_total" | "principal" | "movement_category" | "bbl_change";
type SortDir = "asc" | "desc";

// ─── Component ─────────────────────────────────────────────────────────────────

export default function SearchPage() {
  const { entity, entityLabel } = useEntity();

  // Available dates from API
  const [availableDates, setAvailableDates] = useState<string[]>([]);
  const [isLoadingDates, setIsLoadingDates] = useState(true);
  const [datesError, setDatesError] = useState<string | null>(null);

  // Form state
  const [mode, setMode] = useState<"snapshot" | "movements">("snapshot");
  const [date1, setDate1] = useState("");
  const [date2, setDate2] = useState("");
  const [movement, setMovement] = useState("all");
  const [assetCategory, setAssetCategory] = useState("all");
  const [loanTerm, setLoanTerm] = useState("all");
  const [forBusiness, setForBusiness] = useState("all");
  const [fundable, setFundable] = useState("all");
  const [merchant, setMerchant] = useState("");
  const [groupBy, setGroupBy] = useState("none");

  // Debounced merchant — waits for user to stop typing
  const [debouncedMerchant, setDebouncedMerchant] = useState("");

  // Results state
  const [result, setResult] = useState<SearchResponse | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Loading is derived: result is stale when its key doesn't match the current filter key.
  // This avoids calling setState synchronously in the fetch effect.
  const [resultKey, setResultKey] = useState("");

  // Pagination & sort
  const [page, setPage] = useState(0);
  const [sortField, setSortField] = useState<SortField>("bbl_total");
  const [sortDir, setSortDir] = useState<SortDir>("desc");

  // ── Fetch available dates ────────────────────────────────────────────────────

  useEffect(() => {
    if (entity !== "quilam") return;
    const controller = new AbortController();
    fetch("/api/search-dates", { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d: { dates: string[] }) => {
        setAvailableDates(d.dates);
        if (d.dates.length >= 1) {
          setDate1(d.dates[0]);
          setDate2(d.dates[0]);
        }
        setIsLoadingDates(false);
      })
      .catch((err) => {
        if (err.name === "AbortError") return;
        setDatesError(err.message || "Failed to load dates");
        setIsLoadingDates(false);
      });
    return () => {
      controller.abort();
      abortRef.current?.abort();
    };
  }, [entity]);

  // ── Debounce merchant text ─────────────────────────────────────────────────

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedMerchant(merchant), MERCHANT_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [merchant]);

  // ── Live search — auto-fetch when any filter changes ───────────────────────

  // Serialise current filters into a key. Loading state is derived: when filterKey
  // differs from resultKey the UI shows the spinner — no setState needed in the effect.
  const filterKey = (entity === "quilam" && date1 && !(mode === "movements" && (!date2 || date1 >= date2)))
    ? `${mode}|${date1}|${date2}|${movement}|${assetCategory}|${loanTerm}|${forBusiness}|${fundable}|${debouncedMerchant}|${groupBy}`
    : "";
  const isLoading = filterKey !== "" && filterKey !== resultKey;

  useEffect(() => {
    if (!filterKey) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const currentKey = filterKey; // capture for closure

    const params = new URLSearchParams({
      mode,
      date1,
      ...(mode === "movements" && { date2 }),
      movement,
      assetCategory,
      loanTerm,
      forBusiness,
      fundable,
      merchant: debouncedMerchant,
      groupBy,
    });

    fetch(`/api/search?${params.toString()}`, { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d: SearchResponse) => {
        setResult(d);
        setSearchError(null);
        setResultKey(currentKey);
        setPage(0);
      })
      .catch((err) => {
        if (err.name === "AbortError") return;
        setSearchError(err.message || "Failed to run search");
        setResultKey(currentKey);
      });

    return () => controller.abort();
    // filterKey encodes all dependencies — no need to list each individually
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterKey]);

  // ── Sorted + paginated rows ──────────────────────────────────────────────────

  const sortedRows = useMemo(() => {
    if (!result) return [];
    const rows = [...result.rows];
    rows.sort((a, b) => {
      let aVal: string | number | boolean | null | undefined = a[sortField];
      let bVal: string | number | boolean | null | undefined = b[sortField];

      if (aVal == null) aVal = sortDir === "asc" ? Infinity : -Infinity;
      if (bVal == null) bVal = sortDir === "asc" ? Infinity : -Infinity;

      if (typeof aVal === "boolean") aVal = aVal ? 1 : 0;
      if (typeof bVal === "boolean") bVal = bVal ? 1 : 0;

      if (typeof aVal === "string" && typeof bVal === "string") {
        return sortDir === "asc" ? aVal.localeCompare(bVal) : bVal.localeCompare(aVal);
      }
      const diff = (aVal as number) - (bVal as number);
      return sortDir === "asc" ? diff : -diff;
    });
    return rows;
  }, [result, sortField, sortDir]);

  const pageRows = useMemo(
    () => sortedRows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE),
    [sortedRows, page]
  );

  const totalPages = Math.ceil(sortedRows.length / PAGE_SIZE);

  const handleSort = useCallback((field: SortField) => {
    setSortField((prev) => {
      if (prev === field) {
        setSortDir((d) => (d === "asc" ? "desc" : "asc"));
        return field;
      }
      setSortDir("desc");
      return field;
    });
    setPage(0);
  }, []);

  // ── Derived asset categories from results ────────────────────────────────────

  const assetCategories = useMemo(() => {
    if (!result) return [];
    const cats = new Set(result.rows.map((r) => r.asset_category).filter(Boolean));
    return Array.from(cats).sort();
  }, [result]);

  // ── Early return for non-quilam entities ─────────────────────────────────────

  if (entity !== "quilam") return <ComingSoon entity={entityLabel} />;

  // ── CSV export ───────────────────────────────────────────────────────────────

  const handleExportCSV = () => {
    const params = new URLSearchParams({
      mode,
      date1,
      ...(mode === "movements" && { date2 }),
      movement,
      assetCategory,
      loanTerm,
      forBusiness,
      fundable,
      merchant: debouncedMerchant,
      groupBy,
      format: "csv",
    });
    window.open(`/api/search?${params.toString()}`, "_blank");
  };

  // ─── Render ──────────────────────────────────────────────────────────────────

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white">Search</h1>

      {/* ── Controls ──────────────────────────────────────────────────────── */}
      <div className="bg-slate-900 rounded-lg border border-slate-700 shadow-sm p-4 space-y-4">
        {/* Row 1: Mode + Dates */}
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-300 mb-1">
              Mode
            </label>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as "snapshot" | "movements")}
              className="bg-slate-800 border border-slate-600 text-slate-100 rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-slate-500 focus:border-slate-500"
            >
              <option value="snapshot">Pool Snapshot</option>
              <option value="movements">Movements</option>
            </select>
          </div>

          {mode === "snapshot" ? (
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1">
                Date
              </label>
              <select
                value={date1}
                onChange={(e) => setDate1(e.target.value)}
                className="bg-slate-800 border border-slate-600 text-slate-100 rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-slate-500 focus:border-slate-500"
                disabled={isLoadingDates}
              >
                {availableDates.map((d) => (
                  <option key={d} value={d}>{formatDisplayDate(d)}</option>
                ))}
              </select>
            </div>
          ) : (
            <>
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1">
                  From Date
                </label>
                <select
                  value={date1}
                  onChange={(e) => setDate1(e.target.value)}
                  className="bg-slate-800 border border-slate-600 text-slate-100 rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-slate-500 focus:border-slate-500"
                  disabled={isLoadingDates}
                >
                  {availableDates.map((d) => (
                    <option key={d} value={d}>{formatDisplayDate(d)}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1">
                  To Date
                </label>
                <select
                  value={date2}
                  onChange={(e) => setDate2(e.target.value)}
                  className="bg-slate-800 border border-slate-600 text-slate-100 rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-slate-500 focus:border-slate-500"
                  disabled={isLoadingDates}
                >
                  {availableDates.map((d) => (
                    <option key={d} value={d}>{formatDisplayDate(d)}</option>
                  ))}
                </select>
              </div>
            </>
          )}

          {/* Loading indicator inline with controls */}
          {isLoading && (
            <div className="flex items-center gap-2 pb-0.5">
              <Spinner className="h-4 w-4" />
              <span className="text-xs text-slate-400">Loading...</span>
            </div>
          )}
        </div>

        {/* Row 2: Filters */}
        <div className="flex flex-wrap items-end gap-4">
          {mode === "movements" && (
            <FilterSelect id="filter-movement" label="Movement" value={movement} onChange={setMovement} options={MOVEMENT_OPTIONS} />
          )}
          <FilterSelect id="filter-asset" label="Asset" value={assetCategory} onChange={setAssetCategory}
            options={[{ value: "all", label: "All Assets" }, ...assetCategories.map((c) => ({ value: c, label: c }))]}
          />
          <FilterSelect id="filter-term" label="Term" value={loanTerm} onChange={setLoanTerm} options={TERM_OPTIONS} />
          <FilterSelect id="filter-business" label="Business" value={forBusiness} onChange={setForBusiness} options={BUSINESS_OPTIONS} />
          <FilterSelect id="filter-fundable" label="Fundable" value={fundable} onChange={setFundable} options={FUNDABLE_OPTIONS} />
          <div>
            <label htmlFor="search-query" className="block text-sm font-medium text-slate-300 mb-1">Merchant</label>
            <input
              id="search-query"
              type="text"
              value={merchant}
              onChange={(e) => setMerchant(e.target.value)}
              placeholder="Search merchant..."
              className="bg-slate-800 border border-slate-600 text-slate-100 rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-slate-500 focus:border-slate-500 w-40"
            />
          </div>
          <FilterSelect id="filter-group-by" label="Group By" value={groupBy} onChange={setGroupBy} options={GROUP_BY_OPTIONS} />
        </div>
      </div>

      {/* ── Errors ────────────────────────────────────────────────────────── */}
      {datesError && <ErrorBanner message={`Failed to load dates: ${datesError}`} />}
      {searchError && <ErrorBanner message={`Search failed: ${searchError}`} />}

      {/* ── Results ───────────────────────────────────────────────────────── */}
      {result && (
        <>
          {/* Summary Cards */}
          <div className="grid grid-cols-3 gap-4">
            <SummaryCard label="Agreements" value={formatCount(result.totalCount)} />
            <SummaryCard label="Total BBL" value={formatCurrencyCompact(result.totalBbl)} />
            <SummaryCard
              label="Avg BBL"
              value={result.totalCount > 0 ? formatCurrency(result.totalBbl / result.totalCount) : "—"}
            />
          </div>

          {/* Group By Table */}
          {result.groups.length > 0 && (
            <GroupByTable groups={result.groups} />
          )}

          {/* Detail Table */}
          <div className="bg-slate-900 rounded-lg border border-slate-700 shadow-sm">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-700">
              <h2 className="text-sm font-medium text-slate-300">
                Agreement Details ({formatCount(sortedRows.length)})
              </h2>
              <button
                onClick={handleExportCSV}
                className="px-3 py-1.5 text-xs font-medium text-slate-300 bg-slate-800 border border-slate-600 rounded-md hover:bg-slate-700 transition-colors"
              >
                Export CSV
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-700 text-left">
                    <SortHeader field="agreement_number" label="Agreement" sortField={sortField} sortDir={sortDir} onSort={handleSort} />
                    <SortHeader field="asset_category" label="Asset" sortField={sortField} sortDir={sortDir} onSort={handleSort} />
                    <SortHeader field="merchant_name" label="Merchant" sortField={sortField} sortDir={sortDir} onSort={handleSort} />
                    <SortHeader field="for_business" label="Business" sortField={sortField} sortDir={sortDir} onSort={handleSort} />
                    <SortHeader field="loan_term_months" label="Term" sortField={sortField} sortDir={sortDir} onSort={handleSort} />
                    <SortHeader field="bbl_total" label="BBL Total" sortField={sortField} sortDir={sortDir} onSort={handleSort} align="right" />
                    <SortHeader field="principal" label="Principal" sortField={sortField} sortDir={sortDir} onSort={handleSort} align="right" />
                    {mode === "movements" && (
                      <>
                        <SortHeader field="movement_category" label="Movement" sortField={sortField} sortDir={sortDir} onSort={handleSort} />
                        <SortHeader field="bbl_change" label="BBL Change" sortField={sortField} sortDir={sortDir} onSort={handleSort} align="right" />
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((row) => (
                    <tr key={row.agreement_number} className="border-b border-slate-800 hover:bg-slate-800/50">
                      <td className="px-4 py-2 text-slate-300 font-mono text-xs">{row.agreement_number}</td>
                      <td className="px-4 py-2 text-slate-300">{row.asset_category}</td>
                      <td className="px-4 py-2 text-slate-300">{row.merchant_name}</td>
                      <td className="px-4 py-2 text-slate-300">{row.for_business ? "Yes" : "No"}</td>
                      <td className="px-4 py-2 text-slate-300">{row.loan_term_months === 1 ? "MR" : `${row.loan_term_months}m`}</td>
                      <td className="px-4 py-2 text-slate-300 text-right font-mono">{formatCurrency(row.bbl_total)}</td>
                      <td className="px-4 py-2 text-slate-300 text-right font-mono">{formatCurrency(row.principal)}</td>
                      {mode === "movements" && (
                        <>
                          <td className="px-4 py-2">
                            <MovementBadge category={row.movement_category} />
                          </td>
                          <td className={`px-4 py-2 text-right font-mono ${
                            (row.bbl_change ?? 0) >= 0 ? "text-green-400" : "text-red-400"
                          }`}>
                            {formatCurrency(row.bbl_change ?? 0)}
                          </td>
                        </>
                      )}
                    </tr>
                  ))}
                  {pageRows.length === 0 && (
                    <tr>
                      <td colSpan={mode === "movements" ? 9 : 7} className="px-4 py-8 text-center text-slate-500">
                        No results found
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="flex items-center justify-between px-4 py-3 border-t border-slate-700">
                <p className="text-xs text-slate-400">
                  Page {page + 1} of {totalPages}
                </p>
                <div className="flex gap-2">
                  <button
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    disabled={page === 0}
                    className="px-3 py-1 text-xs text-slate-300 bg-slate-800 border border-slate-600 rounded disabled:opacity-40 hover:bg-slate-700 transition-colors"
                  >
                    Previous
                  </button>
                  <button
                    onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                    disabled={page >= totalPages - 1}
                    className="px-3 py-1 text-xs text-slate-300 bg-slate-800 border border-slate-600 rounded disabled:opacity-40 hover:bg-slate-700 transition-colors"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// ─── Sub-components ──────────────────────────────────────────────────────────

function FilterSelect({ id, label, value, onChange, options }: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-slate-300 mb-1">{label}</label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="bg-slate-800 border border-slate-600 text-slate-100 rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-slate-500 focus:border-slate-500"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </div>
  );
}

function SummaryCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-slate-900 rounded-lg border border-slate-700 shadow-sm p-4">
      <p className="text-xs font-medium text-slate-400 uppercase tracking-wider">{label}</p>
      <p className="text-2xl font-bold text-white mt-1">{value}</p>
    </div>
  );
}

function GroupByTable({ groups }: { groups: SearchGroupRow[] }) {
  return (
    <div className="bg-slate-900 rounded-lg border border-slate-700 shadow-sm">
      <div className="px-4 py-3 border-b border-slate-700">
        <h2 className="text-sm font-medium text-slate-300">Group Summary</h2>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-700 text-left">
              <th className="px-4 py-2 text-xs font-medium text-slate-400 uppercase">Group</th>
              <th className="px-4 py-2 text-xs font-medium text-slate-400 uppercase text-right">Count</th>
              <th className="px-4 py-2 text-xs font-medium text-slate-400 uppercase text-right">Total BBL</th>
              <th className="px-4 py-2 text-xs font-medium text-slate-400 uppercase text-right">Avg BBL</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g.group} className="border-b border-slate-800 hover:bg-slate-800/50">
                <td className="px-4 py-2 text-slate-300 font-medium">{g.group}</td>
                <td className="px-4 py-2 text-slate-300 text-right font-mono">{formatCount(g.count)}</td>
                <td className="px-4 py-2 text-slate-300 text-right font-mono">{formatCurrencyCompact(g.totalBbl)}</td>
                <td className="px-4 py-2 text-slate-300 text-right font-mono">{formatCurrency(g.avgBbl)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SortHeader({ field, label, sortField, sortDir, onSort, align }: {
  field: SortField;
  label: string;
  sortField: SortField;
  sortDir: SortDir;
  onSort: (f: SortField) => void;
  align?: "right";
}) {
  const isActive = sortField === field;
  return (
    <th
      className={`px-4 py-2 text-xs font-medium text-slate-400 uppercase cursor-pointer hover:text-slate-200 select-none ${
        align === "right" ? "text-right" : ""
      }`}
      onClick={() => onSort(field)}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSort(field); } }}
      tabIndex={0}
      role="columnheader"
      aria-sort={isActive ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
    >
      {label}
      {isActive && (
        <span className="ml-1">{sortDir === "asc" ? "▲" : "▼"}</span>
      )}
    </th>
  );
}

const MOVEMENT_COLORS: Record<string, string> = {
  Origination: "bg-green-900/50 text-green-300 border-green-700",
  Cancellation: "bg-red-900/50 text-red-300 border-red-700",
  Default: "bg-orange-900/50 text-orange-300 border-orange-700",
  Cure: "bg-blue-900/50 text-blue-300 border-blue-700",
  Amortisation: "bg-slate-800 text-slate-300 border-slate-600",
};

function MovementBadge({ category }: { category?: string }) {
  if (!category) return <span className="text-slate-500">—</span>;
  const colors = MOVEMENT_COLORS[category] ?? "bg-slate-800 text-slate-300 border-slate-600";
  return (
    <span className={`inline-block px-2 py-0.5 text-xs font-medium rounded border ${colors}`}>
      {category}
    </span>
  );
}

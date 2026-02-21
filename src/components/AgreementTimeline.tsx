"use client";

import { useState, useRef } from "react";
import {
  AgreementSnapshotRow,
  AgreementTimelineResponse,
  TimelineDay,
  TimelineSummary,
  MovementType,
  EligibilityChange,
} from "@/types";
import { buildTimeline, computeTimelineSummary } from "@/lib/timeline";
import { formatCurrencyDecimal, formatDisplayDate } from "@/lib/formatters";

interface AgreementTimelineProps {
  availableDates: string[];
}

const MOVEMENT_STYLES: Record<MovementType, string> = {
  "New Origination": "bg-blue-900/40 text-blue-400",
  "Entered Pool": "bg-blue-900/40 text-blue-400",
  "Cooling-off Cancellation": "bg-amber-900/40 text-amber-400",
  "Other Cancellation": "bg-amber-900/40 text-amber-400",
  "Settlement Removed": "bg-green-900/40 text-green-400",
  Cure: "bg-green-900/40 text-green-400",
  Default: "bg-red-900/40 text-red-400",
  Amortisation: "bg-slate-700/50 text-slate-400",
  "No Change": "",
};

function MovementBadge({ movement, detail }: { movement: MovementType; detail: string }) {
  if (movement === "No Change") {
    return <span className="text-slate-600">&mdash;</span>;
  }
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${MOVEMENT_STYLES[movement]}`}
    >
      {detail}
    </span>
  );
}

function EligibilityChanges({ changes }: { changes: EligibilityChange[] }) {
  if (changes.length === 0) {
    return <span className="text-slate-600">&mdash;</span>;
  }
  return (
    <div className="flex flex-col gap-0.5">
      {changes.map((c) => (
        <span
          key={c.flag}
          className={`text-xs ${c.positive ? "text-green-400" : "text-red-400"}`}
        >
          {c.label}: {c.from}{"\u2192"}{c.to}
        </span>
      ))}
    </div>
  );
}

export default function AgreementTimeline({ availableDates }: AgreementTimelineProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [agreementNumber, setAgreementNumber] = useState("");
  const [date1, setDate1] = useState(
    availableDates.length > 0 ? availableDates[availableDates.length - 1] : ""
  );
  const [date2, setDate2] = useState(
    availableDates.length > 0 ? availableDates[0] : ""
  );
  const [timeline, setTimeline] = useState<TimelineDay[] | null>(null);
  const [summary, setSummary] = useState<TimelineSummary | null>(null);
  const [headerInfo, setHeaderInfo] = useState<AgreementSnapshotRow | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);

  // Client-side session cache (capped at 20 entries, oldest evicted first)
  const MAX_CACHE_SIZE = 20;
  const cacheRef = useRef<Map<string, AgreementTimelineResponse>>(new Map());

  const handleSearch = async () => {
    const trimmed = agreementNumber.trim();
    if (!trimmed || !date1 || !date2) return;

    const cacheKey = `${trimmed}|${date1}|${date2}`;
    const cached = cacheRef.current.get(cacheKey);
    if (cached) {
      processResults(cached.rows, date1);
      return;
    }

    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;

    setIsLoading(true);
    setError(null);
    setTimeline(null);
    setSummary(null);
    setHeaderInfo(null);

    try {
      const params = new URLSearchParams({ agreement: trimmed, date1, date2 });
      const res = await fetch(
        `/api/timeline?${params.toString()}`,
        { signal: controller.signal }
      );
      if (!res.ok) throw new Error("Failed to fetch");
      const data: AgreementTimelineResponse = await res.json();

      if (cacheRef.current.size >= MAX_CACHE_SIZE) {
        const oldest = cacheRef.current.keys().next().value;
        if (oldest !== undefined) cacheRef.current.delete(oldest);
      }
      cacheRef.current.set(cacheKey, data);

      if (data.rows.length === 0) {
        setError("No data found for this agreement in the selected date range.");
        setIsLoading(false);
        return;
      }

      processResults(data.rows, date1);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      setError("Failed to fetch agreement timeline.");
    } finally {
      setIsLoading(false);
    }
  };

  const processResults = (rows: AgreementSnapshotRow[], d1: string) => {
    const tl = buildTimeline(rows, d1);
    setTimeline(tl);
    setSummary(computeTimelineSummary(tl));
    setHeaderInfo(rows[0]);
  };

  const handleInputChange = (val: string) => {
    setAgreementNumber(val);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") handleSearch();
  };

  return (
    <div className="bg-slate-900 rounded-lg border border-slate-700 shadow-sm overflow-hidden">
      {/* Accordion Header */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        aria-expanded={isOpen}
        className="w-full flex items-center justify-between px-6 py-4 hover:bg-slate-800 transition-colors"
      >
        <h2 className="text-lg font-bold text-white">Agreement Lookup</h2>
        <svg
          className={`w-5 h-5 text-slate-500 transition-transform ${isOpen ? "rotate-180" : ""}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          aria-hidden="true"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {isOpen && (
        <div className="border-t border-slate-700 px-6 py-4 space-y-4">
          {/* Search Controls */}
          <div className="flex flex-wrap items-end gap-4">
            <div className="flex-1 min-w-[200px]">
              <label className="block text-sm font-medium text-slate-300 mb-1">
                Agreement Number
              </label>
              <input
                type="text"
                value={agreementNumber}
                onChange={(e) => handleInputChange(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="e.g. AGR-2025-00001"
                className="w-full bg-slate-800 border border-slate-600 text-slate-100 rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-slate-500 focus:border-slate-500 placeholder:text-slate-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1">
                From
              </label>
              <select
                value={date1}
                onChange={(e) => setDate1(e.target.value)}
                className="bg-slate-800 border border-slate-600 text-slate-100 rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-slate-500 focus:border-slate-500"
              >
                {availableDates
                  .slice()
                  .reverse()
                  .map((d) => (
                    <option key={d} value={d}>
                      {formatDisplayDate(d)}
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1">
                To
              </label>
              <select
                value={date2}
                onChange={(e) => setDate2(e.target.value)}
                className="bg-slate-800 border border-slate-600 text-slate-100 rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-slate-500 focus:border-slate-500"
              >
                {availableDates.map((d) => (
                  <option key={d} value={d}>
                    {formatDisplayDate(d)}
                  </option>
                ))}
              </select>
            </div>
            <button
              onClick={handleSearch}
              disabled={isLoading || !agreementNumber.trim()}
              className="px-6 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {isLoading ? "Searching..." : "Search"}
            </button>
          </div>

          {/* Loading */}
          {isLoading && (
            <div className="flex items-center justify-center py-10">
              <div className="animate-spin h-6 w-6 border-4 border-slate-700 border-t-blue-400 rounded-full" role="status" aria-label="Loading" />
            </div>
          )}

          {/* Error */}
          {error && (
            <div role="alert" className="bg-red-900/30 border border-red-700 rounded-lg p-4 text-center">
              <p className="text-red-300 text-sm font-medium">{error}</p>
            </div>
          )}

          {/* Results */}
          {headerInfo && timeline && summary && !isLoading && (
            <div className="space-y-4">
              {/* Agreement Header */}
              <div className="bg-slate-800 rounded-lg p-4">
                <h3 className="text-sm font-bold text-white mb-2">
                  {headerInfo.agreement_number}
                </h3>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-x-6 gap-y-1 text-sm">
                  <div>
                    <span className="text-slate-400">Funder: </span>
                    <span className="font-medium text-slate-100">{headerInfo.current_funder_name}</span>
                  </div>
                  <div>
                    <span className="text-slate-400">Started: </span>
                    <span className="font-medium text-slate-100">{headerInfo.agreement_started_date}</span>
                  </div>
                  <div>
                    <span className="text-slate-400">Asset: </span>
                    <span className="font-medium text-slate-100">
                      {headerInfo.display_name} ({headerInfo.asset_category})
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400">Merchant: </span>
                    <span className="font-medium text-slate-100">{headerInfo.merchant_name}</span>
                  </div>
                  <div>
                    <span className="text-slate-400">FPC: </span>
                    <span className="font-medium text-slate-100">{headerInfo.fpc_provider}</span>
                  </div>
                  <div>
                    <span className="text-slate-400">Term: </span>
                    <span className="font-medium text-slate-100">{headerInfo.loan_term_months}m</span>
                  </div>
                  <div>
                    <span className="text-slate-400">Principal: </span>
                    <span className="font-medium text-slate-100">
                      {formatCurrencyDecimal(headerInfo.principal_net_total_due)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400">SME: </span>
                    <span className="font-medium text-slate-100">
                      {headerInfo.for_business ? "Yes" : "No"}
                    </span>
                  </div>
                </div>
              </div>

              {/* Timeline Table */}
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-700 text-sm">
                  <thead className="bg-slate-800">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium text-slate-400 uppercase tracking-wider text-xs">
                        Date
                      </th>
                      <th className="px-3 py-2 text-right font-medium text-slate-400 uppercase tracking-wider text-xs">
                        BBL Retained
                      </th>
                      <th className="px-3 py-2 text-right font-medium text-slate-400 uppercase tracking-wider text-xs">
                        BBL AssetCo
                      </th>
                      <th className="px-3 py-2 text-right font-medium text-slate-400 uppercase tracking-wider text-xs">
                        BBL Total
                      </th>
                      <th className="px-3 py-2 text-right font-medium text-slate-400 uppercase tracking-wider text-xs">
                        &Delta; BBL
                      </th>
                      <th className="px-3 py-2 text-right font-medium text-slate-400 uppercase tracking-wider text-xs">
                        AR
                      </th>
                      <th className="px-3 py-2 text-center font-medium text-slate-400 uppercase tracking-wider text-xs">
                        Fundable
                      </th>
                      <th className="px-3 py-2 text-left font-medium text-slate-400 uppercase tracking-wider text-xs">
                        Movement
                      </th>
                      <th className="px-3 py-2 text-left font-medium text-slate-400 uppercase tracking-wider text-xs">
                        Eligibility Changes
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-700">
                    {timeline.map((day, i) => {
                      const prev = i > 0 ? timeline[i - 1] : null;
                      const arChanged = prev && day.snapshot.advance_rate !== prev.snapshot.advance_rate;
                      return (
                        <tr key={day.snapshot._snapshot_date} className="hover:bg-slate-800">
                          <td className="px-3 py-2 whitespace-nowrap text-slate-100">
                            {day.snapshot._snapshot_date}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap text-slate-100">
                            {formatCurrencyDecimal(day.snapshot.bbl_retained)}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap text-slate-100">
                            {formatCurrencyDecimal(day.snapshot.bbl_assetco)}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap font-medium text-slate-100">
                            {formatCurrencyDecimal(day.snapshot.bbl_total)}
                          </td>
                          <td
                            className={`px-3 py-2 text-right whitespace-nowrap font-medium ${
                              day.bblDelta === null
                                ? "text-slate-600"
                                : day.bblDelta > 0
                                ? "text-green-400"
                                : day.bblDelta < 0
                                ? "text-red-400"
                                : "text-slate-600"
                            }`}
                          >
                            {day.bblDelta === null
                              ? "\u2014"
                              : day.bblDelta === 0
                              ? "\u2014"
                              : `${day.bblDelta > 0 ? "+" : ""}${formatCurrencyDecimal(day.bblDelta)}`}
                          </td>
                          <td
                            className={`px-3 py-2 text-right whitespace-nowrap text-slate-100 ${
                              arChanged ? "font-bold" : ""
                            }`}
                          >
                            {(day.snapshot.advance_rate * 100).toFixed(0)}%
                          </td>
                          <td className="px-3 py-2 text-center">
                            {day.snapshot.fundable_receivable_flag === 1 ? (
                              <span className="text-green-400">{"\u2713"}</span>
                            ) : (
                              <span className="text-red-400">{"\u2717"}</span>
                            )}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <MovementBadge
                              movement={day.movement}
                              detail={day.movementDetail}
                            />
                          </td>
                          <td className="px-3 py-2">
                            <EligibilityChanges changes={day.eligibilityChanges} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Summary Stats */}
              <div className="bg-slate-800 rounded-lg p-4">
                <h3 className="text-sm font-bold text-white mb-2">Summary</h3>
                <div className="grid grid-cols-2 md:grid-cols-5 gap-4 text-sm">
                  <div>
                    <span className="text-slate-400">Days in range</span>
                    <p className="font-bold text-slate-100">{summary.daysInRange}</p>
                  </div>
                  <div>
                    <span className="text-slate-400">Days fundable</span>
                    <p className="font-bold text-slate-100">{summary.daysFundable}</p>
                  </div>
                  <div>
                    <span className="text-slate-400">Total amortisation</span>
                    <p className="font-bold text-red-400">
                      {formatCurrencyDecimal(summary.totalAmortisation)}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-400">Net BBL change</span>
                    <p
                      className={`font-bold ${
                        summary.netBblChange >= 0 ? "text-green-400" : "text-red-400"
                      }`}
                    >
                      {summary.netBblChange >= 0 ? "+" : ""}
                      {formatCurrencyDecimal(summary.netBblChange)}
                    </p>
                  </div>
                  <div>
                    <span className="text-slate-400">Status changes</span>
                    <p className="font-bold text-slate-100">{summary.statusChanges}</p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

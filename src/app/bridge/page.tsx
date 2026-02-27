"use client";

import { useState, useEffect, useRef } from "react";
import { BridgeRow } from "@/types";
import BridgeTable from "@/components/BridgeTable";
import BridgeChart from "@/components/BridgeChart";
import BridgeDrilldownModal from "@/components/BridgeDrilldownModal";
import MonthlyBridgeTable from "@/components/MonthlyBridgeTable";
import AgreementTimeline from "@/components/AgreementTimeline";
import ComingSoon from "@/components/ComingSoon";
import ErrorBanner from "@/components/ErrorBanner";
import { Spinner } from "@/components/Spinner";
import { useEntity } from "@/contexts/EntityContext";
import { formatDisplayDate } from "@/lib/formatters";

type BridgeView = "bridge" | "monthly";

export default function BridgePage() {
  const { entity, entityLabel } = useEntity();
  const [view, setView] = useState<BridgeView>("bridge");
  const [availableDates, setAvailableDates] = useState<string[]>([]);
  const [date1, setDate1] = useState("");
  const [date2, setDate2] = useState("");
  const [bridgeData, setBridgeData] = useState<BridgeRow[] | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingDates, setIsLoadingDates] = useState(true);
  const [bridgeError, setBridgeError] = useState<string | null>(null);
  const [datesError, setDatesError] = useState<string | null>(null);
  const [drilldownSort, setDrilldownSort] = useState<number | null>(null);
  const [drilldownBucketName, setDrilldownBucketName] = useState("");
  const bridgeAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (entity !== "quilam") return;
    const controller = new AbortController();
    fetch("/api/dates", { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d: { dates: string[] }) => {
        setAvailableDates(d.dates);
        if (d.dates.length >= 2) {
          setDate2(d.dates[0]);
          setDate1(d.dates[d.dates.length - 1]);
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
      // Also cancel any in-flight bridge query on unmount
      bridgeAbortRef.current?.abort();
    };
  }, [entity]);

  if (entity !== "quilam") return <ComingSoon entity={entityLabel} />;

  const handleBucketClick = (sort: number, bucketName: string) => {
    setDrilldownSort(sort);
    setDrilldownBucketName(bucketName);
  };

  const handleRunBridge = () => {
    if (!date1 || !date2) return;
    if (date1 >= date2) {
      setBridgeError("'From' date must be before 'To' date");
      return;
    }
    bridgeAbortRef.current?.abort();
    const controller = new AbortController();
    bridgeAbortRef.current = controller;
    setIsLoading(true);
    setBridgeData(null);
    setBridgeError(null);
    const params = new URLSearchParams({ date1, date2 });
    const timeoutId = setTimeout(() => controller.abort(), 30_000);
    fetch(`/api/bridge?${params.toString()}`, {
      signal: controller.signal,
    })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d: BridgeRow[]) => {
        setBridgeData(d);
        setIsLoading(false);
      })
      .catch((err) => {
        if (err.name === "AbortError") return;
        setBridgeError(err.message || "Failed to run bridge query");
        setIsLoading(false);
      })
      .finally(() => {
        clearTimeout(timeoutId);
      });
  };

  const waterfallRows = bridgeData?.filter(
    (r) => r.sort >= 1 && r.sort <= 15
  ) ?? [];
  const countsRows = bridgeData?.filter(
    (r) => r.sort >= 21 && r.sort <= 26
  ) ?? [];
  const averagesRows = bridgeData?.filter(
    (r) => r.sort >= 31 && r.sort <= 37
  ) ?? [];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-white">Borrowing Base Bridge</h1>
      </div>

      {/* ── View tab bar ── */}
      <div className="flex items-center gap-1">
        <button
          onClick={() => setView("bridge")}
          className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${
            view === "bridge"
              ? "bg-slate-700 text-white"
              : "text-slate-400 hover:bg-slate-800 hover:text-white"
          }`}
        >
          Bridge
        </button>
        <button
          onClick={() => setView("monthly")}
          className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors ${
            view === "monthly"
              ? "bg-slate-700 text-white"
              : "text-slate-400 hover:bg-slate-800 hover:text-white"
          }`}
        >
          Additional
        </button>
      </div>

      {/* ── Additional (Monthly) Bridge view ── */}
      {view === "monthly" && (
        <div className="bg-slate-900 rounded-lg border border-slate-700 shadow-sm p-4">
          <MonthlyBridgeTable availableDates={availableDates} />
        </div>
      )}

      {/* ── Date-picker Bridge view ── */}
      {view === "bridge" && (
        <>
          <div className="bg-slate-900 rounded-lg border border-slate-700 shadow-sm p-4">
            <div className="flex flex-wrap items-end gap-4">
              <div>
                <label htmlFor="bridge-from-date" className="block text-sm font-medium text-slate-300 mb-1">
                  From Date
                </label>
                <select
                  id="bridge-from-date"
                  value={date1}
                  onChange={(e) => setDate1(e.target.value)}
                  className="bg-slate-800 border border-slate-600 text-slate-100 rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-slate-500 focus:border-slate-500"
                  disabled={isLoadingDates}
                >
                  {availableDates.map((d) => (
                    <option key={d} value={d}>
                      {formatDisplayDate(d)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="bridge-to-date" className="block text-sm font-medium text-slate-300 mb-1">
                  To Date
                </label>
                <select
                  id="bridge-to-date"
                  value={date2}
                  onChange={(e) => setDate2(e.target.value)}
                  className="bg-slate-800 border border-slate-600 text-slate-100 rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-slate-500 focus:border-slate-500"
                  disabled={isLoadingDates}
                >
                  {availableDates.map((d) => (
                    <option key={d} value={d}>
                      {formatDisplayDate(d)}
                    </option>
                  ))}
                </select>
              </div>
              <button
                onClick={handleRunBridge}
                disabled={isLoading || !date1 || !date2}
                className="px-6 py-2 text-sm font-medium text-white bg-blue-600 rounded-md hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {isLoading ? "Running..." : "Run Bridge"}
              </button>
            </div>
          </div>

          {/* Errors */}
          {datesError && (
            <ErrorBanner message={`Failed to load dates: ${datesError}`} />
          )}
          {bridgeError && (
            <ErrorBanner message={`Bridge query failed: ${bridgeError}`} onRetry={handleRunBridge} />
          )}

          {/* Loading */}
          {isLoading && (
            <div className="flex items-center justify-center py-16">
              <div className="text-center">
                <Spinner className="h-8 w-8 mx-auto mb-3" />
                <p className="text-sm text-slate-400">Running bridge query...</p>
              </div>
            </div>
          )}

          {/* Results */}
          {bridgeData && !isLoading && (
            <>
              <BridgeTable
                waterfallRows={waterfallRows}
                countsRows={countsRows}
                averagesRows={averagesRows}
                onBucketClick={handleBucketClick}
              />
              <BridgeChart waterfallRows={waterfallRows} />
              {drilldownSort !== null && (
                <BridgeDrilldownModal
                  sort={drilldownSort}
                  bucketName={drilldownBucketName}
                  date1={date1}
                  date2={date2}
                  onClose={() => setDrilldownSort(null)}
                />
              )}
            </>
          )}

          {/* Agreement Timeline Lookup */}
          {availableDates.length > 0 && (
            <AgreementTimeline availableDates={availableDates} />
          )}
        </>
      )}
    </div>
  );
}

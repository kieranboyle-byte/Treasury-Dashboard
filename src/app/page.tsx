"use client";

import { useState, useMemo, useEffect } from "react";
import { CovenantSnapshot, KPICardData } from "@/types";
import { computeKPIs, computeCovenantRows } from "@/lib/compute";
import { formatDisplayDate } from "@/lib/formatters";
import KPIGrid from "@/components/KPIGrid";
import CovenantTable from "@/components/CovenantTable";
import DrilldownModal from "@/components/DrilldownModal";
import KPIDrilldownModal from "@/components/KPIDrilldownModal";
import KPIAllReportModal from "@/components/KPIAllReportModal";
import ComingSoon from "@/components/ComingSoon";
import ErrorBanner from "@/components/ErrorBanner";
import { Spinner } from "@/components/Spinner";
import { useEntity } from "@/contexts/EntityContext";
import { useFetch } from "@/hooks/useFetch";

export default function DashboardPage() {
  const { entity, entityLabel } = useEntity();
  const { data, isLoading, error, refetch } = useFetch<CovenantSnapshot[]>(
    "/api/covenants?days=20"
  );
  const [drilldownCovenant, setDrilldownCovenant] = useState<string | null>(null);
  const [drilldownKPI, setDrilldownKPI] = useState<KPICardData | null>(null);
  const [showAllKPIs, setShowAllKPIs] = useState(false);

  // Derive selected date from data — falls back to latest date if selection is stale
  const defaultDate = data && data.length > 0 ? data[0]._snapshot_date : "";
  const [selectedDate, setSelectedDate] = useState<string>("");

  // Sync selectedDate to default on first data load
  useEffect(() => {
    if (data && data.length > 0 && !selectedDate) {
      setSelectedDate(data[0]._snapshot_date);
    }
  }, [data, selectedDate]);

  const dateStillValid = data?.some((d) => d._snapshot_date === selectedDate) ?? false;
  const effectiveDate = (selectedDate && dateStillValid) ? selectedDate : defaultDate;

  const currentSnapshot = useMemo(
    () => data?.find((d) => d._snapshot_date === effectiveDate) ?? data?.[0] ?? null,
    [data, effectiveDate]
  );
  const kpiCards = useMemo(
    () => (currentSnapshot ? computeKPIs(currentSnapshot) : []),
    [currentSnapshot]
  );
  const covenantRows = useMemo(
    () => (data ? computeCovenantRows(data, effectiveDate) : []),
    [data, effectiveDate]
  );

  if (entity !== "quilam") return <ComingSoon entity={entityLabel} />;

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Spinner />
      </div>
    );
  }

  if (error) {
    return (
      <div className="py-20">
        <ErrorBanner message={`Failed to load covenant data: ${error}`} onRetry={refetch} />
      </div>
    );
  }

  if (!data || data.length === 0) {
    return (
      <p className="text-center py-20 text-slate-500">No covenant data available.</p>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-white">Covenant Dashboard</h1>
        <div className="flex items-center gap-2">
          <label htmlFor="snapshot-select" className="text-sm font-medium text-slate-400">Snapshot:</label>
          <select
            id="snapshot-select"
            value={effectiveDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="bg-slate-800 border border-slate-600 text-slate-100 rounded-md px-3 py-1.5 text-sm focus:ring-2 focus:ring-slate-500 focus:border-slate-500"
          >
            {data.map((d) => (
              <option key={d._snapshot_date} value={d._snapshot_date}>
                {formatDisplayDate(d._snapshot_date)}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="space-y-3">
        <KPIGrid
          cards={kpiCards}
          onCardClick={(card) => setDrilldownKPI(card)}
        />
        <div className="flex justify-end">
          <button
            onClick={() => setShowAllKPIs(true)}
            className="px-4 py-1.5 text-sm font-medium text-slate-300 border border-slate-600 rounded-md hover:bg-slate-800 hover:text-white transition-colors"
          >
            View All KPIs
          </button>
        </div>
      </div>

      <CovenantTable
        rows={covenantRows}
        onRowClick={(code) => setDrilldownCovenant(code)}
      />

      {drilldownCovenant && (
        <DrilldownModal
          covenant={drilldownCovenant}
          date={effectiveDate}
          onClose={() => setDrilldownCovenant(null)}
        />
      )}

      {drilldownKPI && data && (
        <KPIDrilldownModal
          kpiCard={drilldownKPI}
          snapshots={data}
          selectedDate={effectiveDate}
          onClose={() => setDrilldownKPI(null)}
        />
      )}

      {showAllKPIs && data && (
        <KPIAllReportModal
          snapshots={data}
          selectedDate={effectiveDate}
          onClose={() => setShowAllKPIs(false)}
        />
      )}
    </div>
  );
}

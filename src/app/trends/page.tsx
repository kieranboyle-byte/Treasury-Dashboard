"use client";

import { useMemo } from "react";
import { CovenantSnapshot } from "@/types";
import { COVENANTS, getCovenantStatus } from "@/lib/covenants";
import CovenantChart from "@/components/CovenantChart";
import ComingSoon from "@/components/ComingSoon";
import ErrorBanner from "@/components/ErrorBanner";
import { useEntity } from "@/contexts/EntityContext";
import { useFetch } from "@/hooks/useFetch";

export default function TrendsPage() {
  const { entity, entityLabel } = useEntity();
  const { data, isLoading, error, refetch } = useFetch<CovenantSnapshot[]>(
    "/api/covenants?days=20"
  );

  const chronological = useMemo(() => (data ? [...data].reverse() : []), [data]);

  if (entity !== "quilam") return <ComingSoon entity={entityLabel} />;

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="animate-spin h-8 w-8 border-4 border-slate-700 border-t-blue-400 rounded-full" role="status" aria-label="Loading" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="py-20">
        <ErrorBanner message={`Failed to load trend data: ${error}`} onRetry={refetch} />
      </div>
    );
  }

  if (!data || data.length === 0) {
    return (
      <p className="text-center py-20 text-slate-500">No trend data available.</p>
    );
  }

  const latest = data[0];

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-white">Covenant Trends</h1>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {COVENANTS.map((cov) => {
          const chartData = chronological.map((d) => ({
            date: d._snapshot_date,
            value: d[cov.key as keyof CovenantSnapshot] as number,
          }));
          const currentValue = latest[cov.key as keyof CovenantSnapshot] as number;
          const status = getCovenantStatus(currentValue, cov.threshold);

          return (
            <CovenantChart
              key={cov.code}
              covenant={cov}
              data={chartData}
              status={status}
            />
          );
        })}
      </div>
    </div>
  );
}

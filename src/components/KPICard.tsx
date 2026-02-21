"use client";

import { KPICardData } from "@/types";
import { formatCurrency } from "@/lib/formatters";

interface KPICardProps extends KPICardData {
  onClick?: () => void;
}

export default function KPICard({ label, value, onClick }: KPICardProps) {
  return (
    <div
      onClick={onClick}
      onKeyDown={onClick ? (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClick(); } } : undefined}
      tabIndex={onClick ? 0 : undefined}
      role={onClick ? "button" : undefined}
      aria-label={onClick ? `View ${label} drilldown` : undefined}
      className={`bg-slate-900 rounded-lg border border-slate-700 p-4 shadow-sm ${
        onClick
          ? "cursor-pointer hover:border-slate-500 hover:bg-slate-800 transition-colors"
          : ""
      }`}
    >
      <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
        {label}
      </p>
      <p className="mt-1 text-2xl font-bold text-slate-100">
        {formatCurrency(value)}
      </p>
    </div>
  );
}

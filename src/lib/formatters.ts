const gbpFormatter = new Intl.NumberFormat("en-GB", {
  style: "currency",
  currency: "GBP",
  maximumFractionDigits: 0,
});

const gbpDecimalFormatter = new Intl.NumberFormat("en-GB", {
  style: "currency",
  currency: "GBP",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const countFormatter = new Intl.NumberFormat("en-GB");

export function formatCurrency(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return gbpFormatter.format(value);
}

export function formatCurrencyDecimal(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return gbpDecimalFormatter.format(value);
}

export function formatPercent(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return `${value.toFixed(2)}%`;
}

export function formatHeadroom(headroom: number): string {
  if (!Number.isFinite(headroom)) return "—";
  const sign = headroom >= 0 ? "+" : "";
  return `${sign}${headroom.toFixed(2)}pp`;
}

export function formatCount(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return countFormatter.format(value);
}

export function formatDisplayDate(dateStr: string): string {
  const d = new Date(dateStr + "T00:00:00");
  return d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** Compact currency: £81.3M / £226k / £500 */
export function formatCurrencyCompact(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1e6) return `${sign}£${(abs / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `${sign}£${(abs / 1e3).toFixed(0)}k`;
  return `${sign}£${Math.round(abs).toLocaleString()}`;
}

/** Y-axis formatter for charts: £81M / £226k / £500 */
export function formatCurrencyAxis(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1e6) return `${sign}£${(abs / 1e6).toFixed(0)}M`;
  if (abs >= 1e3) return `${sign}£${(abs / 1e3).toFixed(0)}k`;
  return `${sign}£${Math.round(abs)}`;
}

/** Short date tick for charts: "3 Feb" */
export function formatDateTick(dateStr: string): string {
  const d = new Date(dateStr + "T00:00:00");
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/** Human-readable driver label */
export function formatDriverLabel(name: string): string {
  return name
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

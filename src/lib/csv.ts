/** CSV formula injection: prefix dangerous leading characters with a tab */
const FORMULA_CHARS = /^[=+\-@\t\r]/;

function formatCSVValue(val: unknown): string {
  if (val === null || val === undefined) return "";
  if (typeof val === "number") return Number.isFinite(val) ? String(val) : "";
  if (typeof val === "boolean") return String(val);
  if (val instanceof Date) return val.toISOString();
  const str = typeof val === "string" ? val : JSON.stringify(val);
  // Guard against CSV formula injection — prefix with tab character
  const safe = FORMULA_CHARS.test(str) ? `\t${str}` : str;
  // Always quote strings to handle commas, quotes, and newlines safely
  return `"${safe.replace(/"/g, '""')}"`;
}

export function convertToCSV(rows: Record<string, unknown>[]): string {
  if (rows.length === 0) return "";
  const headers = Object.keys(rows[0]);
  const lines = [
    headers.map((h) => formatCSVValue(h)).join(","),
    ...rows.map((row) =>
      headers.map((h) => formatCSVValue(row[h])).join(",")
    ),
  ];
  return lines.join("\n");
}

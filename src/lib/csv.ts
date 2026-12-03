// Client-side CSV export. Raw numbers (not "EGP 1,234"), so files sort and sum
// correctly in Excel / Google Sheets. BOM keeps Arabic names readable in Excel.

import { kpis, METRICS, type MetricKey, type MetricDef, type Totals } from "@/lib/metrics";

type Cell = string | number | null | undefined;

const escape = (v: Cell) => {
  if (v === null || v === undefined) return "";
  const s = typeof v === "number" ? (Number.isInteger(v) ? String(v) : v.toFixed(4).replace(/\.?0+$/, "")) : v;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function downloadCsv(filename: string, headers: string[], rows: Cell[][]) {
  const body = [headers, ...rows].map((r) => r.map(escape).join(",")).join("\r\n");
  const blob = new Blob(["﻿" + body], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.replace(/[^\p{L}\p{N}._ -]+/gu, "-") + ".csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Column header with unit, e.g. "CPA (EGP)" or "CTR (link) (%)". */
export const metricHeader = (m: MetricDef, currency: string) =>
  m.format === "money" ? `${m.label} (${currency})` : m.format === "pct" ? `${m.label} (%)` : m.label;

/** Metric value as a plain number; percentages as 0-100. */
export const metricValue = (k: ReturnType<typeof kpis>, key: MetricKey) => {
  const v = k[key];
  if (v === null) return null;
  return METRICS.find((m) => m.key === key)?.format === "pct" ? v * 100 : v;
};

/** Every metric in the catalog for a totals object, in catalog order. */
export const allMetricCells = (t: Totals) => {
  const k = kpis(t);
  return METRICS.map((m) => metricValue(k, m.key));
};

export const allMetricHeaders = (currency: string) => METRICS.map((m) => metricHeader(m, currency));

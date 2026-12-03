"use client";

import { useMemo, useState } from "react";
import { emptyTotals, fmtMetric, kpis, metricDef, type MetricKey, type Totals } from "@/lib/metrics";
import type { SeriesPoint } from "@/lib/data";
import { allMetricCells, allMetricHeaders, downloadCsv } from "@/lib/csv";
import { ExportButton } from "@/components/ExportButton";

const CHART_METRICS: MetricKey[] = [
  "spend",
  "purchases",
  "cpa",
  "roas",
  "revenue",
  "leads",
  "cpl",
  "ctr",
  "cpc",
  "cpm",
  "frequency",
  "impressions",
  "linkClicks",
  "landingPageViews",
  "hookRate",
];

type Grain = "day" | "week";

function addTotals(a: Totals, b: Totals) {
  const out = { ...a };
  for (const k of Object.keys(out) as (keyof Totals)[]) out[k] += b[k];
  return out;
}

/** Groups days into 7-day buckets counted from the range start, so both periods line up. */
function bucket(series: SeriesPoint[], grain: Grain) {
  if (grain === "day") return series.map((p) => ({ label: p.date, totals: p.totals }));
  const out: { label: string; totals: Totals }[] = [];
  series.forEach((p, i) => {
    if (i % 7 === 0) out.push({ label: `Week of ${p.date}`, totals: emptyTotals() });
    out[out.length - 1].totals = addTotals(out[out.length - 1].totals, p.totals);
  });
  return out;
}

const W = 900;
const H = 220;
const PAD = { l: 8, r: 8, t: 12, b: 24 };

export function TrendChart({
  series,
  previousSeries,
  currency,
  defaultMetric = "spend",
  exportName,
}: {
  series: SeriesPoint[];
  previousSeries: SeriesPoint[];
  currency: string;
  defaultMetric?: MetricKey;
  exportName: string;
}) {
  const [metric, setMetric] = useState<MetricKey>(defaultMetric);
  const [grain, setGrain] = useState<Grain>(series.length > 45 ? "week" : "day");
  const [compare, setCompare] = useState(true);
  const [hover, setHover] = useState<number | null>(null);

  const def = metricDef(metric);
  const current = useMemo(() => bucket(series, grain).map((b) => ({ ...b, v: kpis(b.totals)[metric] })), [series, grain, metric]);
  const prev = useMemo(() => bucket(previousSeries, grain).map((b) => ({ ...b, v: kpis(b.totals)[metric] })), [previousSeries, grain, metric]);

  const values = [...current.map((p) => p.v), ...(compare ? prev.map((p) => p.v) : [])].filter((v): v is number => v !== null);
  const max = Math.max(...values, 0) * 1.1 || 1;
  const n = current.length;
  const x = (i: number) => PAD.l + (n <= 1 ? (W - PAD.l - PAD.r) / 2 : (i / (n - 1)) * (W - PAD.l - PAD.r));
  const y = (v: number) => PAD.t + (1 - v / max) * (H - PAD.t - PAD.b);

  const path = (pts: { v: number | null }[]) => {
    let d = "";
    let pen = false;
    pts.slice(0, n).forEach((p, i) => {
      if (p.v === null) {
        pen = false;
        return;
      }
      d += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(p.v).toFixed(1)} `;
      pen = true;
    });
    return d;
  };

  const currentPath = path(current);
  const areaPath = current.every((p) => p.v !== null) && n > 1
    ? `${currentPath} L${x(n - 1)},${H - PAD.b} L${x(0)},${H - PAD.b} Z`
    : "";

  const sumCurrent = kpis(series.reduce((a, p) => addTotals(a, p.totals), emptyTotals()))[metric];
  const sumPrev = kpis(previousSeries.reduce((a, p) => addTotals(a, p.totals), emptyTotals()))[metric];
  const delta = sumCurrent !== null && sumPrev ? (sumCurrent - sumPrev) / sumPrev : null;
  const good = delta === null ? null : def.lowerIsBetter ? delta < 0 : delta > 0;

  const tickEvery = Math.max(1, Math.ceil(n / 8));
  const h = hover !== null ? current[hover] : null;
  const hp = hover !== null ? prev[hover] : null;

  /** Every metric per day (or week), current period then previous, so the file works as a full time series. */
  function exportSeries() {
    const headers = ["Period", grain === "day" ? "Date" : "Week starting", ...allMetricHeaders(currency)];
    const rows = [
      ...bucket(series, grain).map((b) => ["Current", b.label.replace("Week of ", ""), ...allMetricCells(b.totals)]),
      ...(compare
        ? bucket(previousSeries, grain).map((b) => ["Previous", b.label.replace("Week of ", ""), ...allMetricCells(b.totals)])
        : []),
    ];
    downloadCsv(`${exportName} - ${grain === "day" ? "daily" : "weekly"} trend`, headers, rows);
  }

  const sel = "rounded-lg border border-border bg-surface-2 px-2 py-1 text-sm";

  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <select value={metric} onChange={(e) => setMetric(e.target.value as MetricKey)} className={sel} aria-label="Metric">
          {CHART_METRICS.map((m) => (
            <option key={m} value={m}>
              {metricDef(m).label}
            </option>
          ))}
        </select>
        <div className="flex overflow-hidden rounded-lg border border-border text-sm">
          {(["day", "week"] as Grain[]).map((g) => (
            <button
              key={g}
              onClick={() => setGrain(g)}
              className={`px-3 py-1 ${grain === g ? "bg-accent text-black" : "bg-surface-2 text-muted"}`}
            >
              {g === "day" ? "Daily" : "Weekly"}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1.5 text-sm text-muted">
          <input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} className="accent-white" />
          Compare previous period
        </label>
        <ExportButton onExport={exportSeries} />
        <div className="ml-auto text-right">
          <div className="tabular text-lg font-semibold">{fmtMetric(sumCurrent, def.format, currency)}</div>
          {delta !== null && (
            <div className={`text-xs ${good ? "text-good" : "text-bad"}`}>
              {delta > 0 ? "▲" : "▼"} {Math.abs(delta * 100).toFixed(0)}% vs {fmtMetric(sumPrev, def.format, currency)}
            </div>
          )}
        </div>
      </div>

      <div className="relative">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-56 w-full"
          preserveAspectRatio="none"
          onMouseLeave={() => setHover(null)}
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const px = ((e.clientX - rect.left) / rect.width) * W;
            const i = Math.round(((px - PAD.l) / (W - PAD.l - PAD.r)) * (n - 1));
            setHover(Math.min(n - 1, Math.max(0, i)));
          }}
        >
          {[0.25, 0.5, 0.75].map((f) => (
            <line key={f} x1={PAD.l} x2={W - PAD.r} y1={PAD.t + f * (H - PAD.t - PAD.b)} y2={PAD.t + f * (H - PAD.t - PAD.b)} stroke="var(--border)" strokeWidth="1" />
          ))}
          {areaPath && <path d={areaPath} fill="var(--accent)" opacity="0.06" />}
          {compare && <path d={path(prev)} fill="none" stroke="var(--muted)" strokeWidth="1.5" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />}
          <path d={currentPath} fill="none" stroke="var(--accent)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={H - PAD.b} stroke="var(--muted)" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
          {current.map((p, i) =>
            i % tickEvery === 0 ? (
              <text key={p.label} x={x(i)} y={H - 6} textAnchor="middle" fontSize="11" fill="var(--muted)">
                {(grain === "week" ? p.label.replace("Week of ", "") : p.label).slice(5)}
              </text>
            ) : null,
          )}
        </svg>
        {h && hover !== null && (
          <div
            className="pointer-events-none absolute top-0 rounded-lg border border-border bg-surface-2 px-3 py-2 text-xs shadow-lg"
            style={{ left: `${Math.min(80, Math.max(0, (x(hover) / W) * 100 - 10))}%` }}
          >
            <div className="text-muted">{h.label}</div>
            <div className="tabular font-medium">{fmtMetric(h.v, def.format, currency)}</div>
            {compare && hp && (
              <div className="tabular text-muted">
                Prev ({hp.label.replace("Week of ", "")}): {fmtMetric(hp.v, def.format, currency)}
              </div>
            )}
          </div>
        )}
      </div>
      {values.length === 0 && <div className="mt-2 text-sm text-muted">No data in this range.</div>}
    </section>
  );
}

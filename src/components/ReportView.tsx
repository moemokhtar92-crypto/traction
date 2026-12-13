import Link from "next/link";
import { fmtMetric, kpis, defaultColumns, metricDef, type MetricKey } from "@/lib/metrics";
import type { Report } from "@/lib/data";
import type { DateRange } from "@/lib/dateRange";
import { KpiCard } from "@/components/KpiCard";
import { TrendChart } from "@/components/TrendChart";
import { EntityTable } from "@/components/EntityTable";
import { Breakdowns } from "@/components/Breakdowns";
import { DateRangePicker } from "@/components/DateRangePicker";
import { FunnelView } from "@/components/FunnelView";

export interface Target {
  primary_metric?: string | null;
  target_cpa?: number | string | null;
  target_roas?: number | string | null;
  target_cpl?: number | string | null;
  monthly_budget?: number | string | null;
}

export const rangeQuery = (r: DateRange) =>
  `?range=${r.preset}${r.preset === "custom" ? `&from=${r.since}&to=${r.until}` : ""}`;

function vsPrevious(cur: number | null, prev: number | null, lowerIsBetter = false) {
  if (cur === null || prev === null || prev === 0) return { text: undefined, tone: "neutral" as const };
  const d = (cur - prev) / prev;
  if (Math.abs(d) < 0.005) return { text: "Flat vs previous", tone: "neutral" as const };
  return {
    text: `${d > 0 ? "▲" : "▼"} ${Math.abs(d * 100).toFixed(0)}% vs previous`,
    tone: (lowerIsBetter ? d < 0 : d > 0) ? ("good" as const) : ("bad" as const),
  };
}

function vsTarget(value: number | null, target: number | null, lowerIsBetter: boolean) {
  if (value === null || !target) return "neutral" as const;
  const ratio = lowerIsBetter ? value / target : target / value;
  return ratio <= 1 ? ("good" as const) : ratio <= 1.2 ? ("warn" as const) : ("bad" as const);
}

export function Breadcrumbs({ items }: { items: { label: string; href?: string }[] }) {
  return (
    <nav className="flex flex-wrap items-center gap-1.5 text-sm text-muted">
      {items.map((it, i) => (
        <span key={i} className="flex items-center gap-1.5">
          {i > 0 && <span>/</span>}
          {it.href ? (
            <Link href={it.href} className="hover:text-foreground hover:underline">
              {it.label}
            </Link>
          ) : (
            <span className="text-foreground">{it.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}

export function ReportView({
  title,
  subtitle,
  status,
  breadcrumbs,
  report,
  range,
  currency,
  target,
  table,
  headerExtra,
}: {
  title: string;
  subtitle?: string;
  status?: string | null;
  breadcrumbs: { label: string; href?: string }[];
  report: Report;
  range: DateRange;
  currency: string;
  target: Target | null;
  table: {
    entityLabel: string;
    hrefPrefix?: string;
    storageKey: string;
    showThumbs?: boolean;
  };
  headerExtra?: React.ReactNode;
}) {
  const exportName = `${breadcrumbs.slice(1).map((b) => b.label).join(" - ")} ${range.since} to ${range.until}`;
  const cur = kpis(report.totals);
  const prev = kpis(report.previous);
  const leadGoal = target?.primary_metric === "cpl";
  const tCpa = target?.target_cpa ? Number(target.target_cpa) : null;
  const tRoas = target?.target_roas ? Number(target.target_roas) : null;
  const tCpl = target?.target_cpl ? Number(target.target_cpl) : null;

  // Pace monthly budget: share of the month elapsed vs share of budget spent (only for month-to-date views)
  const budget = target?.monthly_budget ? Number(target.monthly_budget) : null;
  const pacing =
    budget && range.preset === "this_month"
      ? (() => {
          const today = new Date();
          const daysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
          const expected = (budget * today.getDate()) / daysInMonth;
          return { spentPct: cur.spend / budget, aheadPct: expected ? cur.spend / expected - 1 : 0 };
        })()
      : null;

  const cards: { key: MetricKey; target?: number | null; hint?: string }[] = leadGoal
    ? [
        { key: "spend" },
        { key: "leads" },
        { key: "cpl", target: tCpl },
        { key: "ctr" },
        { key: "cpc" },
        { key: "cpm" },
        { key: "frequency" },
        { key: "landingPageViews" },
      ]
    : [
        { key: "spend" },
        { key: "revenue" },
        { key: "purchases" },
        { key: "cpa", target: tCpa },
        { key: "roas", target: tRoas },
        { key: "ctr" },
        { key: "cpc" },
        { key: "cpm" },
      ];

  return (
    <div className="space-y-6">
      <Breadcrumbs items={breadcrumbs} />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{title}</h1>
          <p className="text-sm text-muted">
            {subtitle ? `${subtitle} · ` : ""}
            {status ? `${status.toLowerCase().replaceAll("_", " ")} · ` : ""}
            {range.since} to {range.until}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <DateRangePicker preset={range.preset} since={range.since} until={range.until} />
          {headerExtra}
        </div>
      </div>

      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {cards.map((c) => {
          const def = metricDef(c.key);
          const change = vsPrevious(cur[c.key], prev[c.key], def.lowerIsBetter);
          const tone = c.target ? vsTarget(cur[c.key], c.target, !!def.lowerIsBetter) : change.tone;
          const hint = c.target
            ? `Target ${fmtMetric(c.target, def.format, currency)}${change.text ? ` · ${change.text}` : ""}`
            : c.key === "spend" && pacing
              ? `${(pacing.spentPct * 100).toFixed(0)}% of monthly budget · ${pacing.aheadPct >= 0 ? "ahead" : "behind"} pace by ${Math.abs(pacing.aheadPct * 100).toFixed(0)}%`
              : change.text;
          return (
            <KpiCard key={c.key} label={def.label} value={fmtMetric(cur[c.key], def.format, currency)} hint={hint} tone={tone} />
          );
        })}
      </section>

      <TrendChart
        series={report.series}
        previousSeries={report.previousSeries}
        currency={currency}
        defaultMetric={leadGoal ? "cpl" : "spend"}
        exportName={exportName}
      />

      <FunnelView totals={report.totals} previous={report.previous} goal={leadGoal ? "leads" : "purchases"} />

      <EntityTable
        rows={report.rows}
        currency={currency}
        defaultCols={
          table.showThumbs
            ? [...defaultColumns(target?.primary_metric), "hookRate", "holdRate"]
            : defaultColumns(target?.primary_metric)
        }
        entityLabel={table.entityLabel}
        hrefPrefix={table.hrefPrefix}
        hrefQuery={rangeQuery(range)}
        storageKey={table.storageKey}
        showThumbs={table.showThumbs}
        exportName={exportName}
      />

      {report.breakdowns.length > 0 && (
        <Breakdowns sets={report.breakdowns} currency={currency} goal={leadGoal ? "leads" : "purchases"} exportName={exportName} />
      )}
    </div>
  );
}

"use client";

import { useMemo, useState } from "react";
import { emptyTotals, fmtMetric, kpis, type Totals } from "@/lib/metrics";
import type { BreakdownSet } from "@/lib/data";
import { allMetricCells, allMetricHeaders, downloadCsv } from "@/lib/csv";
import { ExportButton } from "@/components/ExportButton";

type Tab = "age" | "gender" | "age_gender" | "placement" | "platform" | "country";

const TABS: { id: Tab; label: string }[] = [
  { id: "age", label: "Age" },
  { id: "gender", label: "Gender" },
  { id: "age_gender", label: "Age × gender" },
  { id: "platform", label: "Platform" },
  { id: "placement", label: "Placement" },
  { id: "country", label: "Country" },
];

const pretty = (s: string) =>
  s === "unknown" || s === "" ? "Unknown" : s.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase());

function regionName(code: string) {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

function group(rows: BreakdownSet["rows"], keyOf: (r: BreakdownSet["rows"][number]) => string) {
  const map = new Map<string, Totals>();
  for (const r of rows) {
    const k = keyOf(r);
    const t = map.get(k) ?? emptyTotals();
    for (const f of Object.keys(t) as (keyof Totals)[]) t[f] += r.totals[f];
    map.set(k, t);
  }
  return [...map.entries()].map(([label, totals]) => ({ label, totals }));
}

export function Breakdowns({
  sets,
  currency,
  goal,
  exportName,
}: {
  sets: BreakdownSet[];
  currency: string;
  goal: "purchases" | "leads";
  exportName: string;
}) {
  const [tab, setTab] = useState<Tab>("age");
  const get = (k: BreakdownSet["kind"]) => sets.find((s) => s.kind === k)?.rows ?? [];

  const rows = useMemo(() => {
    switch (tab) {
      case "age":
        return group(get("age_gender"), (r) => r.dim1);
      case "gender":
        return group(get("age_gender"), (r) => pretty(r.dim2));
      case "age_gender":
        return group(get("age_gender"), (r) => `${r.dim1} · ${pretty(r.dim2)}`);
      case "platform":
        return group(get("placement"), (r) => pretty(r.dim1));
      case "placement":
        return group(get("placement"), (r) => `${pretty(r.dim1)} · ${pretty(r.dim2)}`);
      case "country":
        return group(get("country"), (r) => regionName(r.dim1));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- get reads from sets
  }, [tab, sets]);

  const sorted = [...rows].sort((a, b) =>
    tab === "age" || tab === "age_gender" ? a.label.localeCompare(b.label) : b.totals.spend - a.totals.spend,
  );
  const totalSpend = rows.reduce((s, r) => s + r.totals.spend, 0);
  const hasData = sets.some((s) => s.rows.length > 0);
  const tabLabel = TABS.find((t) => t.id === tab)!.label;

  function exportTab() {
    const headers = [tabLabel, "Share of spend (%)", ...allMetricHeaders(currency)];
    const body = sorted.map((r) => [r.label, totalSpend > 0 ? (r.totals.spend / totalSpend) * 100 : null, ...allMetricCells(r.totals)]);
    downloadCsv(`${exportName} - breakdown by ${tabLabel}`, headers, body);
  }

  return (
    <section className="rounded-xl border border-border">
      <div className="flex flex-wrap items-center gap-2 border-b border-border bg-surface px-4 py-3">
        <div className="mr-2 text-sm font-medium">Breakdowns</div>
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`rounded-lg px-3 py-1 text-sm ${tab === t.id ? "bg-accent text-black" : "text-muted hover:bg-surface-2"}`}
          >
            {t.label}
          </button>
        ))}
        {hasData && (
          <div className="ml-auto">
            <ExportButton onExport={exportTab} />
          </div>
        )}
      </div>
      {!hasData ? (
        <div className="px-4 py-8 text-center text-sm text-muted">
          No breakdown data in this range. Breakdowns are collected from the next sync onward.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="tabular w-full text-sm">
            <thead className="text-left text-xs uppercase text-muted">
              <tr className="border-b border-border">
                <th className="px-4 py-3">Segment</th>
                <th className="px-3 py-3">Share of spend</th>
                <th className="px-3 py-3 text-right">Spend</th>
                <th className="px-3 py-3 text-right">{goal === "leads" ? "Leads" : "Purchases"}</th>
                <th className="px-3 py-3 text-right">{goal === "leads" ? "CPL" : "CPA"}</th>
                {goal === "purchases" && <th className="px-3 py-3 text-right">ROAS</th>}
                <th className="px-3 py-3 text-right">CTR (link)</th>
                <th className="px-3 py-3 text-right">CPM</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((r) => {
                const k = kpis(r.totals);
                const share = totalSpend > 0 ? r.totals.spend / totalSpend : 0;
                return (
                  <tr key={r.label} className="border-t border-border">
                    <td className="px-4 py-2.5">{r.label}</td>
                    <td className="w-48 px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 flex-1 rounded-full bg-surface-2">
                          <div className="h-1.5 rounded-full bg-accent" style={{ width: `${share * 100}%` }} />
                        </div>
                        <span className="w-10 text-right text-xs text-muted">{(share * 100).toFixed(0)}%</span>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right">{fmtMetric(k.spend, "money", currency)}</td>
                    <td className="px-3 py-2.5 text-right">{fmtMetric(goal === "leads" ? k.leads : k.purchases, "int")}</td>
                    <td className="px-3 py-2.5 text-right">{fmtMetric(goal === "leads" ? k.cpl : k.cpa, "money", currency)}</td>
                    {goal === "purchases" && <td className="px-3 py-2.5 text-right">{fmtMetric(k.roas, "x")}</td>}
                    <td className="px-3 py-2.5 text-right">{fmtMetric(k.ctr, "pct")}</td>
                    <td className="px-3 py-2.5 text-right">{fmtMetric(k.cpm, "money", currency)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

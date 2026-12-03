"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { emptyTotals, fmtMetric, kpis, METRICS, metricDef, type MetricKey, type Totals } from "@/lib/metrics";
import type { TableRow } from "@/lib/data";
import { allMetricCells, allMetricHeaders, downloadCsv, metricHeader, metricValue } from "@/lib/csv";
import { ExportButton } from "@/components/ExportButton";

type SortKey = MetricKey | "name";

const STATUS_ACTIVE = new Set(["ACTIVE"]);

function load(key: string): MetricKey[] | null {
  try {
    const v = localStorage.getItem(key);
    if (!v) return null;
    const parsed = JSON.parse(v) as string[];
    const valid = parsed.filter((k) => METRICS.some((m) => m.key === k)) as MetricKey[];
    return valid.length ? valid : null;
  } catch {
    return null;
  }
}

function save(key: string, cols: MetricKey[]) {
  try {
    localStorage.setItem(key, JSON.stringify(cols));
  } catch {
    // storage unavailable: columns just won't be remembered
  }
}

export function EntityTable({
  rows,
  currency,
  defaultCols,
  entityLabel,
  hrefPrefix,
  hrefQuery = "",
  storageKey,
  showThumbs = false,
  exportName,
}: {
  rows: TableRow[];
  currency: string;
  defaultCols: MetricKey[];
  entityLabel: string;
  hrefPrefix?: string;
  hrefQuery?: string;
  storageKey: string;
  showThumbs?: boolean;
  exportName: string;
}) {
  const [cols, setCols] = useState<MetricKey[]>(defaultCols);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "spend", dir: -1 });
  const [activeOnly, setActiveOnly] = useState(false);
  const [withSpendOnly, setWithSpendOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);

  // Remembered column choice per table type (campaigns / ad sets / ads)
  useEffect(() => {
    const saved = load(storageKey);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restoring a saved preference after mount
    if (saved) setCols(saved);
  }, [storageKey]);

  useEffect(() => {
    if (!pickerOpen) return;
    const close = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) setPickerOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [pickerOpen]);

  function toggleCol(key: MetricKey) {
    const next = cols.includes(key) ? cols.filter((c) => c !== key) : [...cols, key];
    // keep catalog order so tables stay predictable
    const ordered = METRICS.map((m) => m.key).filter((k) => next.includes(k));
    setCols(ordered);
    save(storageKey, ordered);
  }

  function resetCols() {
    setCols(defaultCols);
    save(storageKey, defaultCols);
  }

  const prepared = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = rows
      .filter((r) => !activeOnly || STATUS_ACTIVE.has(r.status ?? ""))
      .filter((r) => !withSpendOnly || r.totals.spend > 0)
      .filter((r) => !q || r.name.toLowerCase().includes(q))
      .map((r) => ({ row: r, k: kpis(r.totals) }));
    list.sort((a, b) => {
      if (sort.key === "name") return a.row.name.localeCompare(b.row.name) * sort.dir;
      const av = a.k[sort.key];
      const bv = b.k[sort.key];
      if (av === null && bv === null) return 0;
      if (av === null) return 1; // empty values always sink
      if (bv === null) return -1;
      return (av - bv) * sort.dir;
    });
    return list;
  }, [rows, activeOnly, withSpendOnly, query, sort]);

  const total = useMemo(() => {
    const t: Totals = emptyTotals();
    for (const { row } of prepared) for (const key of Object.keys(t) as (keyof Totals)[]) t[key] += row.totals[key];
    return kpis(t);
  }, [prepared]);

  function clickSort(key: SortKey) {
    setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: key === "name" ? 1 : -1 }));
  }

  function exportView() {
    const headers = ["Name", "ID", "Status", `Daily budget (${currency})`, ...cols.map((c) => metricHeader(metricDef(c), currency))];
    const body = prepared.map(({ row, k }) => [row.name, row.id, row.status, row.dailyBudget, ...cols.map((c) => metricValue(k, c))]);
    body.push(["Total", "", "", "", ...cols.map((c) => metricValue(total, c))]);
    downloadCsv(`${exportName} - ${entityLabel}`, headers, body);
  }

  function exportAll() {
    const headers = ["Name", "ID", "Status", `Daily budget (${currency})`, ...allMetricHeaders(currency), "Preview link"];
    const body = prepared.map(({ row }) => [row.name, row.id, row.status, row.dailyBudget, ...allMetricCells(row.totals), row.previewUrl]);
    downloadCsv(`${exportName} - ${entityLabel} (all metrics)`, headers, body);
  }

  const arrow = (key: SortKey) => (sort.key === key ? (sort.dir === 1 ? " ↑" : " ↓") : "");
  const groups = [...new Set(METRICS.map((m) => m.group))];

  return (
    <section className="rounded-xl border border-border">
      <div className="flex flex-wrap items-center gap-3 border-b border-border bg-surface px-4 py-3">
        <div className="text-sm font-medium">
          {entityLabel} <span className="text-muted">({prepared.length})</span>
        </div>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by name"
          className="w-44 rounded-lg border border-border bg-surface-2 px-2 py-1 text-sm outline-none focus:border-muted"
        />
        <label className="flex items-center gap-1.5 text-sm text-muted">
          <input type="checkbox" checked={activeOnly} onChange={(e) => setActiveOnly(e.target.checked)} className="accent-white" />
          Active only
        </label>
        <label className="flex items-center gap-1.5 text-sm text-muted">
          <input type="checkbox" checked={withSpendOnly} onChange={(e) => setWithSpendOnly(e.target.checked)} className="accent-white" />
          With spend
        </label>
        <div className="ml-auto flex items-center gap-2">
          <ExportButton onExport={exportView} label="Export view" />
          <ExportButton onExport={exportAll} label="All metrics" />
        </div>
        <div className="relative" ref={pickerRef}>
          <button
            onClick={() => setPickerOpen((o) => !o)}
            className="rounded-lg border border-border bg-surface-2 px-3 py-1 text-sm hover:bg-border"
          >
            Columns ({cols.length})
          </button>
          {pickerOpen && (
            <div className="absolute right-0 z-20 mt-2 max-h-[420px] w-72 overflow-y-auto rounded-xl border border-border bg-surface-2 p-3 shadow-xl">
              {groups.map((g) => (
                <div key={g} className="mb-3">
                  <div className="mb-1 text-xs uppercase tracking-wide text-muted">{g}</div>
                  {METRICS.filter((m) => m.group === g).map((m) => (
                    <label key={m.key} className="flex items-center gap-2 py-0.5 text-sm">
                      <input type="checkbox" checked={cols.includes(m.key)} onChange={() => toggleCol(m.key)} className="accent-white" />
                      {m.label}
                      {m.hint && <span className="text-xs text-muted">({m.hint})</span>}
                    </label>
                  ))}
                </div>
              ))}
              <button onClick={resetCols} className="text-xs text-muted underline">
                Reset to default
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="tabular w-full text-sm">
          <thead className="text-left text-xs uppercase text-muted">
            <tr className="border-b border-border">
              <th className="sticky left-0 z-10 cursor-pointer bg-background px-4 py-3" onClick={() => clickSort("name")}>
                Name{arrow("name")}
              </th>
              <th className="px-3 py-3">Status</th>
              {cols.map((c) => (
                <th key={c} className="cursor-pointer whitespace-nowrap px-3 py-3 text-right" onClick={() => clickSort(c)}>
                  {metricDef(c).label}
                  {arrow(c)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {prepared.length === 0 && (
              <tr>
                <td colSpan={cols.length + 2} className="px-4 py-8 text-center text-muted">
                  Nothing matches these filters.
                </td>
              </tr>
            )}
            {prepared.map(({ row, k }) => {
              const nameCell = (
                <div className="flex items-center gap-3">
                  {showThumbs &&
                    (row.thumbnailUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element -- Meta CDN images, sizes vary
                      <img src={row.thumbnailUrl} alt="" className="h-14 w-14 shrink-0 rounded-lg object-cover ring-1 ring-border" />
                    ) : (
                      <div className="h-14 w-14 shrink-0 rounded-lg bg-surface-2 ring-1 ring-border" />
                    ))}
                  <div className="min-w-0">
                    <div className="max-w-[320px] truncate font-medium" title={row.name}>
                      {row.name}
                    </div>
                    <div className="flex gap-2 text-xs text-muted">
                      {row.subtitle && <span>{row.subtitle}</span>}
                      {row.dailyBudget !== null && <span>· {fmtMetric(row.dailyBudget, "money", currency)}/day</span>}
                    </div>
                  </div>
                </div>
              );
              return (
                <tr key={row.id} className="border-t border-border hover:bg-surface">
                  <td className="sticky left-0 z-10 bg-background px-4 py-3">
                    {hrefPrefix ? (
                      <Link href={`${hrefPrefix}${row.id}${hrefQuery}`} className="block hover:underline">
                        {nameCell}
                      </Link>
                    ) : (
                      nameCell
                    )}
                    {row.previewUrl && (
                      <a href={row.previewUrl} target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs text-muted underline">
                        Preview ad ↗
                      </a>
                    )}
                  </td>
                  <td className="px-3 py-3 text-xs">
                    <span className={row.status === "ACTIVE" ? "text-good" : "text-muted"}>
                      {(row.status ?? "").toLowerCase().replaceAll("_", " ")}
                    </span>
                  </td>
                  {cols.map((c) => (
                    <td key={c} className="whitespace-nowrap px-3 py-3 text-right">
                      {fmtMetric(k[c], metricDef(c).format, currency)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
          {prepared.length > 1 && (
            <tfoot>
              <tr className="border-t border-border bg-surface font-medium">
                <td className="sticky left-0 z-10 bg-surface px-4 py-3">Total</td>
                <td />
                {cols.map((c) => (
                  <td key={c} className="whitespace-nowrap px-3 py-3 text-right">
                    {fmtMetric(total[c], metricDef(c).format, currency)}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </section>
  );
}

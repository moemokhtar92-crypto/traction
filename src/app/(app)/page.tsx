import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { getClientsOverview } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";
import { fmtMoney, fmtX } from "@/lib/metrics";
import type { DateRange } from "@/lib/dateRange";
import { getRange } from "@/lib/rangeServer";
import { DateRangePicker } from "@/components/DateRangePicker";
import { OverviewExport } from "@/components/OverviewExport";

export default function OverviewPage({ searchParams }: PageProps<"/">) {
  return (
    <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-surface" />}>
      <Overview searchParams={searchParams} />
    </Suspense>
  );
}

async function Overview({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection(); // per-request page: dates and session are read live
  const sp = await searchParams;
  const range = await getRange(sp);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Clients</h1>
          <p className="text-sm text-muted">
            {range.since} to {range.until}, compared with the {range.days} days before
          </p>
        </div>
        <div className="flex items-center gap-3">
          <DateRangePicker preset={range.preset} since={range.since} until={range.until} />
          <Link href="/clients/import" className="rounded-lg bg-accent px-3 py-2 text-sm font-medium text-black">
            Connect Meta account
          </Link>
          <Link href="/clients/new" className="rounded-lg border border-border px-3 py-2 text-sm">
            + New client
          </Link>
        </div>
      </div>
      {sp.deleted && (
        <div className="rounded-lg border border-border bg-surface px-4 py-3 text-sm text-good">Client and all its data deleted.</div>
      )}
      <ClientsTable range={range} />
      <ArchivedClients />
    </div>
  );
}

function delta(cur: number | null, prev: number | null) {
  if (cur === null || prev === null || prev === 0) return null;
  return (cur - prev) / prev;
}

function Delta({ value, lowerIsBetter = false }: { value: number | null; lowerIsBetter?: boolean }) {
  if (value === null) return null;
  const good = lowerIsBetter ? value < 0 : value > 0;
  return (
    <span className={`ml-1 text-xs ${good ? "text-good" : "text-bad"}`}>
      {value > 0 ? "▲" : "▼"} {Math.abs(value * 100).toFixed(0)}%
    </span>
  );
}

async function ClientsTable({ range }: { range: DateRange }) {
  const clients = await getClientsOverview(range);
  if (clients.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border p-10 text-center text-muted">
        No clients yet. <Link href="/clients/import" className="underline">Connect a Meta ad account</Link> or{" "}
        <Link href="/clients/new" className="underline">add a client manually</Link>.
      </div>
    );
  }
  const pct = (cur: number | null, prev: number | null) =>
    cur === null || prev === null || prev === 0 ? null : ((cur - prev) / prev) * 100;
  const headers = [
    "Client", "Currency", "Platforms", "Spend", "Spend prev", "Spend change (%)", "Purchases", "Revenue",
    "CPA", "CPA prev", "CPA change (%)", "ROAS", "ROAS prev", "Leads", "CPL", "CTR link (%)", "CPM",
    "Target CPA", "Target ROAS", "Target CPL",
  ];
  const csvRows = clients.map((c) => [
    c.name, c.currency, c.ad_accounts.map((a) => a.platform).join(" "),
    c.current.spend, c.previous.spend, pct(c.current.spend, c.previous.spend),
    c.current.purchases, c.current.revenue,
    c.current.cpa, c.previous.cpa, pct(c.current.cpa, c.previous.cpa),
    c.current.roas, c.previous.roas, c.current.leads, c.current.cpl,
    c.current.ctr === null ? null : c.current.ctr * 100, c.current.cpm,
    c.target?.target_cpa ?? null, c.target?.target_roas ?? null, c.target?.target_cpl ?? null,
  ]);

  return (
    <div className="space-y-2">
    <div className="flex justify-end">
      <OverviewExport filename={`Clients overview ${range.since} to ${range.until}`} headers={headers} rows={csvRows} />
    </div>
    <div className="overflow-x-auto rounded-xl border border-border">
      <table className="tabular w-full text-sm">
        <thead className="bg-surface text-left text-xs uppercase text-muted">
          <tr>
            <th className="px-4 py-3">Client</th>
            <th className="px-4 py-3">Accounts</th>
            <th className="px-4 py-3 text-right">Spend</th>
            <th className="px-4 py-3 text-right">CPA</th>
            <th className="px-4 py-3 text-right">ROAS</th>
            <th className="px-4 py-3 text-right">Target</th>
          </tr>
        </thead>
        <tbody>
          {clients.map((c) => (
            <tr key={c.id} className="border-t border-border hover:bg-surface">
              <td className="px-4 py-3">
                <Link href={`/clients/${c.id}?range=${range.preset}${range.preset === "custom" ? `&from=${range.since}&to=${range.until}` : ""}`} className="font-medium hover:underline">{c.name}</Link>
              </td>
              <td className="px-4 py-3 text-muted">
                {c.ad_accounts.length ? c.ad_accounts.map((a) => a.platform).join(", ") : "none linked"}
              </td>
              <td className="px-4 py-3 text-right">
                {fmtMoney(c.current.spend, c.currency)}
                <Delta value={delta(c.current.spend, c.previous.spend)} />
              </td>
              <td className="px-4 py-3 text-right">
                {fmtMoney(c.current.cpa, c.currency)}
                <Delta value={delta(c.current.cpa, c.previous.cpa)} lowerIsBetter />
              </td>
              <td className="px-4 py-3 text-right">
                {fmtX(c.current.roas)}
                <Delta value={delta(c.current.roas, c.previous.roas)} />
              </td>
              <td className="px-4 py-3 text-right text-muted">
                {c.target?.target_cpa
                  ? `CPA ${fmtMoney(Number(c.target.target_cpa), c.currency)}`
                  : c.target?.target_roas
                    ? `ROAS ${fmtX(Number(c.target.target_roas))}`
                    : "–"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </div>
  );
}

async function ArchivedClients() {
  const supabase = await createClient();
  const { data } = await supabase.from("clients").select("id, name").eq("status", "archived").order("name");
  if (!data?.length) return null;
  return (
    <details className="rounded-xl border border-border px-4 py-3 text-sm">
      <summary className="cursor-pointer text-muted">Archived clients ({data.length})</summary>
      <ul className="mt-2 space-y-1">
        {data.map((c) => (
          <li key={c.id}>
            <Link href={`/clients/${c.id}/settings`} className="hover:underline">
              {c.name}
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getClientDashboard } from "@/lib/data";
import { fmtMoney, fmtNum, fmtPct, fmtX } from "@/lib/metrics";
import { KpiCard } from "@/components/KpiCard";
import { SyncButton } from "@/components/SyncButton";
import { DateRangePicker } from "@/components/DateRangePicker";
import { resolveRange } from "@/lib/dateRange";

export default function ClientPage({ params, searchParams }: PageProps<"/clients/[id]">) {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-surface" />}>
      <ClientDashboard params={params} searchParams={searchParams} />
    </Suspense>
  );
}

function change(cur: number | null, prev: number | null, lowerIsBetter = false) {
  if (cur === null || prev === null || prev === 0) return { text: undefined, tone: "neutral" as const };
  const d = (cur - prev) / prev;
  const good = lowerIsBetter ? d < 0 : d > 0;
  return {
    text: `${d > 0 ? "▲" : "▼"} ${Math.abs(d * 100).toFixed(0)}% vs previous`,
    tone: (good ? "good" : "bad") as "good" | "bad",
  };
}

async function ClientDashboard({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const range = resolveRange(sp);
  const data = await getClientDashboard(id, range);
  if (!data) notFound();
  const { client, target, totals, previous, daily, campaignTable } = data;
  const cur = client.currency as string;

  const cpaTarget = target?.target_cpa ? Number(target.target_cpa) : null;
  const roasTarget = target?.target_roas ? Number(target.target_roas) : null;
  const cpaTone =
    cpaTarget && totals.cpa !== null ? (totals.cpa <= cpaTarget ? "good" : totals.cpa <= cpaTarget * 1.2 ? "warn" : "bad") : "neutral";
  const roasTone =
    roasTarget && totals.roas !== null ? (totals.roas >= roasTarget ? "good" : totals.roas >= roasTarget * 0.8 ? "warn" : "bad") : "neutral";

  const maxSpend = Math.max(1, ...daily.map((d) => d.spend));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{client.name}</h1>
          <p className="text-sm text-muted">
            {client.industry ?? "Client"} · {range.since} to {range.until}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <DateRangePicker preset={range.preset} since={range.since} until={range.until} />
          <Link href={`/clients/${client.id}/accounts`} className="text-sm text-muted underline">
            Manage ad accounts
          </Link>
        </div>
      </div>

      <section className="flex flex-wrap gap-3">
        {client.ad_accounts.length === 0 && (
          <div className="rounded-xl border border-dashed border-border p-4 text-sm text-muted">
            No ad accounts linked yet. <Link href={`/clients/${client.id}/accounts`} className="underline">Link one</Link>.
          </div>
        )}
        {client.ad_accounts.map((a: { id: string; platform: string; name: string; last_synced_at: string | null }) => (
          <div key={a.id} className="flex items-center gap-4 rounded-xl border border-border bg-surface px-4 py-3">
            <div>
              <div className="text-sm font-medium">{a.name}</div>
              <div className="text-xs text-muted">
                {a.platform} · {a.last_synced_at ? `synced ${new Date(a.last_synced_at).toLocaleString()}` : "never synced"}
              </div>
            </div>
            <SyncButton accountId={a.id} />
            <SyncButton accountId={a.id} days={90} label="Pull 90 days" />
          </div>
        ))}
      </section>

      <section className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        <KpiCard label="Spend" value={fmtMoney(totals.spend, cur)} hint={target?.monthly_budget ? `Monthly budget ${fmtMoney(Number(target.monthly_budget), cur)}` : change(totals.spend, previous.spend).text} />
        <KpiCard label="Purchases" value={fmtNum(totals.purchases)} hint={change(totals.purchases, previous.purchases).text} tone={change(totals.purchases, previous.purchases).tone} />
        <KpiCard label="CPA" value={fmtMoney(totals.cpa, cur)} hint={cpaTarget ? `Target ${fmtMoney(cpaTarget, cur)}` : undefined} tone={cpaTone} />
        <KpiCard label="ROAS" value={fmtX(totals.roas)} hint={roasTarget ? `Target ${fmtX(roasTarget)}` : undefined} tone={roasTone} />
        <KpiCard label="CTR" value={fmtPct(totals.ctr)} hint={change(totals.ctr, previous.ctr).text} tone={change(totals.ctr, previous.ctr).tone} />
        <KpiCard label="CPM" value={fmtMoney(totals.cpm, cur)} hint={change(totals.cpm, previous.cpm, true).text} tone={change(totals.cpm, previous.cpm, true).tone} />
      </section>

      <section className="rounded-xl border border-border bg-surface p-4">
        <div className="mb-3 text-sm font-medium">Daily spend</div>
        {daily.length === 0 ? (
          <div className="text-sm text-muted">No spend in this range. Try a longer range, or Pull 90 days to load older history.</div>
        ) : (
          <div className="flex h-32 items-end gap-1">
            {daily.map((d) => (
              <div key={d.date} className="flex flex-1 flex-col items-center gap-1" title={`${d.date}: ${fmtMoney(d.spend, cur)}`}>
                <div className="w-full rounded-t bg-accent/80" style={{ height: `${(d.spend / maxSpend) * 100}%` }} />
                <div className="text-[10px] text-muted">{d.date.slice(5)}</div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="overflow-x-auto rounded-xl border border-border">
        <table className="tabular w-full text-sm">
          <thead className="bg-surface text-left text-xs uppercase text-muted">
            <tr>
              <th className="px-4 py-3">Campaign</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Spend</th>
              <th className="px-4 py-3 text-right">Purchases</th>
              <th className="px-4 py-3 text-right">CPA</th>
              <th className="px-4 py-3 text-right">ROAS</th>
              <th className="px-4 py-3 text-right">CTR</th>
              <th className="px-4 py-3 text-right">CPM</th>
            </tr>
          </thead>
          <tbody>
            {campaignTable.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-6 text-center text-muted">No campaigns synced yet.</td>
              </tr>
            )}
            {campaignTable.map((c) => (
              <tr key={c.external_id} className="border-t border-border">
                <td className="px-4 py-3">
                  <div className="font-medium">{c.name}</div>
                  <div className="text-xs text-muted">{c.platform} · {c.objective ?? ""}</div>
                </td>
                <td className="px-4 py-3 text-xs">
                  <span className={c.status === "ACTIVE" ? "text-good" : "text-muted"}>{c.status}</span>
                </td>
                <td className="px-4 py-3 text-right">{fmtMoney(c.spend, cur)}</td>
                <td className="px-4 py-3 text-right">{fmtNum(c.purchases)}</td>
                <td className="px-4 py-3 text-right">{fmtMoney(c.cpa, cur)}</td>
                <td className="px-4 py-3 text-right">{fmtX(c.roas)}</td>
                <td className="px-4 py-3 text-right">{fmtPct(c.ctr)}</td>
                <td className="px-4 py-3 text-right">{fmtMoney(c.cpm, cur)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

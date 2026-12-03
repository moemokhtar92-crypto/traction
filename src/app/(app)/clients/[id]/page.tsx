import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getClientDashboard } from "@/lib/data";
import { fmtMoney, fmtNum, fmtPct, fmtX } from "@/lib/metrics";
import { KpiCard } from "@/components/KpiCard";
import { SyncButton } from "@/components/SyncButton";

export default function ClientPage({ params }: PageProps<"/clients/[id]">) {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-surface" />}>
      <ClientDashboard params={params} />
    </Suspense>
  );
}

async function ClientDashboard({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = await getClientDashboard(id, 7);
  if (!data) notFound();
  const { client, target, totals, daily, campaignTable } = data;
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
          <p className="text-sm text-muted">{client.industry ?? "Client"} · last 7 days</p>
        </div>
        <Link href={`/clients/${client.id}/accounts`} className="text-sm text-muted underline">
          Manage ad accounts
        </Link>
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
          </div>
        ))}
      </section>

      <section className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        <KpiCard label="Spend" value={fmtMoney(totals.spend, cur)} hint={target?.monthly_budget ? `Monthly budget ${fmtMoney(Number(target.monthly_budget), cur)}` : undefined} />
        <KpiCard label="Purchases" value={fmtNum(totals.purchases)} />
        <KpiCard label="CPA" value={fmtMoney(totals.cpa, cur)} hint={cpaTarget ? `Target ${fmtMoney(cpaTarget, cur)}` : undefined} tone={cpaTone} />
        <KpiCard label="ROAS" value={fmtX(totals.roas)} hint={roasTarget ? `Target ${fmtX(roasTarget)}` : undefined} tone={roasTone} />
        <KpiCard label="CTR" value={fmtPct(totals.ctr)} />
        <KpiCard label="CPM" value={fmtMoney(totals.cpm, cur)} />
      </section>

      <section className="rounded-xl border border-border bg-surface p-4">
        <div className="mb-3 text-sm font-medium">Daily spend</div>
        {daily.length === 0 ? (
          <div className="text-sm text-muted">No data yet. Hit Sync now.</div>
        ) : (
          <div className="flex h-32 items-end gap-2">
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

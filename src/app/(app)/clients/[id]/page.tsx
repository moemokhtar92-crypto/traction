import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { getClient, getReport } from "@/lib/data";
import { getRange } from "@/lib/rangeServer";
import { SyncButton } from "@/components/SyncButton";
import { ReportView } from "@/components/ReportView";
import { LaunchCard } from "@/components/LaunchCard";
import { getLaunches } from "@/lib/launchesData";

export default function ClientPage({ params, searchParams }: PageProps<"/clients/[id]">) {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-surface" />}>
      <ClientReport params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function ClientReport({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection(); // per-request page: dates and session are read live
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const range = await getRange(sp);
  const ctx = await getClient(id);
  if (!ctx) notFound();
  const { client, target, accountIds } = ctx;
  const [report, launches] = await Promise.all([
    getReport(accountIds, { level: "client" }, range),
    getLaunches({ clientId: client.id }),
  ]);
  const openLaunches = launches.filter((l) => l.status !== "DONE");

  return (
    <div className="space-y-6">
      <section className="flex flex-wrap gap-3">
        {client.ad_accounts.length === 0 && (
          <div className="rounded-xl border border-dashed border-border p-4 text-sm text-muted">
            No ad accounts linked yet.{" "}
            <Link href={`/clients/${client.id}/accounts`} className="underline">
              Link one
            </Link>
            .
          </div>
        )}
        {client.ad_accounts.map((a: { id: string; platform: string; name: string; last_synced_at: string | null }) => (
          <div key={a.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface px-4 py-3">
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

      {openLaunches.length > 0 && (
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium">Launch plans ({openLaunches.length})</div>
            <Link href="/launches" className="text-sm text-muted underline">
              All launches
            </Link>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            {openLaunches.slice(0, 6).map((l) => (
              <LaunchCard key={l.traction_id} l={l} />
            ))}
          </div>
        </section>
      )}

      <ReportView
        title={client.name}
        subtitle={client.industry ?? undefined}
        breadcrumbs={[{ label: "Clients", href: "/" }, { label: client.name }]}
        report={report}
        range={range}
        currency={client.currency}
        target={target}
        table={{ entityLabel: "Campaigns", hrefPrefix: `/clients/${client.id}/campaigns/`, storageKey: "cols:campaigns" }}
        headerExtra={
          <Link href={`/clients/${client.id}/settings`} className="rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-surface">
            ⚙ Settings
          </Link>
        }
      />
    </div>
  );
}

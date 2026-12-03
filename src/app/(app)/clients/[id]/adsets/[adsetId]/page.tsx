import { notFound } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { getClient, getReport } from "@/lib/data";
import { getRange } from "@/lib/rangeServer";
import { ReportView, rangeQuery } from "@/components/ReportView";

export default function AdsetPage({ params, searchParams }: PageProps<"/clients/[id]/adsets/[adsetId]">) {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-surface" />}>
      <AdsetReport params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function AdsetReport({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; adsetId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection(); // per-request page: dates and session are read live
  const [{ id, adsetId }, sp] = await Promise.all([params, searchParams]);
  const range = await getRange(sp);
  const ctx = await getClient(id);
  if (!ctx) notFound();
  const { client, target, accountIds } = ctx;
  const report = await getReport(accountIds, { level: "adset", id: adsetId }, range);
  if (!report.entity) notFound();
  const q = rangeQuery(range);

  return (
    <ReportView
      title={report.entity.name}
      subtitle="Ad set"
      status={report.entity.status}
      breadcrumbs={[
        { label: "Clients", href: "/" },
        { label: client.name, href: `/clients/${client.id}${q}` },
        ...(report.entity.parentId
          ? [{ label: report.entity.parentName ?? "Campaign", href: `/clients/${client.id}/campaigns/${report.entity.parentId}${q}` }]
          : []),
        { label: report.entity.name },
      ]}
      report={report}
      range={range}
      currency={client.currency}
      target={target}
      table={{ entityLabel: "Ads", storageKey: "cols:ads", showThumbs: true }}
    />
  );
}

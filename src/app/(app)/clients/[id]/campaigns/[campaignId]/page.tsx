import { notFound } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { getClient, getReport } from "@/lib/data";
import { getRange } from "@/lib/rangeServer";
import { ReportView, rangeQuery } from "@/components/ReportView";

export default function CampaignPage({ params, searchParams }: PageProps<"/clients/[id]/campaigns/[campaignId]">) {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-surface" />}>
      <CampaignReport params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function CampaignReport({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; campaignId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection(); // per-request page: dates and session are read live
  const [{ id, campaignId }, sp] = await Promise.all([params, searchParams]);
  const range = await getRange(sp);
  const ctx = await getClient(id);
  if (!ctx) notFound();
  const { client, target, accountIds } = ctx;
  const report = await getReport(accountIds, { level: "campaign", id: campaignId }, range);
  if (!report.entity) notFound();
  const q = rangeQuery(range);

  return (
    <ReportView
      title={report.entity.name}
      subtitle="Campaign"
      status={report.entity.status}
      breadcrumbs={[
        { label: "Clients", href: "/" },
        { label: client.name, href: `/clients/${client.id}${q}` },
        { label: report.entity.name },
      ]}
      report={report}
      range={range}
      currency={client.currency}
      target={target}
      table={{ entityLabel: "Ad sets", hrefPrefix: `/clients/${client.id}/adsets/`, storageKey: "cols:adsets" }}
    />
  );
}

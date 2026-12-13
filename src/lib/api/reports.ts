/**
 * Report builders for the public API. They reuse the exact same queries as the
 * dashboard (getReport), so a number in Traction Launch always matches the number
 * on the Traction screen for the same client and range.
 */

import "server-only";
import { getReport, type Scope } from "@/lib/data";
import { resolveRange, type DateRange } from "@/lib/dateRange";
import { sumInsights, type InsightLike } from "@/lib/metrics";
import type { ApiCaller, ownedClient } from "@/lib/api/http";
import {
  serializeChange,
  serializeMetrics,
  serializePacing,
  serializeRange,
  serializeTargets,
  targetStatus,
} from "@/lib/api/serialize";

export type OwnedClient = NonNullable<Awaited<ReturnType<typeof ownedClient>>>;

const firstTarget = (c: OwnedClient) => (Array.isArray(c.kpi_targets) ? c.kpi_targets[0] : c.kpi_targets) ?? null;
const accountIdsOf = (c: OwnedClient) => c.ad_accounts.map((a) => a.id);

/** Client profile as returned by /clients and /clients/{id}. */
export function serializeClient(c: OwnedClient) {
  const syncs = c.ad_accounts.map((a) => a.last_synced_at).filter(Boolean) as string[];
  return {
    id: c.id,
    name: c.name,
    industry: c.industry,
    website: c.website,
    currency: c.currency,
    timezone: c.timezone,
    status: c.status,
    created_at: c.created_at,
    targets: serializeTargets(firstTarget(c)),
    ad_accounts: c.ad_accounts.map((a) => ({
      id: a.id,
      platform: a.platform,
      external_id: a.external_id,
      name: a.name,
      currency: a.currency,
      last_synced_at: a.last_synced_at,
    })),
    // Oldest sync across accounts: the data is at least this fresh
    data_fresh_as_of: syncs.length ? syncs.sort()[0] : null,
  };
}

/** Month-to-date spend for pacing, independent of the requested range. */
async function monthToDateSpend(caller: ApiCaller, accountIds: string[]) {
  if (accountIds.length === 0) return 0;
  const mtd = resolveRange({ range: "this_month" });
  const { data } = await caller.db.rpc("report_daily", { account_ids: accountIds, since: mtd.since, until: mtd.until });
  return sumInsights((data ?? []) as InsightLike[]).spend;
}

/** Headline summary: metrics, change vs previous period, target status, pacing. */
export async function clientSummary(caller: ApiCaller, client: OwnedClient, range: DateRange) {
  const ids = accountIdsOf(client);
  const target = firstTarget(client);
  const [report, mtd] = await Promise.all([
    getReport(ids, { level: "client" }, range, caller.db),
    monthToDateSpend(caller, ids),
  ]);
  return {
    client: { id: client.id, name: client.name, currency: client.currency },
    range: serializeRange(range),
    metrics: serializeMetrics(report.totals),
    previous_metrics: serializeMetrics(report.previous),
    change: serializeChange(report.totals, report.previous),
    target_status: targetStatus(target, report.totals),
    pacing: serializePacing(serializeTargets(target).monthly_budget, mtd),
    data_fresh_as_of: serializeClient(client).data_fresh_as_of,
  };
}

/** Child entities (campaigns of a client, ad sets of a campaign) with metrics for the range. */
export async function entityTable(caller: ApiCaller, client: OwnedClient, scope: Scope, range: DateRange) {
  const report = await getReport(accountIdsOf(client), scope, range, caller.db);
  return {
    report,
    rows: report.rows.map((r) => ({
      id: r.id,
      name: r.name,
      status: r.status,
      detail: r.subtitle,
      daily_budget: r.dailyBudget,
      thumbnail_url: r.thumbnailUrl,
      preview_url: r.previewUrl,
      metrics: serializeMetrics(r.totals),
    })),
  };
}

/** Gap-free daily series (days with no delivery are zeros) for charts. */
export function serializeSeries(series: Awaited<ReturnType<typeof getReport>>["series"]) {
  return series.map((p) => ({ date: p.date, metrics: serializeMetrics(p.totals) }));
}

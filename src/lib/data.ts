import "server-only";
import { createClient } from "@/lib/supabase/server";
import { kpis, sumInsights, type InsightLike } from "@/lib/metrics";

export const daysAgo = (d: number) => {
  const dt = new Date();
  dt.setDate(dt.getDate() - d);
  return dt.toISOString().slice(0, 10);
};

type InsightRow = InsightLike & {
  ad_account_id: string;
  entity_external_id: string;
  date: string;
};

/** All clients with spend and KPIs for the window, plus the previous window for trend. */
export async function getClientsOverview(days = 7) {
  const supabase = await createClient();
  const { data: clients } = await supabase
    .from("clients")
    .select("id, name, currency, status, kpi_targets(*), ad_accounts(id, platform, name, last_synced_at)")
    .neq("status", "archived")
    .order("name");

  const accountIds = (clients ?? []).flatMap((c) => c.ad_accounts.map((a) => a.id));
  const { data: rows } = accountIds.length
    ? await supabase
        .from("daily_insights")
        .select("ad_account_id, entity_external_id, date, spend, impressions, clicks, link_clicks, purchases, purchase_value, leads")
        .eq("level", "account")
        .in("ad_account_id", accountIds)
        .gte("date", daysAgo(days * 2 - 1))
    : { data: [] as InsightRow[] };

  const cutoff = daysAgo(days - 1);
  return (clients ?? []).map((c) => {
    const ids = new Set(c.ad_accounts.map((a) => a.id));
    const mine = (rows ?? []).filter((r) => ids.has(r.ad_account_id));
    const current = kpis(sumInsights(mine.filter((r) => r.date >= cutoff)));
    const previous = kpis(sumInsights(mine.filter((r) => r.date < cutoff)));
    const target = Array.isArray(c.kpi_targets) ? c.kpi_targets[0] : c.kpi_targets;
    return { ...c, target: target ?? null, current, previous };
  });
}

/** One client: KPIs, daily series, and a campaign table for the window. */
export async function getClientDashboard(clientId: string, days = 7) {
  const supabase = await createClient();
  const { data: client } = await supabase
    .from("clients")
    .select("*, kpi_targets(*), ad_accounts(*)")
    .eq("id", clientId)
    .maybeSingle();
  if (!client) return null;

  const accountIds = client.ad_accounts.map((a: { id: string }) => a.id);
  const since = daysAgo(days - 1);
  const cols =
    "ad_account_id, entity_external_id, date, spend, impressions, reach, frequency, clicks, link_clicks, purchases, purchase_value, leads";

  const [accountRows, campaignRows, campaigns] = accountIds.length
    ? await Promise.all([
        supabase.from("daily_insights").select(cols).eq("level", "account").in("ad_account_id", accountIds).gte("date", since).order("date"),
        supabase.from("daily_insights").select(cols).eq("level", "campaign").in("ad_account_id", accountIds).gte("date", since),
        supabase.from("campaigns").select("external_id, name, status, objective, daily_budget, platform").in("ad_account_id", accountIds),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }];

  const totals = kpis(sumInsights((accountRows.data ?? []) as InsightRow[]));

  const byDate = new Map<string, InsightRow[]>();
  for (const r of (accountRows.data ?? []) as InsightRow[]) {
    byDate.set(r.date, [...(byDate.get(r.date) ?? []), r]);
  }
  const daily = [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, rs]) => ({ date, ...kpis(sumInsights(rs)) }));

  const byCampaign = new Map<string, InsightRow[]>();
  for (const r of (campaignRows.data ?? []) as InsightRow[]) {
    byCampaign.set(r.entity_external_id, [...(byCampaign.get(r.entity_external_id) ?? []), r]);
  }
  const campaignTable = (campaigns.data ?? [])
    .map((c) => ({ ...c, ...kpis(sumInsights(byCampaign.get(c.external_id) ?? [])) }))
    .sort((a, b) => b.spend - a.spend);

  const target = Array.isArray(client.kpi_targets) ? client.kpi_targets[0] : client.kpi_targets;
  return { client, target: target ?? null, totals, daily, campaignTable };
}

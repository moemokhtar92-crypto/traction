import "server-only";
import { createClient } from "@/lib/supabase/server";
import { kpis, sumInsights, type InsightLike } from "@/lib/metrics";
import type { DateRange } from "@/lib/dateRange";

type DailyRow = InsightLike & { ad_account_id: string; date: string };
type EntityRow = InsightLike & { entity_external_id: string };

/** All clients with KPIs for the range, plus the previous same-length range for trend arrows. */
export async function getClientsOverview(range: DateRange) {
  const supabase = await createClient();
  const { data: clients } = await supabase
    .from("clients")
    .select("id, name, currency, status, kpi_targets(*), ad_accounts(id, platform, name, last_synced_at)")
    .neq("status", "archived")
    .order("name");

  const accountIds = (clients ?? []).flatMap((c) => c.ad_accounts.map((a) => a.id));
  const { data: rows } = accountIds.length
    ? await supabase.rpc("report_daily", {
        account_ids: accountIds,
        since: range.prevSince,
        until: range.until,
      })
    : { data: [] as DailyRow[] };

  return (clients ?? []).map((c) => {
    const ids = new Set(c.ad_accounts.map((a) => a.id));
    const mine = ((rows ?? []) as DailyRow[]).filter((r) => ids.has(r.ad_account_id));
    const current = kpis(sumInsights(mine.filter((r) => r.date >= range.since)));
    const previous = kpis(sumInsights(mine.filter((r) => r.date < range.since)));
    const target = Array.isArray(c.kpi_targets) ? c.kpi_targets[0] : c.kpi_targets;
    return { ...c, target: target ?? null, current, previous };
  });
}

/** One client: KPIs vs previous period, daily series, and a campaign table for the range. */
export async function getClientDashboard(clientId: string, range: DateRange) {
  const supabase = await createClient();
  const { data: client } = await supabase
    .from("clients")
    .select("*, kpi_targets(*), ad_accounts(*)")
    .eq("id", clientId)
    .maybeSingle();
  if (!client) return null;

  const accountIds: string[] = client.ad_accounts.map((a: { id: string }) => a.id);
  const target = Array.isArray(client.kpi_targets) ? client.kpi_targets[0] : client.kpi_targets;
  if (accountIds.length === 0) {
    const empty = kpis(sumInsights([]));
    return { client, target: target ?? null, totals: empty, previous: empty, daily: [], campaignTable: [] };
  }

  const [dailyRes, campaignRes, campaigns] = await Promise.all([
    supabase.rpc("report_daily", { account_ids: accountIds, since: range.prevSince, until: range.until }),
    supabase.rpc("report_entities", { account_ids: accountIds, lvl: "campaign", since: range.since, until: range.until }),
    supabase.from("campaigns").select("external_id, name, status, objective, daily_budget, platform").in("ad_account_id", accountIds),
  ]);

  const allDaily = (dailyRes.data ?? []) as DailyRow[];
  const inRange = allDaily.filter((r) => r.date >= range.since);
  const totals = kpis(sumInsights(inRange));
  const previous = kpis(sumInsights(allDaily.filter((r) => r.date < range.since)));

  const byDate = new Map<string, DailyRow[]>();
  for (const r of inRange) byDate.set(r.date, [...(byDate.get(r.date) ?? []), r]);
  const daily = [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, rs]) => ({ date, ...kpis(sumInsights(rs)) }));

  const byCampaign = new Map(((campaignRes.data ?? []) as EntityRow[]).map((r) => [r.entity_external_id, r]));
  const campaignTable = (campaigns.data ?? [])
    .map((c) => {
      const r = byCampaign.get(c.external_id);
      return { ...c, ...kpis(sumInsights(r ? [r] : [])) };
    })
    .sort((a, b) => b.spend - a.spend);

  return { client, target: target ?? null, totals, previous, daily, campaignTable };
}

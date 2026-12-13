import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { emptyTotals, kpis, sumInsights, type InsightLike, type Totals } from "@/lib/metrics";
import type { DateRange } from "@/lib/dateRange";
import { demoName, isDemo } from "@/lib/demo";

type DailyRow = InsightLike & { ad_account_id: string; date: string };
type EntityRow = InsightLike & { entity_external_id: string };
type BreakdownRow = InsightLike & { dim1: string; dim2: string };

export type Scope =
  | { level: "client" }
  | { level: "campaign"; id: string }
  | { level: "adset"; id: string };

export interface SeriesPoint {
  date: string;
  totals: Totals;
}

export interface TableRow {
  id: string;
  name: string;
  status: string | null;
  subtitle: string | null;
  dailyBudget: number | null;
  thumbnailUrl: string | null;
  previewUrl: string | null;
  totals: Totals;
}

export interface BreakdownSet {
  kind: "age_gender" | "placement" | "country";
  rows: { dim1: string; dim2: string; totals: Totals }[];
}

const listDates = (since: string, until: string) => {
  const out: string[] = [];
  for (let d = new Date(`${since}T00:00:00Z`); d <= new Date(`${until}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
};

/** Daily rows into a gap-free series (days with no delivery show as zero). */
function toSeries(rows: DailyRow[], since: string, until: string): SeriesPoint[] {
  const byDate = new Map<string, DailyRow[]>();
  for (const r of rows) byDate.set(r.date, [...(byDate.get(r.date) ?? []), r]);
  return listDates(since, until).map((date) => ({ date, totals: sumInsights(byDate.get(date) ?? []) }));
}

const sumSeries = (s: SeriesPoint[]) =>
  s.reduce((acc, p) => {
    for (const k of Object.keys(acc) as (keyof Totals)[]) acc[k] += p.totals[k];
    return acc;
  }, emptyTotals());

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
    ? await supabase.rpc("report_daily", { account_ids: accountIds, since: range.prevSince, until: range.until })
    : { data: [] as DailyRow[] };

  const demo = await isDemo();
  return (clients ?? []).map((c) => {
    if (demo) {
      c.name = demoName.client(c.id);
      c.ad_accounts = c.ad_accounts.map((a) => ({ ...a, name: demoName.account(a.id) }));
    }
    const ids = new Set(c.ad_accounts.map((a) => a.id));
    const mine = ((rows ?? []) as DailyRow[]).filter((r) => ids.has(r.ad_account_id));
    const current = kpis(sumInsights(mine.filter((r) => r.date >= range.since)));
    const previous = kpis(sumInsights(mine.filter((r) => r.date < range.since)));
    const target = Array.isArray(c.kpi_targets) ? c.kpi_targets[0] : c.kpi_targets;
    return { ...c, target: target ?? null, current, previous };
  });
}

/** Client record with its targets and ad accounts (RLS: only your own). */
export async function getClient(clientId: string) {
  const supabase = await createClient();
  const { data: client } = await supabase
    .from("clients")
    .select("*, kpi_targets(*), ad_accounts(*)")
    .eq("id", clientId)
    .maybeSingle();
  if (!client) return null;
  if (await isDemo()) {
    client.name = demoName.client(client.id);
    client.website = null;
    client.ad_accounts = client.ad_accounts.map((a: { id: string }) => ({ ...a, name: demoName.account(a.id) }));
  }
  const target = Array.isArray(client.kpi_targets) ? client.kpi_targets[0] : client.kpi_targets;
  return { client, target: target ?? null, accountIds: client.ad_accounts.map((a: { id: string }) => a.id) as string[] };
}

/**
 * Everything one report page needs, for any scope:
 * client (campaign table), campaign (ad set table), ad set (ad table).
 */
export async function getReport(accountIds: string[], scope: Scope, range: DateRange, db?: SupabaseClient) {
  // db is passed by the public API (service client, already scoped to the key owner's accounts)
  const supabase = db ?? (await createClient());
  const empty = {
    series: toSeries([], range.since, range.until),
    previousSeries: toSeries([], range.prevSince, range.prevUntil),
    totals: emptyTotals(),
    previous: emptyTotals(),
    rows: [] as TableRow[],
    breakdowns: [] as BreakdownSet[],
    entity: null as { name: string; status: string | null; parentId: string | null; parentName: string | null } | null,
  };
  if (accountIds.length === 0) return empty;

  const dailyArgs =
    scope.level === "client"
      ? {}
      : { lvl: scope.level, entity: scope.id };
  const childLevel = scope.level === "client" ? "campaign" : scope.level === "campaign" ? "adset" : "ad";
  const parent = scope.level === "client" ? undefined : scope.id;

  const breakdownKinds = scope.level === "adset" ? [] : (["age_gender", "placement", "country"] as const);

  const [dailyRes, childRes, ...breakdownRes] = await Promise.all([
    supabase.rpc("report_daily", { account_ids: accountIds, since: range.prevSince, until: range.until, ...dailyArgs }),
    supabase.rpc("report_entities", { account_ids: accountIds, lvl: childLevel, since: range.since, until: range.until, ...(parent ? { parent } : {}) }),
    ...breakdownKinds.map((kind) =>
      supabase.rpc("report_breakdown", {
        account_ids: accountIds,
        kind_in: kind,
        since: range.since,
        until: range.until,
        ...(scope.level === "campaign" ? { campaign: scope.id } : {}),
      }),
    ),
  ]);

  const daily = (dailyRes.data ?? []) as DailyRow[];
  const series = toSeries(daily.filter((r) => r.date >= range.since), range.since, range.until);
  const previousSeries = toSeries(daily.filter((r) => r.date < range.since), range.prevSince, range.prevUntil);

  // Child entity metadata (names, status, budgets, creatives)
  const metrics = new Map(((childRes.data ?? []) as EntityRow[]).map((r) => [r.entity_external_id, sumInsights([r])]));
  let rows: TableRow[] = [];
  if (childLevel === "campaign") {
    const { data } = await supabase
      .from("campaigns")
      .select("external_id, name, status, objective, daily_budget, platform")
      .in("ad_account_id", accountIds);
    rows = (data ?? []).map((c) => ({
      id: c.external_id,
      name: c.name ?? c.external_id,
      status: c.status,
      subtitle: [c.platform, c.objective?.replace("OUTCOME_", "").toLowerCase()].filter(Boolean).join(" · "),
      dailyBudget: c.daily_budget,
      thumbnailUrl: null,
      previewUrl: null,
      totals: metrics.get(c.external_id) ?? emptyTotals(),
    }));
  } else if (childLevel === "adset") {
    const { data } = await supabase
      .from("adsets")
      .select("external_id, name, status, optimization_goal, daily_budget")
      .in("ad_account_id", accountIds)
      .eq("campaign_external_id", scope.level === "campaign" ? scope.id : "");
    rows = (data ?? []).map((s) => ({
      id: s.external_id,
      name: s.name ?? s.external_id,
      status: s.status,
      subtitle: s.optimization_goal?.toLowerCase().replaceAll("_", " ") ?? null,
      dailyBudget: s.daily_budget,
      thumbnailUrl: null,
      previewUrl: null,
      totals: metrics.get(s.external_id) ?? emptyTotals(),
    }));
  } else {
    const { data } = await supabase
      .from("ads")
      .select("external_id, name, status, thumbnail_url, preview_url, creative")
      .in("ad_account_id", accountIds)
      .eq("adset_external_id", scope.level === "adset" ? scope.id : "");
    rows = (data ?? []).map((a) => {
      const creative = (a.creative ?? {}) as { object_type?: string; title?: string };
      return {
        id: a.external_id,
        name: a.name ?? a.external_id,
        status: a.status,
        subtitle: [creative.object_type?.toLowerCase(), creative.title].filter(Boolean).join(" · ") || null,
        dailyBudget: null,
        thumbnailUrl: a.thumbnail_url,
        previewUrl: a.preview_url,
        totals: metrics.get(a.external_id) ?? emptyTotals(),
      };
    });
  }
  rows.sort((a, b) => b.totals.spend - a.totals.spend);

  // Demo mode masks names and creatives in the dashboard only (the API passes its own db)
  const demo = !db && (await isDemo());
  if (demo) {
    const label = demoName[childLevel];
    rows = rows.map((r) => ({ ...r, name: label(r.id), subtitle: childLevel === "ad" ? null : r.subtitle, thumbnailUrl: null, previewUrl: null }));
  }

  const breakdowns: BreakdownSet[] = breakdownKinds.map((kind, i) => ({
    kind,
    rows: ((breakdownRes[i]?.data ?? []) as BreakdownRow[]).map((r) => ({
      dim1: r.dim1,
      dim2: r.dim2,
      totals: sumInsights([r]),
    })),
  }));

  // Name of the entity this page is about, plus its parent for breadcrumbs
  let entity: typeof empty.entity = null;
  if (scope.level === "campaign") {
    const { data } = await supabase
      .from("campaigns")
      .select("name, status")
      .in("ad_account_id", accountIds)
      .eq("external_id", scope.id)
      .maybeSingle();
    if (data) entity = { name: data.name ?? scope.id, status: data.status, parentId: null, parentName: null };
  } else if (scope.level === "adset") {
    const { data } = await supabase
      .from("adsets")
      .select("name, status, campaign_external_id")
      .in("ad_account_id", accountIds)
      .eq("external_id", scope.id)
      .maybeSingle();
    if (data) {
      const { data: camp } = await supabase
        .from("campaigns")
        .select("name")
        .in("ad_account_id", accountIds)
        .eq("external_id", data.campaign_external_id ?? "")
        .maybeSingle();
      entity = {
        name: data.name ?? scope.id,
        status: data.status,
        parentId: data.campaign_external_id,
        parentName: camp?.name ?? null,
      };
    }
  }

  if (demo && entity) {
    entity = {
      ...entity,
      name: demoName[scope.level === "adset" ? "adset" : "campaign"](scope.level === "client" ? "" : scope.id),
      parentName: entity.parentId ? demoName.campaign(entity.parentId) : null,
    };
  }

  return {
    series,
    previousSeries,
    totals: sumSeries(series),
    previous: sumSeries(previousSeries),
    rows,
    breakdowns,
    entity,
  };
}

export type Report = Awaited<ReturnType<typeof getReport>>;

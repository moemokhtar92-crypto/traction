/**
 * Launch plans: Firestore /users/{uid}/projects/{projectId} <-> launch_projects.
 *
 * Traction Launch owns plan content. Traction owns two links that turn a plan into
 * plan-vs-actual: the client (tractionClientId) and its real campaigns
 * (linkedCampaignIds). A PUT that omits them keeps whatever is set in Traction.
 */

import "server-only";
import { z } from "zod";
import { kpis, sumInsights, type InsightLike } from "@/lib/metrics";
import { APP_URL, fail, type ApiCaller } from "@/lib/api/http";
import { epochToDate, firestoreTimestamp, optionalText, parseKpiTarget } from "@/lib/api/sync/firestore";
import type { SyncContext, SyncResource } from "@/lib/api/sync/resource";
import { applyCreateFollowUps } from "@/lib/commands/queue";
import { computePacing, type Pacing } from "@/lib/pacing";

// ---------- Firestore document (exact keys used by Android + Web) ----------

export const ProjectDoc = z.object({
  userId: z.string().optional(), // ignored: the API key decides the owner
  title: z.string().trim().min(1).max(120),
  scope: z.enum(["MEDIA_ONLY", "CRM_ONLY", "HYBRID"]),
  status: z.enum(["DRAFT", "QA", "READY", "LIVE", "DONE"]),
  priority: z.enum(["FOCUS", "NORMAL", "LATER"]).default("NORMAL"),
  channels: z.array(z.string().trim().min(1).max(60)).max(12).default([]),
  lifecycleStage: z.enum(["", "ONBOARDING", "ACTIVATION", "RETENTION", "UPSELL", "WINBACK"]).default(""),
  audienceOrTrigger: optionalText(300),
  launchDateEpochMs: z.number().min(0).nullish(),
  /** Optional last day of the flight. Older app versions don't send it. */
  endDateEpochMs: z.number().min(0).nullish(),
  plannedBudget: z.number().min(0).nullish(),
  actualSpend: z.number().min(0).nullish(),
  kpiMetric: optionalText(40),
  kpiTarget: optionalText(40),
  utmBaseUrl: optionalText(300),
  utmSource: optionalText(80),
  utmMedium: optionalText(80),
  utmCampaign: optionalText(120),
  utmContent: optionalText(120),
  checklist: z
    .array(
      z.object({
        id: z.string().min(1).max(100),
        label: z.string().trim().min(1).max(300),
        category: z.string().max(60).default(""),
        done: z.boolean(),
      }),
    )
    .max(30)
    .default([]),
  notes: optionalText(2000),
  createdAt: firestoreTimestamp,
  updatedAt: firestoreTimestamp,
  // Traction-only extras (not stored in Firestore). Omit to keep Traction's values.
  tractionClientId: z.uuid().nullish(),
  linkedCampaignIds: z.array(z.string().regex(/^\d{1,30}$/, "Platform campaign ids are numeric")).max(50).optional(),
}).refine((d) => !d.endDateEpochMs || !d.launchDateEpochMs || d.endDateEpochMs >= d.launchDateEpochMs, {
  message: "endDateEpochMs must be on or after launchDateEpochMs",
  path: ["endDateEpochMs"],
});

type ProjectInput = z.output<typeof ProjectDoc>;

export interface LaunchRow {
  id: string;
  external_id: string;
  client_id: string | null;
  linked_campaign_ids: string[];
  title: string;
  scope: "MEDIA_ONLY" | "CRM_ONLY" | "HYBRID";
  status: "DRAFT" | "QA" | "READY" | "LIVE" | "DONE";
  priority: "FOCUS" | "NORMAL" | "LATER";
  channels: string[];
  lifecycle_stage: string | null;
  audience_or_trigger: string | null;
  launch_at: string | null;
  launch_date: string | null;
  end_at: string | null;
  end_date: string | null;
  planned_budget: number | string | null;
  actual_spend: number | string | null;
  kpi_metric: string | null;
  kpi_target: string | null;
  kpi_target_value: number | string | null;
  utm_base_url: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  checklist: { id: string; label: string; category: string; done: boolean }[];
  notes: string | null;
  source_updated_at: string | null;
  synced_at: string;
  clients: { id: string; name: string; currency: string } | null;
}

const COLUMNS =
  "id, external_id, client_id, linked_campaign_ids, title, scope, status, priority, channels, lifecycle_stage, audience_or_trigger, launch_at, launch_date, end_at, end_date, planned_budget, actual_spend, kpi_metric, kpi_target, kpi_target_value, utm_base_url, utm_source, utm_medium, utm_campaign, utm_content, checklist, notes, source_updated_at, synced_at, clients(id, name, currency)";

function toRow(ownerId: string, externalId: string, d: ProjectInput) {
  const launch = epochToDate(d.launchDateEpochMs);
  const end = epochToDate(d.endDateEpochMs);
  const row: Record<string, unknown> = {
    owner_id: ownerId,
    source: "traction_launch",
    external_id: externalId,
    title: d.title,
    scope: d.scope,
    status: d.status,
    priority: d.priority,
    channels: d.channels,
    lifecycle_stage: d.lifecycleStage || null,
    audience_or_trigger: d.audienceOrTrigger,
    launch_at: launch.at,
    launch_date: launch.date,
    planned_budget: d.plannedBudget ?? null,
    actual_spend: d.actualSpend ?? null,
    kpi_metric: d.kpiMetric,
    kpi_target: d.kpiTarget,
    kpi_target_value: parseKpiTarget(d.kpiTarget),
    utm_base_url: d.utmBaseUrl,
    utm_source: d.utmSource,
    utm_medium: d.utmMedium,
    utm_campaign: d.utmCampaign,
    utm_content: d.utmContent,
    checklist: d.checklist,
    notes: d.notes,
    source_created_at: d.createdAt,
    source_updated_at: d.updatedAt,
    synced_at: new Date().toISOString(),
  };
  // An app version without the End date field omits the key: keep what another app set.
  if (d.endDateEpochMs !== undefined) {
    row.end_at = end.at;
    row.end_date = end.date;
  }
  if (d.tractionClientId !== undefined) row.client_id = d.tractionClientId;
  if (d.linkedCampaignIds !== undefined) row.linked_campaign_ids = d.linkedCampaignIds;
  return row;
}

/** Links must point at the key owner's own client and that client's campaigns. */
async function validate(caller: ApiCaller, d: ProjectInput, externalId: string) {
  if (d.tractionClientId) {
    const { data: client } = await caller.db
      .from("clients")
      .select("id, ad_accounts(id)")
      .eq("id", d.tractionClientId)
      .eq("owner_id", caller.ownerId)
      .maybeSingle();
    if (!client) return fail(422, "unknown_client", "tractionClientId is not a client in this workspace.");
    if (d.linkedCampaignIds?.length) {
      const { data: found } = await caller.db
        .from("campaigns")
        .select("external_id")
        .in("ad_account_id", client.ad_accounts.map((a: { id: string }) => a.id))
        .in("external_id", d.linkedCampaignIds);
      const known = new Set((found ?? []).map((c) => c.external_id));
      const missing = d.linkedCampaignIds.filter((id) => !known.has(id));
      if (missing.length) return fail(422, "unknown_campaigns", `Not campaigns of this client: ${missing.join(", ")}`);
    }
  } else if (d.linkedCampaignIds?.length && d.tractionClientId === undefined) {
    const { data: existing } = await caller.db
      .from("launch_projects")
      .select("client_id")
      .eq("owner_id", caller.ownerId)
      .eq("external_id", externalId)
      .maybeSingle();
    if (!existing?.client_id) return fail(422, "client_required", "Send tractionClientId together with linkedCampaignIds.");
  }
  return null;
}

// ---------- Derived values ----------

const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));

/** Share of checklist items done, 0..1 (null when there is no checklist). */
export const readiness = (checklist: LaunchRow["checklist"]) =>
  checklist.length ? checklist.filter((c) => c.done).length / checklist.length : null;

/** Full tracking link from the UTM fields, or null without a valid base URL. */
export function utmUrl(l: Pick<LaunchRow, "utm_base_url" | "utm_source" | "utm_medium" | "utm_campaign" | "utm_content">) {
  if (!l.utm_base_url) return null;
  try {
    const url = new URL(l.utm_base_url);
    const pairs = { source: l.utm_source, medium: l.utm_medium, campaign: l.utm_campaign, content: l.utm_content };
    for (const [k, v] of Object.entries(pairs)) if (v) url.searchParams.set(`utm_${k}`, v);
    return url.toString();
  } catch {
    return null;
  }
}

/** Planner KPI name -> Traction metric. Unknown names are reported as not tracked rather than guessed. */
function kpiKey(metric: string | null) {
  const m = (metric ?? "").toUpperCase().replace(/[^A-Z]/g, "");
  const map: Record<string, "roas" | "cpa" | "cpl" | "ctr" | "cpc" | "cpm" | "cvr"> = {
    ROAS: "roas",
    CPA: "cpa",
    COSTPERPURCHASE: "cpa",
    CPL: "cpl",
    COSTPERLEAD: "cpl",
    CTR: "ctr",
    CPC: "cpc",
    CPM: "cpm",
    CONVRATE: "cvr",
    CONVERSIONRATE: "cvr",
    CVR: "cvr",
  };
  return map[m] ?? null;
}
const LOWER_IS_BETTER = new Set(["cpa", "cpl", "cpc", "cpm"]);

type KpiStatus = "on_track" | "at_risk" | "off_track" | "no_target" | "no_data" | "not_tracked";

function kpiStatus(metric: string | null, target: number | null, totals: ReturnType<typeof sumInsights>) {
  const key = kpiKey(metric);
  if (!metric) return null;
  if (!key) return { metric, actual: null, target, status: "not_tracked" as KpiStatus };
  const actual = kpis(totals)[key];
  let status: KpiStatus = "no_target";
  if (target) {
    if (actual === null) status = "no_data";
    else {
      const ratio = LOWER_IS_BETTER.has(key) ? actual / target : target / actual;
      status = ratio <= 1 ? "on_track" : ratio <= 1.2 ? "at_risk" : "off_track";
    }
  }
  return { metric, actual: actual === null ? null : Math.round(actual * 10000) / 10000, target, status };
}

/**
 * Live plan-vs-actual and budget pacing from linked Traction campaigns.
 * Live window: launch date (if passed) or the last 30 days (if undated) through today;
 * future launches get null. Pacing: see lib/pacing.ts. One query per client.
 */
async function livePerformance(ctx: SyncContext, launches: LaunchRow[]) {
  const live = new Map<string, unknown>();
  const pacing = new Map<string, Pacing | null>();
  const today = new Date().toISOString().slice(0, 10);
  const fallback = new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10);
  const linked = launches.filter((l) => l.client_id && l.linked_campaign_ids.length);
  if (!linked.length) return { live, pacing };

  const clientIds = [...new Set(linked.map((l) => l.client_id!))];
  const { data: accounts } = await ctx.db
    .from("ad_accounts")
    .select("id, client_id, clients!inner(owner_id)")
    .in("client_id", clientIds)
    .eq("clients.owner_id", ctx.ownerId);

  for (const clientId of clientIds) {
    const accountIds = (accounts ?? []).filter((a) => a.client_id === clientId).map((a) => a.id);
    const windows = linked
      .filter((l) => l.client_id === clientId)
      .map((l) => ({ l, since: l.launch_date ? (l.launch_date <= today ? l.launch_date : null) : fallback }));
    const earliest = windows.map((w) => w.since).filter((s): s is string => !!s).sort()[0];

    type Row = InsightLike & { entity_external_id: string; date: string };
    let rows: Row[] = [];
    if (accountIds.length && earliest) {
      const { data } = await ctx.db
        .from("daily_insights")
        .select("entity_external_id, date, spend, impressions, clicks, link_clicks, purchases, purchase_value, leads")
        .eq("level", "campaign")
        .in("ad_account_id", accountIds)
        .gte("date", earliest)
        .lte("date", today)
        .limit(20000);
      rows = (data ?? []) as Row[];
    }

    for (const { l, since } of windows) {
      const ids = new Set(l.linked_campaign_ids);
      const mine = rows.filter((r) => ids.has(r.entity_external_id));
      const planned = num(l.planned_budget);
      pacing.set(
        l.id,
        computePacing({
          plannedBudget: planned,
          launchDate: l.launch_date,
          endDate: l.end_date,
          currency: l.clients?.currency ?? "USD",
          daily: mine.map((r) => ({ date: r.date, spend: Number(r.spend) })),
        }),
      );
      if (!since) continue;
      const totals = sumInsights(mine.filter((r) => r.date >= since));
      const k = kpis(totals);
      live.set(l.id, {
        since,
        until: today,
        spend: Math.round(totals.spend * 100) / 100,
        revenue: Math.round(totals.purchaseValue * 100) / 100,
        purchases: totals.purchases,
        leads: totals.leads,
        roas: k.roas === null ? null : Math.round(k.roas * 1000) / 1000,
        cpa: k.cpa === null ? null : Math.round(k.cpa * 100) / 100,
        budget_used: planned ? Math.round((totals.spend / planned) * 10000) / 10000 : null,
        kpi: kpiStatus(l.kpi_metric, num(l.kpi_target_value), totals),
      });
    }
  }
  return { live, pacing };
}

/** Totals of the planner's own performance log (CSV uploads + manual entries) per launch. */
async function loggedPerformance(ctx: SyncContext, launches: LaunchRow[]) {
  const out = new Map<string, unknown>();
  if (!launches.length) return out;
  const { data } = await ctx.db
    .from("performance_entries")
    .select("launch_external_id, spend, revenue, impressions, clicks, conversions")
    .eq("owner_id", ctx.ownerId)
    .in("launch_external_id", launches.map((l) => l.external_id));
  const sums = new Map<string, { entries: number; spend: number; revenue: number; impressions: number; clicks: number; conversions: number }>();
  for (const e of data ?? []) {
    const s = sums.get(e.launch_external_id) ?? { entries: 0, spend: 0, revenue: 0, impressions: 0, clicks: 0, conversions: 0 };
    s.entries++;
    s.spend += Number(e.spend);
    s.revenue += Number(e.revenue);
    s.impressions += Number(e.impressions);
    s.clicks += Number(e.clicks);
    s.conversions += Number(e.conversions);
    sums.set(e.launch_external_id, s);
  }
  for (const [id, s] of sums) {
    out.set(id, {
      ...s,
      roas: s.spend ? Math.round((s.revenue / s.spend) * 1000) / 1000 : null,
      cpa: s.conversions ? Math.round((s.spend / s.conversions) * 100) / 100 : null,
      ctr: s.impressions ? Math.round((s.clicks / s.impressions) * 100000) / 100000 : null,
    });
  }
  return out;
}

async function briefCounts(ctx: SyncContext, launches: LaunchRow[]) {
  const out = new Map<string, number>();
  if (!launches.length) return out;
  const { data } = await ctx.db
    .from("creative_briefs")
    .select("launch_external_id")
    .eq("owner_id", ctx.ownerId)
    .in("launch_external_id", launches.map((l) => l.external_id));
  for (const b of data ?? []) out.set(b.launch_external_id, (out.get(b.launch_external_id) ?? 0) + 1);
  return out;
}

/** Public response shape (also used by the Traction UI). */
export async function serializeLaunches(rows: LaunchRow[], ctx: SyncContext) {
  const [{ live, pacing }, logged, briefs] = await Promise.all([livePerformance(ctx, rows), loggedPerformance(ctx, rows), briefCounts(ctx, rows)]);
  return rows.map((l) => {
    const r = readiness(l.checklist);
    return {
      id: l.external_id,
      traction_id: l.id,
      title: l.title,
      scope: l.scope,
      status: l.status,
      priority: l.priority,
      channels: l.channels,
      lifecycle_stage: l.lifecycle_stage,
      audience_or_trigger: l.audience_or_trigger,
      launch_date: l.launch_date,
      launch_at: l.launch_at,
      end_date: l.end_date,
      end_at: l.end_at,
      planned_budget: num(l.planned_budget),
      actual_spend: num(l.actual_spend),
      currency: l.clients?.currency ?? null,
      kpi_metric: l.kpi_metric,
      kpi_target: l.kpi_target,
      kpi_target_value: num(l.kpi_target_value),
      utm: {
        base_url: l.utm_base_url,
        source: l.utm_source,
        medium: l.utm_medium,
        campaign: l.utm_campaign,
        content: l.utm_content,
      },
      utm_url: utmUrl(l),
      checklist: l.checklist,
      readiness: r === null ? null : Math.round(r * 1000) / 1000,
      notes: l.notes,
      traction_client: l.clients ? { id: l.clients.id, name: l.clients.name, currency: l.clients.currency } : null,
      linked_campaign_ids: l.linked_campaign_ids,
      live_performance: live.get(l.id) ?? null,
      pacing: pacing.get(l.id) ?? null,
      logged_performance: logged.get(l.external_id) ?? null,
      creative_briefs: briefs.get(l.external_id) ?? 0,
      source_updated_at: l.source_updated_at,
      synced_at: l.synced_at,
      traction_url: `${APP_URL}/launches/${l.id}`,
    };
  });
}

export type Launch = Awaited<ReturnType<typeof serializeLaunches>>[number];

export const launchesResource: SyncResource<typeof ProjectDoc, Launch> = {
  label: "launch plan",
  table: "launch_projects",
  columns: COLUMNS,
  schema: ProjectDoc,
  toRow,
  validate,
  serialize: serializeLaunches,
  filter: (q, p) => {
    if (p.get("client_id")) q = q.eq("client_id", p.get("client_id"));
    for (const key of ["scope", "status", "priority"]) if (p.get(key)) q = q.eq(key, p.get(key)!.toUpperCase());
    return q;
  },
  order: { column: "launch_date", ascending: true },
  // Plans created from Traction get the client link chosen when they were queued
  afterWrite: (ctx, ids) => applyCreateFollowUps(ctx.db, ctx.ownerId, ids),
};

export const LAUNCH_COLUMNS = COLUMNS;

/**
 * Launch plans synced from Traction Launch.
 *
 * Contract:
 * - Traction Launch owns plan content (title, dates, checklist, UTMs...). It sends the
 *   whole project on every save with PUT /api/v1/launches/{external_id} (idempotent upsert).
 * - Traction owns the two link fields (client + linked campaigns). Launch may set them too:
 *   if a PUT includes `traction_client_id` / `linked_campaign_ids`, they are written;
 *   if they are omitted, Traction's current values are kept.
 * - Performance (actual spend, KPI actual) is computed by Traction from linked campaigns
 *   and returned on every read, so Launch can show plan vs actual.
 */

import "server-only";
import { z } from "zod";
import { kpis, sumInsights, type InsightLike } from "@/lib/metrics";
import type { ApiCaller } from "@/lib/api/http";

// ---------- Input validation (what Traction Launch sends) ----------

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

export const LaunchInput = z.object({
  title: z.string().trim().min(1).max(200),
  track: z.enum(["PAID", "CRM"]),
  status: z.enum(["DRAFT", "QA", "READY", "LIVE", "COMPLETED"]).default("DRAFT"),
  channels: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  lifecycle_stage: z.enum(["ONBOARDING", "ACTIVATION", "RETENTION", "UPSELL", "WINBACK"]).nullish(),
  audience_or_trigger: z.string().max(2000).nullish(),
  launch_date: isoDate.nullish(),
  planned_budget: z.number().nonnegative().nullish(),
  actual_spend_manual: z.number().nonnegative().nullish(),
  currency: z.string().length(3).toUpperCase().nullish(),
  kpi_metric: z.string().trim().max(40).nullish(),
  kpi_target: z.number().nullish(),
  utm: z
    .object({
      base_url: z.string().max(2000).nullish(),
      source: z.string().max(200).nullish(),
      medium: z.string().max(200).nullish(),
      campaign: z.string().max(200).nullish(),
      content: z.string().max(200).nullish(),
      term: z.string().max(200).nullish(),
    })
    .nullish(),
  checklist: z
    .array(
      z.object({
        id: z.string().min(1).max(100),
        label: z.string().trim().min(1).max(300),
        category: z.string().max(60).nullish(),
        completed: z.boolean(),
      }),
    )
    .max(200)
    .default([]),
  notes: z.string().max(20000).nullish(),
  // Optional links (omit to keep whatever is set in Traction)
  traction_client_id: z.uuid().nullish(),
  linked_campaign_ids: z.array(z.string().regex(/^\d{1,30}$/, "Platform campaign ids are numeric")).max(50).optional(),
  created_at: z.iso.datetime({ offset: true }).nullish(),
  updated_at: z.iso.datetime({ offset: true }).nullish(),
});

export type LaunchInput = z.infer<typeof LaunchInput>;

/** external_id = the project's id in Traction Launch (e.g. Firestore doc id). */
export const EXTERNAL_ID = /^[A-Za-z0-9_-]{1,128}$/;

/** Builds the DB row for an upsert, keeping Traction-owned links when Launch omits them. */
export function toRow(ownerId: string, externalId: string, input: LaunchInput) {
  const row: Record<string, unknown> = {
    owner_id: ownerId,
    source: "traction_launch",
    external_id: externalId,
    title: input.title,
    track: input.track,
    status: input.status,
    channels: input.channels,
    lifecycle_stage: input.track === "CRM" ? (input.lifecycle_stage ?? null) : null,
    audience_or_trigger: input.audience_or_trigger ?? null,
    launch_date: input.launch_date ?? null,
    planned_budget: input.planned_budget ?? null,
    actual_spend_manual: input.actual_spend_manual ?? null,
    currency: input.currency ?? null,
    kpi_metric: input.kpi_metric ?? null,
    kpi_target: input.kpi_target ?? null,
    utm: input.utm ?? null,
    checklist: input.checklist,
    notes: input.notes ?? null,
    source_created_at: input.created_at ?? null,
    source_updated_at: input.updated_at ?? null,
    synced_at: new Date().toISOString(),
  };
  if (input.traction_client_id !== undefined) row.client_id = input.traction_client_id;
  if (input.linked_campaign_ids !== undefined) row.linked_campaign_ids = input.linked_campaign_ids;
  return row;
}

// ---------- Output (what Traction returns) ----------

export interface LaunchRow {
  id: string;
  external_id: string;
  client_id: string | null;
  title: string;
  track: "PAID" | "CRM";
  status: "DRAFT" | "QA" | "READY" | "LIVE" | "COMPLETED";
  channels: string[];
  lifecycle_stage: string | null;
  audience_or_trigger: string | null;
  launch_date: string | null;
  planned_budget: number | string | null;
  actual_spend_manual: number | string | null;
  currency: string | null;
  kpi_metric: string | null;
  kpi_target: number | string | null;
  utm: Record<string, string | null> | null;
  checklist: { id: string; label: string; category?: string | null; completed: boolean }[];
  notes: string | null;
  linked_campaign_ids: string[];
  source_updated_at: string | null;
  synced_at: string;
  updated_at: string;
  clients?: { name: string; currency: string } | null;
}

export const LAUNCH_COLUMNS =
  "id, external_id, client_id, title, track, status, channels, lifecycle_stage, audience_or_trigger, launch_date, planned_budget, actual_spend_manual, currency, kpi_metric, kpi_target, utm, checklist, notes, linked_campaign_ids, source_updated_at, synced_at, updated_at, clients(name, currency)";

const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));

/** Share of checklist items done, 0..1 (null when the checklist is empty). */
export const readiness = (l: Pick<LaunchRow, "checklist">) =>
  l.checklist.length ? l.checklist.filter((c) => c.completed).length / l.checklist.length : null;

/** Full tracking URL from the UTM fields, or null if there's no base URL. */
export function utmUrl(utm: LaunchRow["utm"]) {
  if (!utm?.base_url) return null;
  try {
    const url = new URL(utm.base_url);
    for (const k of ["source", "medium", "campaign", "content", "term"]) {
      const v = utm[k];
      if (v) url.searchParams.set(`utm_${k}`, v);
    }
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Maps a planner KPI name to Traction's metric. Unknown names return null
 * (shown as "not tracked" instead of guessing).
 */
function kpiKey(metric: string | null) {
  const m = (metric ?? "").toUpperCase().replace(/[^A-Z]/g, "");
  if (m === "ROAS") return "roas" as const;
  if (m === "CPA" || m === "COSTPERPURCHASE") return "cpa" as const;
  if (m === "CPL" || m === "COSTPERLEAD") return "cpl" as const;
  if (m === "CTR") return "ctr" as const;
  if (m === "CPC") return "cpc" as const;
  if (m === "CPM") return "cpm" as const;
  if (m === "CONVRATE" || m === "CONVERSIONRATE" || m === "CVR") return "cvr" as const;
  return null;
}
const LOWER_IS_BETTER = new Set(["cpa", "cpl", "cpc", "cpm"]);

export interface LaunchPerformance {
  since: string;
  until: string;
  linked_campaigns: number;
  actual_spend: number;
  budget_used: number | null;
  kpi: { metric: string; actual: number | null; target: number | null; status: "on_track" | "at_risk" | "off_track" | "no_target" | "no_data" } | null;
}

/**
 * Plan vs actual for launches linked to a client and campaigns. Window is the
 * launch date (or 30 days ago if none) through today. Future launches return null.
 * One query per client, not per launch.
 */
export async function launchPerformance(db: ApiCaller["db"], ownerId: string, launches: LaunchRow[]) {
  const out = new Map<string, LaunchPerformance | null>();
  const today = new Date().toISOString().slice(0, 10);
  const fallbackSince = new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10);

  const linked = launches.filter((l) => l.client_id && l.linked_campaign_ids.length);
  for (const l of launches) out.set(l.id, null);
  if (!linked.length) return out;

  // Ad accounts per client, owner-checked
  const clientIds = [...new Set(linked.map((l) => l.client_id!))];
  const { data: accounts } = await db
    .from("ad_accounts")
    .select("id, client_id, clients!inner(owner_id)")
    .in("client_id", clientIds)
    .eq("clients.owner_id", ownerId);
  const accountsByClient = new Map<string, string[]>();
  for (const a of accounts ?? []) accountsByClient.set(a.client_id, [...(accountsByClient.get(a.client_id) ?? []), a.id]);

  for (const clientId of clientIds) {
    const accountIds = accountsByClient.get(clientId) ?? [];
    const mine = linked.filter((l) => l.client_id === clientId);
    if (!accountIds.length) continue;
    // One query covering the earliest window needed for this client
    // Window start: the launch date if it has passed, the last 30 days if undated, none if still in the future
    const windows = mine.map((l) => ({
      l,
      since: l.launch_date ? (l.launch_date <= today ? l.launch_date : null) : fallbackSince,
    }));
    const earliest = windows.map((w) => w.since).filter(Boolean).sort()[0] as string | undefined;
    if (!earliest) continue;
    // Campaign-level daily rows (per campaign and day), so each launch can sum its own campaigns from its own date
    const { data: rows } = await db
      .from("daily_insights")
      .select("entity_external_id, date, spend, impressions, clicks, link_clicks, purchases, purchase_value, leads")
      .eq("level", "campaign")
      .in("ad_account_id", accountIds)
      .gte("date", earliest)
      .lte("date", today)
      .limit(10000);

    for (const { l, since } of windows) {
      if (!since) continue; // launch is in the future
      const ids = new Set(l.linked_campaign_ids);
      const t = sumInsights(((rows ?? []) as (InsightLike & { entity_external_id: string; date: string })[]).filter((r) => ids.has(r.entity_external_id) && r.date >= since));
      const k = kpis(t);
      const key = kpiKey(l.kpi_metric);
      const target = num(l.kpi_target);
      const actual = key ? k[key] : null;
      let status: NonNullable<LaunchPerformance["kpi"]>["status"] = "no_target";
      if (key && target) {
        if (actual === null) status = "no_data";
        else {
          const ratio = LOWER_IS_BETTER.has(key) ? actual / target : target / actual;
          status = ratio <= 1 ? "on_track" : ratio <= 1.2 ? "at_risk" : "off_track";
        }
      }
      const planned = num(l.planned_budget);
      out.set(l.id, {
        since,
        until: today,
        linked_campaigns: l.linked_campaign_ids.length,
        actual_spend: Math.round(t.spend * 100) / 100,
        budget_used: planned ? Math.round((t.spend / planned) * 10000) / 10000 : null,
        kpi: l.kpi_metric ? { metric: l.kpi_metric, actual: actual === null ? null : Math.round(actual * 10000) / 10000, target, status: key ? status : "no_data" } : null,
      });
    }
  }
  return out;
}

/** Public shape of a launch plan, with Traction's computed fields. */
export function serializeLaunch(l: LaunchRow, perf: LaunchPerformance | null) {
  const r = readiness(l);
  return {
    id: l.id,
    external_id: l.external_id,
    title: l.title,
    track: l.track,
    status: l.status,
    channels: l.channels,
    lifecycle_stage: l.lifecycle_stage,
    audience_or_trigger: l.audience_or_trigger,
    launch_date: l.launch_date,
    planned_budget: num(l.planned_budget),
    actual_spend_manual: num(l.actual_spend_manual),
    currency: l.currency ?? l.clients?.currency ?? null,
    kpi_metric: l.kpi_metric,
    kpi_target: num(l.kpi_target),
    utm: l.utm,
    utm_url: utmUrl(l.utm),
    checklist: l.checklist,
    readiness: r === null ? null : Math.round(r * 1000) / 1000,
    notes: l.notes,
    traction_client_id: l.client_id,
    traction_client_name: l.clients?.name ?? null,
    linked_campaign_ids: l.linked_campaign_ids,
    performance: perf,
    source_updated_at: l.source_updated_at,
    synced_at: l.synced_at,
    traction_url: `/launches/${l.id}`,
  };
}

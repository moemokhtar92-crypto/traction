/**
 * Creative briefs: Firestore /users/{uid}/creativeBriefs/{briefId} <-> creative_briefs.
 *
 * Traction-owned link: linkedAdIds, the real platform ads produced from a brief.
 * Once linked, responses include those ads' lifetime results (spend, CTR, hook and
 * hold rate, CPA, ROAS), so a brief marked WINNER can be checked against real data.
 */

import "server-only";
import { z } from "zod";
import { kpis, sumInsights, type InsightLike } from "@/lib/metrics";
import { fail, type ApiCaller } from "@/lib/api/http";
import { firestoreTimestamp, optionalText } from "@/lib/api/sync/firestore";
import type { SyncContext, SyncResource } from "@/lib/api/sync/resource";

export const CreativeBriefDoc = z.object({
  userId: z.string().optional(),
  projectId: optionalText(128), // "" = standalone brief
  platform: z.enum(["META", "TIKTOK", "GOOGLE", "YOUTUBE", "LINKEDIN"]),
  title: z.string().trim().min(1).max(120),
  format: optionalText(60),
  angle: optionalText(80),
  targetPersona: optionalText(200),
  hook: optionalText(400),
  bodyScript: optionalText(2000),
  cta: optionalText(120),
  status: z.enum(["IDEA", "SCRIPTING", "PRODUCTION", "TESTING", "WINNER"]),
  createdAt: firestoreTimestamp,
  updatedAt: firestoreTimestamp,
  // Traction-only extra. Omit to keep Traction's value.
  linkedAdIds: z.array(z.string().regex(/^\d{1,30}$/, "Platform ad ids are numeric")).max(50).optional(),
});

type BriefInput = z.output<typeof CreativeBriefDoc>;

export interface BriefRow {
  id: string;
  external_id: string;
  launch_external_id: string | null;
  linked_ad_ids: string[];
  platform: string;
  title: string;
  format: string | null;
  angle: string | null;
  target_persona: string | null;
  hook: string | null;
  body_script: string | null;
  cta: string | null;
  status: string;
  source_updated_at: string | null;
  synced_at: string;
}

function toRow(ownerId: string, externalId: string, d: BriefInput) {
  const row: Record<string, unknown> = {
    owner_id: ownerId,
    source: "traction_launch",
    external_id: externalId,
    launch_external_id: d.projectId,
    platform: d.platform,
    title: d.title,
    format: d.format,
    angle: d.angle,
    target_persona: d.targetPersona,
    hook: d.hook,
    body_script: d.bodyScript,
    cta: d.cta,
    status: d.status,
    source_created_at: d.createdAt,
    source_updated_at: d.updatedAt,
    synced_at: new Date().toISOString(),
  };
  if (d.linkedAdIds !== undefined) row.linked_ad_ids = d.linkedAdIds;
  return row;
}

/** Ad ids of all the owner's ad accounts, to scope ad lookups. */
async function ownerAccountIds(ctx: SyncContext) {
  const { data } = await ctx.db.from("ad_accounts").select("id, clients!inner(owner_id)").eq("clients.owner_id", ctx.ownerId);
  return (data ?? []).map((a) => a.id as string);
}

async function validate(caller: ApiCaller, d: BriefInput) {
  if (!d.linkedAdIds?.length) return null;
  const accounts = await ownerAccountIds({ db: caller.db, ownerId: caller.ownerId });
  const { data } = await caller.db.from("ads").select("external_id").in("ad_account_id", accounts).in("external_id", d.linkedAdIds);
  const known = new Set((data ?? []).map((a) => a.external_id));
  const missing = d.linkedAdIds.filter((id) => !known.has(id));
  return missing.length ? fail(422, "unknown_ads", `Not ads in this workspace: ${missing.join(", ")}`) : null;
}

/** Lifetime results of each brief's linked ads (all synced history). */
async function adResults(ctx: SyncContext, rows: BriefRow[]) {
  const out = new Map<string, unknown>();
  const adIds = [...new Set(rows.flatMap((r) => r.linked_ad_ids))];
  if (!adIds.length) return out;
  const accounts = await ownerAccountIds(ctx);
  const { data } = await ctx.db
    .from("daily_insights")
    .select("entity_external_id, spend, impressions, clicks, link_clicks, purchases, purchase_value, leads, video_views, thruplays")
    .eq("level", "ad")
    .in("ad_account_id", accounts)
    .in("entity_external_id", adIds)
    .limit(20000);
  type Row = InsightLike & { entity_external_id: string };
  for (const b of rows) {
    if (!b.linked_ad_ids.length) continue;
    const ids = new Set(b.linked_ad_ids);
    const k = kpis(sumInsights(((data ?? []) as Row[]).filter((r) => ids.has(r.entity_external_id))));
    const r4 = (v: number | null) => (v === null ? null : Math.round(v * 10000) / 10000);
    out.set(b.id, {
      linked_ads: b.linked_ad_ids.length,
      spend: Math.round(k.spend * 100) / 100,
      impressions: k.impressions,
      ctr: r4(k.ctr),
      hook_rate: r4(k.hookRate),
      hold_rate: r4(k.holdRate),
      purchases: k.purchases,
      cpa: k.cpa === null ? null : Math.round(k.cpa * 100) / 100,
      roas: r4(k.roas),
      leads: k.leads,
      cpl: k.cpl === null ? null : Math.round(k.cpl * 100) / 100,
    });
  }
  return out;
}

export async function serializeBriefs(rows: BriefRow[], ctx: SyncContext) {
  const results = await adResults(ctx, rows);
  return rows.map((b) => ({
    id: b.external_id,
    traction_id: b.id,
    launch_id: b.launch_external_id,
    platform: b.platform,
    title: b.title,
    format: b.format,
    angle: b.angle,
    target_persona: b.target_persona,
    hook: b.hook,
    body_script: b.body_script,
    cta: b.cta,
    status: b.status,
    linked_ad_ids: b.linked_ad_ids,
    ad_results: results.get(b.id) ?? null,
    source_updated_at: b.source_updated_at,
    synced_at: b.synced_at,
  }));
}

export type CreativeBrief = Awaited<ReturnType<typeof serializeBriefs>>[number];

export const creativeBriefsResource: SyncResource<typeof CreativeBriefDoc, CreativeBrief> = {
  label: "creative brief",
  table: "creative_briefs",
  columns:
    "id, external_id, launch_external_id, linked_ad_ids, platform, title, format, angle, target_persona, hook, body_script, cta, status, source_updated_at, synced_at",
  schema: CreativeBriefDoc,
  toRow,
  validate,
  serialize: serializeBriefs,
  filter: (q, p) => {
    if (p.get("launch_id")) q = q.eq("launch_external_id", p.get("launch_id"));
    for (const key of ["platform", "status"]) if (p.get(key)) q = q.eq(key, p.get(key)!.toUpperCase());
    return q;
  },
  order: { column: "source_updated_at", ascending: false },
};

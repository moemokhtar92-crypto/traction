/**
 * Traction Launch data for the Traction UI (signed-in user, RLS applies).
 * Uses the same serializers as the public API, so the Launches screens in
 * Traction and the Traction Launch apps always show the same numbers.
 */

import "server-only";
import { createClient } from "@/lib/supabase/server";
import { LAUNCH_COLUMNS, serializeLaunches, type Launch, type LaunchRow } from "@/lib/api/sync/launches";
import { creativeBriefsResource, serializeBriefs, type BriefRow } from "@/lib/api/sync/creativeBriefs";
import { demoName, isDemo } from "@/lib/demo";
import { performanceEntriesResource, serializeEntries, type EntryRow } from "@/lib/api/sync/performanceEntries";

export type { Launch };

// ---------- Roadmap grouping (same buckets as Traction Launch) ----------

export type TimelineGroup = "attention" | "this_week" | "live" | "coming_up" | "done";

export const TIMELINE: { id: TimelineGroup; title: string; hint: string }[] = [
  { id: "attention", title: "Needs attention", hint: "Date passed, or launching within 3 days with the checklist under 80%" },
  { id: "this_week", title: "Launching this week", hint: "Next 7 days" },
  { id: "live", title: "Live right now", hint: "" },
  { id: "coming_up", title: "Coming up", hint: "Later, or no date yet" },
  { id: "done", title: "Completed", hint: "" },
];

export const CRM_STAGES = ["ONBOARDING", "ACTIVATION", "RETENTION", "UPSELL", "WINBACK"] as const;

const daysUntil = (date: string, today: string) =>
  Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);

/** Timeline bucket for a plan. */
export function timelineGroup(l: Launch, today = new Date().toISOString().slice(0, 10)): TimelineGroup {
  if (l.status === "DONE") return "done";
  if (l.status === "LIVE") return "live";
  if (!l.launch_date) return "coming_up";
  const d = daysUntil(l.launch_date, today);
  if (d < 0 || (d <= 3 && (l.readiness ?? 0) < 0.8)) return "attention";
  if (d <= 7) return "this_week";
  return "coming_up";
}

// ---------- Loaders ----------

async function session() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user ? { db: supabase, ownerId: user.id } : null;
}

/** Launch plans, optionally filtered by client or scope. */
export async function getLaunches(filters: { clientId?: string; scope?: string } = {}) {
  const ctx = await session();
  if (!ctx) return [];
  let q = ctx.db.from("launch_projects").select(LAUNCH_COLUMNS).order("launch_date", { ascending: true, nullsFirst: false });
  if (filters.clientId) q = q.eq("client_id", filters.clientId);
  if (filters.scope && ["MEDIA_ONLY", "CRM_ONLY", "HYBRID"].includes(filters.scope)) q = q.eq("scope", filters.scope);
  const { data } = await q;
  return maskLaunches(await serializeLaunches((data ?? []) as unknown as LaunchRow[], ctx));
}

/** Demo mode: hide plan titles and client names (they often name the brand). */
async function maskLaunches(launches: Launch[]) {
  if (!(await isDemo())) return launches;
  return launches.map((l) => ({
    ...l,
    title: demoName.launch(l.id),
    notes: null,
    traction_client: l.traction_client ? { ...l.traction_client, name: demoName.client(l.traction_client.id) } : null,
  }));
}

/** One plan by its Traction id, with its creative briefs and logged performance. */
export async function getLaunchDetail(tractionId: string) {
  const ctx = await session();
  if (!ctx || !/^[0-9a-f-]{36}$/i.test(tractionId)) return null;
  const { data } = await ctx.db.from("launch_projects").select(LAUNCH_COLUMNS).eq("id", tractionId).maybeSingle();
  if (!data) return null;
  const [launch] = await maskLaunches(await serializeLaunches([data as unknown as LaunchRow], ctx));

  const [briefRows, entryRows] = await Promise.all([
    ctx.db.from("creative_briefs").select(creativeBriefsResource.columns).eq("launch_external_id", launch.id).order("source_updated_at", { ascending: false }),
    ctx.db.from("performance_entries").select(performanceEntriesResource.columns).eq("launch_external_id", launch.id).order("source_created_at", { ascending: false }),
  ]);
  const briefs = await serializeBriefs((briefRows.data ?? []) as unknown as BriefRow[], ctx);
  const demo = await isDemo();
  return {
    launch,
    briefs: demo ? briefs.map((b) => ({ ...b, title: demoName.brief(b.id), hook: "", body_script: "" })) : briefs,
    entries: await serializeEntries((entryRows.data ?? []) as unknown as EntryRow[]),
  };
}

/** Options for linking: the owner's clients, and the campaigns + ads of the selected client. */
export async function getLinkOptions(clientId: string | null) {
  const ctx = await session();
  if (!ctx) return { clients: [], campaigns: [], ads: [] };
  const { data: clients } = await ctx.db.from("clients").select("id, name").neq("status", "archived").order("name");
  if (!clientId) return { clients: clients ?? [], campaigns: [], ads: [] };
  const { data: accounts } = await ctx.db.from("ad_accounts").select("id").eq("client_id", clientId);
  const accountIds = (accounts ?? []).map((a) => a.id);
  const [campaigns, ads] = await Promise.all([
    ctx.db.from("campaigns").select("external_id, name, status").in("ad_account_id", accountIds).order("name"),
    ctx.db.from("ads").select("external_id, name, status, campaign_external_id, thumbnail_url").in("ad_account_id", accountIds).order("name"),
  ]);
  return { clients: clients ?? [], campaigns: campaigns.data ?? [], ads: ads.data ?? [] };
}

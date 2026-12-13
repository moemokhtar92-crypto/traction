"use server";

/**
 * Traction UI actions that send work to Traction Launch through the command inbox.
 * Each one validates with the same rules as the public API (src/lib/commands/payloads.ts)
 * and lands in the outbox until a Launch app applies it.
 */

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { enqueueCommand } from "@/lib/commands/queue";
import { newItemId } from "@/lib/commands/payloads";

/** Starter QA checklists for plans created from Traction (Launch seeds its own for Quick Capture). */
const CHECKLISTS: Record<string, { label: string; category: string }[]> = {
  MEDIA_ONLY: [
    { label: "Pixel / dataset firing on the site", category: "Tracking" },
    { label: "Conversion event verified in Events Manager", category: "Tracking" },
    { label: "UTMs on every ad", category: "Tracking" },
    { label: "Audiences built and exclusions set", category: "Targeting" },
    { label: "Creatives approved (all placements)", category: "Creative" },
    { label: "Budget, bid strategy and schedule set", category: "Setup" },
    { label: "Naming convention applied", category: "Setup" },
    { label: "Payment method active on the ad account", category: "Setup" },
  ],
  CRM_ONLY: [
    { label: "Segment / entry trigger defined", category: "Audience" },
    { label: "Suppression lists applied", category: "Audience" },
    { label: "Templates QA'd on mobile and desktop", category: "Content" },
    { label: "Links and UTMs tested", category: "Tracking" },
    { label: "Send time and frequency set", category: "Setup" },
    { label: "Seed / test send approved", category: "QA" },
  ],
  HYBRID: [
    { label: "Pixel / dataset firing on the site", category: "Tracking" },
    { label: "UTMs on every ad and message", category: "Tracking" },
    { label: "Audiences, segments and exclusions set", category: "Audience" },
    { label: "Creatives and templates approved", category: "Creative" },
    { label: "Paid and CRM send dates aligned", category: "Setup" },
    { label: "Budget and schedule set", category: "Setup" },
  ],
};

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (f: FormData, k: string) => {
  const v = str(f, k);
  return v === "" ? 0 : Number(v);
};

/** YYYY-MM-DD -> epoch ms at midday UTC, so the date reads the same in any nearby timezone. */
const dateToEpoch = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? Date.parse(`${d}T10:00:00Z`) : 0);

async function owner() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  return { supabase, ownerId: user.id };
}

async function queue(raw: unknown, returnTo: string) {
  const { supabase, ownerId } = await owner();
  const result = await enqueueCommand(supabase, ownerId, raw, "traction");
  if ("error" in result) redirect(`${returnTo}${returnTo.includes("?") ? "&" : "?"}error=${encodeURIComponent(result.error!)}`);
  revalidatePath("/launches", "layout");
}

/** New launch plan, created in Traction Launch and linked to the client here once it syncs back. */
export async function queueNewLaunchAction(formData: FormData) {
  const scope = str(formData, "scope") || "MEDIA_ONLY";
  const clientId = str(formData, "client_id");
  const useChecklist = formData.get("with_checklist") === "on";
  await queue(
    {
      collection: "projects",
      op: "create",
      note: "Created from Traction",
      payload: {
        title: str(formData, "title"),
        scope,
        status: "DRAFT",
        priority: str(formData, "priority") || "NORMAL",
        channels: formData.getAll("channels").map(String),
        lifecycleStage: scope === "MEDIA_ONLY" ? "" : str(formData, "lifecycle_stage"),
        audienceOrTrigger: str(formData, "audience"),
        launchDateEpochMs: dateToEpoch(str(formData, "launch_date")),
        ...(str(formData, "end_date") ? { endDateEpochMs: dateToEpoch(str(formData, "end_date")) } : {}),
        plannedBudget: num(formData, "planned_budget"),
        kpiMetric: str(formData, "kpi_metric"),
        kpiTarget: str(formData, "kpi_target"),
        utmBaseUrl: str(formData, "utm_base_url"),
        notes: str(formData, "notes"),
        checklist: useChecklist ? (CHECKLISTS[scope] ?? []).map((c) => ({ id: newItemId(), ...c, done: false })) : [],
      },
      traction_meta: clientId
        ? { link_client_id: clientId, link_campaign_ids: formData.getAll("campaign_ids").map(String) }
        : {},
    },
    "/launches/new",
  );
  redirect("/launches/outbox?queued=1");
}

/** Change status and/or priority of an existing plan. */
export async function queueLaunchUpdateAction(formData: FormData) {
  const launchId = str(formData, "launch_traction_id");
  const payload: Record<string, string> = {};
  if (str(formData, "status")) payload.status = str(formData, "status");
  if (str(formData, "priority")) payload.priority = str(formData, "priority");
  await queue(
    { collection: "projects", op: "update", target_id: str(formData, "target_id"), payload, note: "Changed in Traction" },
    `/launches/${launchId}`,
  );
  redirect(`/launches/${launchId}?queued=1`);
}

/** Add checklist items (one per line) to an existing plan. */
export async function queueChecklistItemsAction(formData: FormData) {
  const launchId = str(formData, "launch_traction_id");
  const category = str(formData, "category");
  const items = str(formData, "items")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((label) => ({ label, category }));
  await queue(
    { collection: "projects", op: "add_checklist_items", target_id: str(formData, "target_id"), payload: { items }, note: "Added from Traction" },
    `/launches/${launchId}`,
  );
  redirect(`/launches/${launchId}?queued=1`);
}

/** New creative brief attached to a plan. */
export async function queueBriefAction(formData: FormData) {
  const launchId = str(formData, "launch_traction_id");
  await queue(
    {
      collection: "creativeBriefs",
      op: "create",
      note: "Created from Traction",
      payload: {
        projectId: str(formData, "project_id"),
        platform: str(formData, "platform") || "META",
        title: str(formData, "title"),
        format: str(formData, "format"),
        angle: str(formData, "angle"),
        targetPersona: str(formData, "persona"),
        hook: str(formData, "hook"),
        bodyScript: str(formData, "body"),
        cta: str(formData, "cta"),
        status: "IDEA",
      },
    },
    `/launches/${launchId}`,
  );
  redirect(`/launches/${launchId}?queued=1#briefs`);
}

/** Cancel a command that no app has applied yet. */
export async function cancelCommandAction(formData: FormData) {
  const { supabase } = await owner();
  await supabase.from("launch_commands").update({ status: "cancelled" }).eq("id", str(formData, "id")).eq("status", "pending");
  revalidatePath("/launches/outbox");
}

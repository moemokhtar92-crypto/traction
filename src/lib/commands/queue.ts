/**
 * Command inbox operations shared by the Traction UI, the public API and the
 * Launch apps' claim/result flow. See supabase/migrations/0009_launch_commands.sql.
 */

import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeCommand } from "@/lib/commands/payloads";

/** A claim older than this is considered abandoned (app closed mid-way) and can be re-claimed. */
export const CLAIM_TIMEOUT_MS = 5 * 60 * 1000;

export const COMMAND_COLUMNS =
  "id, collection, op, target_id, payload, traction_meta, status, created_by, note, created_at, claimed_at, claimed_by, applied_at, result_id, error, expires_at";

export interface CommandRow {
  id: string;
  collection: string;
  op: string;
  target_id: string | null;
  payload: Record<string, unknown>;
  traction_meta: { link_client_id?: string; link_campaign_ids?: string[] };
  status: "pending" | "claimed" | "applied" | "failed" | "cancelled";
  created_by: string;
  note: string | null;
  created_at: string;
  claimed_at: string | null;
  claimed_by: string | null;
  applied_at: string | null;
  result_id: string | null;
  error: string | null;
  expires_at: string;
}

/** Public shape (traction_meta stays internal: it's Traction's follow-up, not the app's job). */
export const serializeCommand = (c: CommandRow) => ({
  id: c.id,
  collection: c.collection,
  op: c.op,
  target_id: c.target_id,
  payload: c.payload,
  note: c.note,
  created_by: c.created_by,
  status: c.status,
  created_at: c.created_at,
  claimed_at: c.claimed_at,
  claimed_by: c.claimed_by,
  applied_at: c.applied_at,
  result_id: c.result_id,
  error: c.error,
  expires_at: c.expires_at,
});

/** Validates and queues a command. Returns the row, or an error message. */
export async function enqueueCommand(db: SupabaseClient, ownerId: string, raw: unknown, createdBy: "traction" | "api" | "claude") {
  const n = normalizeCommand(raw);
  if (!n.ok) return { error: n.error } as const;
  // Links must point at the owner's own client
  if (n.value.traction_meta.link_client_id) {
    const { data } = await db.from("clients").select("id").eq("id", n.value.traction_meta.link_client_id).eq("owner_id", ownerId).maybeSingle();
    if (!data) return { error: "traction_meta.link_client_id: not a client in this workspace" } as const;
  }
  const { data, error } = await db
    .from("launch_commands")
    .insert({ owner_id: ownerId, created_by: createdBy, ...n.value })
    .select(COMMAND_COLUMNS)
    .single();
  if (error) throw new Error(error.message);
  return { command: data as CommandRow } as const;
}

/**
 * Applies Traction-side follow-ups once documents created by commands sync back:
 * links a new launch plan to the client/campaigns chosen when it was queued.
 * Only fills empty links, so it never overrides a link set later by hand.
 */
export async function applyCreateFollowUps(db: SupabaseClient, ownerId: string, externalIds: string[]) {
  if (!externalIds.length) return;
  const { data: cmds } = await db
    .from("launch_commands")
    .select("result_id, traction_meta")
    .eq("owner_id", ownerId)
    .eq("collection", "projects")
    .eq("op", "create")
    .eq("status", "applied")
    .in("result_id", externalIds);
  for (const c of cmds ?? []) {
    const meta = c.traction_meta as CommandRow["traction_meta"];
    if (!meta?.link_client_id) continue;
    await db
      .from("launch_projects")
      .update({ client_id: meta.link_client_id, linked_campaign_ids: meta.link_campaign_ids ?? [] })
      .eq("owner_id", ownerId)
      .eq("external_id", c.result_id)
      .is("client_id", null);
  }
}

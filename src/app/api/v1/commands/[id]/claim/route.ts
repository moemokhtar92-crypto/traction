/**
 * POST /api/v1/commands/{id}/claim   body: { "device": "android-pixel" } (optional label)
 * Atomically reserves a command for this device so Android and Web never both apply it.
 * 200 + the command when claimed; 409 already_claimed if another device holds a fresh claim
 * or it's no longer pending; 410 expired. A claim older than 5 minutes can be taken over.
 * (scope: launch:write)
 */
import { apiRoute, authenticate, fail, ok, preflight, requireScope } from "@/lib/api/http";
import { CLAIM_TIMEOUT_MS, COMMAND_COLUMNS, serializeCommand, type CommandRow } from "@/lib/commands/queue";

export const OPTIONS = preflight;

export const POST = apiRoute(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const caller = await authenticate(req);
  if (caller instanceof Response) return caller;
  const denied = requireScope(caller, "launch:write");
  if (denied) return denied;

  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { device?: unknown };
  const device = typeof body.device === "string" ? body.device.slice(0, 60) : caller.keyName;
  const now = new Date();
  const stale = new Date(now.getTime() - CLAIM_TIMEOUT_MS).toISOString();

  // Single conditional UPDATE: Postgres guarantees only one caller can win the claim
  const { data, error } = await caller.db
    .from("launch_commands")
    .update({ status: "claimed", claimed_at: now.toISOString(), claimed_by: device })
    .eq("id", id)
    .eq("owner_id", caller.ownerId)
    .gt("expires_at", now.toISOString())
    .or(`status.eq.pending,and(status.eq.claimed,claimed_at.lt."${stale}")`)
    .select(COMMAND_COLUMNS);
  if (error) {
    if (error.code === "22P02") return fail(404, "not_found", "No command with that id.");
    throw new Error(error.message);
  }
  if (data?.length) return ok(serializeCommand(data[0] as CommandRow));

  // Explain why it couldn't be claimed
  const { data: existing } = await caller.db
    .from("launch_commands")
    .select("status, expires_at, claimed_by")
    .eq("id", id)
    .eq("owner_id", caller.ownerId)
    .maybeSingle();
  if (!existing) return fail(404, "not_found", "No command with that id.");
  if (new Date(existing.expires_at) <= now) return fail(410, "expired", "This command expired before any app applied it.");
  return fail(409, "already_claimed", `Command is ${existing.status}${existing.claimed_by ? ` (by ${existing.claimed_by})` : ""}.`);
});

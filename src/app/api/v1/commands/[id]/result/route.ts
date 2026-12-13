/**
 * POST /api/v1/commands/{id}/result
 * body: { "status": "applied", "result_id": "<firestore doc id>" }
 *    or { "status": "failed", "error": "why it couldn't be applied" }
 * Reports the outcome of a claimed command. result_id is required for applied creates.
 * (scope: launch:write)
 */
import { z } from "zod";
import { apiRoute, authenticate, fail, ok, preflight, requireScope } from "@/lib/api/http";
import { applyCreateFollowUps, COMMAND_COLUMNS, serializeCommand, type CommandRow } from "@/lib/commands/queue";

export const OPTIONS = preflight;

const Result = z.discriminatedUnion("status", [
  z.object({ status: z.literal("applied"), result_id: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/).nullish() }),
  z.object({ status: z.literal("failed"), error: z.string().min(1).max(500) }),
]);

export const POST = apiRoute(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const caller = await authenticate(req);
  if (caller instanceof Response) return caller;
  const denied = requireScope(caller, "launch:write");
  if (denied) return denied;

  const { id } = await ctx.params;
  const parsed = Result.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(422, "validation_failed", 'Send { "status": "applied", "result_id" } or { "status": "failed", "error" }.');

  const { data: cmd } = await caller.db
    .from("launch_commands")
    .select(COMMAND_COLUMNS)
    .eq("id", id)
    .eq("owner_id", caller.ownerId)
    .maybeSingle();
  if (!cmd) return fail(404, "not_found", "No command with that id.");
  const command = cmd as CommandRow;
  if (command.status !== "claimed") return fail(409, "not_claimed", `Command is ${command.status}; claim it before reporting a result.`);

  const r = parsed.data;
  const resultId = r.status === "applied" ? (r.result_id ?? command.target_id) : null;
  if (r.status === "applied" && command.op === "create" && !resultId) {
    return fail(422, "result_id_required", "Send result_id: the Firestore id of the document you created.");
  }

  const { data: updated, error } = await caller.db
    .from("launch_commands")
    .update(
      r.status === "applied"
        ? { status: "applied", applied_at: new Date().toISOString(), result_id: resultId, error: null }
        : { status: "failed", error: r.error },
    )
    .eq("id", id)
    .eq("owner_id", caller.ownerId)
    .select(COMMAND_COLUMNS)
    .single();
  if (error) throw new Error(error.message);

  // If the created plan already synced back, link it to its client now (otherwise the sync does it)
  if (r.status === "applied" && command.op === "create" && command.collection === "projects" && resultId) {
    await applyCreateFollowUps(caller.db, caller.ownerId, [resultId]);
  }
  return ok(serializeCommand(updated as CommandRow));
});

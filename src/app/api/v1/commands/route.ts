/**
 * /api/v1/commands: the command inbox for Traction Launch.
 *
 * GET   ?status=pending (default)  Commands waiting for a Launch app: pending ones plus
 *       claims abandoned for more than 5 minutes; oldest first, max 50. Other values:
 *       claimed | applied | failed | cancelled | all.                        (scope: launch:write)
 * POST  Queue a command (same rules as the Traction UI).                     (scope: launch:write)
 *       { collection, op, target_id?, payload, note?, traction_meta? }
 */
import { apiRoute, authenticate, fail, ok, preflight, requireScope } from "@/lib/api/http";
import { CLAIM_TIMEOUT_MS, COMMAND_COLUMNS, enqueueCommand, serializeCommand, type CommandRow } from "@/lib/commands/queue";

export const OPTIONS = preflight;

const STATUSES = ["pending", "claimed", "applied", "failed", "cancelled", "all"];

export const GET = apiRoute(async (req: Request) => {
  const caller = await authenticate(req);
  if (caller instanceof Response) return caller;
  const denied = requireScope(caller, "launch:write");
  if (denied) return denied;

  const status = new URL(req.url).searchParams.get("status") ?? "pending";
  if (!STATUSES.includes(status)) return fail(400, "invalid_status", `status must be one of ${STATUSES.join(", ")}`);
  const now = new Date();
  let query = caller.db.from("launch_commands").select(COMMAND_COLUMNS).eq("owner_id", caller.ownerId);

  if (status === "pending") {
    const stale = new Date(now.getTime() - CLAIM_TIMEOUT_MS).toISOString();
    query = query
      .gt("expires_at", now.toISOString())
      .or(`status.eq.pending,and(status.eq.claimed,claimed_at.lt."${stale}")`)
      .order("created_at", { ascending: true })
      .limit(50);
  } else {
    if (status !== "all") query = query.eq("status", status);
    query = query.order("created_at", { ascending: false }).limit(100);
  }
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  const items = ((data ?? []) as CommandRow[]).map(serializeCommand);
  return ok(items, { count: items.length });
});

export const POST = apiRoute(async (req: Request) => {
  const caller = await authenticate(req);
  if (caller instanceof Response) return caller;
  const denied = requireScope(caller, "launch:write");
  if (denied) return denied;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return fail(400, "invalid_json", "Body must be JSON.");
  }
  const result = await enqueueCommand(caller.db, caller.ownerId, body, "api");
  if ("error" in result) return fail(422, "validation_failed", result.error!);
  const res = ok(serializeCommand(result.command));
  return new Response(res.body, { status: 201, headers: res.headers });
});

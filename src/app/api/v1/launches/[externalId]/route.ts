/**
 * /api/v1/launches/{externalId}
 * externalId is the project's id in Traction Launch (e.g. its Firestore document id).
 *
 * GET     one plan with readiness, UTM URL and plan vs actual           (scope: read)
 * PUT     create or replace the plan; send the full project every save  (scope: launch:write)
 * DELETE  remove the plan from Traction                                 (scope: launch:write)
 *
 * PUT is idempotent: sending the same body twice gives the same result. Omitting
 * traction_client_id / linked_campaign_ids keeps the links already set in Traction.
 */
import { apiRoute, authenticate, fail, ok, preflight, requireScope, type ApiCaller } from "@/lib/api/http";
import {
  EXTERNAL_ID,
  LAUNCH_COLUMNS,
  LaunchInput,
  launchPerformance,
  serializeLaunch,
  toRow,
  type LaunchRow,
} from "@/lib/api/launches";

export const OPTIONS = preflight;

type Ctx = RouteContext<"/api/v1/launches/[externalId]">;

async function loadOne(caller: ApiCaller, externalId: string) {
  const { data } = await caller.db
    .from("launch_projects")
    .select(LAUNCH_COLUMNS)
    .eq("owner_id", caller.ownerId)
    .eq("source", "traction_launch")
    .eq("external_id", externalId)
    .maybeSingle();
  return (data as unknown as LaunchRow) ?? null;
}

async function respond(caller: ApiCaller, launch: LaunchRow, status = 200) {
  const perf = await launchPerformance(caller.db, caller.ownerId, [launch]);
  const res = ok(serializeLaunch(launch, perf.get(launch.id) ?? null));
  return status === 200 ? res : new Response(res.body, { status, headers: res.headers });
}

export const GET = apiRoute(async (req: Request, ctx: Ctx) => {
  const caller = await authenticate(req);
  if (caller instanceof Response) return caller;
  const denied = requireScope(caller, "read");
  if (denied) return denied;

  const launch = await loadOne(caller, (await ctx.params).externalId);
  if (!launch) return fail(404, "launch_not_found", "No launch plan with that id has been synced.");
  return respond(caller, launch);
});

export const PUT = apiRoute(async (req: Request, ctx: Ctx) => {
  const caller = await authenticate(req);
  if (caller instanceof Response) return caller;
  const denied = requireScope(caller, "launch:write");
  if (denied) return denied;

  const { externalId } = await ctx.params;
  if (!EXTERNAL_ID.test(externalId)) return fail(400, "invalid_id", "externalId may only contain letters, numbers, - and _ (max 128).");

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return fail(400, "invalid_json", "Request body must be JSON.");
  }
  const parsed = LaunchInput.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(422, "validation_failed", `${issue.path.join(".") || "body"}: ${issue.message}`);
  }
  const input = parsed.data;

  // Links must point at this workspace's own data
  if (input.traction_client_id) {
    const { data: client } = await caller.db
      .from("clients")
      .select("id, ad_accounts(id)")
      .eq("id", input.traction_client_id)
      .eq("owner_id", caller.ownerId)
      .maybeSingle();
    if (!client) return fail(422, "unknown_client", "traction_client_id is not a client in this workspace.");
    if (input.linked_campaign_ids?.length) {
      const accountIds = client.ad_accounts.map((a: { id: string }) => a.id);
      const { data: found } = await caller.db
        .from("campaigns")
        .select("external_id")
        .in("ad_account_id", accountIds)
        .in("external_id", input.linked_campaign_ids);
      const known = new Set((found ?? []).map((c) => c.external_id));
      const missing = input.linked_campaign_ids.filter((id) => !known.has(id));
      if (missing.length) return fail(422, "unknown_campaigns", `Not campaigns of this client: ${missing.join(", ")}`);
    }
  } else if (input.linked_campaign_ids?.length && input.traction_client_id === undefined) {
    // Campaign links without a client: allowed only if the plan is already linked to a client in Traction
    const existing = await loadOne(caller, externalId);
    if (!existing?.client_id) return fail(422, "client_required", "Send traction_client_id together with linked_campaign_ids.");
  }

  const existed = !!(await loadOne(caller, externalId));
  const { error } = await caller.db
    .from("launch_projects")
    .upsert(toRow(caller.ownerId, externalId, input), { onConflict: "owner_id,source,external_id" });
  if (error) throw new Error(error.message);

  const saved = await loadOne(caller, externalId);
  return respond(caller, saved!, existed ? 200 : 201);
});

export const DELETE = apiRoute(async (req: Request, ctx: Ctx) => {
  const caller = await authenticate(req);
  if (caller instanceof Response) return caller;
  const denied = requireScope(caller, "launch:write");
  if (denied) return denied;

  const { externalId } = await ctx.params;
  const { data, error } = await caller.db
    .from("launch_projects")
    .delete()
    .eq("owner_id", caller.ownerId)
    .eq("source", "traction_launch")
    .eq("external_id", externalId)
    .select("id");
  if (error) throw new Error(error.message);
  if (!data?.length) return fail(404, "launch_not_found", "No launch plan with that id has been synced.");
  return ok({ deleted: true, external_id: externalId });
});

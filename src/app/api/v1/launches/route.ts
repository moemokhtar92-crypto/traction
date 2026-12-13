/**
 * GET /api/v1/launches
 * All launch plans synced from Traction Launch, newest launch date first, with
 * Traction's computed fields: readiness, UTM URL, and plan vs actual performance
 * for plans linked to a client + campaigns.
 *
 * Filters: ?client_id=<uuid> ?track=PAID|CRM ?status=DRAFT|QA|READY|LIVE|COMPLETED
 */
import { apiRoute, authenticate, ok, preflight, requireScope } from "@/lib/api/http";
import { LAUNCH_COLUMNS, launchPerformance, serializeLaunch, type LaunchRow } from "@/lib/api/launches";

export const OPTIONS = preflight;

export const GET = apiRoute(async (req: Request) => {
  const caller = await authenticate(req);
  if (caller instanceof Response) return caller;
  const denied = requireScope(caller, "read");
  if (denied) return denied;

  const params = new URL(req.url).searchParams;
  let query = caller.db
    .from("launch_projects")
    .select(LAUNCH_COLUMNS)
    .eq("owner_id", caller.ownerId)
    .order("launch_date", { ascending: false, nullsFirst: false });
  const clientId = params.get("client_id");
  const track = params.get("track");
  const status = params.get("status");
  if (clientId) query = query.eq("client_id", clientId);
  if (track) query = query.eq("track", track.toUpperCase());
  if (status) query = query.eq("status", status.toUpperCase());

  const { data, error } = await query;
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as LaunchRow[];
  const perf = await launchPerformance(caller.db, caller.ownerId, rows);
  return ok(rows.map((l) => serializeLaunch(l, perf.get(l.id) ?? null)), { count: rows.length });
});

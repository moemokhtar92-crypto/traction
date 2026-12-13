/**
 * GET /api/v1/clients/{id}/daily?range=30d
 * Day-by-day metrics for the whole client (all connected accounts), for the
 * range and the previous same-length range. Days without delivery are zeros.
 */
import { apiRoute, authenticate, fail, ok, ownedClient, preflight } from "@/lib/api/http";
import { getReport } from "@/lib/data";
import { serializeSeries } from "@/lib/api/reports";
import { rangeFromRequest } from "@/lib/api/range";
import { serializeRange } from "@/lib/api/serialize";

export const OPTIONS = preflight;

export const GET = apiRoute(async (req: Request, ctx: RouteContext<"/api/v1/clients/[id]/daily">) => {
  const caller = await authenticate(req);
  if (caller instanceof Response) return caller;
  const client = await ownedClient(caller, (await ctx.params).id);
  if (!client) return fail(404, "client_not_found", "No client with that id in this workspace.");

  const range = rangeFromRequest(req);
  const report = await getReport(client.ad_accounts.map((a) => a.id), { level: "client" }, range, caller.db);
  return ok(
    { current: serializeSeries(report.series), previous: serializeSeries(report.previousSeries) },
    { currency: client.currency, range: serializeRange(range) },
  );
});

/**
 * GET /api/v1/clients/{id}/campaigns/{campaignId}?range=30d
 * One campaign in depth: totals vs previous period, daily series, and its ad sets.
 * campaignId is the platform's id (e.g. the Meta campaign id).
 */
import { apiRoute, authenticate, fail, ok, ownedClient, preflight } from "@/lib/api/http";
import { entityTable, serializeSeries } from "@/lib/api/reports";
import { rangeFromRequest } from "@/lib/api/range";
import { serializeChange, serializeMetrics, serializeRange } from "@/lib/api/serialize";

export const OPTIONS = preflight;

export const GET = apiRoute(async (req: Request, ctx: RouteContext<"/api/v1/clients/[id]/campaigns/[campaignId]">) => {
  const caller = await authenticate(req);
  if (caller instanceof Response) return caller;
  const { id, campaignId } = await ctx.params;
  const client = await ownedClient(caller, id);
  if (!client) return fail(404, "client_not_found", "No client with that id in this workspace.");

  const range = rangeFromRequest(req);
  const { report, rows } = await entityTable(caller, client, { level: "campaign", id: campaignId }, range);
  if (!report.entity) return fail(404, "campaign_not_found", "No campaign with that id for this client.");

  return ok(
    {
      id: campaignId,
      name: report.entity.name,
      status: report.entity.status,
      metrics: serializeMetrics(report.totals),
      previous_metrics: serializeMetrics(report.previous),
      change: serializeChange(report.totals, report.previous),
      daily: serializeSeries(report.series),
      ad_sets: rows,
    },
    { currency: client.currency, range: serializeRange(range) },
  );
});

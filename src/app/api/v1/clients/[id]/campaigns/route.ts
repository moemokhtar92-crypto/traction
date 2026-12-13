/**
 * GET /api/v1/clients/{id}/campaigns?range=30d
 * Every campaign of the client with status, budget and metrics for the range,
 * sorted by spend. Add ?active_only=true to return only active campaigns.
 */
import { apiRoute, authenticate, fail, ok, ownedClient, preflight } from "@/lib/api/http";
import { entityTable } from "@/lib/api/reports";
import { rangeFromRequest } from "@/lib/api/range";
import { serializeRange } from "@/lib/api/serialize";

export const OPTIONS = preflight;

export const GET = apiRoute(async (req: Request, ctx: RouteContext<"/api/v1/clients/[id]/campaigns">) => {
  const caller = await authenticate(req);
  if (caller instanceof Response) return caller;
  const client = await ownedClient(caller, (await ctx.params).id);
  if (!client) return fail(404, "client_not_found", "No client with that id in this workspace.");

  const range = rangeFromRequest(req);
  const { rows } = await entityTable(caller, client, { level: "client" }, range);
  const activeOnly = new URL(req.url).searchParams.get("active_only") === "true";
  const data = activeOnly ? rows.filter((r) => r.status === "ACTIVE") : rows;
  return ok(data, { count: data.length, currency: client.currency, range: serializeRange(range) });
});

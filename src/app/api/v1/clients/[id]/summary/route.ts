/**
 * GET /api/v1/clients/{id}/summary?range=30d
 * Headline numbers for a client: all metrics for the range and the previous
 * same-length range, % change, primary KPI vs target, and month-to-date pacing.
 */
import { apiRoute, authenticate, fail, ok, ownedClient, preflight } from "@/lib/api/http";
import { clientSummary } from "@/lib/api/reports";
import { rangeFromRequest } from "@/lib/api/range";

export const OPTIONS = preflight;

export const GET = apiRoute(async (req: Request, ctx: RouteContext<"/api/v1/clients/[id]/summary">) => {
  const caller = await authenticate(req);
  if (caller instanceof Response) return caller;
  const client = await ownedClient(caller, (await ctx.params).id);
  if (!client) return fail(404, "client_not_found", "No client with that id in this workspace.");
  return ok(await clientSummary(caller, client, rangeFromRequest(req)));
});

/**
 * GET /api/v1/clients/{id}
 * One client's profile, targets and connected ad accounts.
 */
import { apiRoute, authenticate, fail, ok, ownedClient, preflight } from "@/lib/api/http";
import { serializeClient } from "@/lib/api/reports";

export const OPTIONS = preflight;

export const GET = apiRoute(async (req: Request, ctx: RouteContext<"/api/v1/clients/[id]">) => {
  const caller = await authenticate(req);
  if (caller instanceof Response) return caller;
  const client = await ownedClient(caller, (await ctx.params).id);
  if (!client) return fail(404, "client_not_found", "No client with that id in this workspace.");
  return ok(serializeClient(client));
});

/**
 * GET /api/v1/clients
 * All clients for the key owner, with targets and connected ad accounts.
 * Archived clients are excluded unless ?include_archived=true.
 */
import { apiRoute, authenticate, ok, preflight } from "@/lib/api/http";
import { serializeClient, type OwnedClient } from "@/lib/api/reports";

export const OPTIONS = preflight;

export const GET = apiRoute(async (req: Request) => {
  const caller = await authenticate(req);
  if (caller instanceof Response) return caller;
  const includeArchived = new URL(req.url).searchParams.get("include_archived") === "true";

  let query = caller.db
    .from("clients")
    .select("id, name, industry, website, currency, timezone, status, created_at, kpi_targets(*), ad_accounts(id, platform, external_id, name, currency, timezone, last_synced_at)")
    .eq("owner_id", caller.ownerId)
    .order("name");
  if (!includeArchived) query = query.neq("status", "archived");

  const { data, error } = await query;
  if (error) throw new Error(error.message);
  const clients = (data ?? []) as OwnedClient[];
  return ok(clients.map(serializeClient), { count: clients.length });
});

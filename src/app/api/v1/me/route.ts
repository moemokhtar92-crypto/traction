/**
 * GET /api/v1/me
 * Connection check for external apps: confirms the key works and what it can do.
 */
import { apiRoute, authenticate, ok, preflight } from "@/lib/api/http";

export const OPTIONS = preflight;

export const GET = apiRoute(async (req: Request) => {
  const caller = await authenticate(req);
  if (caller instanceof Response) return caller;
  const { count } = await caller.db
    .from("clients")
    .select("id", { count: "exact", head: true })
    .eq("owner_id", caller.ownerId)
    .neq("status", "archived");
  return ok({
    key: { id: caller.keyId, name: caller.keyName, scopes: caller.scopes },
    workspace: { active_clients: count ?? 0 },
  });
});

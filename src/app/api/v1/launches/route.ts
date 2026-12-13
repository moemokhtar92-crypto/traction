/**
 * GET /api/v1/launches
 * Launch plans (projects) synced from Traction Launch. Filters: ?client_id ?scope ?status ?priority. Includes readiness, UTM link, live plan vs actual and the planner's logged performance.
 */
import { preflight } from "@/lib/api/http";
import { collectionRoutes } from "@/lib/api/sync/resource";
import { launchesResource } from "@/lib/api/sync/launches";

export const OPTIONS = preflight;
export const { GET } = collectionRoutes(launchesResource);

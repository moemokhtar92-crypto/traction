/**
 * GET /api/v1/performance-entries
 * Performance log entries (CSV + manual) synced from Traction Launch. Filters: ?launch_id ?track ?channel ?batch. Includes ROAS, CPA and CTR per entry.
 */
import { preflight } from "@/lib/api/http";
import { collectionRoutes } from "@/lib/api/sync/resource";
import { performanceEntriesResource } from "@/lib/api/sync/performanceEntries";

export const OPTIONS = preflight;
export const { GET } = collectionRoutes(performanceEntriesResource);

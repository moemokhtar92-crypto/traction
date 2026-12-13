/**
 * POST /api/v1/performance-entries/batch
 * Upsert up to 500 documents: { "documents": [{ "id": "<firestore id>", "data": { ...document } }] }.
 * Used for the first full sync and bulk imports. (scope: launch:write)
 */
import { preflight } from "@/lib/api/http";
import { batchRoutes } from "@/lib/api/sync/resource";
import { performanceEntriesResource } from "@/lib/api/sync/performanceEntries";

export const OPTIONS = preflight;
export const { POST } = batchRoutes(performanceEntriesResource);

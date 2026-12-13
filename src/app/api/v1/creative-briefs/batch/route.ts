/**
 * POST /api/v1/creative-briefs/batch
 * Upsert up to 500 documents: { "documents": [{ "id": "<firestore id>", "data": { ...document } }] }.
 * Used for the first full sync and bulk imports. (scope: launch:write)
 */
import { preflight } from "@/lib/api/http";
import { batchRoutes } from "@/lib/api/sync/resource";
import { creativeBriefsResource } from "@/lib/api/sync/creativeBriefs";

export const OPTIONS = preflight;
export const { POST } = batchRoutes(creativeBriefsResource);

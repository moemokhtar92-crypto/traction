/**
 * GET /api/v1/creative-briefs
 * Creative briefs synced from Traction Launch. Filters: ?launch_id ?platform ?status. Includes lifetime results of linked ads.
 */
import { preflight } from "@/lib/api/http";
import { collectionRoutes } from "@/lib/api/sync/resource";
import { creativeBriefsResource } from "@/lib/api/sync/creativeBriefs";

export const OPTIONS = preflight;
export const { GET } = collectionRoutes(creativeBriefsResource);

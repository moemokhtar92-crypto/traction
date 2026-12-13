/**
 * /api/v1/creative-briefs/{id}   ({id} = the Firestore document id)
 * GET     one document                                    (scope: read)
 * PUT     upsert; body = the Firestore document as stored (scope: launch:write)
 * DELETE  remove from Traction                            (scope: launch:write)
 */
import { preflight } from "@/lib/api/http";
import { documentRoutes } from "@/lib/api/sync/resource";
import { creativeBriefsResource } from "@/lib/api/sync/creativeBriefs";

export const OPTIONS = preflight;
export const { GET, PUT, DELETE } = documentRoutes(creativeBriefsResource);

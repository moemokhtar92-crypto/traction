/**
 * /api/v1/launches/{id}   ({id} = the Firestore document id)
 * GET     one document                                    (scope: read)
 * PUT     upsert; body = the Firestore document as stored (scope: launch:write)
 * DELETE  remove from Traction                            (scope: launch:write)
 */
import { preflight } from "@/lib/api/http";
import { documentRoutes } from "@/lib/api/sync/resource";
import { launchesResource } from "@/lib/api/sync/launches";

export const OPTIONS = preflight;
export const { GET, PUT, DELETE } = documentRoutes(launchesResource);

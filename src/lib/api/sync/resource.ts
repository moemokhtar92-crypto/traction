/**
 * Generic sync engine for Traction Launch collections.
 *
 * Each synced Firestore collection (projects, creativeBriefs, performanceEntries)
 * is described once as a SyncResource. This module turns that description into
 * route handlers with identical behaviour everywhere:
 *
 *   GET    /api/v1/{resource}              list (scope: read), with filters
 *   GET    /api/v1/{resource}/{id}         one document          (scope: read)
 *   PUT    /api/v1/{resource}/{id}         idempotent upsert     (scope: launch:write)
 *   DELETE /api/v1/{resource}/{id}         remove                (scope: launch:write)
 *   POST   /api/v1/{resource}/batch        upsert up to 500 docs (scope: launch:write)
 *
 * {id} is always the Firestore document id. Request bodies are the Firestore
 * document data exactly as stored; responses use Traction's snake_case API style.
 */

import "server-only";
import type { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { apiRoute, authenticate, fail, ok, requireScope, type ApiCaller } from "@/lib/api/http";
import { DOC_ID } from "@/lib/api/sync/firestore";

/** Who is asking, for enrichment queries that must stay inside the owner's data. */
export interface SyncContext {
  db: SupabaseClient;
  ownerId: string;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- each resource defines its own row shape
type AnyRow = any;

export interface SyncResource<S extends z.ZodType, Out> {
  /** Singular label used in error messages, e.g. "launch plan". */
  label: string;
  table: string;
  /** Columns (and joins) selected for responses. */
  columns: string;
  /** Validates the Firestore document data. Unknown keys are ignored (forward compatible). */
  schema: S;
  /** Maps validated input to a DB row. Must not touch Traction-owned columns unless the input sets them. */
  toRow: (ownerId: string, externalId: string, input: z.output<S>) => Record<string, unknown>;
  /** Optional extra checks that need the database (e.g. links point at the owner's own data). */
  validate?: (caller: ApiCaller, input: z.output<S>, externalId: string) => Promise<Response | null>;
  /** Rows -> public response objects (may run batched enrichment queries). */
  serialize: (rows: AnyRow[], ctx: SyncContext) => Promise<Out[]>;
  /** Applies ?query filters to the list endpoint. */
  filter?: (query: AnyRow, params: URLSearchParams) => AnyRow;
  order: { column: string; ascending: boolean };
  /** Optional work after documents are saved (e.g. linking plans created from Traction). */
  afterWrite?: (ctx: SyncContext, externalIds: string[]) => Promise<void>;
}

const BATCH_MAX = 500;

/** Shared "parse + validate one document" step used by PUT and batch. */
async function prepare<S extends z.ZodType, Out>(
  r: SyncResource<S, Out>,
  caller: ApiCaller,
  externalId: string,
  data: unknown,
): Promise<{ row: Record<string, unknown> } | { error: Response }> {
  if (!DOC_ID.test(externalId)) {
    return { error: fail(400, "invalid_id", "Document ids may only contain letters, numbers, - and _ (max 128).") };
  }
  const parsed = r.schema.safeParse(data);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { error: fail(422, "validation_failed", `${issue.path.join(".") || "body"}: ${issue.message}`) };
  }
  const invalid = r.validate ? await r.validate(caller, parsed.data, externalId) : null;
  if (invalid) return { error: invalid };
  return { row: r.toRow(caller.ownerId, externalId, parsed.data) };
}

async function loadOne(r: { table: string; columns: string }, caller: ApiCaller, externalId: string) {
  const { data } = await caller.db
    .from(r.table)
    .select(r.columns)
    .eq("owner_id", caller.ownerId)
    .eq("source", "traction_launch")
    .eq("external_id", externalId)
    .maybeSingle();
  return data;
}

/** Route handlers for the collection URL: GET (list). */
export function collectionRoutes<S extends z.ZodType, Out>(r: SyncResource<S, Out>) {
  const GET = apiRoute(async (req: Request) => {
    const caller = await authenticate(req);
    if (caller instanceof Response) return caller;
    const denied = requireScope(caller, "read");
    if (denied) return denied;

    let query = caller.db
      .from(r.table)
      .select(r.columns)
      .eq("owner_id", caller.ownerId)
      .order(r.order.column, { ascending: r.order.ascending, nullsFirst: false });
    if (r.filter) query = r.filter(query, new URL(req.url).searchParams);

    const { data, error } = await query;
    if (error) throw new Error(error.message);
    const items = await r.serialize(data ?? [], { db: caller.db, ownerId: caller.ownerId });
    return ok(items, { count: items.length });
  });
  return { GET };
}

/** Route handlers for a document URL: GET, PUT, DELETE. */
type Ctx = { params: Promise<{ id: string }> };

export function documentRoutes<S extends z.ZodType, Out>(r: SyncResource<S, Out>) {
  const respond = async (caller: ApiCaller, row: unknown, status = 200) => {
    const [item] = await r.serialize([row], { db: caller.db, ownerId: caller.ownerId });
    const res = ok(item);
    return status === 200 ? res : new Response(res.body, { status, headers: res.headers });
  };

  const GET = apiRoute(async (req: Request, ctx: Ctx) => {
    const caller = await authenticate(req);
    if (caller instanceof Response) return caller;
    const denied = requireScope(caller, "read");
    if (denied) return denied;
    const row = await loadOne(r, caller, (await ctx.params).id);
    if (!row) return fail(404, "not_found", `No ${r.label} with that id has been synced.`);
    return respond(caller, row);
  });

  const PUT = apiRoute(async (req: Request, ctx: Ctx) => {
    const caller = await authenticate(req);
    if (caller instanceof Response) return caller;
    const denied = requireScope(caller, "launch:write");
    if (denied) return denied;

    const externalId = (await ctx.params).id;
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return fail(400, "invalid_json", "Request body must be the Firestore document data as JSON.");
    }
    const prepared = await prepare(r, caller, externalId, body);
    if ("error" in prepared) return prepared.error;

    const existed = !!(await loadOne(r, caller, externalId));
    const { error } = await caller.db.from(r.table).upsert(prepared.row, { onConflict: "owner_id,source,external_id" });
    if (error) throw new Error(error.message);
    await r.afterWrite?.({ db: caller.db, ownerId: caller.ownerId }, [externalId]);
    return respond(caller, await loadOne(r, caller, externalId), existed ? 200 : 201);
  });

  const DELETE = apiRoute(async (req: Request, ctx: Ctx) => {
    const caller = await authenticate(req);
    if (caller instanceof Response) return caller;
    const denied = requireScope(caller, "launch:write");
    if (denied) return denied;

    const externalId = (await ctx.params).id;
    const { data, error } = await caller.db
      .from(r.table)
      .delete()
      .eq("owner_id", caller.ownerId)
      .eq("source", "traction_launch")
      .eq("external_id", externalId)
      .select("id");
    if (error) throw new Error(error.message);
    if (!data?.length) return fail(404, "not_found", `No ${r.label} with that id has been synced.`);
    return ok({ deleted: true, id: externalId });
  });

  return { GET, PUT, DELETE };
}

/**
 * Route handler for POST {resource}/batch: { "documents": [{ "id": "...", "data": {...} }] }.
 * Used for the first full sync and for CSV imports. Valid documents are saved even if
 * others fail; the response lists the outcome per document.
 */
export function batchRoutes<S extends z.ZodType, Out>(r: SyncResource<S, Out>) {
  const POST = apiRoute(async (req: Request) => {
    const caller = await authenticate(req);
    if (caller instanceof Response) return caller;
    const denied = requireScope(caller, "launch:write");
    if (denied) return denied;

    let body: { documents?: { id?: unknown; data?: unknown }[] };
    try {
      body = await req.json();
    } catch {
      return fail(400, "invalid_json", 'Body must be JSON: { "documents": [{ "id": "...", "data": {...} }] }');
    }
    const docs = Array.isArray(body?.documents) ? body.documents : null;
    if (!docs) return fail(422, "validation_failed", 'Expected { "documents": [...] }');
    if (docs.length > BATCH_MAX) return fail(413, "batch_too_large", `Send at most ${BATCH_MAX} documents per batch.`);

    // Which ids already exist, to report created vs updated
    const ids = docs.map((d) => String(d.id ?? ""));
    const { data: existingRows } = await caller.db
      .from(r.table)
      .select("external_id")
      .eq("owner_id", caller.ownerId)
      .eq("source", "traction_launch")
      .in("external_id", ids.filter((id) => DOC_ID.test(id)));
    const existing = new Set((existingRows ?? []).map((e: { external_id: string }) => e.external_id));

    const results: { id: string; status: "created" | "updated" | "error"; error?: string }[] = [];
    // Keyed by id: if the same document appears twice, the last copy wins (one upsert per row)
    const rows = new Map<string, Record<string, unknown>>();
    for (const doc of docs) {
      const id = String(doc.id ?? "");
      const prepared = await prepare(r, caller, id, doc.data);
      if ("error" in prepared) {
        const err = (await prepared.error.json()) as { error: { message: string } };
        results.push({ id, status: "error", error: err.error.message });
      } else {
        rows.set(id, prepared.row);
        results.push({ id, status: existing.has(id) ? "updated" : "created" });
      }
    }
    if (rows.size) {
      const { error } = await caller.db.from(r.table).upsert([...rows.values()], { onConflict: "owner_id,source,external_id" });
      if (error) throw new Error(error.message);
      await r.afterWrite?.({ db: caller.db, ownerId: caller.ownerId }, [...rows.keys()]);
    }
    const summary = {
      created: results.filter((x) => x.status === "created").length,
      updated: results.filter((x) => x.status === "updated").length,
      failed: results.filter((x) => x.status === "error").length,
    };
    return ok({ ...summary, results });
  });
  return { POST };
}

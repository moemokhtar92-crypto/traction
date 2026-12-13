import "server-only";
import { after, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { hashKey, KEY_PREFIX } from "@/lib/api/keys";

export const API_VERSION = "v1";

/** Public base URL of this Traction deployment, for links in API responses. */
export const APP_URL = process.env.APP_URL ?? "https://traction-sandy.vercel.app";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Max-Age": "86400",
};

export function ok(data: unknown, meta: Record<string, unknown> = {}) {
  return NextResponse.json(
    { data, meta: { api_version: API_VERSION, generated_at: new Date().toISOString(), ...meta } },
    { headers: { ...CORS, "Cache-Control": "no-store" } },
  );
}

export function fail(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status, headers: { ...CORS, "Cache-Control": "no-store" } });
}

export const preflight = () => new NextResponse(null, { status: 204, headers: CORS });

export interface ApiCaller {
  ownerId: string;
  keyId: string;
  keyName: string;
  scopes: string[];
  db: ReturnType<typeof createAdminClient>;
}

/**
 * Checks the Bearer key. Returns the caller, or an error response to return as-is.
 * Every query after this MUST be filtered by caller.ownerId (the service client bypasses RLS).
 */
export async function authenticate(req: Request): Promise<ApiCaller | NextResponse> {
  const header = req.headers.get("authorization") ?? "";
  const key = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!key) return fail(401, "missing_key", "Send your Traction API key as: Authorization: Bearer trk_live_…");
  if (!key.startsWith(KEY_PREFIX)) return fail(401, "invalid_key", "That is not a Traction API key.");

  const db = createAdminClient();
  const { data: row } = await db
    .from("api_keys")
    .select("id, owner_id, name, scopes, revoked_at")
    .eq("key_hash", hashKey(key))
    .maybeSingle();
  if (!row) return fail(401, "invalid_key", "API key not recognised.");
  if (row.revoked_at) return fail(401, "revoked_key", "This API key was revoked. Create a new one in Traction > API.");

  // Usage stamp, written after the response is sent. after() keeps the serverless
  // function alive until it finishes (a bare un-awaited promise gets cut off).
  const usedAt = new Date().toISOString();
  after(async () => {
    await db.from("api_keys").update({ last_used_at: usedAt }).eq("id", row.id);
  });

  return { ownerId: row.owner_id, keyId: row.id, keyName: row.name, scopes: row.scopes, db };
}

/**
 * Key permissions:
 * - "read"          read clients, performance and launch plans
 * - "launch:write"  create, update and delete launch plans (Traction Launch sync)
 */
export type Scope = "read" | "launch:write";

/** Returns a 403 response if the key lacks the scope, otherwise null. */
export function requireScope(caller: ApiCaller, scope: Scope) {
  return caller.scopes.includes(scope)
    ? null
    : fail(403, "missing_scope", `This key can't do that. Create a key with the "${scope}" permission in Traction > API.`);
}

/** Loads a client only if it belongs to the caller. */
export async function ownedClient(caller: ApiCaller, clientId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(clientId)) return null;
  const { data } = await caller.db
    .from("clients")
    .select("id, name, industry, website, currency, timezone, status, created_at, kpi_targets(*), ad_accounts(id, platform, external_id, name, currency, timezone, last_synced_at)")
    .eq("id", clientId)
    .eq("owner_id", caller.ownerId)
    .maybeSingle();
  return data;
}

/**
 * Wraps a route handler so unexpected errors come back as JSON
 * ({ error: { code: "internal_error" } }) instead of an HTML error page,
 * and are logged server-side with the route for debugging.
 */
export function apiRoute<C>(handler: (req: Request, ctx: C) => Promise<Response>) {
  return async (req: Request, ctx: C) => {
    try {
      return await handler(req, ctx);
    } catch (e) {
      console.error(`[api] ${req.method} ${new URL(req.url).pathname}`, e);
      return fail(500, "internal_error", "Something went wrong on Traction's side. Try again shortly.");
    }
  };
}

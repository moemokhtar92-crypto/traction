import { Suspense } from "react";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { revokeApiKeyAction } from "@/app/apiKeyActions";
import { CreateApiKey } from "@/components/CreateApiKey";
import { ConfirmButton } from "@/components/ConfirmButton";

export default function ApiKeysPage() {
  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">API keys</h1>
        <p className="text-sm text-muted">
          Let other apps (like Traction Launch) read your clients, campaigns and performance, and sync launch plans.
          Keys can be revoked any time.
        </p>
      </div>
      <CreateApiKey />
      <Suspense fallback={<div className="h-32 animate-pulse rounded-xl bg-surface" />}>
        <KeyList />
      </Suspense>
      <section className="space-y-2 rounded-xl border border-border bg-surface p-5 text-sm">
        <div className="font-medium">Using a key</div>
        <p className="text-muted">Send it as a Bearer token. Test the connection with:</p>
        <code className="block overflow-x-auto whitespace-pre rounded-lg border border-border bg-background p-3 text-xs">
          {`GET https://traction-sandy.vercel.app/api/v1/me
Authorization: Bearer trk_live_…`}
        </code>
        <p className="text-muted">Endpoints (JSON):</p>
        <ul className="list-inside list-disc space-y-0.5 font-mono text-xs text-muted">
          <li>/api/v1/me</li>
          <li>/api/v1/clients</li>
          <li>/api/v1/clients/{"{id}"}</li>
          <li>/api/v1/clients/{"{id}"}/summary</li>
          <li>/api/v1/clients/{"{id}"}/campaigns</li>
          <li>/api/v1/clients/{"{id}"}/campaigns/{"{campaignId}"}</li>
          <li>/api/v1/clients/{"{id}"}/daily</li>
          <li>/api/v1/launches · /creative-briefs · /performance-entries (list)</li>
          <li>/api/v1/{"{collection}"}/{"{firestoreId}"} (GET, PUT, DELETE)</li>
          <li>/api/v1/{"{collection}"}/batch (POST, up to 500)</li>
        </ul>
        <p className="text-muted">
          Ranges: <code>?range=7d|14d|30d|90d|today|yesterday|this_month|last_month</code> or{" "}
          <code>?range=custom&amp;from=YYYY-MM-DD&amp;to=YYYY-MM-DD</code> (default 30d).
        </p>
      </section>
    </div>
  );
}

async function KeyList() {
  await connection();
  const supabase = await createClient();
  const { data: keys } = await supabase
    .from("api_keys")
    .select("id, name, key_prefix, scopes, created_at, last_used_at, revoked_at")
    .order("created_at", { ascending: false });

  if (!keys?.length) return <div className="text-sm text-muted">No keys yet.</div>;

  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      <table className="w-full text-sm">
        <thead className="bg-surface text-left text-xs uppercase text-muted">
          <tr>
            <th className="px-4 py-3">Name</th>
            <th className="px-4 py-3">Key</th>
            <th className="px-4 py-3">Permissions</th>
            <th className="px-4 py-3">Created</th>
            <th className="px-4 py-3">Last used</th>
            <th className="px-4 py-3" />
          </tr>
        </thead>
        <tbody>
          {keys.map((k) => (
            <tr key={k.id} className="border-t border-border">
              <td className="px-4 py-3 font-medium">{k.name}</td>
              <td className="px-4 py-3 font-mono text-xs text-muted">{k.key_prefix}…</td>
              <td className="px-4 py-3 text-xs text-muted">{(k.scopes as string[]).includes("launch:write") ? "Read + sync launches" : "Read only"}</td>
              <td className="px-4 py-3 text-muted">{new Date(k.created_at).toLocaleDateString()}</td>
              <td className="px-4 py-3 text-muted">{k.last_used_at ? new Date(k.last_used_at).toLocaleString() : "Never"}</td>
              <td className="px-4 py-3 text-right">
                {k.revoked_at ? (
                  <span className="text-xs text-muted">Revoked</span>
                ) : (
                  <form action={revokeApiKeyAction}>
                    <input type="hidden" name="id" value={k.id} />
                    <ConfirmButton label="Revoke" message={`Revoke "${k.name}"? Apps using it will stop working immediately.`} />
                  </form>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

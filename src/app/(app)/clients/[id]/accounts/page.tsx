import { notFound } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { metaAdapter } from "@/lib/platforms/meta";
import { linkAdAccountAction } from "@/app/actions";

export default function AccountsPage({ params }: PageProps<"/clients/[id]/accounts">) {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-surface" />}>
      <Accounts params={params} />
    </Suspense>
  );
}

async function Accounts({ params }: { params: Promise<{ id: string }> }) {
  await connection(); // per-request page: dates and session are read live
  const { id } = await params;
  const supabase = await createClient();
  const { data: client } = await supabase
    .from("clients")
    .select("id, name, ad_accounts(external_id, platform)")
    .eq("id", id)
    .maybeSingle();
  if (!client) notFound();

  const linked = new Set(client.ad_accounts.map((a) => `${a.platform}:${a.external_id}`));

  // Phase 1: Meta accounts visible to your Business Manager system-user token.
  let metaAccounts: Awaited<ReturnType<typeof metaAdapter.listAdAccounts>> = [];
  let metaError = "";
  if (process.env.META_ACCESS_TOKEN) {
    try {
      metaAccounts = await metaAdapter.listAdAccounts(process.env.META_ACCESS_TOKEN);
    } catch (e) {
      metaError = e instanceof Error ? e.message : String(e);
    }
  } else {
    metaError = "META_ACCESS_TOKEN is not set yet.";
  }

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Ad accounts for {client.name}</h1>
        <p className="text-sm text-muted">Pick the accounts that belong to this client.</p>
      </div>

      <section className="space-y-2">
        <div className="text-sm font-medium">Meta</div>
        {metaError && <div className="rounded-lg border border-border bg-surface p-3 text-sm text-warn">{metaError}</div>}
        {metaAccounts.map((a) => {
          const isLinked = linked.has(`meta:${a.externalId}`);
          return (
            <form key={a.externalId} action={linkAdAccountAction} className="flex items-center justify-between rounded-xl border border-border bg-surface px-4 py-3">
              <input type="hidden" name="client_id" value={client.id} />
              <input type="hidden" name="platform" value="meta" />
              <input type="hidden" name="external_id" value={a.externalId} />
              <input type="hidden" name="name" value={a.name} />
              <input type="hidden" name="currency" value={a.currency ?? ""} />
              <input type="hidden" name="timezone" value={a.timezone ?? ""} />
              <div>
                <div className="text-sm font-medium">{a.name}</div>
                <div className="text-xs text-muted">{a.externalId} · {a.currency} · {a.status}</div>
              </div>
              <button disabled={isLinked} className="rounded-lg border border-border bg-surface-2 px-3 py-1.5 text-sm disabled:opacity-50">
                {isLinked ? "Linked" : "Link"}
              </button>
            </form>
          );
        })}
      </section>

      <section className="space-y-2">
        <div className="text-sm font-medium">TikTok</div>
        <div className="rounded-lg border border-dashed border-border p-3 text-sm text-muted">Coming in Phase 2.</div>
      </section>
    </div>
  );
}

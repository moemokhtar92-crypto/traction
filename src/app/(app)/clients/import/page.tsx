import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { metaAdapter } from "@/lib/platforms/meta";
import { importManyMetaAccountsAction, importMetaAccountAction } from "@/app/actions";
import { ImportButton } from "@/components/ImportButton";

export default function ImportPage() {
  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Connect existing Meta ad accounts</h1>
        <p className="text-sm text-muted">
          Each account becomes a client automatically, using its name and currency from Meta. You can add KPI targets later.
        </p>
      </div>
      <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-surface" />}>
        <AccountList />
      </Suspense>
    </div>
  );
}

async function AccountList() {
  await connection(); // always fetch the live account list per request, never at build time
  const token = process.env.META_ACCESS_TOKEN;
  if (!token) {
    return <Notice>META_ACCESS_TOKEN is not set in Vercel yet.</Notice>;
  }

  let accounts: Awaited<ReturnType<typeof metaAdapter.listAdAccounts>> = [];
  try {
    accounts = await metaAdapter.listAdAccounts(token);
  } catch (e) {
    return <Notice>Meta returned an error: {e instanceof Error ? e.message : String(e)}</Notice>;
  }

  const supabase = await createClient();
  const { data: linked } = await supabase
    .from("ad_accounts")
    .select("external_id, client_id, clients(name)")
    .eq("platform", "meta");
  const linkedMap = new Map((linked ?? []).map((l) => [l.external_id, l]));

  const available = accounts.filter((a) => !linkedMap.has(a.externalId));
  const already = accounts.filter((a) => linkedMap.has(a.externalId));

  if (accounts.length === 0) {
    return <Notice>Your Meta token can&apos;t see any ad accounts.</Notice>;
  }

  return (
    <div className="space-y-6">
      {available.length > 0 && (
        <form className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium">Available ({available.length})</div>
            <ImportButton
              formAction={importManyMetaAccountsAction}
              label="Import selected"
              pendingLabel="Importing…"
              variant="primary"
            />
          </div>
          {available.map((a, i) => (
            <div key={a.externalId} className="flex items-center gap-3 rounded-xl border border-border bg-surface px-4 py-3">
              <input type="checkbox" name="pick" value={i} className="h-4 w-4 accent-white" aria-label={`Select ${a.name}`} />
              <input type="hidden" name={`external_id_${i}`} value={a.externalId} />
              <input type="hidden" name={`name_${i}`} value={a.name} />
              <input type="hidden" name={`currency_${i}`} value={a.currency ?? ""} />
              <input type="hidden" name={`timezone_${i}`} value={a.timezone ?? ""} />
              <div className="flex-1">
                <div className="text-sm font-medium">{a.name}</div>
                <div className="text-xs text-muted">
                  {a.externalId} · {a.currency} · {a.status === "ACTIVE" ? "Active" : "Not active"}
                </div>
              </div>
              {/* The clicked button sends its row number, so only this account is imported */}
              <ImportButton
                formAction={importMetaAccountAction}
                label="Connect"
                pendingLabel="Connecting & syncing…"
                name="row"
                value={String(i)}
              />
            </div>
          ))}
        </form>
      )}

      {already.length > 0 && (
        <div className="space-y-2">
          <div className="text-sm font-medium text-muted">Already connected ({already.length})</div>
          {already.map((a) => {
            const l = linkedMap.get(a.externalId)!;
            const clientName = (l.clients as unknown as { name: string } | null)?.name ?? "client";
            return (
              <Link
                key={a.externalId}
                href={`/clients/${l.client_id}`}
                className="flex items-center justify-between rounded-xl border border-border px-4 py-3 text-sm hover:bg-surface"
              >
                <span>{a.name}</span>
                <span className="text-xs text-muted">Open {clientName} →</span>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return <div className="rounded-xl border border-border bg-surface p-4 text-sm text-warn">{children}</div>;
}

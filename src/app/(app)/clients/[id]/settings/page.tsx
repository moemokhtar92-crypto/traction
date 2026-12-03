import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { getClient } from "@/lib/data";
import {
  deleteClientAction,
  setClientArchivedAction,
  unlinkAdAccountAction,
  updateClientAction,
} from "@/app/actions";
import { Breadcrumbs } from "@/components/ReportView";
import { ConfirmButton } from "@/components/ConfirmButton";

export default function SettingsPage({ params, searchParams }: PageProps<"/clients/[id]/settings">) {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-surface" />}>
      <Settings params={params} searchParams={searchParams} />
    </Suspense>
  );
}

const input = "mt-1 w-full rounded-lg border border-border bg-surface-2 px-3 py-2 outline-none focus:border-muted";

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-sm text-muted">{label}</span>
      {children}
    </label>
  );
}

async function Settings({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const ctx = await getClient(id);
  if (!ctx) notFound();
  const { client, target } = ctx;
  const archived = client.status === "archived";
  const num = (v: unknown) => (v === null || v === undefined ? "" : String(v));

  return (
    <div className="max-w-2xl space-y-8">
      <Breadcrumbs
        items={[{ label: "Clients", href: "/" }, { label: client.name, href: `/clients/${client.id}` }, { label: "Settings" }]}
      />
      <h1 className="text-2xl font-semibold">Client settings</h1>

      {sp.saved && <Banner tone="good">Saved.</Banner>}
      {sp.unlinked && <Banner tone="good">Ad account disconnected and its data removed from Traction.</Banner>}
      {sp.confirm === "mismatch" && <Banner tone="bad">The name you typed didn&apos;t match, so nothing was deleted.</Banner>}
      {archived && <Banner tone="warn">This client is archived and hidden from the overview.</Banner>}

      {/* Details + targets */}
      <form action={updateClientAction} className="space-y-4 rounded-xl border border-border bg-surface p-5">
        <input type="hidden" name="client_id" value={client.id} />
        <div className="text-sm font-medium">Details</div>
        <Labeled label="Client name">
          <input name="name" required defaultValue={client.name} className={input} />
        </Labeled>
        <div className="grid grid-cols-2 gap-4">
          <Labeled label="Industry">
            <input name="industry" defaultValue={client.industry ?? ""} className={input} />
          </Labeled>
          <Labeled label="Website">
            <input name="website" defaultValue={client.website ?? ""} className={input} />
          </Labeled>
        </div>
        <Labeled label="Currency">
          <select name="currency" defaultValue={client.currency} className={input}>
            {["USD", "EGP", "SAR", "AED", "GBP", "EUR"].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Labeled>

        <div className="border-t border-border pt-4 text-sm font-medium">KPI targets</div>
        <Labeled label="Primary metric">
          <select name="primary_metric" defaultValue={target?.primary_metric ?? "cpa"} className={input}>
            <option value="cpa">CPA (cost per purchase)</option>
            <option value="roas">ROAS</option>
            <option value="cpl">CPL (cost per lead)</option>
          </select>
        </Labeled>
        <div className="grid grid-cols-2 gap-4">
          <Labeled label="Target CPA">
            <input name="target_cpa" type="number" step="0.01" defaultValue={num(target?.target_cpa)} className={input} />
          </Labeled>
          <Labeled label="Target ROAS">
            <input name="target_roas" type="number" step="0.01" defaultValue={num(target?.target_roas)} className={input} />
          </Labeled>
          <Labeled label="Target CPL">
            <input name="target_cpl" type="number" step="0.01" defaultValue={num(target?.target_cpl)} className={input} />
          </Labeled>
          <Labeled label="Monthly budget">
            <input name="monthly_budget" type="number" step="1" defaultValue={num(target?.monthly_budget)} className={input} />
          </Labeled>
        </div>
        <button className="rounded-lg bg-accent px-4 py-2 font-medium text-black">Save changes</button>
      </form>

      {/* Ad accounts */}
      <section className="space-y-3 rounded-xl border border-border bg-surface p-5">
        <div className="flex items-center justify-between">
          <div className="text-sm font-medium">Connected ad accounts</div>
          <Link href={`/clients/${client.id}/accounts`} className="text-sm text-muted underline">
            Link another
          </Link>
        </div>
        {client.ad_accounts.length === 0 && <div className="text-sm text-muted">None connected.</div>}
        {client.ad_accounts.map((a: { id: string; name: string; platform: string; external_id: string }) => (
          <form key={a.id} action={unlinkAdAccountAction} className="flex items-center justify-between rounded-lg border border-border px-4 py-3">
            <input type="hidden" name="client_id" value={client.id} />
            <input type="hidden" name="ad_account_id" value={a.id} />
            <div>
              <div className="text-sm font-medium">{a.name}</div>
              <div className="text-xs text-muted">
                {a.platform} · {a.external_id}
              </div>
            </div>
            <ConfirmButton
              label="Disconnect"
              message={`Disconnect ${a.name}? Its synced data is removed from Traction. Nothing changes in the ad account on Meta, and you can reconnect it any time.`}
            />
          </form>
        ))}
      </section>

      {/* Archive */}
      <form action={setClientArchivedAction} className="flex items-center justify-between rounded-xl border border-border bg-surface p-5">
        <input type="hidden" name="client_id" value={client.id} />
        <input type="hidden" name="archived" value={archived ? "0" : "1"} />
        <div>
          <div className="text-sm font-medium">{archived ? "Restore client" : "Archive client"}</div>
          <div className="text-sm text-muted">
            {archived
              ? "Show this client on the overview again."
              : "Hide from the overview and stop nightly syncs. All data is kept and you can restore it later."}
          </div>
        </div>
        <button className="rounded-lg border border-border bg-surface-2 px-3 py-1.5 text-sm hover:bg-border">
          {archived ? "Restore" : "Archive"}
        </button>
      </form>

      {/* Delete */}
      <form action={deleteClientAction} className="space-y-3 rounded-xl border border-bad/40 p-5">
        <input type="hidden" name="client_id" value={client.id} />
        <div className="text-sm font-medium text-bad">Delete client permanently</div>
        <p className="text-sm text-muted">
          Removes this client, its connected accounts and all synced data and history from Traction. This can&apos;t be undone.
          Nothing changes in the ad accounts on Meta.
        </p>
        <Labeled label={`Type "${client.name}" to confirm`}>
          <input name="confirm_name" autoComplete="off" required className={input} />
        </Labeled>
        <button className="rounded-lg bg-bad px-4 py-2 text-sm font-medium text-white">Delete client and all data</button>
      </form>
    </div>
  );
}

function Banner({ tone, children }: { tone: "good" | "warn" | "bad"; children: React.ReactNode }) {
  const cls = { good: "text-good", warn: "text-warn", bad: "text-bad" }[tone];
  return <div className={`rounded-lg border border-border bg-surface px-4 py-3 text-sm ${cls}`}>{children}</div>;
}

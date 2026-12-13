/**
 * New launch plan, sent to Traction Launch through the command inbox. Choosing a
 * client (and campaigns) links the plan here automatically once Launch creates it.
 * ?client= preloads that client's campaigns for linking.
 */
import { Suspense } from "react";
import { connection } from "next/server";
import { getLinkOptions } from "@/lib/launchesData";
import { queueNewLaunchAction } from "@/app/commandActions";
import { Breadcrumbs } from "@/components/ReportView";

export default function NewLaunchPage({ searchParams }: PageProps<"/launches/new">) {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-surface" />}>
      <NewLaunch searchParams={searchParams} />
    </Suspense>
  );
}

const CHANNELS = ["Meta Ads", "Google Ads", "TikTok Ads", "YouTube", "LinkedIn", "Email", "Push", "SMS", "In-App", "WhatsApp"];
const input = "mt-1 w-full rounded-lg border border-border bg-surface-2 px-3 py-2 outline-none focus:border-muted";

function L({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="text-muted">{label}</span>
      {children}
    </label>
  );
}

async function NewLaunch({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const sp = await searchParams;
  const clientId = typeof sp.client === "string" ? sp.client : null;
  const options = await getLinkOptions(clientId);

  return (
    <div className="max-w-2xl space-y-6">
      <Breadcrumbs items={[{ label: "Launches", href: "/launches" }, { label: "New plan" }]} />
      <div>
        <h1 className="text-2xl font-semibold">New launch plan</h1>
        <p className="text-sm text-muted">
          Created in Traction Launch the next time one of its apps is open (usually within a minute), then synced back here.
        </p>
      </div>
      {typeof sp.error === "string" && <div className="rounded-lg border border-bad/40 bg-surface px-4 py-3 text-sm text-bad">{sp.error}</div>}

      <form method="GET" className="flex flex-wrap items-end gap-2 rounded-xl border border-border bg-surface p-4">
        <L label="Client (optional, links the plan to real data)">
          <select name="client" defaultValue={clientId ?? ""} className={input}>
            <option value="">No client</option>
            {options.clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </L>
        <button className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm hover:bg-border">Use client</button>
      </form>

      <form action={queueNewLaunchAction} className="space-y-4 rounded-xl border border-border bg-surface p-5">
        <input type="hidden" name="client_id" value={clientId ?? ""} />
        <L label="Title">
          <input name="title" required maxLength={120} className={input} placeholder="Black Friday retargeting" />
        </L>
        <div className="grid grid-cols-2 gap-4">
          <L label="Scope">
            <select name="scope" defaultValue="MEDIA_ONLY" className={input}>
              <option value="MEDIA_ONLY">Media only</option>
              <option value="CRM_ONLY">CRM only</option>
              <option value="HYBRID">Media + CRM</option>
            </select>
          </L>
          <L label="Priority">
            <select name="priority" defaultValue="NORMAL" className={input}>
              <option value="FOCUS">Focus</option>
              <option value="NORMAL">Normal</option>
              <option value="LATER">Later</option>
            </select>
          </L>
          <L label="Launch date">
            <input name="launch_date" type="date" className={`${input} [color-scheme:dark]`} />
          </L>
          <L label="End date (optional, for pacing)">
            <input name="end_date" type="date" className={`${input} [color-scheme:dark]`} />
          </L>
          <L label="Planned budget (whole flight)">
            <input name="planned_budget" type="number" min="0" step="1" className={input} />
          </L>
          <L label="KPI">
            <input name="kpi_metric" maxLength={40} className={input} placeholder="ROAS, CPA, CPL…" />
          </L>
          <L label="KPI target">
            <input name="kpi_target" maxLength={40} className={input} placeholder="3.5x, EGP 40, 2%" />
          </L>
          <L label="CRM lifecycle stage (CRM / hybrid)">
            <select name="lifecycle_stage" defaultValue="" className={input}>
              <option value="">None</option>
              {["ONBOARDING", "ACTIVATION", "RETENTION", "UPSELL", "WINBACK"].map((s) => (
                <option key={s} value={s}>
                  {s.charAt(0) + s.slice(1).toLowerCase()}
                </option>
              ))}
            </select>
          </L>
          <L label="Landing page (UTM base URL)">
            <input name="utm_base_url" maxLength={300} className={input} placeholder="https://…" />
          </L>
        </div>
        <div>
          <div className="text-sm text-muted">Channels</div>
          <div className="mt-1 flex flex-wrap gap-3">
            {CHANNELS.map((c) => (
              <label key={c} className="flex items-center gap-1.5 text-sm">
                <input type="checkbox" name="channels" value={c} className="accent-white" />
                {c}
              </label>
            ))}
          </div>
        </div>
        <L label="Audience or trigger">
          <textarea name="audience" maxLength={300} rows={2} className={input} />
        </L>
        <L label="Notes">
          <textarea name="notes" maxLength={2000} rows={3} className={input} />
        </L>
        <label className="flex items-center gap-2 text-sm text-muted">
          <input type="checkbox" name="with_checklist" defaultChecked className="accent-white" />
          Add a starter QA checklist for this scope
        </label>
        {clientId && options.campaigns.length > 0 && (
          <div>
            <div className="text-sm text-muted">Link campaigns (optional)</div>
            <div className="mt-1 max-h-48 space-y-1 overflow-y-auto rounded-lg border border-border p-3">
              {options.campaigns.map((c) => (
                <label key={c.external_id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="campaign_ids" value={c.external_id} className="accent-white" />
                  {c.name}
                </label>
              ))}
            </div>
          </div>
        )}
        <button className="rounded-lg bg-accent px-4 py-2 font-medium text-black">Send to Traction Launch</button>
      </form>
    </div>
  );
}

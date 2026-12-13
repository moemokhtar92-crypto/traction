/**
 * One launch plan: plan vs actual, checklist, UTM link, creative briefs (with real
 * ad results once linked), the planner's performance log, and the controls to link
 * the plan to a client + campaigns. Plan content is read-only here (edit in Traction Launch).
 */
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { connection } from "next/server";
import { getLaunchDetail, getLinkOptions } from "@/lib/launchesData";
import { deleteLaunchAction, linkBriefAdsAction, linkLaunchAction } from "@/app/actions";
import { queueBriefAction, queueChecklistItemsAction, queueLaunchUpdateAction } from "@/app/commandActions";
import { fmtMoney, fmtNum, fmtPct, fmtX } from "@/lib/metrics";
import { Breadcrumbs } from "@/components/ReportView";
import { CopyButton } from "@/components/CopyButton";
import { ConfirmButton } from "@/components/ConfirmButton";
import { KPI_TONE, SCOPE, STATUS_LABEL } from "@/components/LaunchCard";
import { PACE_BAND, PACING_LABEL, PACING_TONE, type Pacing } from "@/lib/pacing";

export default function LaunchPage({ params, searchParams }: PageProps<"/launches/[id]">) {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-surface" />}>
      <LaunchDetail params={params} searchParams={searchParams} />
    </Suspense>
  );
}

interface Live {
  since: string;
  spend: number;
  revenue: number;
  purchases: number;
  leads: number;
  roas: number | null;
  cpa: number | null;
  budget_used: number | null;
  kpi: { metric: string; actual: number | null; target: number | null; status: string } | null;
}
interface Logged {
  entries: number;
  spend: number;
  revenue: number;
  conversions: number;
  roas: number | null;
  cpa: number | null;
  ctr: number | null;
}
interface AdResults {
  linked_ads: number;
  spend: number;
  ctr: number | null;
  hook_rate: number | null;
  hold_rate: number | null;
  cpa: number | null;
  roas: number | null;
}

async function LaunchDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const detail = await getLaunchDetail(id);
  if (!detail) notFound();
  const { launch: l, briefs, entries } = detail;

  // While choosing a client in the link form, ?client= previews its campaigns before saving
  const pickedClient = typeof sp.client === "string" ? sp.client : (l.traction_client?.id ?? null);
  const options = await getLinkOptions(pickedClient);
  const linkedAds = new Set(briefs.flatMap((b) => b.linked_ad_ids));
  const adsForBriefs = options.ads.filter(
    (a) => !l.linked_campaign_ids.length || l.linked_campaign_ids.includes(a.campaign_external_id ?? "") || linkedAds.has(a.external_id),
  );

  const cur = l.currency ?? "USD";
  const live = l.live_performance as Live | null;
  const logged = l.logged_performance as Logged | null;
  const pct = l.readiness === null ? null : Math.round(l.readiness * 100);

  return (
    <div className="max-w-5xl space-y-6">
      <Breadcrumbs items={[{ label: "Launches", href: "/launches" }, { label: l.title }]} />

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{l.title}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${SCOPE[l.scope].cls}`}>{SCOPE[l.scope].label}</span>
            <span>{STATUS_LABEL[l.status]}</span>
            <span>· {l.priority === "FOCUS" ? "Focus" : l.priority === "LATER" ? "Later" : "Normal"} priority</span>
            <span>· {l.launch_date ? (l.end_date ? `${l.launch_date} to ${l.end_date}` : l.launch_date) : "No launch date"}</span>
            {l.lifecycle_stage && <span>· {l.lifecycle_stage.toLowerCase()}</span>}
            {l.channels.length > 0 && <span>· {l.channels.join(", ")}</span>}
          </div>
        </div>
        <div className="text-right text-xs text-muted">
          Synced from Traction Launch {new Date(l.synced_at).toLocaleString()}
          <br />
          Edit the plan in Traction Launch
        </div>
      </div>

      {sp.linked && <Banner>Links saved.</Banner>}
      {sp.queued && (
        <Banner>
          Sent to Traction Launch. It applies within a minute while an app is open. <Link href="/launches/outbox" className="underline">Outbox</Link>
        </Banner>
      )}
      {typeof sp.error === "string" && <div className="rounded-lg border border-bad/40 bg-surface px-4 py-3 text-sm text-bad">{sp.error}</div>}
      {sp.brief_linked && <Banner>Ads linked to the brief.</Banner>}

      {/* Plan vs actual */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card label="Planned budget" value={l.planned_budget === null ? "–" : fmtMoney(l.planned_budget, cur)} />
        <Card
          label="Live spend"
          value={live ? fmtMoney(live.spend, cur) : "–"}
          hint={live ? (live.budget_used !== null ? `${Math.round(live.budget_used * 100)}% of budget · since ${live.since}` : `since ${live.since}`) : "Link campaigns below"}
        />
        <Card
          label={`KPI · ${l.kpi_metric ?? "not set"}`}
          value={live?.kpi?.actual != null ? String(live.kpi.actual) : "–"}
          hint={l.kpi_target ? `Target ${l.kpi_target}` : undefined}
          tone={live?.kpi ? KPI_TONE[live.kpi.status] : undefined}
        />
        <Card label="Checklist" value={pct === null ? "–" : `${pct}%`} hint={`${l.checklist.filter((c) => c.done).length} of ${l.checklist.length} done`} />
      </section>
      {l.pacing && <PacingPanel p={l.pacing} />}
      {live && (
        <div className="text-sm text-muted">
          Live results: {fmtNum(live.purchases)} purchases · revenue {fmtMoney(live.revenue, cur)} · ROAS {fmtX(live.roas)} · CPA {fmtMoney(live.cpa, cur)}
          {live.leads > 0 && ` · ${fmtNum(live.leads)} leads`}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Checklist */}
        <section className="rounded-xl border border-border bg-surface p-5">
          <div className="mb-3 text-sm font-medium">Launch checklist</div>
          {l.checklist.length === 0 && <div className="text-sm text-muted">No checklist items.</div>}
          <ul className="space-y-1.5">
            {l.checklist.map((c) => (
              <li key={c.id} className="flex items-start gap-2 text-sm">
                <span className={c.done ? "text-good" : "text-muted"}>{c.done ? "✓" : "○"}</span>
                <span className={c.done ? "text-muted line-through" : ""}>{c.label}</span>
                {c.category && <span className="ml-auto text-xs text-muted">{c.category}</span>}
              </li>
            ))}
          </ul>
        </section>

        {/* Plan details */}
        <section className="space-y-4 rounded-xl border border-border bg-surface p-5 text-sm">
          <div>
            <div className="mb-1 font-medium">Tracking link</div>
            {l.utm_url ? (
              <div className="flex gap-2">
                <code className="flex-1 overflow-x-auto whitespace-nowrap rounded-lg border border-border bg-background px-3 py-2 text-xs">{l.utm_url}</code>
                <CopyButton text={l.utm_url} />
              </div>
            ) : (
              <div className="text-muted">No UTM base URL set.</div>
            )}
          </div>
          {l.audience_or_trigger && (
            <div>
              <div className="mb-1 font-medium">{l.scope === "CRM_ONLY" ? "Trigger" : "Audience"}</div>
              <div className="whitespace-pre-wrap text-muted">{l.audience_or_trigger}</div>
            </div>
          )}
          {l.notes && (
            <div>
              <div className="mb-1 font-medium">Notes</div>
              <div className="whitespace-pre-wrap text-muted">{l.notes}</div>
            </div>
          )}
          {l.actual_spend !== null && l.actual_spend > 0 && (
            <div className="text-muted">Spend entered in Launch: {fmtMoney(l.actual_spend, cur)}</div>
          )}
        </section>
      </div>

      {/* Send changes to Traction Launch (applied by the apps via the command inbox) */}
      <section className="space-y-4 rounded-xl border border-border bg-surface p-5">
        <div>
          <div className="text-sm font-medium">Send to Traction Launch</div>
          <p className="text-sm text-muted">Changes are applied in the Launch apps (and Firestore) the next time one is open, then synced back.</p>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <form action={queueLaunchUpdateAction} className="space-y-2">
            <input type="hidden" name="launch_traction_id" value={l.traction_id} />
            <input type="hidden" name="target_id" value={l.id} />
            <div className="flex gap-2">
              <select name="status" defaultValue="" className="flex-1 rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm">
                <option value="">Status: no change</option>
                {Object.entries(STATUS_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <select name="priority" defaultValue="" className="flex-1 rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm">
                <option value="">Priority: no change</option>
                <option value="FOCUS">Focus</option>
                <option value="NORMAL">Normal</option>
                <option value="LATER">Later</option>
              </select>
            </div>
            <button className="rounded-lg border border-border bg-surface-2 px-3 py-1.5 text-sm hover:bg-border">Send update</button>
          </form>
          <form action={queueChecklistItemsAction} className="space-y-2">
            <input type="hidden" name="launch_traction_id" value={l.traction_id} />
            <input type="hidden" name="target_id" value={l.id} />
            <textarea
              name="items"
              rows={3}
              required
              placeholder={"Add checklist items, one per line\ne.g. Verify Purchase event deduplication"}
              className="w-full rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm outline-none focus:border-muted"
            />
            <div className="flex gap-2">
              <input name="category" placeholder="Category (optional)" maxLength={60} className="flex-1 rounded-lg border border-border bg-surface-2 px-3 py-1.5 text-sm" />
              <button className="rounded-lg border border-border bg-surface-2 px-3 py-1.5 text-sm hover:bg-border">Add items</button>
            </div>
          </form>
        </div>
        <details>
          <summary className="cursor-pointer text-sm text-muted">New creative brief for this launch</summary>
          <form action={queueBriefAction} className="mt-3 grid gap-2 md:grid-cols-2">
            <input type="hidden" name="launch_traction_id" value={l.traction_id} />
            <input type="hidden" name="project_id" value={l.id} />
            <input name="title" required maxLength={120} placeholder="Brief title" className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm" />
            <select name="platform" defaultValue="META" className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm">
              {["META", "TIKTOK", "GOOGLE", "YOUTUBE", "LINKEDIN"].map((p) => (
                <option key={p} value={p}>
                  {p.charAt(0) + p.slice(1).toLowerCase()}
                </option>
              ))}
            </select>
            <input name="format" maxLength={60} placeholder="Format, e.g. Reels 9:16 UGC" className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm" />
            <input name="angle" maxLength={80} placeholder="Angle, e.g. Social proof" className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm" />
            <input name="persona" maxLength={200} placeholder="Target persona" className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm md:col-span-2" />
            <textarea name="hook" maxLength={400} rows={2} placeholder="0-3s hook" className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm md:col-span-2" />
            <textarea name="body" maxLength={2000} rows={3} placeholder="Body script" className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm md:col-span-2" />
            <input name="cta" maxLength={120} placeholder="CTA" className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm" />
            <button className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm hover:bg-border">Send brief</button>
          </form>
        </details>
      </section>

      {/* Link to client + campaigns */}
      <section className="space-y-3 rounded-xl border border-border bg-surface p-5">
        <div className="text-sm font-medium">Link to real campaigns</div>
        <p className="text-sm text-muted">Pick the client, then the campaigns that belong to this launch. Traction then tracks live spend and the KPI against the plan.</p>
        <form method="GET" className="flex flex-wrap items-end gap-2">
          <label className="text-sm">
            <span className="text-muted">Client</span>
            <select name="client" defaultValue={pickedClient ?? ""} className="mt-1 block rounded-lg border border-border bg-surface-2 px-3 py-2">
              <option value="">No client</option>
              {options.clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <button className="rounded-lg border border-border bg-surface-2 px-3 py-2 text-sm hover:bg-border">Show campaigns</button>
        </form>
        <form action={linkLaunchAction} className="space-y-3">
          <input type="hidden" name="launch_id" value={l.traction_id} />
          <input type="hidden" name="client_id" value={pickedClient ?? ""} />
          {pickedClient && (
            <div className="max-h-64 space-y-1 overflow-y-auto rounded-lg border border-border p-3">
              {options.campaigns.length === 0 && <div className="text-sm text-muted">This client has no synced campaigns yet.</div>}
              {options.campaigns.map((c) => (
                <label key={c.external_id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="campaign_ids" value={c.external_id} defaultChecked={l.linked_campaign_ids.includes(c.external_id)} className="accent-white" />
                  <span>{c.name}</span>
                  <span className={`ml-auto text-xs ${c.status === "ACTIVE" ? "text-good" : "text-muted"}`}>{(c.status ?? "").toLowerCase()}</span>
                </label>
              ))}
            </div>
          )}
          <button className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-black">Save links</button>
        </form>
      </section>

      {/* Creative briefs */}
      <section id="briefs" className="space-y-3">
        <div className="text-sm font-medium">Creative briefs ({briefs.length})</div>
        {briefs.length === 0 && <div className="text-sm text-muted">No briefs for this launch in Traction Launch&apos;s Creative Studio.</div>}
        {briefs.map((b) => {
          const r = b.ad_results as AdResults | null;
          return (
            <div key={b.traction_id} className="space-y-3 rounded-xl border border-border bg-surface p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="font-medium">{b.title}</div>
                  <div className="text-xs text-muted">{[b.platform, b.format, b.angle, b.target_persona].filter(Boolean).join(" · ")}</div>
                </div>
                <span className={`rounded-full px-2 py-0.5 text-xs ${b.status === "WINNER" ? "bg-good/15 text-good" : "bg-surface-2 text-muted"}`}>{b.status.toLowerCase()}</span>
              </div>
              {b.hook && (
                <div className="rounded-lg border-l-2 border-warn bg-background px-3 py-2 text-sm">
                  <span className="text-xs text-warn">0-3s hook</span>
                  <div>{b.hook}</div>
                </div>
              )}
              {r ? (
                <div className="text-sm text-muted">
                  {r.linked_ads} linked ad{r.linked_ads === 1 ? "" : "s"}: spend {fmtMoney(r.spend, cur)} · CTR {fmtPct(r.ctr)} · hook {fmtPct(r.hook_rate)} · hold{" "}
                  {fmtPct(r.hold_rate)} · CPA {fmtMoney(r.cpa, cur)} · ROAS {fmtX(r.roas)}
                </div>
              ) : null}
              {adsForBriefs.length > 0 && (
                <details>
                  <summary className="cursor-pointer text-sm text-muted">Link ads made from this brief</summary>
                  <form action={linkBriefAdsAction} className="mt-2 space-y-2">
                    <input type="hidden" name="brief_id" value={b.traction_id} />
                    <input type="hidden" name="launch_id" value={l.traction_id} />
                    <div className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-border p-3">
                      {adsForBriefs.map((a) => (
                        <label key={a.external_id} className="flex items-center gap-2 text-sm">
                          <input type="checkbox" name="ad_ids" value={a.external_id} defaultChecked={b.linked_ad_ids.includes(a.external_id)} className="accent-white" />
                          {/* eslint-disable-next-line @next/next/no-img-element -- Meta CDN thumbnails */}
                          {a.thumbnail_url && <img src={a.thumbnail_url} alt="" className="h-8 w-8 rounded object-cover" />}
                          <span className="truncate">{a.name}</span>
                        </label>
                      ))}
                    </div>
                    <button className="rounded-lg border border-border bg-surface-2 px-3 py-1.5 text-sm hover:bg-border">Save ad links</button>
                  </form>
                </details>
              )}
            </div>
          );
        })}
      </section>

      {/* Planner's performance log */}
      <section className="space-y-3">
        <div className="text-sm font-medium">
          Performance log from Traction Launch ({entries.length})
          {logged && (
            <span className="ml-2 font-normal text-muted">
              total spend {fmtMoney(logged.spend, cur)} · revenue {fmtMoney(logged.revenue, cur)} · ROAS {fmtX(logged.roas)} · CPA {fmtMoney(logged.cpa, cur)}
            </span>
          )}
        </div>
        {entries.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="tabular w-full text-sm">
              <thead className="bg-surface text-left text-xs uppercase text-muted">
                <tr>
                  <th className="px-4 py-2">Campaign</th>
                  <th className="px-3 py-2">Channel</th>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2 text-right">Spend</th>
                  <th className="px-3 py-2 text-right">Revenue</th>
                  <th className="px-3 py-2 text-right">Conv.</th>
                  <th className="px-3 py-2 text-right">ROAS</th>
                  <th className="px-3 py-2">Source</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.traction_id} className="border-t border-border">
                    <td className="px-4 py-2">{e.campaign_name}</td>
                    <td className="px-3 py-2 text-muted">{e.channel}</td>
                    <td className="px-3 py-2 text-muted">{e.date_label ?? ""}</td>
                    <td className="px-3 py-2 text-right">{fmtMoney(e.spend, cur)}</td>
                    <td className="px-3 py-2 text-right">{fmtMoney(e.revenue, cur)}</td>
                    <td className="px-3 py-2 text-right">{fmtNum(e.conversions)}</td>
                    <td className="px-3 py-2 text-right">{fmtX(e.roas)}</td>
                    <td className="px-3 py-2 text-xs text-muted">{e.source_type === "CSV_UPLOAD" ? `CSV · ${e.import_batch_name ?? ""}` : "Manual"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <form action={deleteLaunchAction} className="flex items-center justify-between rounded-xl border border-border p-5 text-sm">
        <input type="hidden" name="launch_id" value={l.traction_id} />
        <span className="text-muted">Remove this plan from Traction (Traction Launch sends it again on its next save).</span>
        <ConfirmButton label="Remove" message={`Remove "${l.title}" from Traction? It stays in Traction Launch.`} />
      </form>

      <Link href="/launches" className="text-sm text-muted underline">
        ← All launches
      </Link>
    </div>
  );
}

function Card({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: string }) {
  return (
    <div className="rounded-xl border border-border bg-surface p-4">
      <div className="text-xs uppercase tracking-wide text-muted">{label}</div>
      <div className={`tabular mt-1 text-2xl font-semibold ${tone ?? ""}`}>{value}</div>
      {hint && <div className="mt-1 text-xs text-muted">{hint}</div>}
    </div>
  );
}

function Banner({ children }: { children: React.ReactNode }) {
  return <div className="rounded-lg border border-border bg-surface px-4 py-3 text-sm text-good">{children}</div>;
}

/** Budget pacing: spend so far vs an even daily pace across the flight. */
function PacingPanel({ p }: { p: Pacing }) {
  const used = Math.min(p.budget_used_pct, 100);
  const expectedPct = p.expected_to_date !== null && p.planned_budget ? Math.min((p.expected_to_date / p.planned_budget) * 100, 100) : null;
  return (
    <section className="space-y-2 rounded-xl border border-border bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="font-medium">Budget pacing</span>
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${PACING_TONE[p.status]}`}>{PACING_LABEL[p.status]}</span>
        </div>
        <span className="text-xs text-muted">
          Through {p.as_of} · day {p.days_elapsed}
          {p.days_total ? ` of ${p.days_total}` : ""}
        </span>
      </div>
      <div className="relative h-2 rounded-full bg-surface-2" title="Bar: spent. Line: where spend should be by now.">
        <div className="h-2 rounded-full bg-accent" style={{ width: `${used}%` }} />
        {expectedPct !== null && <div className="absolute -top-1 h-4 w-0.5 bg-foreground" style={{ left: `${expectedPct}%` }} />}
      </div>
      <div className="text-sm text-muted">
        Spent {fmtMoney(p.spent_to_date, p.currency)} of {fmtMoney(p.planned_budget, p.currency)} ({p.budget_used_pct}%)
        {p.expected_to_date !== null && ` · expected by now ${fmtMoney(p.expected_to_date, p.currency)}`}
        {p.pace_ratio !== null && ` · pace ${p.pace_ratio.toFixed(2)}x`}
        {p.status === "NO_END_DATE" && " · add an End date in Traction Launch to see pacing"}
      </div>
      <div className="text-xs text-muted">
        On pace = within {Math.round((1 - PACE_BAND.low) * 100)}% of an even daily spend. Today is left out until the next sync.
      </div>
    </section>
  );
}

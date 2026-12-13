/**
 * Launches: plans synced from Traction Launch, as a time-horizon timeline or a
 * CRM lifecycle board (the same two views as the Launch apps).
 * Query: ?view=timeline|crm  ?scope=MEDIA_ONLY|CRM_ONLY|HYBRID
 */
import Link from "next/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { CRM_STAGES, getLaunches, TIMELINE, timelineGroup } from "@/lib/launchesData";
import { LaunchCard } from "@/components/LaunchCard";

export default function LaunchesPage({ searchParams }: PageProps<"/launches">) {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-surface" />}>
      <Launches searchParams={searchParams} />
    </Suspense>
  );
}

const SCOPES = [
  { id: "", label: "All" },
  { id: "MEDIA_ONLY", label: "Media only" },
  { id: "CRM_ONLY", label: "CRM only" },
  { id: "HYBRID", label: "Media + CRM" },
];

async function Launches({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection();
  const sp = await searchParams;
  const view = sp.view === "crm" ? "crm" : "timeline";
  const scope = typeof sp.scope === "string" ? sp.scope : "";
  const launches = await getLaunches({ scope });

  const active = launches.filter((l) => l.status !== "DONE");
  const withChecklist = active.filter((l) => l.readiness !== null);
  const avgReady = withChecklist.length ? withChecklist.reduce((s, l) => s + (l.readiness ?? 0), 0) / withChecklist.length : null;
  const linked = launches.filter((l) => l.live_performance).length;
  const qs = (next: Record<string, string>) => {
    const p = new URLSearchParams({ ...(scope ? { scope } : {}), ...(view === "crm" ? { view } : {}), ...next });
    for (const [k, v] of [...p.entries()]) if (!v) p.delete(k);
    return `/launches${p.size ? `?${p}` : ""}`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Launches</h1>
          <p className="text-sm text-muted">Plans synced from Traction Launch. Link them to clients and campaigns here, or send new plans and changes to Launch.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/launches/outbox" className="rounded-lg border border-border px-3 py-1.5 text-sm text-muted hover:bg-surface">
            Outbox
          </Link>
          <Link href="/launches/new" className="rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-black">
            + New plan
          </Link>
          <div className="flex overflow-hidden rounded-lg border border-border text-sm">
            {(["timeline", "crm"] as const).map((v) => (
              <Link key={v} href={qs({ view: v === "crm" ? "crm" : "" })} className={`px-3 py-1.5 ${view === v ? "bg-accent text-black" : "bg-surface-2 text-muted"}`}>
                {v === "timeline" ? "Timeline" : "CRM lifecycle"}
              </Link>
            ))}
          </div>
        </div>
      </div>

      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Active launches" value={String(active.length)} />
        <Stat label="Overall readiness" value={avgReady === null ? "–" : `${Math.round(avgReady * 100)}%`} />
        <Stat label="Focus items" value={String(active.filter((l) => l.priority === "FOCUS").length)} />
        <Stat label="Linked to live data" value={`${linked} of ${launches.length}`} />
      </section>

      <div className="flex flex-wrap gap-2">
        {SCOPES.map((s) => (
          <Link
            key={s.id}
            href={qs({ scope: s.id })}
            className={`rounded-full border px-3 py-1 text-sm ${scope === s.id ? "border-accent bg-accent text-black" : "border-border text-muted hover:bg-surface"}`}
          >
            {s.label}
          </Link>
        ))}
      </div>

      {launches.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border p-10 text-center text-sm text-muted">
          No launch plans synced yet. Connect Traction Launch with an API key from <Link href="/settings/api-keys" className="underline">API</Link>.
        </div>
      ) : view === "timeline" ? (
        <div className="grid gap-4 lg:grid-cols-5">
          {TIMELINE.map((g) => {
            const items = launches.filter((l) => timelineGroup(l) === g.id);
            return (
              <section key={g.id} className="space-y-3">
                <div>
                  <div className={`text-sm font-medium ${g.id === "attention" && items.length ? "text-warn" : ""}`}>
                    {g.title} <span className="text-muted">({items.length})</span>
                  </div>
                  {g.hint && <div className="text-xs text-muted">{g.hint}</div>}
                </div>
                {items.map((l) => (
                  <LaunchCard key={l.traction_id} l={l} />
                ))}
              </section>
            );
          })}
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-5">
          {CRM_STAGES.map((stage) => {
            const items = launches.filter((l) => l.lifecycle_stage === stage);
            return (
              <section key={stage} className="space-y-3">
                <div className="text-sm font-medium">
                  {stage === "WINBACK" ? "Win-back" : stage.charAt(0) + stage.slice(1).toLowerCase()} <span className="text-muted">({items.length})</span>
                </div>
                {items.map((l) => (
                  <LaunchCard key={l.traction_id} l={l} />
                ))}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border bg-surface p-4">
      <div className="text-xs uppercase tracking-wide text-muted">{label}</div>
      <div className="tabular mt-1 text-2xl font-semibold">{value}</div>
    </div>
  );
}

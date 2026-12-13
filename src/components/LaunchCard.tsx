import Link from "next/link";
import type { Launch } from "@/lib/launchesData";
import { fmtMoney } from "@/lib/metrics";
import { PACING_LABEL, PACING_TONE } from "@/lib/pacing";

/** Scope colors follow Traction Launch: cobalt = media, emerald = CRM, violet = hybrid. */
export const SCOPE = {
  MEDIA_ONLY: { label: "Media", cls: "bg-blue-500/15 text-blue-300" },
  CRM_ONLY: { label: "CRM", cls: "bg-emerald-500/15 text-emerald-300" },
  HYBRID: { label: "Media + CRM", cls: "bg-violet-500/15 text-violet-300" },
} as const;

export const STATUS_LABEL: Record<string, string> = { DRAFT: "Draft", QA: "QA & setup", READY: "Ready", LIVE: "Live", DONE: "Done" };

export const KPI_TONE: Record<string, string> = {
  on_track: "text-good",
  at_risk: "text-warn",
  off_track: "text-bad",
  no_target: "text-muted",
  no_data: "text-muted",
  not_tracked: "text-muted",
};

/** Compact plan card for the roadmap, CRM board and client pages. */
export function LaunchCard({ l }: { l: Launch }) {
  const pct = l.readiness === null ? null : Math.round(l.readiness * 100);
  const cur = l.currency ?? "USD";
  const live = l.live_performance as { spend: number; kpi: { actual: number | null; status: string } | null } | null;
  return (
    <Link href={`/launches/${l.traction_id}`} className="block space-y-2 rounded-xl border border-border bg-surface p-4 hover:border-muted">
      <div className="flex items-start justify-between gap-2">
        <div className="font-medium leading-snug">
          {l.priority === "FOCUS" && <span className="mr-1 text-warn" title="Focus">●</span>}
          {l.title}
        </div>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${SCOPE[l.scope].cls}`}>{SCOPE[l.scope].label}</span>
      </div>
      <div className="text-xs text-muted">
        {[l.traction_client?.name, l.launch_date ?? "No date", STATUS_LABEL[l.status], l.channels.slice(0, 3).join(", ")].filter(Boolean).join(" · ")}
      </div>
      {pct !== null && (
        <div className="flex items-center gap-2">
          <div className="h-1.5 flex-1 rounded-full bg-surface-2">
            <div className={`h-1.5 rounded-full ${pct === 100 ? "bg-good" : pct >= 60 ? "bg-accent" : "bg-warn"}`} style={{ width: `${pct}%` }} />
          </div>
          <span className="w-16 text-right text-xs text-muted">{pct}% ready</span>
        </div>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {l.planned_budget !== null && (
          <span className="text-muted">
            Budget {fmtMoney(l.planned_budget, cur)}
            {live && ` · live spend ${fmtMoney(live.spend, cur)}`}
          </span>
        )}
        {l.pacing && (
          <span className={`rounded-full px-1.5 ${PACING_TONE[l.pacing.status]}`} title={`${l.pacing.budget_used_pct}% of budget spent`}>
            {PACING_LABEL[l.pacing.status]}
          </span>
        )}
        {l.kpi_metric && (
          <span className={live?.kpi ? KPI_TONE[live.kpi.status] : "text-muted"}>
            {l.kpi_metric} {l.kpi_target ?? ""}
            {live?.kpi?.actual != null && ` · actual ${live.kpi.actual}`}
          </span>
        )}
      </div>
    </Link>
  );
}

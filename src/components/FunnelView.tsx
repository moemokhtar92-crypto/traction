/**
 * Conversion funnel for any report level (client, campaign, ad set): how many people
 * made it from one step to the next, and where the biggest drop-off is.
 *
 * Bars show the step rate (share of the previous step that continued), which is the
 * number to act on; raw counts sit beside them. Steps with no tracked events are left
 * out instead of showing a false 0% cliff (e.g. no add-to-cart event on the pixel).
 */
import { fmtNum, type Totals } from "@/lib/metrics";

type StepKey = "impressions" | "linkClicks" | "landingPageViews" | "addToCart" | "initiateCheckout" | "purchases" | "leads";

const STEPS: Record<"purchases" | "leads", { key: StepKey; label: string; action: string }[]> = {
  purchases: [
    { key: "impressions", label: "Impressions", action: "" },
    { key: "linkClicks", label: "Link clicks", action: "Hook and offer in the ad" },
    { key: "landingPageViews", label: "Landing page views", action: "Page speed, tracking, accidental clicks" },
    { key: "addToCart", label: "Add to cart", action: "Landing page and offer match the ad" },
    { key: "initiateCheckout", label: "Checkout started", action: "Price, shipping or fees shown too late" },
    { key: "purchases", label: "Purchases", action: "Checkout friction, payment options" },
  ],
  leads: [
    { key: "impressions", label: "Impressions", action: "" },
    { key: "linkClicks", label: "Link clicks", action: "Hook and offer in the ad" },
    { key: "landingPageViews", label: "Landing page views", action: "Page speed, tracking, accidental clicks" },
    { key: "leads", label: "Leads", action: "Form length, trust, the offer" },
  ],
};

function build(t: Totals, goal: "purchases" | "leads") {
  const steps = STEPS[goal].filter((s, i) => i === 0 || i === STEPS[goal].length - 1 || t[s.key] > 0);
  return steps.map((s, i) => {
    const value = t[s.key];
    const before = i === 0 ? null : t[steps[i - 1].key];
    return { ...s, value, rate: before ? value / before : null };
  });
}

const pct = (r: number | null) => (r === null ? "–" : `${(r * 100).toFixed(r < 0.1 ? 2 : 1)}%`);

export function FunnelView({ totals, previous, goal }: { totals: Totals; previous: Totals; goal: "purchases" | "leads" }) {
  const steps = build(totals, goal);
  const prevSteps = new Map(build(previous, goal).map((s) => [s.key, s.rate]));
  if (!totals.impressions) return null;

  // Biggest drop-off: lowest step rate after the click (impressions -> clicks is CTR, always low)
  const afterClick = steps.slice(2).filter((s) => s.rate !== null);
  const worst = afterClick.length ? afterClick.reduce((a, b) => (b.rate! < a.rate! ? b : a)) : null;
  const overall = steps.at(-1)!.value / totals.impressions;

  return (
    <section className="rounded-xl border border-border bg-surface p-5">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-medium">Funnel</h2>
        <span className="text-xs text-muted">
          Bar = share of the previous step that continued · vs previous period in brackets · impression to {steps.at(-1)!.label.toLowerCase()}{" "}
          {pct(overall)}
        </span>
      </div>
      <div className="space-y-2">
        {steps.map((s) => {
          const prev = prevSteps.get(s.key) ?? null;
          const delta = s.rate !== null && prev ? (s.rate - prev) / prev : null;
          const isWorst = worst?.key === s.key;
          return (
            <div key={s.key} className="grid grid-cols-[10rem_1fr_9rem] items-center gap-3 text-sm">
              <div className={isWorst ? "font-medium text-warn" : ""}>{s.label}</div>
              <div className="h-5 rounded bg-surface-2">
                {s.rate !== null && (
                  <div className={`h-5 rounded ${isWorst ? "bg-warn" : "bg-accent"}`} style={{ width: `${Math.max(Math.min(s.rate, 1) * 100, 1)}%` }} />
                )}
              </div>
              <div className="text-right tabular-nums">
                {fmtNum(s.value)} <span className="text-muted">· {pct(s.rate)}</span>
                {delta !== null && Math.abs(delta) >= 0.05 && (
                  <span className={delta > 0 ? "text-good" : "text-bad"}> ({delta > 0 ? "▲" : "▼"}{Math.abs(delta * 100).toFixed(0)}%)</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {worst && (
        <p className="mt-4 text-sm text-muted">
          Biggest drop-off: <span className="text-warn">{worst.label}</span> ({pct(worst.rate)} of the step before). Usually: {worst.action.toLowerCase()}.
        </p>
      )}
    </section>
  );
}

/**
 * Public API response shapes.
 *
 * The API is a contract with external apps (Traction Launch, future integrations),
 * so everything it returns goes through these functions. Internal types can change
 * freely; these shapes only change with a new API version.
 *
 * Conventions:
 * - snake_case keys
 * - money in the client's currency as plain numbers (no formatting)
 * - rates as fractions: ctr 0.0123 means 1.23%
 * - null when a metric can't be computed (e.g. CPA with zero purchases)
 */

import "server-only";
import { kpis, type Totals } from "@/lib/metrics";
import type { DateRange } from "@/lib/dateRange";

type Kpis = ReturnType<typeof kpis>;

/** All metrics for one period. */
export function serializeMetrics(t: Totals) {
  const k: Kpis = kpis(t);
  return {
    spend: round(k.spend),
    impressions: k.impressions,
    frequency: round(k.frequency, 3),
    cpm: round(k.cpm),
    clicks: k.clicks,
    link_clicks: k.linkClicks,
    ctr: round(k.ctr, 5),
    ctr_all: round(k.ctrAll, 5),
    cpc: round(k.cpc),
    landing_page_views: k.landingPageViews,
    cost_per_landing_page_view: round(k.costPerLpv),
    add_to_cart: k.addToCart,
    cost_per_add_to_cart: round(k.costPerAtc),
    initiate_checkout: k.initiateCheckout,
    cost_per_checkout: round(k.costPerCheckout),
    purchases: k.purchases,
    revenue: round(k.revenue),
    cpa: round(k.cpa),
    roas: round(k.roas, 3),
    aov: round(k.aov),
    conversion_rate: round(k.cvr, 5),
    leads: k.leads,
    cpl: round(k.cpl),
    video_3s_views: k.videoViews,
    hook_rate: round(k.hookRate, 5),
    thruplays: k.thruplays,
    hold_rate: round(k.holdRate, 5),
  };
}

export type ApiMetrics = ReturnType<typeof serializeMetrics>;

/** Relative change per headline metric, as a fraction (0.12 = +12%). Null when there's no base to compare. */
export function serializeChange(current: Totals, previous: Totals) {
  const c = kpis(current);
  const p = kpis(previous);
  const pct = (a: number | null, b: number | null) => (a === null || b === null || b === 0 ? null : round((a - b) / b, 4));
  return {
    spend: pct(c.spend, p.spend),
    purchases: pct(c.purchases, p.purchases),
    revenue: pct(c.revenue, p.revenue),
    cpa: pct(c.cpa, p.cpa),
    roas: pct(c.roas, p.roas),
    leads: pct(c.leads, p.leads),
    cpl: pct(c.cpl, p.cpl),
    ctr: pct(c.ctr, p.ctr),
    cpc: pct(c.cpc, p.cpc),
    cpm: pct(c.cpm, p.cpm),
  };
}

export interface TargetRow {
  primary_metric?: string | null;
  target_cpa?: number | string | null;
  target_roas?: number | string | null;
  target_cpl?: number | string | null;
  monthly_budget?: number | string | null;
}

const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));

/** Client KPI targets as numbers. */
export function serializeTargets(t: TargetRow | null | undefined) {
  return {
    primary_metric: (t?.primary_metric ?? "cpa") as "cpa" | "roas" | "cpl",
    target_cpa: num(t?.target_cpa),
    target_roas: num(t?.target_roas),
    target_cpl: num(t?.target_cpl),
    monthly_budget: num(t?.monthly_budget),
  };
}

/**
 * How the primary metric is doing against its target:
 * on_track (meets target), at_risk (within 20%), off_track (worse), no_target, no_data.
 */
export function targetStatus(t: TargetRow | null | undefined, totals: Totals) {
  const targets = serializeTargets(t);
  const k = kpis(totals);
  const metric = targets.primary_metric;
  const value = metric === "roas" ? k.roas : metric === "cpl" ? k.cpl : k.cpa;
  const target = metric === "roas" ? targets.target_roas : metric === "cpl" ? targets.target_cpl : targets.target_cpa;
  if (!target) return { metric, value: round(value), target: null, status: "no_target" as const };
  if (value === null) return { metric, value: null, target, status: "no_data" as const };
  // For ROAS higher is better; for costs lower is better
  const ratio = metric === "roas" ? target / value : value / target;
  const status = ratio <= 1 ? "on_track" : ratio <= 1.2 ? "at_risk" : "off_track";
  return { metric, value: round(value), target, status: status as "on_track" | "at_risk" | "off_track" };
}

/**
 * Month-to-date budget pacing. expected_spend is a straight-line share of the
 * monthly budget; pace is actual / expected (1.0 = exactly on pace).
 */
export function serializePacing(monthlyBudget: number | null, monthToDateSpend: number, today = new Date()) {
  if (!monthlyBudget) return null;
  const day = today.getUTCDate();
  const daysInMonth = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0)).getUTCDate();
  const expected = (monthlyBudget * day) / daysInMonth;
  const pace = expected > 0 ? monthToDateSpend / expected : null;
  return {
    monthly_budget: monthlyBudget,
    month_to_date_spend: round(monthToDateSpend),
    expected_spend_to_date: round(expected),
    budget_used: round(monthToDateSpend / monthlyBudget, 4),
    pace: round(pace, 3),
    status: pace === null ? "no_data" : pace > 1.1 ? "overspending" : pace < 0.9 ? "underspending" : "on_pace",
    projected_month_spend: round((monthToDateSpend / day) * daysInMonth),
  };
}

/** The resolved date range, echoed in every response so callers know exactly what they got. */
export const serializeRange = (r: DateRange) => ({
  preset: r.preset,
  since: r.since,
  until: r.until,
  days: r.days,
  previous_since: r.prevSince,
  previous_until: r.prevUntil,
});

function round(v: number | null, digits = 2) {
  if (v === null || !Number.isFinite(v)) return null;
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

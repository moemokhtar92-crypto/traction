/**
 * Budget pacing for a launch plan: is real spend where it should be by now?
 *
 * The flight runs from launch_date to end_date (both inclusive, business timezone).
 * Spend is counted through yesterday ("as of"), because today's numbers are partial
 * until the next sync. Expected spend assumes an even daily budget across the flight.
 *
 * Calculated only here, in Traction. Traction Launch displays the result from the API.
 */

export type PacingStatus = "NOT_STARTED" | "ON_PACE" | "OVERSPENDING" | "UNDERSPENDING" | "ENDED" | "NO_END_DATE";

export interface Pacing {
  status: PacingStatus;
  planned_budget: number;
  spent_to_date: number;
  /** Spend expected by as_of at an even pace. Null without an end date. */
  expected_to_date: number | null;
  /** spent / expected. 1 = exactly on pace. Null when nothing is expected yet. */
  pace_ratio: number | null;
  budget_used_pct: number;
  days_elapsed: number;
  days_total: number | null;
  currency: string;
  /** Last day counted (YYYY-MM-DD). */
  as_of: string;
}

/** Within ±10% of the expected spend counts as on pace. */
export const PACE_BAND = { low: 0.9, high: 1.1 } as const;

const DAY = 86_400_000;
const toMs = (d: string) => Date.parse(`${d}T00:00:00Z`);
const addDays = (d: string, n: number) => new Date(toMs(d) + n * DAY).toISOString().slice(0, 10);
/** Days from a to b inclusive (a <= b gives >= 1). */
const daysInclusive = (a: string, b: string) => Math.round((toMs(b) - toMs(a)) / DAY) + 1;
const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;

/** Today's date (YYYY-MM-DD) in the business timezone, matching how plan dates are stored. */
export function businessToday(timeZone = "Africa/Cairo", now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export interface PacingInput {
  plannedBudget: number | null;
  launchDate: string | null;
  endDate: string | null;
  currency: string;
  /** Daily spend of the plan's linked campaigns. */
  daily: { date: string; spend: number }[];
  today?: string;
}

/** Null when pacing can't mean anything: no budget or no launch date. */
export function computePacing({ plannedBudget, launchDate, endDate, currency, daily, today = businessToday() }: PacingInput): Pacing | null {
  if (!plannedBudget || plannedBudget <= 0 || !launchDate) return null;

  const daysTotal = endDate ? daysInclusive(launchDate, endDate) : null;
  const base = { planned_budget: round(plannedBudget, 2), currency, days_total: daysTotal };

  // Nothing complete to measure until the first full day has passed
  if (today <= launchDate) {
    return { ...base, status: "NOT_STARTED", spent_to_date: 0, expected_to_date: endDate ? 0 : null, pace_ratio: null, budget_used_pct: 0, days_elapsed: 0, as_of: launchDate };
  }

  const yesterday = addDays(today, -1);
  const through = endDate && endDate < yesterday ? endDate : yesterday;
  const spent = daily.filter((d) => d.date >= launchDate && d.date <= through).reduce((s, d) => s + d.spend, 0);
  const daysElapsed = daysInclusive(launchDate, through);
  const common = {
    ...base,
    spent_to_date: round(spent, 2),
    budget_used_pct: round((spent / plannedBudget) * 100, 1),
    days_elapsed: daysElapsed,
    as_of: through,
  };

  if (!endDate || !daysTotal) return { ...common, status: "NO_END_DATE", expected_to_date: null, pace_ratio: null };

  const ended = today > endDate;
  const expected = ended ? plannedBudget : (plannedBudget * daysElapsed) / daysTotal;
  const ratio = expected > 0 ? spent / expected : null;
  let status: PacingStatus = "ENDED";
  if (!ended) status = ratio === null ? "ON_PACE" : ratio > PACE_BAND.high ? "OVERSPENDING" : ratio < PACE_BAND.low ? "UNDERSPENDING" : "ON_PACE";

  return { ...common, status, expected_to_date: round(expected, 2), pace_ratio: ratio === null ? null : round(ratio, 3) };
}

/** Labels and tones shared by the Traction UI (Traction Launch uses the same wording). */
export const PACING_LABEL: Record<PacingStatus, string> = {
  NOT_STARTED: "Not started",
  ON_PACE: "On pace",
  OVERSPENDING: "Overspending",
  UNDERSPENDING: "Underspending",
  ENDED: "Ended",
  NO_END_DATE: "No end date",
};

export const PACING_TONE: Record<PacingStatus, string> = {
  NOT_STARTED: "bg-surface-2 text-muted",
  ON_PACE: "bg-good/15 text-good",
  OVERSPENDING: "bg-bad/15 text-bad",
  UNDERSPENDING: "bg-warn/15 text-warn",
  ENDED: "bg-surface-2 text-muted",
  NO_END_DATE: "bg-surface-2 text-muted",
};

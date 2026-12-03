// Reporting date ranges, shared by every page. Read from the URL (?range=30d or
// ?range=custom&from=YYYY-MM-DD&to=YYYY-MM-DD) so a view can be bookmarked or shared.

export const PRESETS = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "7d", label: "Last 7 days" },
  { id: "14d", label: "Last 14 days" },
  { id: "30d", label: "Last 30 days" },
  { id: "90d", label: "Last 90 days" },
  { id: "this_month", label: "This month" },
  { id: "last_month", label: "Last month" },
  { id: "custom", label: "Custom" },
] as const;

export type PresetId = (typeof PRESETS)[number]["id"];

export interface DateRange {
  preset: PresetId;
  label: string;
  since: string; // inclusive, YYYY-MM-DD
  until: string; // inclusive, YYYY-MM-DD
  days: number;
  prevSince: string; // same-length window right before, for trend arrows
  prevUntil: string;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => {
  const x = new Date(d);
  x.setUTCDate(x.getUTCDate() + n);
  return x;
};
const isDate = (s: string | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

export function resolveRange(params: Record<string, string | string[] | undefined>): DateRange {
  const get = (k: string) => {
    const v = params[k];
    return Array.isArray(v) ? v[0] : v;
  };
  const requested = (get("range") ?? "7d") as PresetId;
  const preset: PresetId = PRESETS.some((p) => p.id === requested) ? requested : "7d";

  const today = new Date(`${iso(new Date())}T00:00:00Z`);
  let since: Date;
  let until: Date = today;

  switch (preset) {
    case "today":
      since = today;
      break;
    case "yesterday":
      since = until = addDays(today, -1);
      break;
    case "14d":
      since = addDays(today, -13);
      break;
    case "30d":
      since = addDays(today, -29);
      break;
    case "90d":
      since = addDays(today, -89);
      break;
    case "this_month":
      since = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
      break;
    case "last_month":
      since = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1));
      until = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0));
      break;
    case "custom": {
      const from = get("from");
      const to = get("to");
      since = isDate(from) ? new Date(`${from}T00:00:00Z`) : addDays(today, -6);
      until = isDate(to) ? new Date(`${to}T00:00:00Z`) : today;
      if (since > until) [since, until] = [until, since];
      break;
    }
    default:
      since = addDays(today, -6);
  }

  const days = Math.round((until.getTime() - since.getTime()) / 86_400_000) + 1;
  const prevUntil = addDays(since, -1);
  const prevSince = addDays(prevUntil, -(days - 1));
  const label =
    preset === "custom" ? `${iso(since)} to ${iso(until)}` : PRESETS.find((p) => p.id === preset)!.label;

  return {
    preset,
    label,
    since: iso(since),
    until: iso(until),
    days,
    prevSince: iso(prevSince),
    prevUntil: iso(prevUntil),
  };
}

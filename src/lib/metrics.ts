// Shared KPI math. Every screen and the AI brain use these, so numbers always match.

export interface Totals {
  spend: number;
  impressions: number;
  clicks: number;
  linkClicks: number;
  purchases: number;
  purchaseValue: number;
  leads: number;
}

export const emptyTotals = (): Totals => ({
  spend: 0,
  impressions: 0,
  clicks: 0,
  linkClicks: 0,
  purchases: 0,
  purchaseValue: 0,
  leads: 0,
});

export interface InsightLike {
  spend: number | string | null;
  impressions: number | string | null;
  clicks: number | string | null;
  link_clicks: number | string | null;
  purchases: number | string | null;
  purchase_value: number | string | null;
  leads: number | string | null;
}

const n = (v: unknown) => Number(v ?? 0) || 0;

export function sumInsights(rows: InsightLike[]): Totals {
  return rows.reduce((t, r) => {
    t.spend += n(r.spend);
    t.impressions += n(r.impressions);
    t.clicks += n(r.clicks);
    t.linkClicks += n(r.link_clicks);
    t.purchases += n(r.purchases);
    t.purchaseValue += n(r.purchase_value);
    t.leads += n(r.leads);
    return t;
  }, emptyTotals());
}

const div = (a: number, b: number) => (b > 0 ? a / b : null);

export function kpis(t: Totals) {
  return {
    spend: t.spend,
    cpm: div(t.spend * 1000, t.impressions),
    ctr: div(t.linkClicks || t.clicks, t.impressions),
    cpc: div(t.spend, t.linkClicks || t.clicks),
    purchases: t.purchases,
    cpa: div(t.spend, t.purchases),
    roas: div(t.purchaseValue, t.spend),
    leads: t.leads,
    cpl: div(t.spend, t.leads),
  };
}

export const fmtMoney = (v: number | null, currency = "USD") =>
  v === null
    ? "–"
    : new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 2 }).format(v);

export const fmtNum = (v: number | null, digits = 0) =>
  v === null ? "–" : new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(v);

export const fmtPct = (v: number | null) => (v === null ? "–" : `${(v * 100).toFixed(2)}%`);

export const fmtX = (v: number | null) => (v === null ? "–" : `${v.toFixed(2)}x`);

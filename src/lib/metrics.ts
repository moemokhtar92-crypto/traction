// Shared KPI math and the metric catalog. Every table, chart, card and (later)
// the AI brain read from here, so a number means the same thing everywhere.

export interface Totals {
  spend: number;
  impressions: number;
  reach: number;
  clicks: number;
  linkClicks: number;
  purchases: number;
  purchaseValue: number;
  leads: number;
  addToCart: number;
  initiateCheckout: number;
  landingPageViews: number;
  videoViews: number;
  thruplays: number;
}

export const emptyTotals = (): Totals => ({
  spend: 0,
  impressions: 0,
  reach: 0,
  clicks: 0,
  linkClicks: 0,
  purchases: 0,
  purchaseValue: 0,
  leads: 0,
  addToCart: 0,
  initiateCheckout: 0,
  landingPageViews: 0,
  videoViews: 0,
  thruplays: 0,
});

/** Any row with metric columns, as returned by the database (snake_case, numbers may be strings). */
export interface InsightLike {
  spend?: number | string | null;
  impressions?: number | string | null;
  reach?: number | string | null;
  clicks?: number | string | null;
  link_clicks?: number | string | null;
  purchases?: number | string | null;
  purchase_value?: number | string | null;
  leads?: number | string | null;
  add_to_cart?: number | string | null;
  initiate_checkout?: number | string | null;
  landing_page_views?: number | string | null;
  video_views?: number | string | null;
  thruplays?: number | string | null;
}

const n = (v: unknown) => Number(v ?? 0) || 0;

export function sumInsights(rows: InsightLike[]): Totals {
  return rows.reduce((t, r) => {
    t.spend += n(r.spend);
    t.impressions += n(r.impressions);
    t.reach += n(r.reach);
    t.clicks += n(r.clicks);
    t.linkClicks += n(r.link_clicks);
    t.purchases += n(r.purchases);
    t.purchaseValue += n(r.purchase_value);
    t.leads += n(r.leads);
    t.addToCart += n(r.add_to_cart);
    t.initiateCheckout += n(r.initiate_checkout);
    t.landingPageViews += n(r.landing_page_views);
    t.videoViews += n(r.video_views);
    t.thruplays += n(r.thruplays);
    return t;
  }, emptyTotals());
}

const div = (a: number, b: number) => (b > 0 ? a / b : null);

export function kpis(t: Totals) {
  const lc = t.linkClicks || t.clicks;
  return {
    spend: t.spend,
    impressions: t.impressions,
    clicks: t.clicks,
    linkClicks: t.linkClicks,
    // Reach is stored per day, so over a range this is the impression-weighted daily average
    frequency: div(t.impressions, t.reach),
    cpm: div(t.spend * 1000, t.impressions),
    ctr: div(lc, t.impressions),
    ctrAll: div(t.clicks, t.impressions),
    cpc: div(t.spend, lc),
    landingPageViews: t.landingPageViews,
    costPerLpv: div(t.spend, t.landingPageViews),
    lpvRate: div(t.landingPageViews, lc),
    addToCart: t.addToCart,
    costPerAtc: div(t.spend, t.addToCart),
    initiateCheckout: t.initiateCheckout,
    costPerCheckout: div(t.spend, t.initiateCheckout),
    purchases: t.purchases,
    revenue: t.purchaseValue,
    cpa: div(t.spend, t.purchases),
    roas: div(t.purchaseValue, t.spend),
    aov: div(t.purchaseValue, t.purchases),
    cvr: div(t.purchases, lc),
    leads: t.leads,
    cpl: div(t.spend, t.leads),
    videoViews: t.videoViews,
    hookRate: div(t.videoViews, t.impressions),
    holdRate: div(t.thruplays, t.videoViews),
    thruplays: t.thruplays,
  };
}

export type Kpis = ReturnType<typeof kpis>;
export type MetricKey = keyof Kpis;
export type MetricFormat = "money" | "int" | "pct" | "x" | "dec";

export interface MetricDef {
  key: MetricKey;
  label: string;
  format: MetricFormat;
  lowerIsBetter?: boolean;
  group: "Delivery" | "Engagement" | "Funnel" | "Results" | "Video";
  hint?: string;
}

export const METRICS: MetricDef[] = [
  { key: "spend", label: "Spend", format: "money", group: "Delivery" },
  { key: "impressions", label: "Impressions", format: "int", group: "Delivery" },
  { key: "frequency", label: "Frequency", format: "dec", group: "Delivery", lowerIsBetter: true, hint: "Daily average" },
  { key: "cpm", label: "CPM", format: "money", group: "Delivery", lowerIsBetter: true },
  { key: "linkClicks", label: "Link clicks", format: "int", group: "Engagement" },
  { key: "ctr", label: "CTR (link)", format: "pct", group: "Engagement" },
  { key: "ctrAll", label: "CTR (all)", format: "pct", group: "Engagement" },
  { key: "cpc", label: "CPC (link)", format: "money", group: "Engagement", lowerIsBetter: true },
  { key: "landingPageViews", label: "Landing page views", format: "int", group: "Funnel" },
  { key: "costPerLpv", label: "Cost / LPV", format: "money", group: "Funnel", lowerIsBetter: true },
  { key: "lpvRate", label: "LPV rate", format: "pct", group: "Funnel", hint: "LPVs / link clicks" },
  { key: "addToCart", label: "Add to cart", format: "int", group: "Funnel" },
  { key: "costPerAtc", label: "Cost / ATC", format: "money", group: "Funnel", lowerIsBetter: true },
  { key: "initiateCheckout", label: "Checkouts", format: "int", group: "Funnel" },
  { key: "costPerCheckout", label: "Cost / checkout", format: "money", group: "Funnel", lowerIsBetter: true },
  { key: "purchases", label: "Purchases", format: "int", group: "Results" },
  { key: "revenue", label: "Revenue", format: "money", group: "Results" },
  { key: "cpa", label: "CPA", format: "money", group: "Results", lowerIsBetter: true },
  { key: "roas", label: "ROAS", format: "x", group: "Results" },
  { key: "aov", label: "AOV", format: "money", group: "Results" },
  { key: "cvr", label: "Conv. rate", format: "pct", group: "Results", hint: "Purchases / link clicks" },
  { key: "leads", label: "Leads", format: "int", group: "Results" },
  { key: "cpl", label: "CPL", format: "money", group: "Results", lowerIsBetter: true },
  { key: "videoViews", label: "3s views", format: "int", group: "Video" },
  { key: "hookRate", label: "Hook rate", format: "pct", group: "Video", hint: "3s views / impressions" },
  { key: "thruplays", label: "ThruPlays", format: "int", group: "Video" },
  { key: "holdRate", label: "Hold rate", format: "pct", group: "Video", hint: "ThruPlays / 3s views" },
];

export const metricDef = (key: MetricKey) => METRICS.find((m) => m.key === key)!;

/** Sensible default columns per client goal. */
export function defaultColumns(primary: string | null | undefined): MetricKey[] {
  if (primary === "cpl") return ["spend", "leads", "cpl", "ctr", "cpc", "cpm", "frequency"];
  return ["spend", "purchases", "cpa", "roas", "revenue", "ctr", "cpc", "cpm", "frequency"];
}

export const fmtMoney = (v: number | null, currency = "USD") =>
  v === null
    ? "–"
    : new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 2 }).format(v);

export const fmtNum = (v: number | null, digits = 0) =>
  v === null ? "–" : new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(v);

export const fmtPct = (v: number | null) => (v === null ? "–" : `${(v * 100).toFixed(2)}%`);

export const fmtX = (v: number | null) => (v === null ? "–" : `${v.toFixed(2)}x`);

export function fmtMetric(v: number | null, format: MetricFormat, currency = "USD") {
  switch (format) {
    case "money":
      return fmtMoney(v, currency);
    case "pct":
      return fmtPct(v);
    case "x":
      return fmtX(v);
    case "dec":
      return fmtNum(v, 2);
    default:
      return fmtNum(v);
  }
}

/** Built-in column presets, modeled on Meta Ads Manager's defaults. */
export const BUILTIN_PRESETS: { id: string; name: string; columns: MetricKey[] }[] = [
  { id: "builtin:performance", name: "Performance", columns: ["spend", "purchases", "cpa", "roas", "revenue", "ctr", "cpc", "cpm", "frequency"] },
  { id: "builtin:ecommerce", name: "E-commerce funnel", columns: ["spend", "linkClicks", "landingPageViews", "lpvRate", "addToCart", "costPerAtc", "initiateCheckout", "purchases", "cvr", "cpa", "aov", "roas"] },
  { id: "builtin:leads", name: "Leads", columns: ["spend", "leads", "cpl", "linkClicks", "ctr", "cpc", "landingPageViews", "costPerLpv", "cpm", "frequency"] },
  { id: "builtin:engagement", name: "Engagement", columns: ["spend", "impressions", "linkClicks", "ctr", "ctrAll", "cpc", "landingPageViews", "lpvRate"] },
  { id: "builtin:video", name: "Video & creative", columns: ["spend", "impressions", "videoViews", "hookRate", "thruplays", "holdRate", "ctr", "cpc", "cpa", "roas"] },
  { id: "builtin:delivery", name: "Delivery", columns: ["spend", "impressions", "cpm", "frequency", "linkClicks", "cpc"] },
];

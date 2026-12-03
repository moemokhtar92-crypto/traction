import type {
  BreakdownKind,
  EntityLevel,
  NormalizedBreakdownRow,
  NormalizedAd,
  NormalizedAdset,
  NormalizedCampaign,
  NormalizedInsightRow,
  PlatformAdAccount,
  PlatformAdapter,
} from "./types";

const API_VERSION = process.env.META_API_VERSION || "v26.0";
const BASE = `https://graph.facebook.com/${API_VERSION}`;

type Json = Record<string, unknown>;
interface ActionStat {
  action_type: string;
  value: string;
}

export class MetaApiError extends Error {
  constructor(
    message: string,
    public code?: number,
    public subcode?: number,
  ) {
    super(message);
  }
}

async function graphGet(path: string, token: string, params: Record<string, string> = {}) {
  const url = new URL(path.startsWith("http") ? path : `${BASE}/${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  if (!url.searchParams.has("access_token")) url.searchParams.set("access_token", token);

  const res = await fetch(url, { cache: "no-store" });
  const body = (await res.json()) as Json;
  if (!res.ok || body.error) {
    const err = (body.error ?? {}) as Json;
    throw new MetaApiError(
      String(err.message ?? `Meta API ${res.status}`),
      err.code as number | undefined,
      err.error_subcode as number | undefined,
    );
  }
  return body;
}

/** Follows Graph API cursor pagination until all pages are read. */
async function graphGetAll<T>(path: string, token: string, params: Record<string, string>) {
  const out: T[] = [];
  let body = await graphGet(path, token, { limit: "500", ...params });
  out.push(...((body.data as T[]) ?? []));
  let next = (body.paging as Json | undefined)?.next as string | undefined;
  while (next) {
    body = await graphGet(next, token);
    out.push(...((body.data as T[]) ?? []));
    next = (body.paging as Json | undefined)?.next as string | undefined;
  }
  return out;
}

const num = (v: unknown): number | null =>
  v === undefined || v === null || v === "" ? null : Number(v);

/** Meta returns budgets in the currency's minor unit (cents, piasters). */
const budget = (v: unknown): number | null => {
  const n = num(v);
  return n === null ? null : n / 100;
};

const actPrefix = (id: string) => (id.startsWith("act_") ? id : `act_${id}`);

/** Picks the first matching action type, in priority order, so we never double count. */
function pickAction(list: ActionStat[] | undefined, types: string[]): number {
  if (!list) return 0;
  for (const t of types) {
    const hit = list.find((a) => a.action_type === t);
    if (hit) return Number(hit.value) || 0;
  }
  return 0;
}

const PURCHASE = ["omni_purchase", "purchase", "offsite_conversion.fb_pixel_purchase"];
const LEAD = ["lead", "onsite_conversion.lead_grouped", "offsite_conversion.fb_pixel_lead"];
const ATC = ["omni_add_to_cart", "add_to_cart", "offsite_conversion.fb_pixel_add_to_cart"];
const CHECKOUT = ["omni_initiated_checkout", "initiate_checkout", "offsite_conversion.fb_pixel_initiate_checkout"];
const LPV = ["landing_page_view", "omni_landing_page_view"];

const INSIGHT_FIELDS = [
  "date_start",
  "account_id",
  "campaign_id",
  "adset_id",
  "ad_id",
  "spend",
  "impressions",
  "reach",
  "frequency",
  "clicks",
  "inline_link_clicks",
  "actions",
  "action_values",
  "video_thruplay_watched_actions",
].join(",");

const BREAKDOWN_FIELDS = [
  "date_start",
  "campaign_id",
  "spend",
  "impressions",
  "clicks",
  "inline_link_clicks",
  "actions",
  "action_values",
].join(",");

const BREAKDOWNS: { kind: BreakdownKind; breakdowns: string; d1: string; d2?: string }[] = [
  { kind: "age_gender", breakdowns: "age,gender", d1: "age", d2: "gender" },
  { kind: "placement", breakdowns: "publisher_platform,platform_position", d1: "publisher_platform", d2: "platform_position" },
  { kind: "country", breakdowns: "country", d1: "country" },
];

export const metaAdapter: PlatformAdapter = {
  platform: "meta",

  async listAdAccounts(token) {
    const rows = await graphGetAll<Json>("me/adaccounts", token, {
      fields: "id,name,currency,timezone_name,account_status",
    });
    return rows.map(
      (r): PlatformAdAccount => ({
        externalId: String(r.id),
        name: String(r.name ?? r.id),
        currency: (r.currency as string) ?? null,
        timezone: (r.timezone_name as string) ?? null,
        status: r.account_status === 1 ? "ACTIVE" : String(r.account_status ?? ""),
      }),
    );
  },

  async getCampaigns(token, accountId) {
    const rows = await graphGetAll<Json>(`${actPrefix(accountId)}/campaigns`, token, {
      fields: "id,name,objective,effective_status,daily_budget,lifetime_budget",
    });
    return rows.map(
      (r): NormalizedCampaign => ({
        externalId: String(r.id),
        name: String(r.name ?? ""),
        objective: (r.objective as string) ?? null,
        status: (r.effective_status as string) ?? null,
        dailyBudget: budget(r.daily_budget),
        lifetimeBudget: budget(r.lifetime_budget),
        raw: r,
      }),
    );
  },

  async getAdsets(token, accountId) {
    const rows = await graphGetAll<Json>(`${actPrefix(accountId)}/adsets`, token, {
      fields:
        "id,name,campaign_id,effective_status,optimization_goal,bid_strategy,daily_budget,lifetime_budget,targeting",
    });
    return rows.map(
      (r): NormalizedAdset => ({
        externalId: String(r.id),
        campaignExternalId: (r.campaign_id as string) ?? null,
        name: String(r.name ?? ""),
        status: (r.effective_status as string) ?? null,
        optimizationGoal: (r.optimization_goal as string) ?? null,
        bidStrategy: (r.bid_strategy as string) ?? null,
        dailyBudget: budget(r.daily_budget),
        lifetimeBudget: budget(r.lifetime_budget),
        targeting: r.targeting ?? null,
        raw: r,
      }),
    );
  },

  async getAds(token, accountId) {
    const rows = await graphGetAll<Json>(`${actPrefix(accountId)}/ads`, token, {
      // Larger thumbnails than the 64px default, plus a shareable preview link
      fields:
        "id,name,campaign_id,adset_id,effective_status,preview_shareable_link,creative.thumbnail_width(320).thumbnail_height(320){id,name,thumbnail_url,image_url,body,title,object_type,video_id}",
    });
    return rows.map((r): NormalizedAd => {
      const creative = (r.creative as Json | undefined) ?? null;
      return {
        externalId: String(r.id),
        campaignExternalId: (r.campaign_id as string) ?? null,
        adsetExternalId: (r.adset_id as string) ?? null,
        name: String(r.name ?? ""),
        status: (r.effective_status as string) ?? null,
        creative,
        thumbnailUrl: (creative?.thumbnail_url as string) ?? (creative?.image_url as string) ?? null,
        previewUrl: (r.preview_shareable_link as string) ?? null,
        raw: r,
      };
    });
  },

  async getDailyInsights(token, accountId, since, until) {
    const levels: { level: EntityLevel; idField: string }[] = [
      { level: "account", idField: "account_id" },
      { level: "campaign", idField: "campaign_id" },
      { level: "adset", idField: "adset_id" },
      { level: "ad", idField: "ad_id" },
    ];
    const out: NormalizedInsightRow[] = [];
    for (const { level, idField } of levels) {
      const rows = await graphGetAll<Json>(`${actPrefix(accountId)}/insights`, token, {
        level,
        fields: INSIGHT_FIELDS,
        time_increment: "1",
        time_range: JSON.stringify({ since, until }),
      });
      for (const r of rows) {
        const actions = r.actions as ActionStat[] | undefined;
        const values = r.action_values as ActionStat[] | undefined;
        out.push({
          level,
          entityExternalId:
            level === "account" ? actPrefix(String(r.account_id)) : String(r[idField]),
          campaignExternalId: (r.campaign_id as string) ?? null,
          adsetExternalId: (r.adset_id as string) ?? null,
          date: String(r.date_start),
          spend: Number(r.spend ?? 0),
          impressions: Number(r.impressions ?? 0),
          reach: num(r.reach),
          frequency: num(r.frequency),
          clicks: Number(r.clicks ?? 0),
          linkClicks: num(r.inline_link_clicks),
          purchases: pickAction(actions, PURCHASE),
          purchaseValue: pickAction(values, PURCHASE),
          leads: pickAction(actions, LEAD),
          addToCart: pickAction(actions, ATC),
          initiateCheckout: pickAction(actions, CHECKOUT),
          landingPageViews: pickAction(actions, LPV),
          videoViews: pickAction(actions, ["video_view"]),
          thruplays: pickAction(r.video_thruplay_watched_actions as ActionStat[] | undefined, ["video_view"]),
          rawActions: { actions: actions ?? [], action_values: values ?? [] },
        });
      }
    }
    return out;
  },

  async getBreakdowns(token, accountId, since, until) {
    const out: NormalizedBreakdownRow[] = [];
    for (const b of BREAKDOWNS) {
      const rows = await graphGetAll<Json>(`${actPrefix(accountId)}/insights`, token, {
        level: "campaign",
        breakdowns: b.breakdowns,
        fields: BREAKDOWN_FIELDS,
        time_increment: "1",
        time_range: JSON.stringify({ since, until }),
      });
      for (const r of rows) {
        const actions = r.actions as ActionStat[] | undefined;
        const values = r.action_values as ActionStat[] | undefined;
        out.push({
          kind: b.kind,
          campaignExternalId: String(r.campaign_id),
          dim1: String(r[b.d1] ?? "unknown"),
          dim2: b.d2 ? String(r[b.d2] ?? "unknown") : "",
          date: String(r.date_start),
          spend: Number(r.spend ?? 0),
          impressions: Number(r.impressions ?? 0),
          clicks: Number(r.clicks ?? 0),
          linkClicks: Number(r.inline_link_clicks ?? 0),
          purchases: pickAction(actions, PURCHASE),
          purchaseValue: pickAction(values, PURCHASE),
          leads: pickAction(actions, LEAD),
        });
      }
    }
    return out;
  },
};

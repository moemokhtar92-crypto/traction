// One normalized shape for every ad platform. Each platform adapter
// (meta.ts, tiktok.ts, later google.ts) maps its API into these types,
// so the dashboard and the brain never care where data came from.

export type Platform = "meta" | "tiktok" | "google";
export type EntityLevel = "account" | "campaign" | "adset" | "ad";

export interface PlatformAdAccount {
  externalId: string;
  name: string;
  currency: string | null;
  timezone: string | null;
  status: string | null;
}

export interface NormalizedCampaign {
  externalId: string;
  name: string;
  objective: string | null;
  status: string | null;
  dailyBudget: number | null;
  lifetimeBudget: number | null;
  raw: unknown;
}

export interface NormalizedAdset {
  externalId: string;
  campaignExternalId: string | null;
  name: string;
  status: string | null;
  optimizationGoal: string | null;
  bidStrategy: string | null;
  dailyBudget: number | null;
  lifetimeBudget: number | null;
  targeting: unknown;
  raw: unknown;
}

export interface NormalizedAd {
  externalId: string;
  campaignExternalId: string | null;
  adsetExternalId: string | null;
  name: string;
  status: string | null;
  creative: unknown;
  thumbnailUrl: string | null;
  previewUrl: string | null;
  raw: unknown;
}

export interface NormalizedInsightRow {
  level: EntityLevel;
  entityExternalId: string;
  campaignExternalId: string | null;
  adsetExternalId: string | null;
  date: string; // YYYY-MM-DD
  spend: number;
  impressions: number;
  reach: number | null;
  frequency: number | null;
  clicks: number;
  linkClicks: number | null;
  purchases: number;
  purchaseValue: number;
  leads: number;
  addToCart: number | null;
  initiateCheckout: number;
  landingPageViews: number;
  videoViews: number | null;
  thruplays: number;
  rawActions: unknown;
}

export type BreakdownKind = "age_gender" | "placement" | "country";

export interface NormalizedBreakdownRow {
  kind: BreakdownKind;
  campaignExternalId: string;
  dim1: string;
  dim2: string;
  date: string;
  spend: number;
  impressions: number;
  clicks: number;
  linkClicks: number;
  purchases: number;
  purchaseValue: number;
  leads: number;
}

export interface PlatformAdapter {
  platform: Platform;
  listAdAccounts(token: string): Promise<PlatformAdAccount[]>;
  getCampaigns(token: string, accountId: string): Promise<NormalizedCampaign[]>;
  getAdsets(token: string, accountId: string): Promise<NormalizedAdset[]>;
  getAds(token: string, accountId: string): Promise<NormalizedAd[]>;
  getDailyInsights(
    token: string,
    accountId: string,
    since: string,
    until: string,
  ): Promise<NormalizedInsightRow[]>;
  getBreakdowns?(
    token: string,
    accountId: string,
    since: string,
    until: string,
  ): Promise<NormalizedBreakdownRow[]>;
}

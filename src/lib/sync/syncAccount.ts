import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { metaAdapter } from "@/lib/platforms/meta";
import type { Platform, PlatformAdapter } from "@/lib/platforms/types";

const adapters: Partial<Record<Platform, PlatformAdapter>> = {
  meta: metaAdapter,
  // tiktok: tiktokAdapter,  (Phase 2)
  // google: googleAdapter,  (Phase 5)
};

export function getAdapter(platform: Platform) {
  const a = adapters[platform];
  if (!a) throw new Error(`${platform} is not supported yet`);
  return a;
}

/**
 * Token for an ad account. Order: the account's stored connection, then the
 * env fallback (a Meta System User token from your Business Manager), which
 * is the fastest way to run Traction on accounts you already manage.
 */
export async function getToken(platform: Platform, connectionId: string | null) {
  const admin = createAdminClient();
  if (connectionId) {
    const { data } = await admin
      .from("platform_connections")
      .select("access_token")
      .eq("id", connectionId)
      .single();
    if (data?.access_token) return data.access_token as string;
  }
  const envToken = platform === "meta" ? process.env.META_ACCESS_TOKEN : undefined;
  if (envToken) return envToken;
  throw new Error(`No ${platform} token. Connect the platform or set the env token.`);
}

const isoDate = (d: Date) => d.toISOString().slice(0, 10);

async function upsertChunks(table: string, rows: Record<string, unknown>[], onConflict: string) {
  const admin = createAdminClient();
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await admin.from(table).upsert(rows.slice(i, i + 500), { onConflict });
    if (error) throw new Error(`${table}: ${error.message}`);
  }
  return rows.length;
}

/**
 * Pulls structure + daily insights for one ad account into the database.
 * First sync takes the last 30 days; later syncs refresh the last 3 days
 * (platforms keep revising recent numbers as conversions attribute).
 * Pass backfillDays to pull a longer history on demand.
 */
export async function syncAdAccount(adAccountId: string, backfillDays?: number) {
  const admin = createAdminClient();
  const { data: account, error } = await admin
    .from("ad_accounts")
    .select("id, platform, external_id, connection_id, last_synced_at")
    .eq("id", adAccountId)
    .single();
  if (error || !account) throw new Error("Ad account not found");

  const { data: run } = await admin
    .from("sync_runs")
    .insert({ ad_account_id: account.id })
    .select("id")
    .single();

  try {
    const platform = account.platform as Platform;
    const adapter = getAdapter(platform);
    const token = await getToken(platform, account.connection_id);
    const ext = account.external_id as string;
    const base = { ad_account_id: account.id, platform };
    const now = new Date().toISOString();

    const [campaigns, adsets, ads] = await Promise.all([
      adapter.getCampaigns(token, ext),
      adapter.getAdsets(token, ext),
      adapter.getAds(token, ext),
    ]);

    let rows = 0;
    rows += await upsertChunks(
      "campaigns",
      campaigns.map((c) => ({
        ...base,
        external_id: c.externalId,
        name: c.name,
        objective: c.objective,
        status: c.status,
        daily_budget: c.dailyBudget,
        lifetime_budget: c.lifetimeBudget,
        raw: c.raw,
        synced_at: now,
      })),
      "ad_account_id,external_id",
    );
    rows += await upsertChunks(
      "adsets",
      adsets.map((s) => ({
        ...base,
        external_id: s.externalId,
        campaign_external_id: s.campaignExternalId,
        name: s.name,
        status: s.status,
        optimization_goal: s.optimizationGoal,
        bid_strategy: s.bidStrategy,
        daily_budget: s.dailyBudget,
        lifetime_budget: s.lifetimeBudget,
        targeting: s.targeting,
        raw: s.raw,
        synced_at: now,
      })),
      "ad_account_id,external_id",
    );
    rows += await upsertChunks(
      "ads",
      ads.map((a) => ({
        ...base,
        external_id: a.externalId,
        campaign_external_id: a.campaignExternalId,
        adset_external_id: a.adsetExternalId,
        name: a.name,
        status: a.status,
        creative: a.creative,
        thumbnail_url: a.thumbnailUrl,
        preview_url: a.previewUrl,
        raw: a.raw,
        synced_at: now,
      })),
      "ad_account_id,external_id",
    );

    const until = new Date();
    const since = new Date();
    since.setDate(since.getDate() - (backfillDays ?? (account.last_synced_at ? 3 : 30)));
    const insights = await adapter.getDailyInsights(token, ext, isoDate(since), isoDate(until));
    rows += await upsertChunks(
      "daily_insights",
      insights.map((r) => ({
        ...base,
        level: r.level,
        entity_external_id: r.entityExternalId,
        campaign_external_id: r.campaignExternalId,
        adset_external_id: r.adsetExternalId,
        date: r.date,
        spend: r.spend,
        impressions: r.impressions,
        reach: r.reach,
        frequency: r.frequency,
        clicks: r.clicks,
        link_clicks: r.linkClicks,
        purchases: r.purchases,
        purchase_value: r.purchaseValue,
        leads: r.leads,
        add_to_cart: r.addToCart,
        initiate_checkout: r.initiateCheckout,
        landing_page_views: r.landingPageViews,
        video_views: r.videoViews,
        thruplays: r.thruplays,
        raw_actions: r.rawActions,
        synced_at: now,
      })),
      "ad_account_id,level,entity_external_id,date",
    );

    if (adapter.getBreakdowns) {
      const breakdowns = await adapter.getBreakdowns(token, ext, isoDate(since), isoDate(until));
      rows += await upsertChunks(
        "insight_breakdowns",
        breakdowns.map((b) => ({
          ...base,
          kind: b.kind,
          campaign_external_id: b.campaignExternalId,
          dim1: b.dim1,
          dim2: b.dim2,
          date: b.date,
          spend: b.spend,
          impressions: b.impressions,
          clicks: b.clicks,
          link_clicks: b.linkClicks,
          purchases: b.purchases,
          purchase_value: b.purchaseValue,
          leads: b.leads,
          synced_at: now,
        })),
        "ad_account_id,kind,campaign_external_id,dim1,dim2,date",
      );
    }

    await admin.from("ad_accounts").update({ last_synced_at: now }).eq("id", account.id);
    await admin
      .from("sync_runs")
      .update({ status: "success", finished_at: new Date().toISOString(), rows_written: rows })
      .eq("id", run?.id);
    return { ok: true as const, rows };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await admin
      .from("sync_runs")
      .update({ status: "error", finished_at: new Date().toISOString(), error: message })
      .eq("id", run?.id);
    return { ok: false as const, error: message };
  }
}

-- Reporting v2: more funnel metrics, ad set link on ad rows, breakdowns, richer report functions.

alter table daily_insights
  add column if not exists adset_external_id text,
  add column if not exists landing_page_views numeric not null default 0,
  add column if not exists initiate_checkout numeric not null default 0,
  add column if not exists thruplays numeric not null default 0;

create index if not exists daily_insights_campaign_idx on daily_insights(ad_account_id, level, campaign_external_id, date);
create index if not exists daily_insights_adset_idx on daily_insights(ad_account_id, level, adset_external_id, date);

alter table ads add column if not exists preview_url text;

-- Results split by audience/placement/geo, per campaign per day
create table if not exists insight_breakdowns (
  id bigserial primary key,
  ad_account_id uuid not null references ad_accounts(id) on delete cascade,
  platform platform not null,
  kind text not null,                      -- age_gender | placement | country
  campaign_external_id text not null,
  dim1 text not null,                      -- age | publisher_platform | country
  dim2 text not null default '',           -- gender | platform_position | ''
  date date not null,
  spend numeric not null default 0,
  impressions numeric not null default 0,
  clicks numeric not null default 0,
  link_clicks numeric not null default 0,
  purchases numeric not null default 0,
  purchase_value numeric not null default 0,
  leads numeric not null default 0,
  synced_at timestamptz not null default now(),
  unique (ad_account_id, kind, campaign_external_id, dim1, dim2, date)
);
create index if not exists insight_breakdowns_lookup on insight_breakdowns(ad_account_id, kind, date);
alter table insight_breakdowns enable row level security;
drop policy if exists "read breakdowns" on insight_breakdowns;
create policy "read breakdowns" on insight_breakdowns for select using (owns_ad_account(ad_account_id));

-- Report functions (security invoker: RLS applies, users total only their own data)
drop function if exists report_daily(uuid[], date, date);
drop function if exists report_entities(uuid[], entity_level, date, date);

-- Daily series. Default: whole account. Pass lvl + entity for one campaign / ad set / ad.
create or replace function report_daily(
  account_ids uuid[], since date, until date,
  lvl entity_level default 'account', entity text default null
)
returns table (
  ad_account_id uuid, date date, spend numeric, impressions numeric, reach numeric, clicks numeric,
  link_clicks numeric, purchases numeric, purchase_value numeric, leads numeric, add_to_cart numeric,
  initiate_checkout numeric, landing_page_views numeric, video_views numeric, thruplays numeric
)
language sql stable security invoker set search_path = public as $$
  select ad_account_id, date, sum(spend), sum(impressions), sum(coalesce(reach,0)), sum(clicks),
         sum(coalesce(link_clicks,0)), sum(purchases), sum(purchase_value), sum(leads),
         sum(coalesce(add_to_cart,0)), sum(initiate_checkout), sum(landing_page_views),
         sum(coalesce(video_views,0)), sum(thruplays)
  from daily_insights
  where level = lvl and ad_account_id = any(account_ids) and date between since and until
    and (entity is null or entity_external_id = entity)
  group by ad_account_id, date
  order by date;
$$;

-- Totals per entity for a range. parent narrows ad sets to a campaign, or ads to an ad set.
create or replace function report_entities(
  account_ids uuid[], lvl entity_level, since date, until date, parent text default null
)
returns table (
  entity_external_id text, spend numeric, impressions numeric, reach numeric, clicks numeric,
  link_clicks numeric, purchases numeric, purchase_value numeric, leads numeric, add_to_cart numeric,
  initiate_checkout numeric, landing_page_views numeric, video_views numeric, thruplays numeric
)
language sql stable security invoker set search_path = public as $$
  select entity_external_id, sum(spend), sum(impressions), sum(coalesce(reach,0)), sum(clicks),
         sum(coalesce(link_clicks,0)), sum(purchases), sum(purchase_value), sum(leads),
         sum(coalesce(add_to_cart,0)), sum(initiate_checkout), sum(landing_page_views),
         sum(coalesce(video_views,0)), sum(thruplays)
  from daily_insights
  where level = lvl and ad_account_id = any(account_ids) and date between since and until
    and (parent is null
         or (lvl = 'adset' and campaign_external_id = parent)
         or (lvl = 'ad' and adset_external_id = parent))
  group by entity_external_id;
$$;

-- Breakdown totals for a range, optionally for one campaign
create or replace function report_breakdown(
  account_ids uuid[], kind_in text, since date, until date, campaign text default null
)
returns table (
  dim1 text, dim2 text, spend numeric, impressions numeric, clicks numeric, link_clicks numeric,
  purchases numeric, purchase_value numeric, leads numeric
)
language sql stable security invoker set search_path = public as $$
  select dim1, dim2, sum(spend), sum(impressions), sum(clicks), sum(link_clicks),
         sum(purchases), sum(purchase_value), sum(leads)
  from insight_breakdowns
  where kind = kind_in and ad_account_id = any(account_ids) and date between since and until
    and (campaign is null or campaign_external_id = campaign)
  group by dim1, dim2;
$$;

revoke execute on function report_daily(uuid[], date, date, entity_level, text) from public, anon;
revoke execute on function report_entities(uuid[], entity_level, date, date, text) from public, anon;
revoke execute on function report_breakdown(uuid[], text, date, date, text) from public, anon;
grant execute on function report_daily(uuid[], date, date, entity_level, text) to authenticated;
grant execute on function report_entities(uuid[], entity_level, date, date, text) to authenticated;
grant execute on function report_breakdown(uuid[], text, date, date, text) to authenticated;

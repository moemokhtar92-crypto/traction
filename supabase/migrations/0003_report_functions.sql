-- Aggregations run in Postgres so long date ranges never hit the API row limit.
-- security invoker: RLS still applies, so users only ever total their own data.

create or replace function report_daily(account_ids uuid[], since date, until date)
returns table (
  ad_account_id uuid, date date, spend numeric, impressions numeric, clicks numeric,
  link_clicks numeric, purchases numeric, purchase_value numeric, leads numeric
)
language sql stable security invoker set search_path = public as $$
  select ad_account_id, date, sum(spend), sum(impressions), sum(clicks), sum(coalesce(link_clicks,0)),
         sum(purchases), sum(purchase_value), sum(leads)
  from daily_insights
  where level = 'account' and ad_account_id = any(account_ids) and date between since and until
  group by ad_account_id, date
  order by date;
$$;

create or replace function report_entities(account_ids uuid[], lvl entity_level, since date, until date)
returns table (
  entity_external_id text, spend numeric, impressions numeric, clicks numeric,
  link_clicks numeric, purchases numeric, purchase_value numeric, leads numeric
)
language sql stable security invoker set search_path = public as $$
  select entity_external_id, sum(spend), sum(impressions), sum(clicks), sum(coalesce(link_clicks,0)),
         sum(purchases), sum(purchase_value), sum(leads)
  from daily_insights
  where level = lvl and ad_account_id = any(account_ids) and date between since and until
  group by entity_external_id;
$$;

revoke execute on function report_daily(uuid[], date, date) from public, anon;
revoke execute on function report_entities(uuid[], entity_level, date, date) from public, anon;
grant execute on function report_daily(uuid[], date, date) to authenticated;
grant execute on function report_entities(uuid[], entity_level, date, date) to authenticated;

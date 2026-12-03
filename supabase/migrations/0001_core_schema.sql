-- Traction core schema (Phase 1: clients, ad accounts, synced entities, insights, brain, actions)
-- Run in Supabase SQL editor or via `supabase db push`.

create extension if not exists "pgcrypto";

-- ---------- Enums ----------
create type platform as enum ('meta', 'tiktok', 'google');
create type entity_level as enum ('account', 'campaign', 'adset', 'ad');
create type client_status as enum ('active', 'paused', 'archived');
create type rec_status as enum ('pending', 'approved', 'dismissed', 'applied', 'failed');
create type rec_severity as enum ('info', 'warning', 'critical');
create type action_status as enum ('pending', 'applied', 'failed', 'undone');
create type sync_status as enum ('running', 'success', 'error');

-- ---------- Clients ----------
create table clients (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  name text not null,
  industry text,
  website text,
  currency text not null default 'USD',
  timezone text not null default 'Africa/Cairo',
  status client_status not null default 'active',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on clients(owner_id);

-- KPI targets per client (what "good" means for this client)
create table kpi_targets (
  client_id uuid primary key references clients(id) on delete cascade,
  primary_metric text not null default 'cpa',      -- cpa | roas | cpl | cpm | ctr
  target_cpa numeric,
  target_roas numeric,
  target_cpl numeric,
  monthly_budget numeric,
  updated_at timestamptz not null default now()
);

-- ---------- Platform connections (tokens) ----------
-- Tokens are never readable from the browser: no select policy for users.
-- Only the server (service role) reads this table.
create table platform_connections (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  platform platform not null,
  external_user_id text,
  display_name text,
  access_token text not null,
  refresh_token text,
  token_expires_at timestamptz,
  scopes text[],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, platform, external_user_id)
);

-- ---------- Ad accounts ----------
create table ad_accounts (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references clients(id) on delete cascade,
  connection_id uuid references platform_connections(id) on delete set null,
  platform platform not null,
  external_id text not null,              -- e.g. act_123 for Meta, advertiser_id for TikTok
  name text,
  currency text,
  timezone text,
  status text,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  unique (platform, external_id)
);
create index on ad_accounts(client_id);

-- ---------- Synced entities (one shape for every platform) ----------
create table campaigns (
  id uuid primary key default gen_random_uuid(),
  ad_account_id uuid not null references ad_accounts(id) on delete cascade,
  platform platform not null,
  external_id text not null,
  name text,
  objective text,
  status text,
  daily_budget numeric,
  lifetime_budget numeric,
  raw jsonb,
  synced_at timestamptz not null default now(),
  unique (ad_account_id, external_id)
);

create table adsets (
  id uuid primary key default gen_random_uuid(),
  ad_account_id uuid not null references ad_accounts(id) on delete cascade,
  campaign_external_id text,
  platform platform not null,
  external_id text not null,
  name text,
  status text,
  optimization_goal text,
  bid_strategy text,
  daily_budget numeric,
  lifetime_budget numeric,
  targeting jsonb,
  raw jsonb,
  synced_at timestamptz not null default now(),
  unique (ad_account_id, external_id)
);

create table ads (
  id uuid primary key default gen_random_uuid(),
  ad_account_id uuid not null references ad_accounts(id) on delete cascade,
  campaign_external_id text,
  adset_external_id text,
  platform platform not null,
  external_id text not null,
  name text,
  status text,
  creative jsonb,
  thumbnail_url text,
  raw jsonb,
  synced_at timestamptz not null default now(),
  unique (ad_account_id, external_id)
);

-- Daily performance, one row per entity per day, normalized across platforms
create table daily_insights (
  id bigserial primary key,
  ad_account_id uuid not null references ad_accounts(id) on delete cascade,
  platform platform not null,
  level entity_level not null,
  entity_external_id text not null,
  campaign_external_id text,
  date date not null,
  spend numeric not null default 0,
  impressions bigint not null default 0,
  reach bigint,
  frequency numeric,
  clicks bigint not null default 0,
  link_clicks bigint,
  purchases numeric not null default 0,
  purchase_value numeric not null default 0,
  leads numeric not null default 0,
  add_to_cart numeric,
  video_views bigint,
  raw_actions jsonb,
  synced_at timestamptz not null default now(),
  unique (ad_account_id, level, entity_external_id, date)
);
create index on daily_insights(ad_account_id, date);
create index on daily_insights(ad_account_id, level, date);

create table sync_runs (
  id bigserial primary key,
  ad_account_id uuid not null references ad_accounts(id) on delete cascade,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status sync_status not null default 'running',
  rows_written int default 0,
  error text
);

-- ---------- The brain ----------
create table ai_briefs (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references clients(id) on delete cascade,
  brief_date date not null,
  summary text,
  content jsonb,
  model text,
  created_at timestamptz not null default now(),
  unique (client_id, brief_date)
);

create table recommendations (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references clients(id) on delete cascade,
  ad_account_id uuid references ad_accounts(id) on delete cascade,
  platform platform,
  level entity_level,
  entity_external_id text,
  type text not null,                 -- fatigue | pacing | scale | pause | budget_shift | anomaly
  severity rec_severity not null default 'info',
  title text not null,
  detail text,
  suggested_action jsonb,             -- machine-readable action the approve flow can execute
  status rec_status not null default 'pending',
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index on recommendations(client_id, status);

-- Every write to an ad platform, with before/after state for undo
create table actions_log (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references clients(id) on delete cascade,
  user_id uuid references auth.users(id) default auth.uid(),
  recommendation_id uuid references recommendations(id) on delete set null,
  platform platform not null,
  level entity_level not null,
  entity_external_id text not null,
  action text not null,               -- pause | activate | set_budget | duplicate
  before_state jsonb,
  after_state jsonb,
  status action_status not null default 'pending',
  error text,
  created_at timestamptz not null default now()
);
create index on actions_log(client_id, created_at desc);

-- ---------- Row level security ----------
create or replace function owns_client(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from clients where id = cid and owner_id = auth.uid());
$$;

create or replace function owns_ad_account(aid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from ad_accounts a join clients c on c.id = a.client_id
    where a.id = aid and c.owner_id = auth.uid()
  );
$$;

alter table clients enable row level security;
alter table kpi_targets enable row level security;
alter table platform_connections enable row level security;
alter table ad_accounts enable row level security;
alter table campaigns enable row level security;
alter table adsets enable row level security;
alter table ads enable row level security;
alter table daily_insights enable row level security;
alter table sync_runs enable row level security;
alter table ai_briefs enable row level security;
alter table recommendations enable row level security;
alter table actions_log enable row level security;

create policy "own clients" on clients for all
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

create policy "own kpi" on kpi_targets for all
  using (owns_client(client_id)) with check (owns_client(client_id));

-- platform_connections: intentionally no policies (server only)

create policy "own ad accounts" on ad_accounts for all
  using (owns_client(client_id)) with check (owns_client(client_id));

create policy "read campaigns" on campaigns for select using (owns_ad_account(ad_account_id));
create policy "read adsets" on adsets for select using (owns_ad_account(ad_account_id));
create policy "read ads" on ads for select using (owns_ad_account(ad_account_id));
create policy "read insights" on daily_insights for select using (owns_ad_account(ad_account_id));
create policy "read sync runs" on sync_runs for select using (owns_ad_account(ad_account_id));

create policy "own briefs" on ai_briefs for select using (owns_client(client_id));
create policy "own recs" on recommendations for select using (owns_client(client_id));
create policy "update own recs" on recommendations for update
  using (owns_client(client_id)) with check (owns_client(client_id));
create policy "read own actions" on actions_log for select using (owns_client(client_id));

-- updated_at trigger
create or replace function touch_updated_at() returns trigger language plpgsql set search_path = public as $$
begin new.updated_at = now(); return new; end; $$;
create trigger clients_touch before update on clients for each row execute function touch_updated_at();
create trigger conn_touch before update on platform_connections for each row execute function touch_updated_at();

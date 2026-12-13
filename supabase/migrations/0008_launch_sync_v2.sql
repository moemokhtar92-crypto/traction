-- Launch sync v2: aligned 1:1 with Traction Launch's real Firestore schema
-- (shared by the Android and Web apps), replacing the first draft in 0007
-- before any data was synced. Three synced collections:
--   /users/{uid}/projects/{id}             -> launch_projects
--   /users/{uid}/creativeBriefs/{id}       -> creative_briefs
--   /users/{uid}/performanceEntries/{id}   -> performance_entries
-- Plan content is owned by Traction Launch (sent on every save). Columns marked
-- "Traction-owned" are only set inside Traction (or explicitly by the API caller).

-- The 0007 draft table never held data. It is renamed (not dropped) so this
-- migration is non-destructive; it can be dropped later with:
--   drop table launch_projects_draft_v1;
alter table launch_projects rename to launch_projects_draft_v1;
alter index launch_projects_owner_date_idx rename to launch_projects_draft_v1_owner_date_idx;
alter index launch_projects_client_idx rename to launch_projects_draft_v1_client_idx;
alter trigger launch_projects_touch on launch_projects_draft_v1 rename to launch_projects_draft_v1_touch;
alter table launch_projects_draft_v1 rename constraint launch_projects_pkey to launch_projects_draft_v1_pkey;
alter table launch_projects_draft_v1 rename constraint launch_projects_owner_id_source_external_id_key to launch_projects_draft_v1_unique_key;
alter table launch_projects_draft_v1 rename constraint launch_projects_status_check to launch_projects_draft_v1_status_check;

create table launch_projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  source text not null default 'traction_launch',
  external_id text not null,                                  -- Firestore projectId
  -- Traction-owned links
  client_id uuid references clients(id) on delete set null,
  linked_campaign_ids text[] not null default '{}',
  -- Mirrors the Firestore document
  title text not null,
  scope text not null check (scope in ('MEDIA_ONLY','CRM_ONLY','HYBRID')),
  status text not null check (status in ('DRAFT','QA','READY','LIVE','DONE')),
  priority text not null default 'NORMAL' check (priority in ('FOCUS','NORMAL','LATER')),
  channels text[] not null default '{}',
  lifecycle_stage text,                                       -- null when Firestore has ""
  audience_or_trigger text,
  launch_at timestamptz,                                      -- from launchDateEpochMs
  launch_date date,                                           -- launch_at as a Cairo calendar date
  planned_budget numeric,
  actual_spend numeric,                                       -- planner-entered spend
  kpi_metric text,
  kpi_target text,                                            -- as typed, e.g. "3.5x", "$25", "24%"
  kpi_target_value numeric,                                   -- parsed number from kpi_target, for comparisons
  utm_base_url text,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  utm_content text,
  checklist jsonb not null default '[]',                      -- [{ id, label, category, done }]
  notes text,
  source_created_at timestamptz,
  source_updated_at timestamptz,
  synced_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, source, external_id)
);
create index launch_projects_owner_date_idx on launch_projects(owner_id, launch_date);
create index launch_projects_client_idx on launch_projects(client_id);

create table creative_briefs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  source text not null default 'traction_launch',
  external_id text not null,                                  -- Firestore briefId
  launch_external_id text,                                    -- Firestore projectId, null when standalone
  -- Traction-owned link: the real ads built from this brief
  linked_ad_ids text[] not null default '{}',
  platform text not null check (platform in ('META','TIKTOK','GOOGLE','YOUTUBE','LINKEDIN')),
  title text not null,
  format text,
  angle text,
  target_persona text,
  hook text,
  body_script text,
  cta text,
  status text not null check (status in ('IDEA','SCRIPTING','PRODUCTION','TESTING','WINNER')),
  source_created_at timestamptz,
  source_updated_at timestamptz,
  synced_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, source, external_id)
);
create index creative_briefs_owner_idx on creative_briefs(owner_id, launch_external_id);

create table performance_entries (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  source text not null default 'traction_launch',
  external_id text not null,                                  -- Firestore entryId
  launch_external_id text,
  channel text not null,
  track text not null check (track in ('MEDIA','CRM')),
  campaign_name text not null,
  date_label text,
  source_type text not null check (source_type in ('CSV_UPLOAD','MANUAL')),
  import_batch_name text,
  spend numeric not null default 0,
  revenue numeric not null default 0,
  impressions numeric not null default 0,
  clicks numeric not null default 0,
  conversions numeric not null default 0,
  source_created_at timestamptz,
  source_updated_at timestamptz,
  synced_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, source, external_id)
);
create index performance_entries_owner_idx on performance_entries(owner_id, launch_external_id);

-- RLS: owners read, link (update) and delete their own. Inserts only via the API (service role).
alter table launch_projects enable row level security;
alter table creative_briefs enable row level security;
alter table performance_entries enable row level security;
create policy "own launches read" on launch_projects for select using (owner_id = auth.uid());
create policy "own launches update" on launch_projects for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "own launches delete" on launch_projects for delete using (owner_id = auth.uid());
create policy "own briefs read" on creative_briefs for select using (owner_id = auth.uid());
create policy "own briefs update" on creative_briefs for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "own briefs delete" on creative_briefs for delete using (owner_id = auth.uid());
create policy "own entries read" on performance_entries for select using (owner_id = auth.uid());
create policy "own entries delete" on performance_entries for delete using (owner_id = auth.uid());

create trigger launch_projects_touch before update on launch_projects for each row execute function touch_updated_at();
create trigger creative_briefs_touch before update on creative_briefs for each row execute function touch_updated_at();
create trigger performance_entries_touch before update on performance_entries for each row execute function touch_updated_at();

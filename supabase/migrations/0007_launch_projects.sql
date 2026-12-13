-- Launch plans synced from Traction Launch (the Android planner).
-- Traction Launch is the source of truth for plan content; it upserts each project
-- through PUT /api/v1/launches/{external_id}. Traction owns two link fields
-- (client_id, linked_campaign_ids) that tie a plan to real ad data.
create table launch_projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  source text not null default 'traction_launch',     -- which app sent it
  external_id text not null,                          -- the project's id in that app (Firestore doc id)
  client_id uuid references clients(id) on delete set null,
  title text not null,
  track text not null check (track in ('PAID','CRM')),
  status text not null default 'DRAFT' check (status in ('DRAFT','QA','READY','LIVE','COMPLETED')),
  channels text[] not null default '{}',
  lifecycle_stage text,                               -- CRM only: ONBOARDING | ACTIVATION | RETENTION | UPSELL | WINBACK
  audience_or_trigger text,
  launch_date date,
  planned_budget numeric,
  actual_spend_manual numeric,                        -- what the planner typed; live spend comes from linked campaigns
  currency text,
  kpi_metric text,                                    -- ROAS | CPA | CPL | CTR | CONVERSION_RATE | other free text
  kpi_target numeric,
  utm jsonb,                                          -- { base_url, source, medium, campaign, content }
  checklist jsonb not null default '[]',              -- [{ id, label, category, completed }]
  notes text,
  linked_campaign_ids text[] not null default '{}',   -- platform campaign ids (e.g. Meta) for plan vs actual
  source_created_at timestamptz,
  source_updated_at timestamptz,
  synced_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, source, external_id)
);
create index launch_projects_owner_date_idx on launch_projects(owner_id, launch_date);
create index launch_projects_client_idx on launch_projects(client_id);
alter table launch_projects enable row level security;
-- Inserts come only through the API (service role). Users can read, link and delete their own.
create policy "own launches read" on launch_projects for select using (owner_id = auth.uid());
create policy "own launches update" on launch_projects for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "own launches delete" on launch_projects for delete using (owner_id = auth.uid());
create trigger launch_projects_touch before update on launch_projects for each row execute function touch_updated_at();

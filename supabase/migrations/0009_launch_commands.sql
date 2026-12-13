-- Command inbox: Traction (UI, API callers, or Claude via SQL) queues actions for
-- Traction Launch. Launch has no server of its own, so its apps (Android + Web)
-- poll this inbox while open, claim a command (so only one device applies it),
-- write it to Firestore as the signed-in user, and report the result.
--
-- collection  Firestore collection: projects | creativeBriefs | performanceEntries
-- op          create | update (merge listed fields) | delete | add_checklist_items (projects only)
-- target_id   Firestore document id (required except for create)
-- payload     Firestore-exact fields (camelCase, Firestore types; strings never null)
-- traction_meta  Traction-side follow-ups, e.g. { "link_client_id": "...", "link_campaign_ids": [...] }
--             applied automatically when the created document syncs back
-- status      pending -> claimed -> applied | failed ; or cancelled. Claims expire after 5 minutes.
create table launch_commands (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  collection text not null check (collection in ('projects','creativeBriefs','performanceEntries')),
  op text not null check (op in ('create','update','delete','add_checklist_items')),
  target_id text,
  payload jsonb not null default '{}',
  traction_meta jsonb not null default '{}',
  status text not null default 'pending' check (status in ('pending','claimed','applied','failed','cancelled')),
  created_by text not null default 'traction',          -- traction | api | claude
  note text,                                            -- human-readable reason, shown in the apps
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  claimed_by text,                                      -- device label sent by the app
  applied_at timestamptz,
  result_id text,                                       -- Firestore id of the created/changed document
  error text,
  expires_at timestamptz not null default now() + interval '7 days',
  check (op = 'create' or target_id is not null)
);
create index launch_commands_queue_idx on launch_commands(owner_id, status, created_at);
alter table launch_commands enable row level security;
create policy "own commands read" on launch_commands for select using (owner_id = auth.uid());
create policy "own commands create" on launch_commands for insert with check (owner_id = auth.uid());
create policy "own commands cancel" on launch_commands for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "own commands delete" on launch_commands for delete using (owner_id = auth.uid());

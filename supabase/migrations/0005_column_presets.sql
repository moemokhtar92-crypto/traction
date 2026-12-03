-- Saved column sets ("presets"), like Meta Ads Manager's saved columns. Per user, synced across devices.
create table column_presets (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  name text not null,
  columns text[] not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, name)
);
alter table column_presets enable row level security;
create policy "own presets" on column_presets for all
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

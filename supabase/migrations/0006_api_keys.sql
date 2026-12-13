-- Personal API keys for external apps (e.g. Traction Launch). Only a SHA-256 hash is stored;
-- the key itself is shown once at creation. Revoking sets revoked_at.
create table api_keys (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  name text not null,
  key_prefix text not null,
  key_hash text not null unique,
  scopes text[] not null default '{read}',
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
create index api_keys_owner_idx on api_keys(owner_id);
alter table api_keys enable row level security;
create policy "own keys read" on api_keys for select using (owner_id = auth.uid());
create policy "own keys create" on api_keys for insert with check (owner_id = auth.uid());
create policy "own keys revoke" on api_keys for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());

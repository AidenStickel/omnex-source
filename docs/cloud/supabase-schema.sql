-- Omnex cloud sync schema (release 4.6).
-- Run once in the Supabase SQL editor (hosted) or psql (self-hosted).
-- Every table uses row-level security: a signed-in user can only read and
-- write their own rows. The public "anon" key alone can read nothing.

-- 1. Latest state of every synced row (chats, messages, projects, settings, ...).
create sequence if not exists public.omnex_rows_seq;

create table if not exists public.omnex_rows (
  user_id  uuid    not null default auth.uid() references auth.users (id) on delete cascade,
  tbl      text    not null,
  key      text    not null,
  data     jsonb,
  deleted  boolean not null default false,
  ts       bigint  not null,              -- edit time in ms; newest edit wins
  device   text    not null,
  seq      bigint  not null default nextval('public.omnex_rows_seq'),
  primary key (user_id, tbl, key)
);
create index if not exists omnex_rows_user_seq on public.omnex_rows (user_id, seq);

alter table public.omnex_rows enable row level security;
drop policy if exists "own rows" on public.omnex_rows;
create policy "own rows" on public.omnex_rows
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Batch upsert with newest-edit-wins. Runs as the caller, so RLS applies.
create or replace function public.omnex_push(rows jsonb)
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  insert into public.omnex_rows (user_id, tbl, key, data, deleted, ts, device)
  select auth.uid(), r->>'tbl', r->>'key', r->'data',
         coalesce((r->>'deleted')::boolean, false), (r->>'ts')::bigint, r->>'device'
  from jsonb_array_elements(rows) as r
  on conflict (user_id, tbl, key) do update
    set data = excluded.data,
        deleted = excluded.deleted,
        ts = excluded.ts,
        device = excluded.device,
        seq = nextval('public.omnex_rows_seq')
    where public.omnex_rows.ts <= excluded.ts;
end;
$$;
revoke all on function public.omnex_push(jsonb) from public, anon;
grant execute on function public.omnex_push(jsonb) to authenticated;

-- Live sync (4.7.0): stream changes to signed-in devices (RLS still applies).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'omnex_rows') then
    alter publication supabase_realtime add table public.omnex_rows;
  end if;
end $$;

-- 2. End-to-end encrypted secrets bundle (API keys, Slack token).
-- Encrypted on the user's PC with their sync passphrase (Argon2id +
-- XChaCha20-Poly1305). The server stores ciphertext only.
create table if not exists public.omnex_vault (
  user_id    uuid   primary key default auth.uid() references auth.users (id) on delete cascade,
  salt       text   not null,
  nonce      text   not null,
  ciphertext text   not null,
  updated_at bigint not null
);
alter table public.omnex_vault enable row level security;
drop policy if exists "own vault" on public.omnex_vault;
create policy "own vault" on public.omnex_vault
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- 3. Private file storage for attachments and snapshots: <user id>/<table>/<id>.
insert into storage.buckets (id, name, public, file_size_limit)
values ('omnex-files', 'omnex-files', false, 52428800)
on conflict (id) do nothing;

drop policy if exists "omnex own files read" on storage.objects;
drop policy if exists "omnex own files write" on storage.objects;
drop policy if exists "omnex own files update" on storage.objects;
drop policy if exists "omnex own files delete" on storage.objects;
create policy "omnex own files read" on storage.objects for select to authenticated
  using (bucket_id = 'omnex-files' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "omnex own files write" on storage.objects for insert to authenticated
  with check (bucket_id = 'omnex-files' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "omnex own files update" on storage.objects for update to authenticated
  using (bucket_id = 'omnex-files' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "omnex own files delete" on storage.objects for delete to authenticated
  using (bucket_id = 'omnex-files' and (storage.foldername(name))[1] = auth.uid()::text);

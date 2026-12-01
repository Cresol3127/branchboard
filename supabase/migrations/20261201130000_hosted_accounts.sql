-- BranchBoard hosted mode: per-user provider credentials, synced boards and stream leases.
-- Every table is owned by one auth user and protected by RLS. Provider keys are stored only
-- as AES-256-GCM ciphertext; the encryption key lives in the server environment, never here.

create table public.provider_credentials (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  provider text not null check (
    provider in ('openai', 'anthropic', 'google', 'openrouter', 'groq', 'ollama_cloud', 'custom')
  ),
  -- 'v1:<iv b64>:<ciphertext+tag b64>', AAD = '<user_id>:<provider>'. Empty when no key is saved.
  secret text not null default '' check (octet_length(secret) <= 8192),
  base_url text not null default '' check (octet_length(base_url) <= 2048),
  model text not null default '' check (octet_length(model) <= 512),
  models jsonb not null default '[]'::jsonb check (jsonb_typeof(models) = 'array'),
  updated_at timestamptz not null default now(),
  primary key (user_id, provider)
);

create table public.boards (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id uuid not null,
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  position integer not null default 0,
  revision integer not null default 1,
  updated_at timestamptz not null default now(),
  primary key (user_id, id),
  constraint boards_data_size check (octet_length(data::text) < 5 * 1024 * 1024)
);

create table public.workspace_meta (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  current_id uuid,
  organization jsonb,
  revision integer not null default 1,
  updated_at timestamptz not null default now(),
  constraint workspace_meta_organization_size check (
    organization is null or octet_length(organization::text) < 1024 * 1024
  )
);

create table public.stream_leases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null check (kind in ('chat', 'test')),
  expires_at timestamptz not null
);
create index stream_leases_user_id_idx on public.stream_leases (user_id);

alter table public.provider_credentials enable row level security;
alter table public.boards enable row level security;
alter table public.workspace_meta enable row level security;
alter table public.stream_leases enable row level security;

-- Signed-out visitors get nothing; signed-in users only their own rows.
revoke all on public.provider_credentials, public.boards, public.workspace_meta,
  public.stream_leases from anon;
revoke all on public.provider_credentials, public.boards, public.workspace_meta,
  public.stream_leases from authenticated;
grant select, insert, update, delete on public.provider_credentials, public.boards,
  public.workspace_meta to authenticated;
grant select, insert, delete on public.stream_leases to authenticated;

create policy "Own credentials: select" on public.provider_credentials
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Own credentials: insert" on public.provider_credentials
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Own credentials: update" on public.provider_credentials
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "Own credentials: delete" on public.provider_credentials
  for delete to authenticated using ((select auth.uid()) = user_id);

create policy "Own boards: select" on public.boards
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Own boards: insert" on public.boards
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Own boards: update" on public.boards
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "Own boards: delete" on public.boards
  for delete to authenticated using ((select auth.uid()) = user_id);

create policy "Own workspace: select" on public.workspace_meta
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Own workspace: insert" on public.workspace_meta
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Own workspace: update" on public.workspace_meta
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "Own workspace: delete" on public.workspace_meta
  for delete to authenticated using ((select auth.uid()) = user_id);

-- The server takes leases through acquire_stream_lease with the user's own token. A user who
-- bypasses it can only spend their own provider keys faster, so RLS ownership is enough.
create policy "Own leases: insert" on public.stream_leases
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Own leases: select" on public.stream_leases
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Own leases: delete" on public.stream_leases
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Bump revision and updated_at on every update so clients can detect concurrent edits.
create function public.bump_revision() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.revision := old.revision + 1;
  new.updated_at := now();
  return new;
end;
$$;
create trigger boards_bump_revision before update on public.boards
  for each row execute function public.bump_revision();
create trigger workspace_meta_bump_revision before update on public.workspace_meta
  for each row execute function public.bump_revision();

-- Per-user concurrency limit that holds across serverless instances. Security invoker: RLS
-- still applies, and the advisory lock serializes one user's concurrent acquisitions.
-- Same rules as local mode: at most 5 running requests per user, and at most one model test.
create function public.acquire_stream_lease(p_kind text, p_seconds integer)
returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  uid uuid := auth.uid();
  lease uuid;
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_kind not in ('chat', 'test') or p_seconds < 1 or p_seconds > 900 then
    raise exception 'invalid lease request' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text, 0));
  delete from public.stream_leases where user_id = uid and expires_at < now();
  if (select count(*) from public.stream_leases where user_id = uid) >= 5
    or (p_kind = 'test' and exists (
      select 1 from public.stream_leases where user_id = uid and kind = 'test'))
  then
    return null;
  end if;
  insert into public.stream_leases (user_id, kind, expires_at)
    values (uid, p_kind, now() + make_interval(secs => p_seconds))
    returning id into lease;
  return lease;
end;
$$;
revoke all on function public.acquire_stream_lease(text, integer) from public, anon;
grant execute on function public.acquire_stream_lease(text, integer) to authenticated;
revoke all on function public.bump_revision() from public, anon, authenticated;

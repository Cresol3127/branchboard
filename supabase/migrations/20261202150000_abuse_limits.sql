-- Abuse limits that hold no matter how the API is reached. The Supabase REST endpoint accepts
-- direct writes from any signed-in user, so these are enforced by triggers, not by the app:
--   * at most 100 synced boards and 25 MB of stored board data per user,
--   * at most 6000 writes per user per hour across boards, workspace and credentials,
--   * at most 20 stream lease rows per user, none lasting longer than 16 minutes.
-- Every limit raises SQLSTATE 54000 (program_limit_exceeded) with a short message the app maps
-- to a plain explanation: board_limit, storage_limit, write_limit, lease_limit.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table private.write_counters (
  user_id uuid not null references auth.users (id) on delete cascade,
  bucket timestamptz not null,
  writes integer not null default 0,
  primary key (user_id, bucket)
);
-- Not exposed through the REST API (private schema); RLS on with no policies as a second lock.
alter table private.write_counters enable row level security;
revoke all on private.write_counters from public, anon, authenticated;

-- Security definer so it can update the counter table the user cannot touch.
create function private.limit_writes() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  used integer;
begin
  insert into private.write_counters as counter (user_id, bucket, writes)
    values (new.user_id, date_trunc('hour', now()), 1)
    on conflict (user_id, bucket) do update set writes = counter.writes + 1
    returning counter.writes into used;
  if used > 6000 then
    raise exception 'write_limit' using errcode = '54000';
  end if;
  delete from private.write_counters
    where user_id = new.user_id and bucket < now() - interval '2 hours';
  return new;
end;
$$;

-- Security invoker: RLS still applies, so a user only ever counts their own rows. Sizes use the
-- stored (compressed) column size, which is cheap and is what actually fills the disk.
create function private.limit_boards() returns trigger
language plpgsql set search_path = '' as $$
declare
  boards integer;
  stored bigint;
begin
  if tg_op = 'INSERT' then
    select count(*) into boards from public.boards where user_id = new.user_id;
    if boards >= 100 then
      raise exception 'board_limit' using errcode = '54000';
    end if;
  end if;
  select coalesce(sum(pg_column_size(data)), 0) into stored
    from public.boards where user_id = new.user_id and id <> new.id;
  if stored + pg_column_size(new.data) > 25 * 1024 * 1024 then
    raise exception 'storage_limit' using errcode = '54000';
  end if;
  return new;
end;
$$;

create function private.limit_leases() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.expires_at > now() + interval '16 minutes' then
    raise exception 'invalid lease' using errcode = '22023';
  end if;
  if (select count(*) from public.stream_leases where user_id = new.user_id) >= 20 then
    raise exception 'lease_limit' using errcode = '54000';
  end if;
  return new;
end;
$$;

revoke all on function private.limit_writes(), private.limit_boards(), private.limit_leases()
  from public, anon, authenticated;

create trigger boards_limit before insert or update on public.boards
  for each row execute function private.limit_boards();
create trigger boards_limit_writes before insert or update on public.boards
  for each row execute function private.limit_writes();
create trigger workspace_meta_limit_writes before insert or update on public.workspace_meta
  for each row execute function private.limit_writes();
create trigger provider_credentials_limit_writes before insert or update
  on public.provider_credentials
  for each row execute function private.limit_writes();
create trigger stream_leases_limit before insert on public.stream_leases
  for each row execute function private.limit_leases();

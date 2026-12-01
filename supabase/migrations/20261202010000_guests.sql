-- Guests (Supabase anonymous sign-in): they may keep encrypted provider keys and take stream
-- leases like any user, but canvases sync only for full accounts, so visitors who never sign
-- up cannot grow the database with board data. Idle guests are removed after 30 days.

-- Restrictive policies are ANDed with the owner policies from the first migration.
create policy "Full accounts only: boards insert" on public.boards as restrictive
  for insert to authenticated
  with check ((select (auth.jwt() ->> 'is_anonymous')::boolean) is not true);
create policy "Full accounts only: boards update" on public.boards as restrictive
  for update to authenticated
  using ((select (auth.jwt() ->> 'is_anonymous')::boolean) is not true)
  with check ((select (auth.jwt() ->> 'is_anonymous')::boolean) is not true);
create policy "Full accounts only: workspace insert" on public.workspace_meta as restrictive
  for insert to authenticated
  with check ((select (auth.jwt() ->> 'is_anonymous')::boolean) is not true);
create policy "Full accounts only: workspace update" on public.workspace_meta as restrictive
  for update to authenticated
  using ((select (auth.jwt() ->> 'is_anonymous')::boolean) is not true)
  with check ((select (auth.jwt() ->> 'is_anonymous')::boolean) is not true);

-- Nightly cleanup of guests with no sign-in or token refresh for 30 days. Deleting the auth
-- user cascades to their credentials and leases. Full accounts are never touched.
create extension if not exists pg_cron;
create function public.delete_idle_guests() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  removed integer;
begin
  delete from auth.users u
  where u.is_anonymous is true
    and greatest(
      u.created_at,
      coalesce(u.last_sign_in_at, u.created_at),
      coalesce((select max(r.updated_at) from auth.refresh_tokens r where r.user_id = u.id::text),
        u.created_at)
    ) < now() - interval '30 days';
  get diagnostics removed = row_count;
  return removed;
end;
$$;
revoke all on function public.delete_idle_guests() from public, anon, authenticated;
select cron.schedule('branchboard-delete-idle-guests', '17 3 * * *',
  $$select public.delete_idle_guests()$$);

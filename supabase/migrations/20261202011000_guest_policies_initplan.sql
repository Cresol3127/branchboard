-- Same guest rules, written with (select auth.jwt()) so Postgres evaluates the claim once per
-- statement instead of once per row (Supabase advisor auth_rls_initplan).
drop policy "Full accounts only: boards insert" on public.boards;
drop policy "Full accounts only: boards update" on public.boards;
drop policy "Full accounts only: workspace insert" on public.workspace_meta;
drop policy "Full accounts only: workspace update" on public.workspace_meta;

create policy "Full accounts only: boards insert" on public.boards as restrictive
  for insert to authenticated
  with check ((((select auth.jwt()) ->> 'is_anonymous')::boolean) is not true);
create policy "Full accounts only: boards update" on public.boards as restrictive
  for update to authenticated
  using ((((select auth.jwt()) ->> 'is_anonymous')::boolean) is not true)
  with check ((((select auth.jwt()) ->> 'is_anonymous')::boolean) is not true);
create policy "Full accounts only: workspace insert" on public.workspace_meta as restrictive
  for insert to authenticated
  with check ((((select auth.jwt()) ->> 'is_anonymous')::boolean) is not true);
create policy "Full accounts only: workspace update" on public.workspace_meta as restrictive
  for update to authenticated
  using ((((select auth.jwt()) ->> 'is_anonymous')::boolean) is not true)
  with check ((((select auth.jwt()) ->> 'is_anonymous')::boolean) is not true);

-- Board ids come from the browser and older saved workspaces may not use UUIDs.
alter table public.boards alter column id type text using id::text;
alter table public.boards add constraint boards_id_length check (char_length(id) between 1 and 200);
alter table public.workspace_meta alter column current_id type text using current_id::text;
alter table public.workspace_meta add constraint workspace_meta_current_id_length
  check (current_id is null or char_length(current_id) <= 200);

-- ===========================================================================
-- SmartSketch — Supabase schema
--
-- Paste this file into the Supabase SQL editor (Dashboard → SQL → New query)
-- and run it once, or apply it with `supabase db push`.
--
-- Every table is protected with Row Level Security so a signed-in user can only
-- read and write rows that belong to their own account. The browser only ever
-- uses the publishable/anon key; the service-role key is never shipped to the
-- frontend.
--
-- The script is idempotent: running it again adds nothing and drops/recreates
-- the policies in place.
-- ===========================================================================

create extension if not exists pgcrypto;

-- --------------------------------------------------------------- profiles --
-- One row per Supabase Auth user. Passwords live in auth.users only; this
-- table holds the display name the app and dashboard show.
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '',
  created_at timestamptz not null default now()
);

-- --------------------------------------------------------------- projects --
-- A project is one document. It may hold several pages (see `diagrams`).
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  project_name text not null default 'Untitled project',
  description text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint projects_name_not_blank check (length(btrim(project_name)) > 0)
);

create index if not exists projects_user_updated_idx
  on public.projects (user_id, updated_at desc);

-- ---------------------------------------------------------------- diagrams --
-- One canonical React Flow diagram per row. The editor's pages map 1:1 to
-- these rows: `diagram_json` is the exact canonical diagram object (nodes with
-- position/size/style/locked/autoSize, edges with handles/markers/routing,
-- groups and meta), so opening a saved diagram restores the full editor state.
-- `sort_order` is the page order. `thumbnail_url` is a public Storage URL;
-- `original_image_url` is the Storage *path* of the uploaded sketch (private
-- bucket, read through a signed URL when needed).
create table if not exists public.diagrams (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  diagram_name text not null default 'Page 1',
  diagram_type text not null default 'flowchart'
    check (diagram_type in ('flowchart', 'uml', 'er', 'dfd')),
  diagram_json jsonb not null default '{}'::jsonb,
  thumbnail_url text,
  original_image_url text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists diagrams_project_order_idx
  on public.diagrams (project_id, sort_order);

-- -------------------------------------------------------- diagram_versions --
-- Immutable snapshots of one diagram, used by the version-history panel.
create table if not exists public.diagram_versions (
  id uuid primary key default gen_random_uuid(),
  diagram_id uuid not null references public.diagrams (id) on delete cascade,
  version_number integer not null check (version_number > 0),
  diagram_json jsonb not null,
  created_at timestamptz not null default now(),
  unique (diagram_id, version_number)
);

create index if not exists diagram_versions_diagram_idx
  on public.diagram_versions (diagram_id, version_number desc);

-- --------------------------------------------------------------- triggers --
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists projects_set_updated_at on public.projects;
create trigger projects_set_updated_at
  before update on public.projects
  for each row execute function public.set_updated_at();

drop trigger if exists diagrams_set_updated_at on public.diagrams;
create trigger diagrams_set_updated_at
  before update on public.diagrams
  for each row execute function public.set_updated_at();

-- Create the profile row whenever someone signs up. The full name comes from
-- the metadata the sign-up form sends; a blank value is repaired by the app on
-- first save.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (id) do update
    set full_name = case
      when public.profiles.full_name = '' then excluded.full_name
      else public.profiles.full_name
    end;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- If the auth users already exist (migration applied to a live project),
-- backfill the missing profiles.
insert into public.profiles (id, full_name)
select id, coalesce(raw_user_meta_data ->> 'full_name', '')
from auth.users
on conflict (id) do nothing;

-- -------------------------------------------------------------------- RLS --
alter table public.profiles enable row level security;
alter table public.projects enable row level security;
alter table public.diagrams enable row level security;
alter table public.diagram_versions enable row level security;

-- profiles: a user reads and edits only their own row.
drop policy if exists "profiles: read own" on public.profiles;
create policy "profiles: read own" on public.profiles
  for select to authenticated
  using (id = auth.uid());

drop policy if exists "profiles: insert own" on public.profiles;
create policy "profiles: insert own" on public.profiles
  for insert to authenticated
  with check (id = auth.uid());

drop policy if exists "profiles: update own" on public.profiles;
create policy "profiles: update own" on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- projects: ownership is the single access rule.
drop policy if exists "projects: read own" on public.projects;
create policy "projects: read own" on public.projects
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "projects: insert own" on public.projects;
create policy "projects: insert own" on public.projects
  for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "projects: update own" on public.projects;
create policy "projects: update own" on public.projects
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "projects: delete own" on public.projects;
create policy "projects: delete own" on public.projects
  for delete to authenticated
  using (user_id = auth.uid());

-- diagrams: reachable only through a project the user owns.
drop policy if exists "diagrams: read own" on public.diagrams;
create policy "diagrams: read own" on public.diagrams
  for select to authenticated
  using (
    exists (
      select 1 from public.projects p
      where p.id = diagrams.project_id and p.user_id = auth.uid()
    )
  );

drop policy if exists "diagrams: insert own" on public.diagrams;
create policy "diagrams: insert own" on public.diagrams
  for insert to authenticated
  with check (
    exists (
      select 1 from public.projects p
      where p.id = diagrams.project_id and p.user_id = auth.uid()
    )
  );

drop policy if exists "diagrams: update own" on public.diagrams;
create policy "diagrams: update own" on public.diagrams
  for update to authenticated
  using (
    exists (
      select 1 from public.projects p
      where p.id = diagrams.project_id and p.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.projects p
      where p.id = diagrams.project_id and p.user_id = auth.uid()
    )
  );

drop policy if exists "diagrams: delete own" on public.diagrams;
create policy "diagrams: delete own" on public.diagrams
  for delete to authenticated
  using (
    exists (
      select 1 from public.projects p
      where p.id = diagrams.project_id and p.user_id = auth.uid()
    )
  );

-- diagram_versions: ownership follows the diagram → project chain.
drop policy if exists "versions: read own" on public.diagram_versions;
create policy "versions: read own" on public.diagram_versions
  for select to authenticated
  using (
    exists (
      select 1
      from public.diagrams d
      join public.projects p on p.id = d.project_id
      where d.id = diagram_versions.diagram_id and p.user_id = auth.uid()
    )
  );

drop policy if exists "versions: insert own" on public.diagram_versions;
create policy "versions: insert own" on public.diagram_versions
  for insert to authenticated
  with check (
    exists (
      select 1
      from public.diagrams d
      join public.projects p on p.id = d.project_id
      where d.id = diagram_versions.diagram_id and p.user_id = auth.uid()
    )
  );

drop policy if exists "versions: delete own" on public.diagram_versions;
create policy "versions: delete own" on public.diagram_versions
  for delete to authenticated
  using (
    exists (
      select 1
      from public.diagrams d
      join public.projects p on p.id = d.project_id
      where d.id = diagram_versions.diagram_id and p.user_id = auth.uid()
    )
  );

-- ---------------------------------------------------------------- grants --
grant usage on schema public to anon, authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.projects to authenticated;
grant select, insert, update, delete on public.diagrams to authenticated;
grant select, insert, delete on public.diagram_versions to authenticated;
revoke all on public.profiles from anon;
revoke all on public.projects from anon;
revoke all on public.diagrams from anon;
revoke all on public.diagram_versions from anon;

-- --------------------------------------------------------------- storage --
-- Public thumbnails (shown on dashboard cards) and private source sketches.
insert into storage.buckets (id, name, public)
values ('diagram-thumbnails', 'diagram-thumbnails', true)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public)
values ('diagram-images', 'diagram-images', false)
on conflict (id) do nothing;

-- Objects live under `<auth.uid()>/<project id>/…`, so the first path segment
-- identifies the owner. Writes are limited to that folder.
drop policy if exists "thumbnails: owner write" on storage.objects;
create policy "thumbnails: owner write" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'diagram-thumbnails'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "thumbnails: owner update" on storage.objects;
create policy "thumbnails: owner update" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'diagram-thumbnails'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'diagram-thumbnails'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "thumbnails: owner delete" on storage.objects;
create policy "thumbnails: owner delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'diagram-thumbnails'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "thumbnails: public read" on storage.objects;
create policy "thumbnails: public read" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'diagram-thumbnails');

drop policy if exists "images: owner read" on storage.objects;
create policy "images: owner read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'diagram-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "images: owner write" on storage.objects;
create policy "images: owner write" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'diagram-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "images: owner delete" on storage.objects;
create policy "images: owner delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'diagram-images'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

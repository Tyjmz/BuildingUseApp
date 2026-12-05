-- 0001_schema.sql
-- Tables, helper functions, triggers and seed data for the shared demo.
-- Idempotent: safe to re-run. Run before 0002_rls.sql and 0003_auth_hook.sql.
-- Contains no secrets. Access control is enforced in 0002_rls.sql.

------------------------------------------------------------------------------
-- Private schema (never exposed via the Data API)
------------------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.allowed_emails (
  email text primary key check (email = lower(email)),
  role  text not null default 'member' check (role in ('admin', 'member'))
);

alter table private.allowed_emails enable row level security;
-- Intentionally no policies: only the table owner / service roles / SECURITY DEFINER functions can read it.
revoke all on table private.allowed_emails from public, anon, authenticated;

------------------------------------------------------------------------------
-- Authorization helpers (SECURITY DEFINER; role comes from the allowlist only)
------------------------------------------------------------------------------
create or replace function public.is_allowed()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from auth.users u
    join private.allowed_emails a on lower(u.email) = a.email
    where u.id = auth.uid()
      and u.email_confirmed_at is not null
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from auth.users u
    join private.allowed_emails a on lower(u.email) = a.email
    where u.id = auth.uid()
      and u.email_confirmed_at is not null
      and a.role = 'admin'
  );
$$;

create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select (
    select a.role
    from auth.users u
    join private.allowed_emails a on lower(u.email) = a.email
    where u.id = auth.uid()
      and u.email_confirmed_at is not null
    limit 1
  );
$$;

revoke all on function public.is_allowed()        from public, anon, authenticated;
revoke all on function public.is_admin()          from public, anon, authenticated;
revoke all on function public.current_user_role() from public, anon, authenticated;
grant execute on function public.is_allowed()        to authenticated;
grant execute on function public.is_admin()          to authenticated;
grant execute on function public.current_user_role() to authenticated;

------------------------------------------------------------------------------
-- Generic trigger helpers
------------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function public.set_updated_at() from public, anon, authenticated;

------------------------------------------------------------------------------
-- profiles
------------------------------------------------------------------------------
create table if not exists public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  updated_at   timestamptz not null default now()
);

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

------------------------------------------------------------------------------
-- buildings
------------------------------------------------------------------------------
create table if not exists public.buildings (
  id         text primary key,
  name       text not null check (length(btrim(name)) > 0),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

------------------------------------------------------------------------------
-- floors (id is the app's "stableId")
------------------------------------------------------------------------------
create table if not exists public.floors (
  id           text primary key,
  building_id  text not null references public.buildings (id) on delete cascade,
  name         text not null,
  is_built_in  boolean not null default false,
  legacy_id    integer,
  static_image text,
  image_path   text,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  constraint floors_exactly_one_image check (num_nonnulls(static_image, image_path) = 1)
);

create unique index if not exists floors_building_name_uniq
  on public.floors (building_id, lower(name));

------------------------------------------------------------------------------
-- layouts (data = the app's whole LayoutDocument JSON)
------------------------------------------------------------------------------
create table if not exists public.layouts (
  id         text primary key,
  floor_id   text not null references public.floors (id) on delete cascade,
  status     text not null check (status in ('draft', 'published')),
  version    integer not null default 0,
  data       jsonb not null,
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now()
);

create unique index if not exists layouts_one_draft_per_floor
  on public.layouts (floor_id) where status = 'draft';
create unique index if not exists layouts_published_version_uniq
  on public.layouts (floor_id, version) where status = 'published';

drop trigger if exists layouts_set_updated_at on public.layouts;
create trigger layouts_set_updated_at
  before update on public.layouts
  for each row execute function public.set_updated_at();

------------------------------------------------------------------------------
-- publish_layout RPC (SECURITY INVOKER: RLS still applies to every statement)
------------------------------------------------------------------------------
create or replace function public.publish_layout(p_floor_id text, p_layout_id text, p_data jsonb)
returns public.layouts
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_next integer;
  v_row  public.layouts;
begin
  if not public.is_allowed() then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  if p_floor_id is null or p_layout_id is null or p_data is null
     or jsonb_typeof(p_data) <> 'object' then
    raise exception 'invalid arguments' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext(p_floor_id));

  select coalesce(max(l.version), 0) + 1
    into v_next
    from public.layouts l
   where l.floor_id = p_floor_id
     and l.status = 'published';

  insert into public.layouts (id, floor_id, status, version, data, updated_by)
  values (
    p_layout_id,
    p_floor_id,
    'published',
    v_next,
    jsonb_set(
      jsonb_set(
        jsonb_set(p_data, '{version}', to_jsonb(v_next)),
        '{status}', '"published"'),
      '{id}', to_jsonb(p_layout_id)),
    auth.uid()
  )
  returning * into v_row;

  delete from public.layouts l
   where l.floor_id = p_floor_id
     and l.status = 'draft';

  return v_row;
end;
$$;

revoke all on function public.publish_layout(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.publish_layout(text, text, jsonb) to authenticated;

------------------------------------------------------------------------------
-- surveys (no foreign keys on purpose: history must survive deletions)
------------------------------------------------------------------------------
create table if not exists public.surveys (
  id              text primary key,
  building_id     text,
  floor_id        text,
  floor_stable_id text,
  title           text not null,
  surveyor_name   text not null,
  created_by      uuid not null default auth.uid(),
  created_at      timestamptz not null,
  layout_id       text,
  layout_version  integer,
  data            jsonb not null
);

create index if not exists surveys_created_by_idx on public.surveys (created_by);
create index if not exists surveys_floor_stable_id_idx on public.surveys (floor_stable_id);

------------------------------------------------------------------------------
-- survey_drafts (one private draft per user)
------------------------------------------------------------------------------
create table if not exists public.survey_drafts (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data       jsonb not null,
  updated_at timestamptz not null default now()
);

drop trigger if exists survey_drafts_set_updated_at on public.survey_drafts;
create trigger survey_drafts_set_updated_at
  before update on public.survey_drafts
  for each row execute function public.set_updated_at();

------------------------------------------------------------------------------
-- furniture_catalog_items
------------------------------------------------------------------------------
create table if not exists public.furniture_catalog_items (
  id               text primary key,
  workspace_id     text not null,
  ftype            integer not null,
  name             text not null,
  shape            text not null check (shape in ('rectangle', 'square', 'circle', 'oval', 'triangle', 'L-shape')),
  color            text check (color ~ '^#[0-9a-f]{6}$'),
  capacity         integer not null check (capacity > 0),
  model_number     text,
  dimensions_cm    jsonb,
  map_icon         jsonb,
  image_key        text,
  supersedes_ftype integer,
  aliases_ftypes   integer[],
  active           boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (workspace_id, ftype)
);

-- Assigns the next custom ftype (always >= 1000) when the client omits it.
create or replace function public.assign_furniture_ftype()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.ftype is null then
    perform pg_advisory_xact_lock(hashtext(new.workspace_id));
    select greatest(999, coalesce(max(f.ftype), 0)) + 1
      into new.ftype
      from public.furniture_catalog_items f
     where f.workspace_id = new.workspace_id;
  end if;
  return new;
end;
$$;

revoke all on function public.assign_furniture_ftype() from public, anon, authenticated;

drop trigger if exists furniture_catalog_items_assign_ftype on public.furniture_catalog_items;
create trigger furniture_catalog_items_assign_ftype
  before insert on public.furniture_catalog_items
  for each row execute function public.assign_furniture_ftype();

drop trigger if exists furniture_catalog_items_set_updated_at on public.furniture_catalog_items;
create trigger furniture_catalog_items_set_updated_at
  before update on public.furniture_catalog_items
  for each row execute function public.set_updated_at();

------------------------------------------------------------------------------
-- Seed data
------------------------------------------------------------------------------
insert into public.buildings (id, name) values
  ('cal-poly-humboldt-library', 'Cal Poly Humboldt Library')
on conflict (id) do nothing;

insert into public.floors (id, building_id, name, is_built_in, legacy_id, static_image) values
  ('library-floor-1', 'cal-poly-humboldt-library', 'Floor 1', true, 1, 'assets/floorplans/libraryfloor1.svg'),
  ('library-floor-2', 'cal-poly-humboldt-library', 'Floor 2', true, 2, 'assets/floorplans/libraryfloor2.svg'),
  ('library-floor-3', 'cal-poly-humboldt-library', 'Floor 3', true, 3, 'assets/floorplans/libraryfloor3.svg')
on conflict do nothing;

-- Legacy catalog generated from src/data/furniture.json (shapes via legacyShape()).
insert into public.furniture_catalog_items
  (id, workspace_id, ftype, name, shape, color, capacity, active)
values
  ('library-legacy-furniture-1', 'cal-poly-humboldt-library', 1, 'Rectangle Table', 'rectangle', '#ffffff', 4, true),
  ('library-legacy-furniture-2', 'cal-poly-humboldt-library', 2, 'Long Rectangle Table', 'rectangle', '#ffffff', 6, true),
  ('library-legacy-furniture-3', 'cal-poly-humboldt-library', 3, 'Curved Counter', 'L-shape', '#ffffff', 2, true),
  ('library-legacy-furniture-4', 'cal-poly-humboldt-library', 4, 'Small Circular Table', 'circle', '#ffffff', 4, true),
  ('library-legacy-furniture-5', 'cal-poly-humboldt-library', 5, 'Circular Table', 'circle', '#ffffff', 4, true),
  ('library-legacy-furniture-6', 'cal-poly-humboldt-library', 6, 'Curved Couch', 'oval', '#ffffff', 6, true),
  ('library-legacy-furniture-7', 'cal-poly-humboldt-library', 7, 'Couch Two', 'rectangle', '#ffffff', 2, true),
  ('library-legacy-furniture-8', 'cal-poly-humboldt-library', 8, 'Couch Three', 'rectangle', '#ffffff', 3, true),
  ('library-legacy-furniture-9', 'cal-poly-humboldt-library', 9, 'Couch Four', 'rectangle', '#ffffff', 4, true),
  ('library-legacy-furniture-10', 'cal-poly-humboldt-library', 10, 'Couch Six', 'rectangle', '#ffffff', 6, true),
  ('library-legacy-furniture-11', 'cal-poly-humboldt-library', 11, 'Large Computer Station', 'square', '#ffffff', 4, true),
  ('library-legacy-furniture-12', 'cal-poly-humboldt-library', 12, 'Collaboration Station', 'square', '#ffffff', 2, true),
  ('library-legacy-furniture-13', 'cal-poly-humboldt-library', 13, 'Computer Station', 'square', '#ffffff', 3, true),
  ('library-legacy-furniture-14', 'cal-poly-humboldt-library', 14, 'Seat One', 'circle', '#ffffff', 1, true),
  ('library-legacy-furniture-15', 'cal-poly-humboldt-library', 15, 'Seat One Soft', 'circle', '#ffffff', 1, true),
  ('library-legacy-furniture-16', 'cal-poly-humboldt-library', 16, 'Fit Desk', 'rectangle', '#ffffff', 1, true),
  ('library-legacy-furniture-17', 'cal-poly-humboldt-library', 17, 'Med Corner', 'L-shape', '#ffffff', 2, true),
  ('library-legacy-furniture-18', 'cal-poly-humboldt-library', 18, 'Microfilm Reader', 'rectangle', '#ffffff', 1, true),
  ('library-legacy-furniture-19', 'cal-poly-humboldt-library', 19, 'Study One', 'square', '#ffffff', 1, true),
  ('library-legacy-furniture-20', 'cal-poly-humboldt-library', 20, 'Study Two', 'rectangle', '#ffffff', 2, true),
  ('library-legacy-furniture-21', 'cal-poly-humboldt-library', 21, 'Study Three', 'rectangle', '#ffffff', 3, true),
  ('library-legacy-furniture-22', 'cal-poly-humboldt-library', 22, 'Study Four', 'rectangle', '#ffffff', 4, true),
  ('library-legacy-furniture-23', 'cal-poly-humboldt-library', 23, 'Video Viewer', 'rectangle', '#ffffff', 1, true)
on conflict do nothing;

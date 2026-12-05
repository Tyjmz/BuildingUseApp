-- 0002_rls.sql
-- Grants, Row Level Security policies (tables and storage.objects) and storage buckets.
-- Idempotent: safe to re-run. Run after 0001_schema.sql.
--
-- Every policy is `to authenticated` and requires (select public.is_allowed()) at minimum.
-- The anon role gets no privileges on any of these objects.

------------------------------------------------------------------------------
-- Enable RLS
------------------------------------------------------------------------------
alter table private.allowed_emails        enable row level security;
alter table public.profiles               enable row level security;
alter table public.buildings              enable row level security;
alter table public.floors                 enable row level security;
alter table public.layouts                enable row level security;
alter table public.surveys                enable row level security;
alter table public.survey_drafts          enable row level security;
alter table public.furniture_catalog_items enable row level security;

------------------------------------------------------------------------------
-- Grants (least privilege; policies below do the row-level filtering)
------------------------------------------------------------------------------
revoke all on table
  private.allowed_emails,
  public.profiles,
  public.buildings,
  public.floors,
  public.layouts,
  public.surveys,
  public.survey_drafts,
  public.furniture_catalog_items
from public, anon, authenticated;

grant select, insert, update, delete on table
  public.buildings,
  public.floors,
  public.layouts,
  public.surveys,
  public.survey_drafts,
  public.furniture_catalog_items
to authenticated;

grant select, insert, update on table public.profiles to authenticated;

revoke all on function public.is_allowed()        from public, anon;
revoke all on function public.is_admin()          from public, anon;
revoke all on function public.current_user_role() from public, anon;
revoke all on function public.publish_layout(text, text, jsonb) from public, anon;
grant execute on function public.is_allowed()        to authenticated;
grant execute on function public.is_admin()          to authenticated;
grant execute on function public.current_user_role() to authenticated;
grant execute on function public.publish_layout(text, text, jsonb) to authenticated;

------------------------------------------------------------------------------
-- profiles: read if allowed; write only your own row
------------------------------------------------------------------------------
drop policy if exists "profiles_select_allowed" on public.profiles;
create policy "profiles_select_allowed" on public.profiles
  for select to authenticated
  using ((select public.is_allowed()));

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated
  with check ((select public.is_allowed()) and id = (select auth.uid()));

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated
  using ((select public.is_allowed()) and id = (select auth.uid()))
  with check ((select public.is_allowed()) and id = (select auth.uid()));

------------------------------------------------------------------------------
-- buildings: allowed read/insert; admin update/delete
------------------------------------------------------------------------------
drop policy if exists "buildings_select_allowed" on public.buildings;
create policy "buildings_select_allowed" on public.buildings
  for select to authenticated
  using ((select public.is_allowed()));

drop policy if exists "buildings_insert_allowed" on public.buildings;
create policy "buildings_insert_allowed" on public.buildings
  for insert to authenticated
  with check ((select public.is_allowed()) and created_by = (select auth.uid()));

drop policy if exists "buildings_update_admin" on public.buildings;
create policy "buildings_update_admin" on public.buildings
  for update to authenticated
  using ((select public.is_allowed()) and (select public.is_admin()))
  with check ((select public.is_allowed()) and (select public.is_admin()));

drop policy if exists "buildings_delete_admin" on public.buildings;
create policy "buildings_delete_admin" on public.buildings
  for delete to authenticated
  using ((select public.is_allowed()) and (select public.is_admin()));

------------------------------------------------------------------------------
-- floors: allowed read/insert; admin update/delete
------------------------------------------------------------------------------
drop policy if exists "floors_select_allowed" on public.floors;
create policy "floors_select_allowed" on public.floors
  for select to authenticated
  using ((select public.is_allowed()));

drop policy if exists "floors_insert_allowed" on public.floors;
create policy "floors_insert_allowed" on public.floors
  for insert to authenticated
  with check ((select public.is_allowed()) and created_by = (select auth.uid()));

drop policy if exists "floors_update_admin" on public.floors;
create policy "floors_update_admin" on public.floors
  for update to authenticated
  using ((select public.is_allowed()) and (select public.is_admin()))
  with check ((select public.is_allowed()) and (select public.is_admin()));

drop policy if exists "floors_delete_admin" on public.floors;
create policy "floors_delete_admin" on public.floors
  for delete to authenticated
  using ((select public.is_allowed()) and (select public.is_admin()));

------------------------------------------------------------------------------
-- layouts: allowed users can do everything (updated_by must be themselves)
------------------------------------------------------------------------------
drop policy if exists "layouts_select_allowed" on public.layouts;
create policy "layouts_select_allowed" on public.layouts
  for select to authenticated
  using ((select public.is_allowed()));

drop policy if exists "layouts_insert_allowed" on public.layouts;
create policy "layouts_insert_allowed" on public.layouts
  for insert to authenticated
  with check ((select public.is_allowed()) and updated_by = (select auth.uid()));

drop policy if exists "layouts_update_allowed" on public.layouts;
create policy "layouts_update_allowed" on public.layouts
  for update to authenticated
  using ((select public.is_allowed()))
  with check ((select public.is_allowed()) and updated_by = (select auth.uid()));

drop policy if exists "layouts_delete_allowed" on public.layouts;
create policy "layouts_delete_allowed" on public.layouts
  for delete to authenticated
  using ((select public.is_allowed()));

------------------------------------------------------------------------------
-- surveys: allowed read/insert; owner or admin update/delete
------------------------------------------------------------------------------
drop policy if exists "surveys_select_allowed" on public.surveys;
create policy "surveys_select_allowed" on public.surveys
  for select to authenticated
  using ((select public.is_allowed()));

drop policy if exists "surveys_insert_allowed" on public.surveys;
create policy "surveys_insert_allowed" on public.surveys
  for insert to authenticated
  with check ((select public.is_allowed()) and created_by = (select auth.uid()));

drop policy if exists "surveys_update_owner_or_admin" on public.surveys;
create policy "surveys_update_owner_or_admin" on public.surveys
  for update to authenticated
  using (
    (select public.is_allowed())
    and (created_by = (select auth.uid()) or (select public.is_admin()))
  )
  with check (
    (select public.is_allowed())
    and (created_by = (select auth.uid()) or (select public.is_admin()))
  );

drop policy if exists "surveys_delete_owner_or_admin" on public.surveys;
create policy "surveys_delete_owner_or_admin" on public.surveys
  for delete to authenticated
  using (
    (select public.is_allowed())
    and (created_by = (select auth.uid()) or (select public.is_admin()))
  );

------------------------------------------------------------------------------
-- survey_drafts: strictly private to the owner (admins included)
------------------------------------------------------------------------------
drop policy if exists "survey_drafts_own_all" on public.survey_drafts;
create policy "survey_drafts_own_all" on public.survey_drafts
  for all to authenticated
  using ((select public.is_allowed()) and user_id = (select auth.uid()))
  with check ((select public.is_allowed()) and user_id = (select auth.uid()));

------------------------------------------------------------------------------
-- furniture_catalog_items: allowed read; admin write
------------------------------------------------------------------------------
drop policy if exists "furniture_catalog_items_select_allowed" on public.furniture_catalog_items;
create policy "furniture_catalog_items_select_allowed" on public.furniture_catalog_items
  for select to authenticated
  using ((select public.is_allowed()));

drop policy if exists "furniture_catalog_items_insert_admin" on public.furniture_catalog_items;
create policy "furniture_catalog_items_insert_admin" on public.furniture_catalog_items
  for insert to authenticated
  with check ((select public.is_allowed()) and (select public.is_admin()));

drop policy if exists "furniture_catalog_items_update_admin" on public.furniture_catalog_items;
create policy "furniture_catalog_items_update_admin" on public.furniture_catalog_items
  for update to authenticated
  using ((select public.is_allowed()) and (select public.is_admin()))
  with check ((select public.is_allowed()) and (select public.is_admin()));

drop policy if exists "furniture_catalog_items_delete_admin" on public.furniture_catalog_items;
create policy "furniture_catalog_items_delete_admin" on public.furniture_catalog_items
  for delete to authenticated
  using ((select public.is_allowed()) and (select public.is_admin()));

------------------------------------------------------------------------------
-- Storage buckets (private)
------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('floor-plans',    'floor-plans',    false, 10485760, array['image/svg+xml', 'image/png', 'image/jpeg']),
  ('catalog-photos', 'catalog-photos', false,  5242880, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
  set name               = excluded.name,
      public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

------------------------------------------------------------------------------
-- storage.objects policies (RLS is already enabled on this table by Supabase)
------------------------------------------------------------------------------
drop policy if exists "spaceuse_floor_plans_select" on storage.objects;
create policy "spaceuse_floor_plans_select" on storage.objects
  for select to authenticated
  using (bucket_id = 'floor-plans' and (select public.is_allowed()));

drop policy if exists "spaceuse_floor_plans_insert" on storage.objects;
create policy "spaceuse_floor_plans_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'floor-plans' and (select public.is_allowed()));

drop policy if exists "spaceuse_floor_plans_update" on storage.objects;
create policy "spaceuse_floor_plans_update" on storage.objects
  for update to authenticated
  using (bucket_id = 'floor-plans' and (select public.is_allowed()) and (select public.is_admin()))
  with check (bucket_id = 'floor-plans' and (select public.is_allowed()) and (select public.is_admin()));

drop policy if exists "spaceuse_floor_plans_delete" on storage.objects;
create policy "spaceuse_floor_plans_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'floor-plans' and (select public.is_allowed()) and (select public.is_admin()));

drop policy if exists "spaceuse_catalog_photos_select" on storage.objects;
create policy "spaceuse_catalog_photos_select" on storage.objects
  for select to authenticated
  using (bucket_id = 'catalog-photos' and (select public.is_allowed()));

drop policy if exists "spaceuse_catalog_photos_insert" on storage.objects;
create policy "spaceuse_catalog_photos_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'catalog-photos' and (select public.is_allowed()) and (select public.is_admin()));

drop policy if exists "spaceuse_catalog_photos_update" on storage.objects;
create policy "spaceuse_catalog_photos_update" on storage.objects
  for update to authenticated
  using (bucket_id = 'catalog-photos' and (select public.is_allowed()) and (select public.is_admin()))
  with check (bucket_id = 'catalog-photos' and (select public.is_allowed()) and (select public.is_admin()));

drop policy if exists "spaceuse_catalog_photos_delete" on storage.objects;
create policy "spaceuse_catalog_photos_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'catalog-photos' and (select public.is_allowed()) and (select public.is_admin()));

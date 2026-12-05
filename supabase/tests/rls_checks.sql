-- rls_checks.sql
-- Self-contained RLS regression checks. Paste the whole file into the Supabase SQL editor and run it.
-- It creates fake auth.users rows and fixtures, simulates roles with `set local role` plus
-- `request.jwt.claims`, and ends with ROLLBACK on success, so nothing is persisted.
-- Success: the final notice reads "ALL RLS CHECKS PASSED". Failure: an exception naming the check
-- (after a failure the transaction is aborted; run ROLLBACK if the editor stops before the end).
--
-- Fake users (all emails are *.test):
--   ...a1 admin (allowlisted, admin)      ...a2 member (allowlisted, member; mixed-case email in auth.users)
--   ...a3 outsider (confirmed, NOT allowlisted)  ...a4 unconfirmed (allowlisted but email unconfirmed)

begin;

------------------------------------------------------------------------------
-- Test helpers (live in a throwaway schema that is rolled back)
------------------------------------------------------------------------------
create schema rls_test;
grant usage on schema rls_test to anon, authenticated;

create function rls_test.set_claims(p_role text, p_uid uuid default null)
returns void
language plpgsql
as $fn$
begin
  perform set_config(
    'request.jwt.claims',
    case when p_uid is null
      then json_build_object('role', p_role)::text
      else json_build_object('sub', p_uid, 'role', p_role, 'aud', 'authenticated')::text
    end,
    true);
  perform set_config('request.jwt.claim.sub', coalesce(p_uid::text, ''), true);
  perform set_config('request.jwt.claim.role', p_role, true);
end;
$fn$;

create function rls_test.check(p_label text, p_ok boolean)
returns void
language plpgsql
as $fn$
begin
  if p_ok is distinct from true then
    raise exception 'FAIL: %', p_label;
  end if;
  raise notice 'PASS: %', p_label;
end;
$fn$;

-- Execute the query itself: a count(*) wrapper can optimize away function calls in its select list.
-- Passes when the query raises insufficient_privilege (incl. RLS violations) or returns 0 rows.
create function rls_test.denied_select(p_label text, p_query text)
returns void
language plpgsql
as $fn$
declare n bigint;
begin
  begin
    execute p_query;
    get diagnostics n = row_count;
  exception when insufficient_privilege then
    raise notice 'PASS: % (permission denied)', p_label;
    return;
  end;
  if n > 0 then
    raise exception 'FAIL: % (% rows visible)', p_label, n;
  end if;
  raise notice 'PASS: % (0 rows)', p_label;
end;
$fn$;

-- Passes when the statement raises insufficient_privilege (incl. RLS violations) or affects 0 rows.
create function rls_test.denied_dml(p_label text, p_stmt text)
returns void
language plpgsql
as $fn$
declare n bigint;
begin
  begin
    execute p_stmt;
    get diagnostics n = row_count;
  exception when insufficient_privilege then
    raise notice 'PASS: % (permission denied)', p_label;
    return;
  end;
  if n > 0 then
    raise exception 'FAIL: % (% rows affected)', p_label, n;
  end if;
  raise notice 'PASS: % (0 rows)', p_label;
end;
$fn$;

create function rls_test.ok_select(p_label text, p_query text, p_min bigint default 1)
returns void
language plpgsql
as $fn$
declare n bigint;
begin
  execute 'select count(*) from (' || p_query || ') s' into n;
  if n < p_min then
    raise exception 'FAIL: % (expected >= % rows, got %)', p_label, p_min, n;
  end if;
  raise notice 'PASS: % (% rows)', p_label, n;
exception when insufficient_privilege then
  raise exception 'FAIL: % (permission denied: %)', p_label, sqlerrm;
end;
$fn$;

create function rls_test.ok_dml(p_label text, p_stmt text, p_min bigint default 1)
returns void
language plpgsql
as $fn$
declare n bigint;
begin
  execute p_stmt;
  get diagnostics n = row_count;
  if n < p_min then
    raise exception 'FAIL: % (expected >= % rows affected, got %)', p_label, p_min, n;
  end if;
  raise notice 'PASS: % (% rows)', p_label, n;
exception when insufficient_privilege then
  raise exception 'FAIL: % (permission denied: %)', p_label, sqlerrm;
end;
$fn$;

create function rls_test.insert_stmts(p_uid text)
returns table (tbl text, stmt text)
language sql
as $fn$
  select * from (values
    ('public.buildings',
      format($f$insert into public.buildings (id, name, created_by) values ('rls-ins-b', 'x', %L)$f$, p_uid)),
    ('public.floors',
      format($f$insert into public.floors (id, building_id, name, static_image, created_by) values ('rls-ins-f', 'cal-poly-humboldt-library', 'X', 'a.svg', %L)$f$, p_uid)),
    ('public.layouts',
      format($f$insert into public.layouts (id, floor_id, status, data, updated_by) values ('rls-ins-l', 'rls-floor-fx', 'draft', '{}', %L)$f$, p_uid)),
    ('public.surveys',
      format($f$insert into public.surveys (id, title, surveyor_name, created_by, created_at, data) values ('rls-ins-s', 't', 'n', %L, now(), '{}')$f$, p_uid)),
    ('public.survey_drafts',
      format($f$insert into public.survey_drafts (user_id, data) values (%L, '{}')$f$, p_uid)),
    ('public.furniture_catalog_items',
      $f$insert into public.furniture_catalog_items (id, workspace_id, ftype, name, shape, capacity) values ('rls-ins-c', 'rls-ws', 5000, 'n', 'square', 1)$f$),
    ('public.profiles',
      format($f$insert into public.profiles (id, display_name) values (%L, 'x')$f$, p_uid)),
    ('private.allowed_emails',
      $f$insert into private.allowed_emails (email, role) values ('rls-evil@example.test', 'admin')$f$),
    ('storage.objects (floor-plans)',
      $f$insert into storage.objects (bucket_id, name) values ('floor-plans', 'rls-ins/a.svg')$f$),
    ('storage.objects (catalog-photos)',
      $f$insert into storage.objects (bucket_id, name) values ('catalog-photos', 'rls-ins/a.png')$f$)
  ) v (tbl, stmt);
$fn$;

create function rls_test.update_stmts()
returns table (tbl text, stmt text)
language sql
as $fn$
  select * from (values
    ('public.buildings', 'update public.buildings set name = name'),
    ('public.floors', 'update public.floors set name = name'),
    ('public.layouts', 'update public.layouts set version = version'),
    ('public.surveys', 'update public.surveys set title = title'),
    ('public.survey_drafts', 'update public.survey_drafts set data = data'),
    ('public.furniture_catalog_items', 'update public.furniture_catalog_items set name = name'),
    ('public.profiles', 'update public.profiles set display_name = display_name'),
    ('private.allowed_emails', 'update private.allowed_emails set role = role'),
    ('storage.objects', 'update storage.objects set name = name')
  ) v (tbl, stmt);
$fn$;

-- Everything must be denied (permission error or zero rows) for the current role.
create function rls_test.deny_everywhere(p_who text, p_uid text)
returns void
language plpgsql
as $fn$
declare
  r record;
begin
  for r in
    select t from unnest(array[
      'public.buildings', 'public.floors', 'public.layouts', 'public.surveys',
      'public.survey_drafts', 'public.furniture_catalog_items', 'public.profiles',
      'private.allowed_emails', 'storage.objects']) t
  loop
    perform rls_test.denied_select(p_who || ': select ' || r.t, 'select 1 from ' || r.t);
    perform rls_test.denied_dml(p_who || ': delete ' || r.t, 'delete from ' || r.t);
  end loop;

  for r in select * from rls_test.insert_stmts(p_uid) loop
    perform rls_test.denied_dml(p_who || ': insert ' || r.tbl, r.stmt);
  end loop;

  for r in select * from rls_test.update_stmts() loop
    perform rls_test.denied_dml(p_who || ': update ' || r.tbl, r.stmt);
  end loop;

  perform rls_test.denied_select(
    p_who || ': publish_layout',
    $q$select public.publish_layout('rls-floor-fx', 'rls-deny-pub', '{}'::jsonb)$q$);
end;
$fn$;

grant execute on all functions in schema rls_test to anon, authenticated;

------------------------------------------------------------------------------
-- Fixtures (created as the SQL editor's privileged role)
------------------------------------------------------------------------------
-- storage.objects has a guard against direct deletes; allow them for this transaction only.
select set_config('storage.allow_delete_query', 'true', true);

insert into auth.users (id, aud, role, email, email_confirmed_at) values
  ('00000000-0000-4000-8000-0000000000a1', 'authenticated', 'authenticated', 'rls-admin@example.test',       now()),
  ('00000000-0000-4000-8000-0000000000a2', 'authenticated', 'authenticated', 'RLS-Member@Example.test',      now()),
  ('00000000-0000-4000-8000-0000000000a3', 'authenticated', 'authenticated', 'rls-outsider@example.test',    now()),
  ('00000000-0000-4000-8000-0000000000a4', 'authenticated', 'authenticated', 'rls-unconfirmed@example.test', null);

insert into private.allowed_emails (email, role) values
  ('rls-admin@example.test',       'admin'),
  ('rls-member@example.test',      'member'),
  ('rls-unconfirmed@example.test', 'member');

insert into public.buildings (id, name) values ('rls-building-fx', 'RLS fixture building');
insert into public.floors (id, building_id, name, static_image)
  values ('rls-floor-fx', 'rls-building-fx', 'RLS fixture floor', 'a.svg');
insert into public.layouts (id, floor_id, status, version, data, updated_by)
  values ('rls-l-draft', 'rls-floor-fx', 'draft', 0, '{}', '00000000-0000-4000-8000-0000000000a1');
insert into public.surveys (id, title, surveyor_name, created_by, created_at, data) values
  ('rls-s-admin',  'admin survey',  'Admin',  '00000000-0000-4000-8000-0000000000a1', now(), '{}'),
  ('rls-s-member', 'member survey', 'Member', '00000000-0000-4000-8000-0000000000a2', now(), '{}');
insert into public.survey_drafts (user_id, data) values
  ('00000000-0000-4000-8000-0000000000a1', '{"who":"admin"}'),
  ('00000000-0000-4000-8000-0000000000a2', '{"who":"member"}');
insert into public.profiles (id, display_name)
  values ('00000000-0000-4000-8000-0000000000a1', 'Admin');
insert into storage.objects (bucket_id, name) values
  ('floor-plans',    'rls-fx/plan.svg'),
  ('catalog-photos', 'rls-fx/photo.png');

------------------------------------------------------------------------------
-- 0. Static configuration (as privileged role)
------------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'public.buildings', 'public.floors', 'public.layouts', 'public.surveys',
    'public.survey_drafts', 'public.furniture_catalog_items', 'public.profiles',
    'private.allowed_emails'] loop
    perform rls_test.check('anon has no privileges on ' || t,
      not has_table_privilege('anon', t, 'select,insert,update,delete,truncate,references,trigger'));
    perform rls_test.check('authenticated cannot truncate/reference/trigger ' || t,
      not has_table_privilege('authenticated', t, 'truncate,references,trigger'));
    perform rls_test.check('RLS enabled on ' || t,
      (select c.relrowsecurity from pg_class c where c.oid = t::regclass));
  end loop;

  perform rls_test.check('authenticated has no access to private.allowed_emails',
    not has_table_privilege('authenticated', 'private.allowed_emails', 'select,insert,update,delete'));
  perform rls_test.check('anon cannot use schema private', not has_schema_privilege('anon', 'private', 'usage'));
  perform rls_test.check('authenticated cannot use schema private', not has_schema_privilege('authenticated', 'private', 'usage'));

  foreach t in array array[
    'public.is_allowed()', 'public.is_admin()', 'public.current_user_role()',
    'public.publish_layout(text,text,jsonb)', 'public.hook_restrict_signup(jsonb)',
    'public.add_allowed_email(text)'] loop
    perform rls_test.check('anon cannot execute ' || t, not has_function_privilege('anon', t, 'execute'));
  end loop;
  perform rls_test.check('authenticated cannot execute hook_restrict_signup',
    not has_function_privilege('authenticated', 'public.hook_restrict_signup(jsonb)', 'execute'));
  perform rls_test.check('authenticated can execute is_allowed',
    has_function_privilege('authenticated', 'public.is_allowed()', 'execute'));
  perform rls_test.check('authenticated can execute add_allowed_email',
    has_function_privilege('authenticated', 'public.add_allowed_email(text)', 'execute'));

  perform rls_test.check('floor-plans bucket is private with expected limits',
    exists (select 1 from storage.buckets b
             where b.id = 'floor-plans' and b.public = false and b.file_size_limit = 10485760));
  perform rls_test.check('catalog-photos bucket is private with expected limits',
    exists (select 1 from storage.buckets b
             where b.id = 'catalog-photos' and b.public = false and b.file_size_limit = 5242880));

  perform rls_test.check('seed: 3 library floors',
    (select count(*) from public.floors where building_id = 'cal-poly-humboldt-library' and is_built_in) = 3);
  perform rls_test.check('seed: legacy catalog present',
    (select count(*) from public.furniture_catalog_items
      where workspace_id = 'cal-poly-humboldt-library' and id like 'library-legacy-furniture-%') = 23);

  perform rls_test.check('hook allows allowlisted email (case-insensitive)',
    public.hook_restrict_signup('{"user":{"email":"RLS-Admin@Example.test"}}'::jsonb) = '{}'::jsonb);
  perform rls_test.check('hook rejects unknown email',
    public.hook_restrict_signup('{"user":{"email":"rls-outsider@example.test"}}'::jsonb) -> 'error' ->> 'http_code' = '403');
  perform rls_test.check('hook rejects missing email',
    public.hook_restrict_signup('{"user":{}}'::jsonb) -> 'error' ->> 'http_code' = '403');
end;
$$;

------------------------------------------------------------------------------
-- 1. anon: denied everywhere
------------------------------------------------------------------------------
select rls_test.set_claims('anon');
set local role anon;

do $$
begin
  perform rls_test.check('anon: current_user is anon', current_user = 'anon');
  perform rls_test.deny_everywhere('anon', null);
  perform rls_test.denied_select('anon: is_allowed()', 'select public.is_allowed()');
  perform rls_test.denied_select('anon: is_admin()', 'select public.is_admin()');
  perform rls_test.denied_select('anon: current_user_role()', 'select public.current_user_role()');
  perform rls_test.denied_select(
    'anon: cannot add an allowed email',
    $q$select public.add_allowed_email('rls-anon@example.test')$q$);
end;
$$;
reset role;

------------------------------------------------------------------------------
-- 2. authenticated but NOT allowlisted: denied on every table and storage.objects
------------------------------------------------------------------------------
select rls_test.set_claims('authenticated', '00000000-0000-4000-8000-0000000000a3');
set local role authenticated;

do $$
begin
  perform rls_test.check('outsider: current_user is authenticated', current_user = 'authenticated');
  perform rls_test.check('outsider: is_allowed() is false', public.is_allowed() = false);
  perform rls_test.check('outsider: is_admin() is false', public.is_admin() = false);
  perform rls_test.check('outsider: current_user_role() is null', public.current_user_role() is null);
  perform rls_test.deny_everywhere('outsider', '00000000-0000-4000-8000-0000000000a3');
  perform rls_test.denied_select(
    'outsider: cannot add an allowed email',
    $q$select public.add_allowed_email('rls-outsider-added@example.test')$q$);
end;
$$;
reset role;

-- Allowlisted address but email not confirmed: treated as not allowed.
select rls_test.set_claims('authenticated', '00000000-0000-4000-8000-0000000000a4');
set local role authenticated;

do $$
begin
  perform rls_test.check('unconfirmed: current_user is authenticated', current_user = 'authenticated');
  perform rls_test.check('unconfirmed: is_allowed() is false', public.is_allowed() = false);
  perform rls_test.deny_everywhere('unconfirmed', '00000000-0000-4000-8000-0000000000a4');
  perform rls_test.denied_select(
    'unconfirmed: cannot add an allowed email',
    $q$select public.add_allowed_email('rls-unconfirmed-added@example.test')$q$);
end;
$$;
reset role;

------------------------------------------------------------------------------
-- 3. allowlisted member
------------------------------------------------------------------------------
select rls_test.set_claims('authenticated', '00000000-0000-4000-8000-0000000000a2');
set local role authenticated;

do $$
declare
  v1 public.layouts;
  v2 public.layouts;
  n  bigint;
begin
  perform rls_test.check('member: current_user is authenticated', current_user = 'authenticated');
  perform rls_test.check('member: is_allowed()', public.is_allowed());
  perform rls_test.check('member: not admin', not public.is_admin());
  perform rls_test.check('member: role is member', public.current_user_role() = 'member');
  perform rls_test.denied_select('member: cannot read private.allowed_emails', 'select 1 from private.allowed_emails');
  perform rls_test.denied_select(
    'member: cannot add an allowed email',
    $q$select public.add_allowed_email('rls-member-added@example.test')$q$);

  -- reads
  perform rls_test.ok_select('member: read buildings', 'select 1 from public.buildings', 2);
  perform rls_test.ok_select('member: read floors', 'select 1 from public.floors', 4);
  perform rls_test.ok_select('member: read layouts', 'select 1 from public.layouts');
  perform rls_test.ok_select('member: read all surveys', 'select 1 from public.surveys where id in (''rls-s-admin'', ''rls-s-member'')', 2);
  perform rls_test.ok_select('member: read catalog', 'select 1 from public.furniture_catalog_items', 23);
  perform rls_test.ok_select('member: read profiles', 'select 1 from public.profiles');
  perform rls_test.ok_select('member: read floor-plans objects', 'select 1 from storage.objects where bucket_id = ''floor-plans''');
  perform rls_test.ok_select('member: read catalog-photos objects', 'select 1 from storage.objects where bucket_id = ''catalog-photos''');

  -- surveys: insert own, not as someone else; edit only own
  perform rls_test.ok_dml('member: insert own survey',
    $q$insert into public.surveys (id, title, surveyor_name, created_by, created_at, data) values ('rls-s-new', 't', 'n', '00000000-0000-4000-8000-0000000000a2', now(), '{}')$q$);
  perform rls_test.denied_dml('member: insert survey as admin',
    $q$insert into public.surveys (id, title, surveyor_name, created_by, created_at, data) values ('rls-s-bad', 't', 'n', '00000000-0000-4000-8000-0000000000a1', now(), '{}')$q$);
  perform rls_test.ok_dml('member: update own survey', $q$update public.surveys set title = 'edited' where id = 'rls-s-member'$q$);
  perform rls_test.denied_dml('member: update survey owned by admin', $q$update public.surveys set title = 'hijack' where id = 'rls-s-admin'$q$);
  perform rls_test.denied_dml('member: reassign own survey to admin',
    $q$update public.surveys set created_by = '00000000-0000-4000-8000-0000000000a1' where id = 'rls-s-member'$q$);
  perform rls_test.denied_dml('member: delete survey owned by admin', $q$delete from public.surveys where id = 'rls-s-admin'$q$);
  perform rls_test.ok_dml('member: delete own survey', $q$delete from public.surveys where id = 'rls-s-new'$q$);

  -- drafts: only own
  select count(*) into n from public.survey_drafts;
  perform rls_test.check('member: sees only their own survey draft', n = 1);
  perform rls_test.denied_select('member: cannot read admin draft',
    $q$select 1 from public.survey_drafts where user_id = '00000000-0000-4000-8000-0000000000a1'$q$);
  perform rls_test.denied_dml('member: cannot update admin draft',
    $q$update public.survey_drafts set data = '{}' where user_id = '00000000-0000-4000-8000-0000000000a1'$q$);
  perform rls_test.denied_dml('member: cannot delete admin draft',
    $q$delete from public.survey_drafts where user_id = '00000000-0000-4000-8000-0000000000a1'$q$);
  perform rls_test.denied_dml('member: cannot insert draft for another user',
    $q$insert into public.survey_drafts (user_id, data) values ('00000000-0000-4000-8000-0000000000a4', '{}')$q$);
  perform rls_test.ok_dml('member: update own draft', $q$update public.survey_drafts set data = '{"a":1}' where user_id = '00000000-0000-4000-8000-0000000000a2'$q$);

  -- catalog: read only
  perform rls_test.denied_dml('member: cannot insert catalog item',
    $q$insert into public.furniture_catalog_items (id, workspace_id, name, shape, capacity) values ('rls-c-m', 'rls-ws', 'n', 'square', 1)$q$);
  perform rls_test.denied_dml('member: cannot update catalog', $q$update public.furniture_catalog_items set name = 'x'$q$);
  perform rls_test.denied_dml('member: cannot delete catalog', $q$delete from public.furniture_catalog_items$q$);

  -- buildings / floors: insert ok, update/delete admin only
  perform rls_test.ok_dml('member: insert building',
    $q$insert into public.buildings (id, name, created_by) values ('rls-mb', 'Member building', '00000000-0000-4000-8000-0000000000a2')$q$);
  perform rls_test.denied_dml('member: insert building as admin',
    $q$insert into public.buildings (id, name, created_by) values ('rls-mb-bad', 'x', '00000000-0000-4000-8000-0000000000a1')$q$);
  perform rls_test.denied_dml('member: cannot update buildings', 'update public.buildings set name = name || ''!''');
  perform rls_test.denied_dml('member: cannot delete buildings', 'delete from public.buildings');
  perform rls_test.ok_dml('member: insert floor',
    $q$insert into public.floors (id, building_id, name, static_image, created_by) values ('rls-mf', 'rls-building-fx', 'Member floor', 'a.svg', '00000000-0000-4000-8000-0000000000a2')$q$);
  perform rls_test.denied_dml('member: insert floor as admin',
    $q$insert into public.floors (id, building_id, name, static_image, created_by) values ('rls-mf-bad', 'rls-building-fx', 'Bad floor', 'a.svg', '00000000-0000-4000-8000-0000000000a1')$q$);
  perform rls_test.denied_dml('member: cannot update floors', 'update public.floors set name = name || ''!''');
  perform rls_test.denied_dml('member: cannot delete floors', 'delete from public.floors');

  -- layouts: full access, publish RPC
  v1 := public.publish_layout('rls-floor-fx', 'rls-pub-1', '{"id":"old","version":0,"status":"draft","k":1}'::jsonb);
  perform rls_test.check('member: publish_layout v1 row',
    v1.version = 1 and v1.status = 'published' and v1.id = 'rls-pub-1' and v1.floor_id = 'rls-floor-fx');
  perform rls_test.check('member: publish_layout rewrites data',
    (v1.data ->> 'version')::int = 1 and v1.data ->> 'status' = 'published' and v1.data ->> 'id' = 'rls-pub-1' and (v1.data ->> 'k')::int = 1);
  v2 := public.publish_layout('rls-floor-fx', 'rls-pub-2', '{"k":2}'::jsonb);
  perform rls_test.check('member: publish_layout increments version', v2.version = 2);
  select count(*) into n from public.layouts where floor_id = 'rls-floor-fx' and status = 'draft';
  perform rls_test.check('member: publish_layout deletes the draft', n = 0);
  perform rls_test.denied_dml('member: layout insert with foreign updated_by',
    $q$insert into public.layouts (id, floor_id, status, data, updated_by) values ('rls-l-bad', 'rls-floor-fx', 'draft', '{}', '00000000-0000-4000-8000-0000000000a1')$q$);
  perform rls_test.ok_dml('member: insert layout draft',
    $q$insert into public.layouts (id, floor_id, status, data, updated_by) values ('rls-l-m', 'rls-floor-fx', 'draft', '{}', '00000000-0000-4000-8000-0000000000a2')$q$);
  perform rls_test.ok_dml('member: update layout', $q$update public.layouts set data = '{"a":1}' where id = 'rls-l-m'$q$);
  perform rls_test.ok_dml('member: delete layout', $q$delete from public.layouts where id = 'rls-l-m'$q$);

  -- profiles: own row only
  perform rls_test.ok_dml('member: upsert own profile',
    $q$insert into public.profiles (id, display_name) values ('00000000-0000-4000-8000-0000000000a2', 'Member') on conflict (id) do update set display_name = excluded.display_name$q$);
  perform rls_test.ok_dml('member: update own profile', $q$update public.profiles set display_name = 'M2' where id = '00000000-0000-4000-8000-0000000000a2'$q$);
  perform rls_test.denied_dml('member: update admin profile', $q$update public.profiles set display_name = 'x' where id = '00000000-0000-4000-8000-0000000000a1'$q$);
  perform rls_test.denied_dml('member: insert profile for another user',
    $q$insert into public.profiles (id, display_name) values ('00000000-0000-4000-8000-0000000000a4', 'x')$q$);

  -- storage
  perform rls_test.ok_dml('member: upload floor plan',
    $q$insert into storage.objects (bucket_id, name) values ('floor-plans', 'rls-fx/member.svg')$q$);
  perform rls_test.denied_dml('member: cannot update floor plan', $q$update storage.objects set name = name where bucket_id = 'floor-plans'$q$);
  perform rls_test.denied_dml('member: cannot delete floor plan', $q$delete from storage.objects where bucket_id = 'floor-plans'$q$);
  perform rls_test.denied_dml('member: cannot upload catalog photo',
    $q$insert into storage.objects (bucket_id, name) values ('catalog-photos', 'rls-fx/member.png')$q$);
  perform rls_test.denied_dml('member: cannot update catalog photo', $q$update storage.objects set name = name where bucket_id = 'catalog-photos'$q$);
  perform rls_test.denied_dml('member: cannot delete catalog photo', $q$delete from storage.objects where bucket_id = 'catalog-photos'$q$);
end;
$$;
reset role;

------------------------------------------------------------------------------
-- 4. allowlisted admin: can do everything (except read other users' drafts)
------------------------------------------------------------------------------
select rls_test.set_claims('authenticated', '00000000-0000-4000-8000-0000000000a1');
set local role authenticated;

do $$
declare
  v_ftype integer;
  n       bigint;
begin
  perform rls_test.check('admin: current_user is authenticated', current_user = 'authenticated');
  perform rls_test.check('admin: is_allowed()', public.is_allowed());
  perform rls_test.check('admin: is_admin()', public.is_admin());
  perform rls_test.check('admin: role is admin', public.current_user_role() = 'admin');
  perform rls_test.denied_select('admin: cannot read private.allowed_emails', 'select 1 from private.allowed_emails');

  perform rls_test.check(
    'admin: adding an email normalizes it and assigns admin',
    public.add_allowed_email(E' \tNew.User@Example.Test \n'));
  perform rls_test.check(
    'admin: normalized address is stored as admin',
    exists (select 1 from private.allowed_emails
             where email = 'new.user@example.test' and role = 'admin'));
  perform rls_test.check(
    'admin: duplicate email is reported without changing it',
    not public.add_allowed_email(' RLS-ADMIN@EXAMPLE.TEST '));
  perform rls_test.check(
    'admin: adding an email does not create an auth account',
    not exists (select 1 from auth.users where lower(email) = 'new.user@example.test'));
  begin
    perform public.add_allowed_email('not-an-email');
    raise exception 'FAIL: admin RPC accepted an invalid email';
  exception when sqlstate '22023' then
    raise notice 'PASS: admin RPC rejects invalid email';
  end;

  -- buildings
  perform rls_test.ok_dml('admin: insert building',
    $q$insert into public.buildings (id, name, created_by) values ('rls-ab', 'Admin building', '00000000-0000-4000-8000-0000000000a1')$q$);
  perform rls_test.ok_dml('admin: update building', $q$update public.buildings set name = 'Renamed' where id = 'rls-ab'$q$);
  perform rls_test.ok_dml('admin: delete building made by admin', $q$delete from public.buildings where id = 'rls-ab'$q$);
  perform rls_test.ok_dml('admin: delete building made by member', $q$delete from public.buildings where id = 'rls-mb'$q$);

  -- floors
  perform rls_test.ok_dml('admin: insert floor',
    $q$insert into public.floors (id, building_id, name, image_path, created_by) values ('rls-af', 'rls-building-fx', 'Admin floor', 'rls-fx/admin.png', '00000000-0000-4000-8000-0000000000a1')$q$);
  perform rls_test.ok_dml('admin: update floor', $q$update public.floors set name = 'Admin floor 2' where id = 'rls-af'$q$);
  perform rls_test.ok_dml('admin: delete floor', $q$delete from public.floors where id = 'rls-af'$q$);
  perform rls_test.ok_dml('admin: delete floor made by member', $q$delete from public.floors where id = 'rls-mf'$q$);

  -- layouts
  perform rls_test.ok_dml('admin: insert layout',
    $q$insert into public.layouts (id, floor_id, status, data, updated_by) values ('rls-l-a', 'rls-floor-fx', 'draft', '{}', '00000000-0000-4000-8000-0000000000a1')$q$);
  perform rls_test.ok_dml('admin: update layout', $q$update public.layouts set data = '{"a":1}' where id = 'rls-l-a'$q$);
  perform rls_test.ok_dml('admin: delete layout', $q$delete from public.layouts where id = 'rls-l-a'$q$);

  -- surveys (anyone's)
  perform rls_test.ok_dml('admin: update survey owned by member', $q$update public.surveys set title = 'admin edit' where id = 'rls-s-member'$q$);
  perform rls_test.ok_dml('admin: delete survey owned by member', $q$delete from public.surveys where id = 'rls-s-member'$q$);

  -- drafts: own only
  select count(*) into n from public.survey_drafts;
  perform rls_test.check('admin: sees only their own survey draft', n = 1);
  perform rls_test.denied_select('admin: cannot read member draft',
    $q$select 1 from public.survey_drafts where user_id = '00000000-0000-4000-8000-0000000000a2'$q$);
  perform rls_test.denied_dml('admin: cannot update member draft',
    $q$update public.survey_drafts set data = '{}' where user_id = '00000000-0000-4000-8000-0000000000a2'$q$);
  perform rls_test.denied_dml('admin: cannot delete member draft',
    $q$delete from public.survey_drafts where user_id = '00000000-0000-4000-8000-0000000000a2'$q$);
  perform rls_test.ok_dml('admin: update own draft', $q$update public.survey_drafts set data = '{"a":1}' where user_id = '00000000-0000-4000-8000-0000000000a1'$q$);

  -- catalog, including automatic ftype assignment
  insert into public.furniture_catalog_items (id, workspace_id, name, shape, capacity)
    values ('rls-c-1', 'rls-ws', 'Custom 1', 'square', 2)
    returning ftype into v_ftype;
  perform rls_test.check('admin: first custom ftype is 1000', v_ftype = 1000);
  insert into public.furniture_catalog_items (id, workspace_id, name, shape, capacity)
    values ('rls-c-2', 'rls-ws', 'Custom 2', 'circle', 3)
    returning ftype into v_ftype;
  perform rls_test.check('admin: next custom ftype is 1001', v_ftype = 1001);
  perform rls_test.ok_dml('admin: update catalog item', $q$update public.furniture_catalog_items set name = 'Renamed', color = '#aabbcc' where id = 'rls-c-1'$q$);
  perform rls_test.ok_dml('admin: delete catalog item', $q$delete from public.furniture_catalog_items where workspace_id = 'rls-ws'$q$, 2);

  -- profiles: own row only (policy has no admin override)
  perform rls_test.ok_dml('admin: update own profile', $q$update public.profiles set display_name = 'Admin 2' where id = '00000000-0000-4000-8000-0000000000a1'$q$);
  perform rls_test.denied_dml('admin: cannot update member profile', $q$update public.profiles set display_name = 'x' where id = '00000000-0000-4000-8000-0000000000a2'$q$);

  -- storage
  perform rls_test.ok_dml('admin: update floor plan object', $q$update storage.objects set name = name where bucket_id = 'floor-plans' and name = 'rls-fx/plan.svg'$q$);
  perform rls_test.ok_dml('admin: delete floor plan object', $q$delete from storage.objects where bucket_id = 'floor-plans' and name = 'rls-fx/plan.svg'$q$);
  perform rls_test.ok_dml('admin: upload catalog photo',
    $q$insert into storage.objects (bucket_id, name) values ('catalog-photos', 'rls-fx/admin.png')$q$);
  perform rls_test.ok_dml('admin: update catalog photo', $q$update storage.objects set name = name where bucket_id = 'catalog-photos' and name = 'rls-fx/admin.png'$q$);
  perform rls_test.ok_dml('admin: delete catalog photo', $q$delete from storage.objects where bucket_id = 'catalog-photos' and name = 'rls-fx/admin.png'$q$);
end;
$$;

reset role;

do $$
begin
  raise notice 'ALL RLS CHECKS PASSED';
end;
$$;

rollback;

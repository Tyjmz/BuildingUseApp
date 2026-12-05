-- Replace the legacy member role and manage the private allowlist through admin-only RPCs.
-- Run after 0004_manage_users.sql.

alter table private.allowed_emails alter column role set default 'surveyor';
alter table private.allowed_emails drop constraint if exists allowed_emails_role_check;

update private.allowed_emails
   set role = 'surveyor'
 where role = 'member';

do $$
begin
  if not exists (
    select 1
      from pg_constraint
     where conrelid = 'private.allowed_emails'::regclass
       and conname = 'allowed_emails_role_check'
  ) then
    alter table private.allowed_emails
      add constraint allowed_emails_role_check check (role in ('admin', 'surveyor'));
  end if;
end;
$$;

create or replace function private.normalize_allowed_email(p_email text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_email text;
  v_local text;
begin
  v_email := lower(regexp_replace(coalesce(p_email, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'));
  v_local := split_part(v_email, '@', 1);
  if length(v_email) > 254
     or length(v_local) > 64
     or v_local like '.%'
     or v_local like '%.'
     or v_local like '%..%'
     or v_email !~ '^[A-Za-z0-9.!#$%&''*+/=?^_`{|}~-]+@[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+$' then
    raise exception 'Enter a valid email address.' using errcode = '22023';
  end if;
  return v_email;
end;
$$;

revoke all on function private.normalize_allowed_email(text) from public, anon, authenticated;

revoke all on function public.add_allowed_email(text) from public, anon, authenticated;
drop function if exists public.add_allowed_email(text);

create or replace function public.list_allowed_users()
returns table (email text, role text, signed_in boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only an approved Admin can manage users.' using errcode = '42501';
  end if;

  return query
    select allowed.email,
           allowed.role,
           exists (
             select 1
               from auth.users u
              where lower(u.email) = allowed.email
           )
      from private.allowed_emails allowed
     order by allowed.email;
end;
$$;

create or replace function public.add_allowed_email(p_email text, p_role text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only an approved Admin can manage users.' using errcode = '42501';
  end if;
  if p_role is null or p_role not in ('admin', 'surveyor') then
    raise exception 'Role must be Admin or Surveyor.' using errcode = '22023';
  end if;

  v_email := private.normalize_allowed_email(p_email);
  perform pg_advisory_xact_lock(hashtext('private.allowed_emails')::bigint);
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only an approved Admin can manage users.' using errcode = '42501';
  end if;

  insert into private.allowed_emails (email, role)
  values (v_email, p_role)
  on conflict (email) do nothing;
  return found;
end;
$$;

create or replace function public.update_allowed_email(
  p_email text,
  p_new_email text,
  p_role text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_new_email text;
  v_old_role text;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only an approved Admin can manage users.' using errcode = '42501';
  end if;
  if p_role is null or p_role not in ('admin', 'surveyor') then
    raise exception 'Role must be Admin or Surveyor.' using errcode = '22023';
  end if;

  v_email := private.normalize_allowed_email(p_email);
  v_new_email := private.normalize_allowed_email(p_new_email);
  perform pg_advisory_xact_lock(hashtext('private.allowed_emails')::bigint);
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only an approved Admin can manage users.' using errcode = '42501';
  end if;

  select allowed.role
    into v_old_role
    from private.allowed_emails allowed
   where allowed.email = v_email
   for update;
  if not found then
    raise exception 'Approved email not found.' using errcode = 'P0002';
  end if;

  if exists (
    select 1
      from private.allowed_emails allowed
     where allowed.email = v_new_email
       and allowed.email <> v_email
  ) then
    return false;
  end if;

  if v_old_role = 'admin' and p_role <> 'admin'
     and (select count(*) from private.allowed_emails allowed where allowed.role = 'admin') <= 1 then
    raise exception 'The last Admin cannot be demoted.' using errcode = '23514';
  end if;

  update private.allowed_emails allowed
     set email = v_new_email,
         role = p_role
   where allowed.email = v_email;
  return true;
end;
$$;

create or replace function public.delete_allowed_email(p_email text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_role text;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only an approved Admin can manage users.' using errcode = '42501';
  end if;

  v_email := private.normalize_allowed_email(p_email);
  perform pg_advisory_xact_lock(hashtext('private.allowed_emails')::bigint);
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Only an approved Admin can manage users.' using errcode = '42501';
  end if;

  select allowed.role
    into v_role
    from private.allowed_emails allowed
   where allowed.email = v_email
   for update;
  if not found then
    return false;
  end if;
  if v_role = 'admin'
     and (select count(*) from private.allowed_emails allowed where allowed.role = 'admin') <= 1 then
    raise exception 'The last Admin cannot be deleted.' using errcode = '23514';
  end if;

  delete from private.allowed_emails allowed where allowed.email = v_email;
  return true;
end;
$$;

revoke all on function public.list_allowed_users() from public, anon, authenticated;
revoke all on function public.add_allowed_email(text, text) from public, anon, authenticated;
revoke all on function public.update_allowed_email(text, text, text) from public, anon, authenticated;
revoke all on function public.delete_allowed_email(text) from public, anon, authenticated;

grant execute on function public.list_allowed_users() to authenticated;
grant execute on function public.add_allowed_email(text, text) to authenticated;
grant execute on function public.update_allowed_email(text, text, text) to authenticated;
grant execute on function public.delete_allowed_email(text) to authenticated;

notify pgrst, 'reload schema';

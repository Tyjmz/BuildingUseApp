-- Approved demo users are admins, and may add another approved email through this RPC only.
update private.allowed_emails
   set role = 'admin'
 where role <> 'admin';

create or replace function public.add_allowed_email(p_email text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_local text;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  v_email := lower(regexp_replace(coalesce(p_email, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'));
  v_local := split_part(v_email, '@', 1);
  if length(v_email) > 254
     or length(v_local) > 64
     or v_local like '.%'
     or v_local like '%.'
     or v_local like '%..%'
     or v_email !~ '^[A-Za-z0-9.!#$%&''*+/=?^_`{|}~-]+@[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+$' then
    raise exception 'invalid email address' using errcode = '22023';
  end if;

  insert into private.allowed_emails (email, role)
  values (v_email, 'admin')
  on conflict (email) do nothing;
  return found;
end;
$$;

revoke all on function public.add_allowed_email(text) from public, anon, authenticated;
grant execute on function public.add_allowed_email(text) to authenticated;

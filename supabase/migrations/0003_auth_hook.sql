-- 0003_auth_hook.sql
-- "Before User Created" auth hook. Run after 0001_schema.sql, then register it in the dashboard:
-- Authentication > Hooks > Before User Created > Postgres function > public.hook_restrict_signup
--
-- This is defense in depth only: it stops non-allowlisted emails from getting an account at all.
-- Row Level Security (0002_rls.sql) is the real access control and keeps working if the hook is
-- disabled or misconfigured.

create or replace function public.hook_restrict_signup(event jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1
    from private.allowed_emails a
    where a.email = lower(event -> 'user' ->> 'email')
  ) then
    return '{}'::jsonb;
  end if;

  return jsonb_build_object(
    'error', jsonb_build_object(
      'http_code', 403,
      'message', 'This email address is not approved for this demo.'
    )
  );
end;
$$;

grant usage on schema public to supabase_auth_admin;
revoke all on function public.hook_restrict_signup(jsonb) from public, anon, authenticated;
grant execute on function public.hook_restrict_signup(jsonb) to supabase_auth_admin;

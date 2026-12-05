-- allowlist.example.sql
-- Template only: copy to allowlist.local.sql (gitignored), replace the placeholders with real
-- addresses, then run it in the Supabase SQL editor. Approved demo users all use the admin role;
-- once signed in, they can add other approved emails from Manage users.
--
-- Removing a person: delete their row (they lose access immediately, even if they have a session):
--   delete from private.allowed_emails where email = 'person@example.edu';

insert into private.allowed_emails (email, role) values
  ('person@example.edu',   'admin'),
  ('teammate@example.edu', 'admin'),
  ('another@example.edu',  'admin')
on conflict (email) do update set role = excluded.role;

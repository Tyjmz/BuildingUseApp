-- allowlist.example.sql
-- Template only: copy to allowlist.local.sql (gitignored), replace the placeholders with real,
-- LOWERCASE addresses, then run it in the Supabase SQL editor. Re-run any time to add people
-- or change roles. Roles: 'admin' or 'member'.
--
-- Removing a person: delete their row (they lose access immediately, even if they have a session):
--   delete from private.allowed_emails where email = 'person@example.edu';

insert into private.allowed_emails (email, role) values
  ('person@example.edu',   'admin'),
  ('teammate@example.edu', 'member'),
  ('another@example.edu',  'member')
on conflict (email) do update set role = excluded.role;

# Supabase setup (shared demo)

Access is limited to an email allowlist stored in `private.allowed_emails`. Row Level Security is the real control; the signup hook is only defense in depth. Nothing here contains secrets, and no service-role key is ever needed in the app or in CI.

## Manual steps

1. **Create a Supabase project** (free tier is fine). Teammates do **not** need to be Supabase org members; they only sign in to the app with Google.
2. **Run the migrations in order** in the SQL editor: `migrations/0001_schema.sql`, `0002_rls.sql`, `0003_auth_hook.sql`, and `0004_manage_users.sql`. They are idempotent. The fourth migration makes all currently approved demo users admins and adds the `add_allowed_email` RPC, which permits only an authenticated, currently approved admin to add a normalized email.
3. **Allowlist**: before users can sign in for the first time, copy `allowlist.example.sql` to `allowlist.local.sql` (gitignored), replace the placeholders with real addresses, and run it in the SQL editor. All approved demo users must have role `admin`. After signing in, they can use **Manage users** to add people one at a time; it does not create auth accounts or send email.
4. **Google Cloud OAuth client**: create a Web OAuth client with authorized redirect URI `https://<project-ref>.supabase.co/auth/v1/callback`.
5. **Authentication > Providers**: enable **Google** (paste the client ID/secret there), and **disable Email** (turn off email signups).
   - Humboldt's Google Workspace may require a Workspace admin to allow/trust the OAuth app before campus accounts can sign in.
6. **Authentication > URL Configuration**: Site URL `https://<OWNER>.github.io/<REPO>/`; add redirect URLs `https://<OWNER>.github.io/<REPO>/` and `http://localhost:5173/`.
7. **Authentication > Hooks**: add a **Before User Created** hook of type Postgres function and select `public.hook_restrict_signup`.
8. **Storage**: confirm buckets `floor-plans` and `catalog-photos` exist and are **private** (created by `0002_rls.sql`).
9. **GitHub repo > Settings > Secrets and variables > Actions > Variables**: add `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (the publishable/anon key is safe to expose; never use the service-role key).
10. **GitHub repo > Settings > Pages**: set Source to **GitHub Actions**.
11. **Verify**: paste `tests/rls_checks.sql` into the SQL editor and run it. It asserts the simulated database roles and runs inside a transaction that is rolled back on success, ending with `ALL RLS CHECKS PASSED`. Any failure raises an error; if the editor stops before the final rollback, run `ROLLBACK`.

## Notes

- Roles come only from `private.allowed_emails` (matched on the confirmed Google email), never from user metadata. Removing a row revokes access immediately.
- Storage objects can only be created, not overwritten, by members; avoid `upsert: true` uploads (updates are admin-only).
- Rerun `rls_checks.sql` after any change to the migrations.

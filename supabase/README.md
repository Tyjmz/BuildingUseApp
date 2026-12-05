# Supabase setup (shared demo)

Access is limited to an email allowlist stored in `private.allowed_emails`. Row Level Security is the real control; the signup hook is only defense in depth. Nothing here contains secrets, and no service-role key is ever needed in the app or in CI.

## Manual steps

1. **Create a Supabase project** (free tier is fine). Teammates do **not** need to be Supabase org members; they only sign in to the app with Google.
2. **Run the migrations in order** in the SQL editor for a new project: `migrations/0001_schema.sql`, `0002_rls.sql`, `0003_auth_hook.sql`, `0004_manage_users.sql`, `0005_user_management.sql`, `0006_furniture_shapes.sql`, and `0007_half_furniture_shapes.sql`. For an existing project, run only migrations not already applied; do not rerun `0004_manage_users.sql`, which promotes approved non-admin entries to Admin. Migration 0005 replaces the legacy `member` role with `surveyor` and installs the admin-only list/add/edit/delete RPCs. Migrations 0006 and 0007 permit the new map shapes in the furniture catalog and are required before saving them.
3. **Allowlist**: before users can sign in for the first time, copy `allowlist.example.sql` to `allowlist.local.sql` (gitignored), replace the placeholders with real addresses, and run it in the SQL editor. Keep at least one `admin`; the other approved emails may be `admin` or `surveyor`. After signing in, an Admin can manage approved emails and roles. This does not create auth accounts or send email.
   - The previous `0004_manage_users.sql` promoted all existing non-admin allowlist entries to Admin. The new migration can convert any remaining `member` rows to Surveyor, but it cannot identify entries that were already promoted by `0004`; review those users in **Manage users** and change their roles as needed.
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
- Storage objects can be created by approved users but only updated or deleted by Admins; avoid `upsert: true` uploads.
- Rerun `rls_checks.sql` after any change to the migrations.

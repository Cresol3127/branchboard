# Deploy BranchBoard on Vercel with Supabase accounts

Hosted mode adds Google/GitHub sign-in, per-user encrypted provider keys and canvases synced
to each account. Local mode (`npm run dev`, `npm start`) is unaffected. See `AGENTS.md` for the
security invariants.

## Current setup

| Item              | Value                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------ |
| Supabase project  | `branchboard`, ref `aicssairfvmebkdeawax`, region ap-south-1                                     |
| Supabase URL      | `https://aicssairfvmebkdeawax.supabase.co`                                                       |
| OAuth callback    | `https://aicssairfvmebkdeawax.supabase.co/auth/v1/callback`                                      |
| Vercel project    | `branchboard` (personal account `cresol`; Supabase org `sekiro-dragons`), function region `bom1` |
| Production domain | `branchboard-five.vercel.app` (Vercel default)                                                   |
| Preview URLs      | `https://branchboard-<hash>-cresol.vercel.app`                                                   |

## 1. Database

Apply `supabase/migrations/*.sql` in order (Supabase MCP `apply_migration`, the SQL editor, or
`supabase db push`). Then:

1. Regenerate `src/supabase.types.ts` (MCP `generate_typescript_types` or
   `supabase gen types typescript`).
2. Run the security and performance advisors and fix anything new.
3. Optional live RLS check: the migration tests in `tests/sync.test.ts` check the SQL text. For a
   live check, run a `do $$ … $$` block that inserts two throwaway `auth.users`, acts as each
   with `set local role authenticated` and `request.jwt.claims`, counts the other user's rows,
   and ends with `raise exception` so everything rolls back.

## 2. Auth providers (dashboard clicks)

**Google** (Google Cloud Console → APIs & Services):

1. OAuth consent screen: External, app name "BranchBoard", your support email. Add the scopes
   `openid`, `email` and `profile`.
2. Credentials → Create credentials → OAuth client ID → Web application.
3. Authorized JavaScript origins: `https://branchboard-five.vercel.app`.
4. Authorized redirect URIs: `https://aicssairfvmebkdeawax.supabase.co/auth/v1/callback`.
5. Copy the Client ID and Client secret into Supabase → Authentication → Sign In / Providers →
   Google, then enable it.
6. While the consent screen is in "Testing", add yourself under Test users, or publish the app.

**GitHub** (GitHub → Settings → Developer settings → OAuth Apps → New OAuth App):

1. Homepage URL: `https://branchboard-five.vercel.app`.
2. Authorization callback URL: `https://aicssairfvmebkdeawax.supabase.co/auth/v1/callback`.
3. Generate a client secret. Copy the Client ID and secret into Supabase → Authentication →
   Sign In / Providers → GitHub, then enable it.

**Supabase → Authentication → URL Configuration:**

- Site URL: `https://branchboard-five.vercel.app`
- Redirect URLs:
  - `https://branchboard-five.vercel.app/**`
  - `https://branchboard-*-cresol.vercel.app/**` (preview deployments)
  - `http://localhost:3100/**` (optional, a local hosted build)

**Supabase → Authentication → Sign In / Providers:**

- **Email:** on, with "Confirm email" on.
- **Allow anonymous sign-ins:** on. This powers "Continue without an account". Guests can't
  write canvases (RLS), and idle guests are deleted nightly by pg_cron. Before a public launch,
  turn on CAPTCHA (Cloudflare Turnstile) under Auth → Attack Protection.
- **Allow manual linking:** on. Needed for "Link Google/GitHub" and for guests upgrading
  without losing their keys.

**Email delivery (Gmail SMTP, no domain needed):**

1. Create a Gmail account just for the app, for example `branchboard.app@gmail.com`.
2. Turn on 2-Step Verification for it, then create an App password (Google Account → Security →
   App passwords).
3. In Supabase → Authentication → Emails → SMTP Settings, enable custom SMTP:
   - host `smtp.gmail.com`
   - port `465`
   - username: the Gmail address
   - password: the app password
   - sender email: the Gmail address
   - sender name: `BranchBoard`
4. In Authentication → Rate Limits, raise "emails sent per hour", for example to 30.
5. Optional: edit the "Confirm signup" template in Authentication →
   Emails so they mention BranchBoard.

To add another provider later: enable it in Supabase, then add one entry to `oauthProviders`
in `src/auth.ts` and a glyph in `components/SignIn.tsx`.

## 3. Vercel environment variables

Set them with `vercel env add NAME -e production,preview` (or the Vercel MCP). Never put them in
a committed file.

| Name                            | Where       | Value                                  |
| ------------------------------- | ----------- | -------------------------------------- |
| `BRANCHBOARD_MODE`              | server      | `hosted`                               |
| `SUPABASE_URL`                  | server      | project URL                            |
| `SUPABASE_PUBLISHABLE_KEY`      | server      | `sb_publishable_…`                     |
| `BRANCHBOARD_ENCRYPTION_KEY`    | server only | 32 random bytes, base64, **sensitive** |
| `VITE_BRANCHBOARD_MODE`         | build       | `hosted`                               |
| `VITE_SUPABASE_URL`             | build       | project URL                            |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | build       | `sb_publishable_…` (public by design)  |

Generate the encryption key without printing it:

```sh
node -e "process.stdout.write(require('crypto').randomBytes(32).toString('base64'))" \
  | npx vercel env add BRANCHBOARD_ENCRYPTION_KEY -e production,preview --sensitive --yes
```

Preview and production share one database, so they must use the **same** encryption key.
Changing or losing it makes every saved provider key unreadable, and users must re-enter them.
All data queries use each user's own token, so RLS applies. The one exception is
`SUPABASE_SECRET_KEY`, used only by `DELETE /api/account` to delete the verified caller. Set it
by piping it without printing:
`npx supabase projects api-keys --project-ref <ref> --reveal -o json`, pick the `sb_secret_`
key, then `vercel env add SUPABASE_SECRET_KEY -e production,preview --sensitive`.

## 4. Deploy

`.vercelignore` keeps `branchboard.providers.json`, `.env*`, `data/` and `releases/` out of
uploads.

```sh
npx vercel deploy --environment preview   # always name the target; a bare deploy can be production
npx vercel deploy --prod                  # production, only after confirming
```

Previews sit behind Vercel Deployment Protection (Vercel login). Use `npx vercel curl <url>/api/session`
to reach them from a terminal. A signed-out request must return 401 with
`{"code":"signed_out"}`.

Function limits (Hobby): 300 s max duration, so the 180 s chat timeout fits; 4.5 MB request
body (the API caps JSON at 2 MB). Client disconnects cancel the upstream request
(`supportsCancellation`).

## 5. Verify on a preview

1. Open the preview URL. You should see only the sign-in screen.
2. Continue with Google, then sign out and Continue with GitHub. Both should return to the
   canvas with your email in the account menu.
3. Models → add an API key → test the model. In DevTools → Network, no response contains the
   key.
4. Ask a question. Tokens should stream in, not arrive all at once at the end.
5. Open the same URL in a second browser and sign in. The same canvases appear, and edits sync
   when you switch back to a tab.
6. Sign out. You should be back at the sign-in screen, and the canvas copy on that device is
   cleared. Snapshots are set aside for that account and come back when it signs in there again.
7. Leases: after one finished and one stopped answer, `select count(*) from stream_leases`
   returns 0.

Moving local canvases into an account: in the local app, use Workspace tools → export a
workspace backup, then import it in the hosted app.

## Abuse protection

The database and the API enforce their own limits (see AGENTS.md, "Abuse limits"). Two things
live only in the Supabase dashboard, so check them before a public launch:

- **Authentication → Rate Limits:** keep the defaults or lower them for sign-ups and sign-ins,
  and especially for **anonymous sign-ins** (guests), per hour per IP.
- **Authentication → Attack Protection:** keep CAPTCHA (Turnstile) on, so guests and sign-ups need
  a solved challenge.
- **Project settings → Usage:** set a spend cap or usage alert so a flood cannot become a bill.

## 6. Custom domain (later)

Run `npx vercel domains add <domain>` (or use the Vercel MCP), then set the DNS records it
lists. Then update all of these to the new domain:

- Supabase Site URL and Redirect URLs
- Google authorized origins
- GitHub homepage URL

The OAuth callback stays on `supabase.co`. `VERCEL_PROJECT_PRODUCTION_URL` follows the
shortest production domain, so the host allowlist updates itself.

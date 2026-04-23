# StudyPlanner Full App Repo

This repo now contains the integrated StudyPlanner V1 build:

- `studyplanner/`: person 3's recommendation engine and tests
- root Expo app: sign in, onboarding, planner views, and calendar/live/manual flows
- `apps/mobile/`: compatibility entry points for teammates expecting the mobile workspace layout
- `supabase/`: backend schema, functions, migrations, and sync infrastructure

StudyPlanner is optimized for one promise:

> Never miss important assignments again.

## Repo layout

- `App.tsx`
  Root Expo app with the current planner experience
- `apps/mobile/`
  Compatibility entry points that delegate to the same root Expo app
- `studyplanner/`
  Shared recommendation logic used by the app and backend helpers
- `supabase/`
  Supabase database schema, edge functions, and SQL tests
- `docs/`
  Backend, Canvas, and calendar integration notes

## App

Run it:

```powershell
npm start
```

Run the web stack:

```powershell
npm run web
```

Run the mobile compatibility entry:

```powershell
npm run mobile:start
```

Demo the recommendation module:

```powershell
npm run demo:balanced
npm run demo:overwhelmed
npm run demo:mostly-done
```

Run the supported-input QA harness:

```powershell
npm run qa:supported-modes
```

Hosted calendar-feed QA needs a signed-in Supabase user. Set `QA_TEST_EMAIL` and `QA_TEST_PASSWORD` to a dedicated verified QA account before running the QA harness. If you are using a local/test project with email confirmation disabled, you can set `QA_ALLOW_GENERATED_SIGNUP=1` to create a throwaway generated test user on the configured `QA_TEST_EMAIL_DOMAIN`; if signup cannot return a session, hosted calendar-feed QA is reported as skipped instead of failing unrelated local checks.

This checks the currently supported V1 fallback paths:

- calendar-feed sync against a Canvas-style `.ics` payload
- top-3 generation
- reminder generation and suppression after a recent send
- manual override persistence for calendar assignments
- demo-mode recommendation behavior
- manual-entry recommendation behavior through the shared service

If you want that QA script to exercise the live Supabase calendar-feed path after enabling required email verification, provide a verified test account first:

- `QA_TEST_EMAIL`
- `QA_TEST_PASSWORD`

Run the full repo test command:

```powershell
npm test
```

## Social sign-in

The auth screen now supports:

- Apple
- Google
- Microsoft

In Supabase, Microsoft uses the `Azure` provider name.

To make these buttons work in a real project:

1. Open Supabase Dashboard -> Authentication -> Providers.
2. Enable and configure:
   - Apple
   - Google
   - Azure
3. Add your allowed redirect URLs in Supabase Auth configuration.

Recommended redirect URLs for this app:

- Native Expo app: `studyplanner://auth/callback`
- Local web: `http://localhost:8081`
- Local web alt port: `http://localhost:8082`
- Local web alt host: `http://127.0.0.1:8081`
- Local web alt host: `http://127.0.0.1:8082`

Provider notes:

- Google: register your Supabase Auth callback URL in Google Cloud and add your local web origin during development only if you intentionally want browser-based return URLs.
- Apple: Expo can use the OAuth flow, but Apple setup is stricter and Apple OAuth secrets need rotation on a regular schedule.
- Microsoft: request the `email` scope and configure the provider in Supabase as `Azure`.
- This app now prefers the native StudyPlanner callback over localhost for social auth unless you explicitly set `EXPO_PUBLIC_SOCIAL_AUTH_REDIRECT_URL`.

Official provider setup docs:

- [Supabase Google auth](https://supabase.com/docs/guides/auth/social-login/auth-google)
- [Supabase Apple auth](https://supabase.com/docs/guides/auth/social-login/auth-apple)
- [Supabase Azure auth](https://supabase.com/docs/guides/auth/social-login/auth-azure)

## Email verification

Password-based sign-up should require verified email before the student can use the app.

For Supabase Auth:

1. Open `Authentication -> Providers -> Email`.
2. Keep `Confirm Email` enabled.
3. Make sure your redirect allow list includes your local web origins and native redirect.

Important:

- if `Confirm Email` is disabled, Supabase implicitly trusts the typed address and auto-confirms it
- this app now treats email verification as required and sends sign-up emails with an explicit redirect URL

Optional app env:

- `EXPO_PUBLIC_EMAIL_CONFIRMATION_REDIRECT_URL`
  - leave blank to use the current web origin automatically
  - set it explicitly if you want a fixed confirmation return URL
- `EXPO_PUBLIC_SOCIAL_AUTH_REDIRECT_URL`
  - leave blank to keep Google and Microsoft returning through the native StudyPlanner callback
  - set it explicitly only if you want browser-based social auth to return to a hosted web URL

## Backend

Backend foundation lives under `supabase/` and includes:

- Canvas OAuth start/callback
- student personal-token Canvas connect
- Canvas calendar feed sync
- manual sync
- scheduled sync
- retry/backoff for Canvas rate limits and transient failures
- partial sync isolation and sync issue logging
- reminder dispatch worker and delivery logging
- backend snapshot plumbing aligned to the shared StudyPlanner recommendation service

Important migrations:

- `202604050001_backend_foundation.sql`
- `202604050002_canvas_oauth_and_scheduler.sql`
- `202604050003_partial_sync_resilience.sql`
- `202604050004_align_recommendation_bucket_default.sql`
- `202604050005_contracts_security_and_reminders.sql`
- `202604050006_manual_canvas_token_mode.sql`
- `202604060001_calendar_feed_mode.sql`
- `202604060002_calendar_feed_scheduler.sql`
- `202604080001_backend_alignment.sql`
- `202604080002_reminder_preferences_contracts.sql`

Deploy backend:

```powershell
npm run supabase:deploy
```

Set real Canvas OAuth secrets the moment you have them:

```powershell
$env:SUPABASE_ACCESS_TOKEN="your_sbp_token"
$env:CANVAS_CLIENT_ID="your_canvas_client_id"
$env:CANVAS_CLIENT_SECRET="your_canvas_client_secret"
$env:CANVAS_REDIRECT_URI="https://ywnnxsfztmjmpyauzlry.supabase.co/functions/v1/canvas-oauth-callback"
npm run supabase:set-canvas-secrets
```

After setting those secrets, redeploy functions:

```powershell
npm run supabase:deploy
```

Expected deploy env:

- `SUPABASE_PROJECT_REF`
- `SUPABASE_ACCESS_TOKEN`
- `CANVAS_CLIENT_ID`
- `CANVAS_CLIENT_SECRET`
- `CANVAS_REDIRECT_URI`
- `SYNC_CRON_SECRET`
- `REMINDER_CRON_SECRET`

## Frontend/backend contract

Frontend reads should use contracts instead of direct table access:

- `studyplanner-snapshot` for normalized assignments plus reminder context
- `get_reminder_preferences()` and `upsert_reminder_preferences(...)` for settings
- `get_canvas_connection_status()` for sync status
- `get_canvas_connection_details()` for sync status plus `canvas_domain`

Direct reads from protected tables like `canvas_connections` are not stable for authenticated app clients.

## OAuth flow

1. App signs the user into Supabase.
2. App calls `canvas-oauth-start` with the Canvas domain.
3. Function stores a short-lived `state` row and returns the Canvas authorize URL.
4. User authorizes against Canvas.
5. Canvas redirects to `CANVAS_REDIRECT_URI`, which should point to `canvas-oauth-callback`.
6. Callback validates and consumes the state, exchanges the code, fetches the Canvas profile, and upserts `canvas_connections`.
7. The next sync can start immediately because `next_sync_at` is set to now.

## Sync flow

Manual sync:

1. App calls `canvas-sync` with the user JWT.
2. Function loads the active Canvas connection.
3. If the token is near expiry, it refreshes it first.
4. Shared sync engine pulls courses, assignments, and submission state.
5. Assignment state, reminder context inputs, and sync status are upserted.
6. Sync run is logged and `next_sync_at` advances.

Scheduled sync:

1. Your scheduler calls `scheduled-sync` with `x-sync-secret: $SYNC_CRON_SECRET`.
2. Function selects due connections with `get_due_canvas_connections(...)`.
3. Each connection runs through the exact same shared sync engine as manual sync.
4. Failures move the connection into `error` status and retry later.

Partial sync behavior:

1. If a whole course fails, the run keeps going and logs a `course_sync` warning.
2. If a single assignment fails, the rest of that course still continues.
3. Warnings are written to `sync_runs.warnings` and `sync_run_issues`.
4. The run status becomes `partial` instead of `failed` when some useful data still made it through.

## What is real now

- this repo is no longer just person 3's logic folder
- the app and backend now live in the same repo structure
- recommendation logic is shared from `studyplanner/`
- Canvas API sync, calendar-feed sync, and reminder delivery all exist in the backend
- per-user isolation is implemented with Supabase RLS
- manual-entry fallback exists in the root app for schools that block Canvas auth

## Remaining work

- finish live QA against real student accounts and feed samples
- add real Canvas OAuth credentials when available
- continue production hardening for token storage and push delivery reliability
- polish the product flow now that the repo shape is integrated

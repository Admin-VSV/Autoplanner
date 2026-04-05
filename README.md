# StudyPilot Full App Repo

This repo now contains two major parts of the StudyPilot V1 build:

- `studypilot/`: person 3's recommendation engine and tests
- `apps/mobile/`: Expo mobile app scaffold wired to Supabase and the recommendation engine
- `supabase/`: backend schema, functions, migrations, and sync infrastructure

StudyPilot is optimized for one promise:

> Never miss important assignments again.

## Repo layout

- `apps/mobile/`
  Expo app for sign in, Canvas connect, sync, and the daily top 3 dashboard
- `studypilot/`
  Shared recommendation logic used by the mobile app
- `supabase/`
  Supabase database schema, edge functions, and SQL tests
- `docs/`
  Backend plan and integration notes
- `.github/workflows/scheduled-sync.yml`
  Background scheduler that calls the deployed sync function every 15 minutes

## Mobile app

The mobile app lives in [apps/mobile/App.tsx](C:\Users\gamer\OneDrive\Documents\New project\apps\mobile\App.tsx).

Current mobile flow:

1. Sign in or create account with Supabase Auth.
2. Enter Canvas domain.
3. Connect Canvas through browser-based OAuth, or use student-mode personal token connect.
4. Return to the app with the custom `studypilot://` redirect.
5. Trigger first sync.
6. Render the top 3 tasks, reminder-safe nudges, and override actions.

Run it:

```powershell
npm run mobile:start
```

Typecheck it:

```powershell
npm run mobile:typecheck
```

Required mobile env:

- `EXPO_PUBLIC_SUPABASE_URL`
- `EXPO_PUBLIC_SUPABASE_ANON_KEY`

See [apps/mobile/.env.example](C:\Users\gamer\OneDrive\Documents\New project\apps\mobile\.env.example).

## Shared recommendation module

The Expo app reuses person 3's recommendation module directly through:

- [service.ts](C:\Users\gamer\OneDrive\Documents\New project\studypilot\service.ts)
- [recommendation-engine.ts](C:\Users\gamer\OneDrive\Documents\New project\studypilot\recommendation-engine.ts)

The mobile normalization layer lives in:

- [recommendations.ts](C:\Users\gamer\OneDrive\Documents\New project\apps\mobile\src\lib\recommendations.ts)

## Backend

Backend foundation lives under `supabase/` and includes:

- Canvas OAuth start/callback
- manual personal-token Canvas connect for students without admin-created Developer Keys
- manual sync
- scheduled sync
- retry/backoff for Canvas rate limits and transient failures
- partial sync isolation and sync issue logging
- reminder dispatch worker and delivery logging
- safer mobile contract via RPCs instead of direct reads from token-bearing tables

Important migrations:

- [202604050001_backend_foundation.sql](C:\Users\gamer\OneDrive\Documents\New project\supabase\migrations\202604050001_backend_foundation.sql)
- [202604050002_canvas_oauth_and_scheduler.sql](C:\Users\gamer\OneDrive\Documents\New project\supabase\migrations\202604050002_canvas_oauth_and_scheduler.sql)
- [202604050003_partial_sync_resilience.sql](C:\Users\gamer\OneDrive\Documents\New project\supabase\migrations\202604050003_partial_sync_resilience.sql)
- [202604050004_mobile_oauth_redirect.sql](C:\Users\gamer\OneDrive\Documents\New project\supabase\migrations\202604050004_mobile_oauth_redirect.sql)
- [202604050005_contracts_security_and_reminders.sql](C:\Users\gamer\OneDrive\Documents\New project\supabase\migrations\202604050005_contracts_security_and_reminders.sql)

Deploy backend:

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

## What is real now

- this repo is no longer just person 3's logic folder
- there is now a working Expo app scaffold
- the app is wired to Supabase Auth, Canvas connect, sync, and recommendation rendering
- backend sync is resilient enough to survive flaky courses without throwing away the whole run
- the mobile app now uses stable RPC contracts for dashboard feed and connection status
- reminder dispatch has a backend worker and delivery log path

## Remaining gaps

- no live deploy has been run from this machine yet because deploy env vars are still missing
- the mobile app has one focused screen, not a full multi-screen navigation flow yet
- device push token registration is not wired into the mobile app yet
- database-level token encryption at rest is still a worthwhile future hardening step

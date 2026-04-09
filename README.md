# StudyPlanner Full App Repo

This repo now contains the integrated StudyPlanner V1 build:

- `studyplanner/`: person 3's recommendation engine and tests
- root Expo app: sign in, onboarding, planner views, and calendar/live flows
- `supabase/`: backend schema, functions, migrations, and sync infrastructure

StudyPlanner is optimized for one promise:

> Never miss important assignments again.

## Repo layout

- `App.tsx`
  Root Expo app with the current planner experience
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

This checks the currently supported V1 fallback paths:

- calendar-feed sync against a Canvas-style `.ics` payload
- top-3 generation
- reminder generation and suppression after a recent send
- manual override persistence for calendar assignments
- demo-mode recommendation behavior
- manual-entry recommendation behavior through the shared service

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

## What is real now

- this repo is no longer just person 3's logic folder
- the app and backend now live in the same repo structure
- recommendation logic is shared from `studyplanner/`
- Canvas API sync, calendar-feed sync, and reminder delivery all exist in the backend
- per-user isolation is implemented with Supabase RLS

## Remaining work

- finish live QA against real student accounts and feed samples
- continue production hardening for token storage and push delivery reliability
- polish the product flow now that the repo shape is integrated

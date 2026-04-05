# Deploy And Live QA Runbook

This is the shortest reliable path to getting StudyPilot live enough for end-to-end testing.

## 1. Required env for real Supabase deployment

Set these before running deploy commands:

- `SUPABASE_PROJECT_REF`
- `SUPABASE_ACCESS_TOKEN`
- `CANVAS_CLIENT_ID`
- `CANVAS_CLIENT_SECRET`
- `CANVAS_REDIRECT_URI`
- `SYNC_CRON_SECRET`
- `REMINDER_CRON_SECRET`

## 2. Deploy backend

From repo root:

```powershell
npm run supabase:deploy
```

This pushes all migrations and deploys:

- `canvas-oauth-start`
- `canvas-oauth-callback`
- `canvas-sync`
- `scheduled-sync`
- `reminder-dispatch`

## 3. Configure GitHub Actions secrets

For scheduled sync:

- `SCHEDULED_SYNC_URL`
  Example: `https://<project-ref>.supabase.co/functions/v1/scheduled-sync`
- `SYNC_CRON_SECRET`

For reminder dispatch:

- `REMINDER_DISPATCH_URL`
  Example: `https://<project-ref>.supabase.co/functions/v1/reminder-dispatch`
- `REMINDER_CRON_SECRET`

## 4. Configure mobile app env

Create `apps/mobile/.env` with:

```text
EXPO_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=<anon-key>
```

## 5. Live QA checklist

### Auth

- open mobile app
- create account
- sign out
- sign back in

### Canvas connect

- enter real Canvas domain
- either:
  - tap `Connect Canvas` and complete OAuth in browser, or
  - paste a personal access token and tap `Connect With Personal Token`
- if using OAuth, confirm browser redirects back into `studypilot://canvas-auth`

### Sync

- confirm first sync runs automatically after OAuth
- trigger `Sync Now`
- verify partial sync warning if a flaky course exists
- verify `last_synced_at` updates

### Dashboard

- top 3 renders
- empty state behaves correctly when no strong tasks exist
- explanation copy is readable
- reminders section only appears when candidates exist

### Overrides

- tap `Mark Done`
- item disappears after refresh
- tap `Already Submitted`
- item disappears after refresh
- rerun sync and verify the item stays hidden

### Reminder worker

- register at least one device token before expecting reminder sends
- run GitHub Action manually or call `reminder-dispatch`
- verify `reminder_deliveries` rows are created
- verify `assignment_states.reminder_count` increments

## 6. Contract checks

The mobile app should only rely on these stable backend APIs now:

- `canvas-oauth-start`
- `canvas-oauth-callback`
- `canvas-sync`
- `get_dashboard_feed(limit_count)`
- `get_canvas_connection_status()`
- `mark_assignment_override(...)`
- `register_device_push_token(token, platform_name)`

That is the app/backend contract to keep stable while the schema evolves behind it.

## 7. Known blockers before true production confidence

- live deploy has not been run from this machine yet
- Canvas integration has not been verified against a real student account yet
- mobile app does not yet register device push tokens automatically
- reminder worker is ready to dispatch, but real push delivery depends on active device tokens
- token storage is safer now from the client side because the app no longer reads `canvas_connections`, but database-level encryption at rest is still worth doing later
- student-mode personal token connect is intended for testing and early MVP usage, not ideal long-term public onboarding

# Study Planner Backend Foundation

This repo contains the V1 backend foundation for Study Planner.

The backend is optimized for one promise:

> Never miss important assignments again.

## What is included

- Supabase schema for users, Canvas connections, courses, assignments, assignment state, reminders, sync runs, and OAuth state handoff
- Row Level Security policies for per-user data isolation
- SQL functions/views for dashboard candidates, reminder reads, due-sync selection, and manual override writes
- Supabase Edge Functions for Canvas OAuth start, OAuth callback, manual sync, and scheduled sync
- Retry and backoff helpers for Canvas rate limits and transient network failures
- Partial sync isolation, so one bad course or assignment does not poison the whole sync run
- Deno unit tests plus a pgTAP SQL regression test
- Backend plan documenting product and engineering decisions

## Backend shape

- `supabase/migrations/202604050001_backend_foundation.sql`: base schema, indexes, RLS, and helper SQL
- `supabase/migrations/202604050002_canvas_oauth_and_scheduler.sql`: OAuth state storage and scheduled sync support
- `supabase/migrations/202604050003_partial_sync_resilience.sql`: partial sync status and per-run issue tracking
- `supabase/functions/shared/canvas.ts`: Canvas API client and mapping helpers
- `supabase/functions/shared/canvas-auth.ts`: token exchange, refresh, and expiry helpers
- `supabase/functions/shared/http.ts`: retry/backoff wrapper for rate limits and transient failures
- `supabase/functions/shared/sync.ts`: shared sync engine used by manual and scheduled sync
- `supabase/functions/canvas-oauth-start/index.ts`: returns the Canvas authorize URL for an authenticated user
- `supabase/functions/canvas-oauth-callback/index.ts`: exchanges code for tokens and stores the Canvas connection
- `supabase/functions/canvas-sync/index.ts`: authenticated manual sync endpoint
- `supabase/functions/scheduled-sync/index.ts`: background sync endpoint protected by `SYNC_CRON_SECRET`
- `supabase/functions/shared/__tests__/`: Deno unit tests
- `supabase/tests/assignment_helpers.sql`: pgTAP SQL regression test
- `.github/workflows/scheduled-sync.yml`: GitHub Actions scheduler for `scheduled-sync`
- `docs/mobile-oauth-wiring.md`: Expo handoff doc for frontend Canvas connect flow
- `docs/backend-plan.md`: implementation plan with architecture, failure modes, and deferred scope

## Final app structure

To avoid branch drift between root-app and monorepo layouts, this repo now keeps a single
mobile implementation with a compatibility entry at `apps/mobile/`.

- Root app entry stays at `App.tsx` for Expo compatibility.
- `apps/mobile/App.tsx` and `apps/mobile/index.ts` delegate to the same root app entry.
- Use `npm run mobile:start` when teammates expect the `apps/mobile` layout.

## Frontend/backend contract

Frontend reads should use RPC contracts instead of direct table access:

- `get_dashboard_feed(limit_count)` for actionable dashboard rows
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
5. Scores and assignment states are upserted.
6. Sync run is logged and `next_sync_at` advances by 30 minutes.

Scheduled sync:

1. Your scheduler calls `scheduled-sync` with `x-sync-secret: $SYNC_CRON_SECRET`.
2. Function selects due connections with `get_due_canvas_connections(...)`.
3. Each connection runs through the exact same shared sync engine as manual sync.
4. Failures move the connection into `error` status and retry in 10 minutes.

Partial sync behavior:

1. If a whole course fails, the run keeps going and logs a `course_sync` warning.
2. If a single assignment fails, the rest of that course still continues.
3. Warnings are written to `sync_runs.warnings` and `sync_run_issues`.
4. The run status becomes `partial` instead of `failed` when some useful data still made it through.

## Environment

See `.env.example` for the variables used by the functions.

Required runtime variables:

- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `CANVAS_CLIENT_ID`
- `CANVAS_CLIENT_SECRET`
- `CANVAS_REDIRECT_URI`
- `SYNC_CRON_SECRET`

## Testing

Deno unit tests:

```bash
deno test .\supabase\functions\shared\__tests__ --allow-none
```

SQL regression test after migrations are applied:

```bash
psql "$SUPABASE_DB_URL" -f .\supabase\tests\assignment_helpers.sql
```

## Deploy

Expected deploy environment variables:

- `SUPABASE_PROJECT_REF`
- `SUPABASE_ACCESS_TOKEN`

Windows deploy:

```powershell
npm run supabase:deploy
```

This script links the project, pushes migrations, and deploys all four edge functions.

## Scheduler setup

The repo includes `.github/workflows/scheduled-sync.yml`.

Add these GitHub Actions secrets:

- `SCHEDULED_SYNC_URL`
  Example: `https://<project-ref>.supabase.co/functions/v1/scheduled-sync`
- `SYNC_CRON_SECRET`

The workflow runs every 15 minutes and calls the deployed `scheduled-sync` endpoint.

## Notes

This foundation keeps every data row scoped by `user_id`.
That is intentionally simple for V1. It avoids multi-tenant edge cases and keeps trust high while the product is still learning.

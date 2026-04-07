# Canvas Integration Runbook

This is the exact checklist to get Study Planner talking to real Canvas assignments and grades.

If you do every step here, the app should move from calendar-only mode to full Canvas API mode.

## What "done" looks like

A successful integration means all of these are true:

1. A student opens the app and enters `issaquah.instructure.com`.
2. The app opens Canvas auth in the browser.
3. Canvas redirects to the deployed `canvas-oauth-callback`.
4. A row appears in `canvas_connections`.
5. `canvas-sync` pulls courses, assignments, and submission states into Supabase.
6. The frontend reads `dashboard_assignment_candidates`.
7. The top 3 cards come from real Canvas assignments, not fixtures and not just the iCal feed.

## Architecture in one sentence

Canvas auth and sync live in Supabase edge functions, and the Expo app is just the client that starts auth, triggers sync, and reads normalized results.

## Step 1: Create the Canvas developer key

In Canvas admin:

1. Go to `Admin -> Developer Keys`.
2. Create a new `API Key`.
3. Set the redirect URI to:

```text
https://<your-project-ref>.supabase.co/functions/v1/canvas-oauth-callback
```

4. Save the key.
5. Copy:
   - client ID
   - client secret

If this redirect URI does not match exactly, OAuth will fail.

## Step 2: Create the Supabase project

In Supabase:

1. Create the project.
2. Copy:
   - project ref
   - project URL
   - anon key
   - service role key

3. In `Authentication -> Providers`, make sure `Email` auth is enabled.
4. For the cleanest demo, disable email confirmation so a new student account can move straight into setup.

## Step 3: Set local frontend env

Create or fill:
[.env](C:\Users\vikra\OneDrive\Desktop\coding projects\studyplanner\.env)

Use:

```text
EXPO_PUBLIC_SUPABASE_URL=https://<your-project-ref>.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=<your-anon-key>
```

Optional:

```text
EXPO_PUBLIC_CANVAS_CALENDAR_FEED_URL=<student-calendar-feed-url>
```

That calendar feed is only a fallback. It is not the full integration.

## Step 4: Set Supabase function secrets

In Supabase edge function secrets, set:

```text
SUPABASE_URL=https://<your-project-ref>.supabase.co
SUPABASE_ANON_KEY=<your-anon-key>
SUPABASE_SERVICE_ROLE_KEY=<your-service-role-key>
CANVAS_CLIENT_ID=<canvas-client-id>
CANVAS_CLIENT_SECRET=<canvas-client-secret>
CANVAS_REDIRECT_URI=https://<your-project-ref>.supabase.co/functions/v1/canvas-oauth-callback
SYNC_CRON_SECRET=<long-random-secret>
```

Without these, the backend functions will deploy but fail at runtime.

## Step 5: Link and deploy Supabase locally

From:
[studyplanner](C:\Users\vikra\OneDrive\Desktop\coding projects\studyplanner)

Run:

```powershell
$env:SUPABASE_PROJECT_REF="<your-project-ref>"
npm run supabase:login
npm run supabase:deploy
```

That script:

- links the project
- pushes migrations
- deploys:
  - `canvas-oauth-start`
  - `canvas-oauth-callback`
  - `canvas-sync`
  - `scheduled-sync`

Files involved:

- [scripts/deploy-supabase.ps1](C:\Users\vikra\OneDrive\Desktop\coding projects\studyplanner\scripts\deploy-supabase.ps1)
- [package.json](C:\Users\vikra\OneDrive\Desktop\coding projects\studyplanner\package.json)

## Step 6: Confirm the database objects exist

After deploy, verify these migrations applied:

- [202604050001_backend_foundation.sql](C:\Users\vikra\OneDrive\Desktop\coding projects\studyplanner\supabase\migrations\202604050001_backend_foundation.sql)
- [202604050002_canvas_oauth_and_scheduler.sql](C:\Users\vikra\OneDrive\Desktop\coding projects\studyplanner\supabase\migrations\202604050002_canvas_oauth_and_scheduler.sql)
- [202604050003_partial_sync_resilience.sql](C:\Users\vikra\OneDrive\Desktop\coding projects\studyplanner\supabase\migrations\202604050003_partial_sync_resilience.sql)
- [202604050004_align_recommendation_bucket_default.sql](C:\Users\vikra\OneDrive\Desktop\coding projects\studyplanner\supabase\migrations\202604050004_align_recommendation_bucket_default.sql)

Critical tables and functions:

- `canvas_connections`
- `canvas_oauth_states`
- `courses`
- `assignments`
- `assignment_states`
- `sync_runs`
- `sync_run_issues`
- `dashboard_assignment_candidates`
- `consume_canvas_oauth_state(...)`
- `mark_assignment_override(...)`

## Step 7: Run the app and connect Canvas

Start the app:

```cmd
cd /d "C:\Users\vikra\OneDrive\Desktop\coding projects\studyplanner"
npm run web -- --port 8083
```

Then:

1. Continue through onboarding.
2. Enter `issaquah.instructure.com`.
3. Press `Connect Canvas`.
4. Approve access in Canvas.
5. Wait for the browser to return.

Code path:

- [App.tsx](C:\Users\vikra\OneDrive\Desktop\coding projects\studyplanner\App.tsx)
- [lib/backend.ts](C:\Users\vikra\OneDrive\Desktop\coding projects\studyplanner\lib\backend.ts)

## Step 8: Verify backend success

After auth, check Supabase data.

You should see:

1. `canvas_connections`
   - one active row
   - correct `canvas_domain`
   - `sync_status` eventually returns to `idle`

2. `courses`
   - one row per active Canvas course

3. `assignments`
   - rows with `name`, `due_at`, `points_possible`

4. `assignment_states`
   - `canvas_submission_state`
   - `missing`
   - `late`
   - `canvas_score`

5. `sync_runs`
   - a recent manual run
   - `status` of `succeeded` or `partial`

If any of those are missing, the frontend is not the problem yet.

## Step 9: Verify frontend success

In the app, success means:

1. The mode pill says `Live Canvas data`.
2. The top 3 cards match real assignment names from Canvas.
3. Marking `Already submitted` removes the item and writes an override.
4. Refresh re-reads backend data.

If the pill says `Canvas calendar feed`, you are still on fallback mode.
If the pill says `Demo preview data`, the Supabase public env is still missing.

## Common failure points

## Redirect mismatch

Symptom:
- Canvas auth opens, then errors or never completes.

Cause:
- Canvas developer key redirect URI does not exactly equal `CANVAS_REDIRECT_URI`.

Fix:
- make them identical

## Student login is not configured

Symptom:
- frontend throws a session error before auth starts

Cause:
- the app now requires a real Study Planner student session before Canvas setup
- email/password auth is disabled or the student has not signed in yet

Fix:
- enable Email auth in Supabase
- sign into the app first

## Functions not deployed

Symptom:
- `canvas-oauth-start` or `canvas-sync` returns 404

Fix:
- rerun `npm run supabase:deploy`

## Missing function secrets

Symptom:
- edge function returns `missing environment variable`

Fix:
- set the secret in Supabase, redeploy, try again

## Auth succeeds but no assignments appear

Symptom:
- `canvas_connections` exists
- `courses` or `assignments` stay empty

Cause:
- `canvas-sync` is failing
- Canvas token refresh failed
- Canvas API permissions are insufficient

Fix:
- inspect `sync_runs`
- inspect `sync_run_issues`

## What I already fixed in the repo

I already cleaned up the frontend contract so it matches the actual code:

- [docs/mobile-oauth-wiring.md](C:\Users\vikra\OneDrive\Desktop\coding projects\studyplanner\docs\mobile-oauth-wiring.md)

I also verified the fallback calendar path separately, but that is not the full Canvas integration.

## What you still need to do manually

These cannot be finished from this machine without your credentials and admin access:

1. Create the Canvas developer key.
2. Create or choose the Supabase project.
3. Set Supabase function secrets.
4. Enable email/password auth in Supabase.
5. Run the Supabase deploy.
6. Complete one real Canvas OAuth session.

Once those are done, the current code should be able to move from fallback mode to real Canvas assignment sync.

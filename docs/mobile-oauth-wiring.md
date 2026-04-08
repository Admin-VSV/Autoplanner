# Mobile OAuth Wiring

This is the real frontend contract for Canvas auth in the current repo.

The key point:

- the Expo app only needs Supabase public env
- the hosted Supabase edge functions own the Canvas OAuth callback
- the mobile app should never try to receive the Canvas OAuth code itself

## Frontend env

Required in Expo:

```text
EXPO_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=<supabase-anon-key>
```

The frontend does not need a separate `EXPO_PUBLIC_CANVAS_REDIRECT_URL`.
The redirect target is handled entirely by the backend through `CANVAS_REDIRECT_URI`.

## Backend env that must already exist

These are required on the deployed Supabase edge functions:

```text
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_ANON_KEY=<supabase-anon-key>
SUPABASE_SERVICE_ROLE_KEY=<service-role-key>
CANVAS_CLIENT_ID=<canvas-developer-key-id>
CANVAS_CLIENT_SECRET=<canvas-developer-key-secret>
CANVAS_REDIRECT_URI=https://<project-ref>.supabase.co/functions/v1/canvas-oauth-callback
SYNC_CRON_SECRET=<random-secret>
```

`CANVAS_REDIRECT_URI` must exactly match the redirect URI configured in the Canvas developer key.

## What the frontend should do

The app should use the helper in [lib/backend.ts](C:\Users\vikra\OneDrive\Desktop\coding projects\studyplanner\lib\backend.ts).

Flow:

1. Ensure the user has a Supabase session.
2. Call `canvas-oauth-start` with the Canvas domain.
3. Receive `authorizeUrl`.
4. Open that URL in the browser with `WebBrowser.openAuthSessionAsync(...)`.
5. Let Canvas redirect to the deployed `canvas-oauth-callback`.
6. After the browser session closes, call `canvas-sync`.
7. Read normalized assignments from `dashboard_assignment_candidates`.

## Current repo entry points

- Frontend helper:
  [lib/backend.ts](C:\Users\vikra\OneDrive\Desktop\coding projects\studyplanner\lib\backend.ts)
- OAuth start function:
  [supabase/functions/canvas-oauth-start/index.ts](C:\Users\vikra\OneDrive\Desktop\coding projects\studyplanner\supabase\functions\canvas-oauth-start\index.ts)
- OAuth callback function:
  [supabase/functions/canvas-oauth-callback/index.ts](C:\Users\vikra\OneDrive\Desktop\coding projects\studyplanner\supabase\functions\canvas-oauth-callback\index.ts)
- Manual sync function:
  [supabase/functions/canvas-sync/index.ts](C:\Users\vikra\OneDrive\Desktop\coding projects\studyplanner\supabase\functions\canvas-sync\index.ts)

## Example frontend behavior

```ts
await connectCanvasAndSync(canvasDomain);
const backendSnapshot = await loadBackendSnapshot();
```

That snapshot should then be fed into:

```ts
createStudyPlannerSnapshot(assignments, {
  now: new Date(),
  lastSyncAt,
  reminderHistory,
  dailyPushCount: 0,
  maxDailyPushes: 2,
});
```

## UX rules

- Do not show `Canvas connected` until the callback actually succeeds.
- Do not show `All caught up` until `canvas-sync` finishes.
- If sync returns warnings, surface a partial-success message instead of pretending everything is clean.
- If Supabase env is missing, fall back honestly. Do not label demo data as live Canvas data.

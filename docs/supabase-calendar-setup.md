# Supabase Calendar Setup

This is the shortest path to make Study Planner work for every student with their own Canvas calendar feed URL.

Project shown in your screenshot:

- project ref: `ywnnxsfztmjmpyauzlry`
- project URL: `https://ywnnxsfztmjmpyauzlry.supabase.co`

## 1. Frontend keys are optional for normal app usage

The app now has the shared Study Planner Supabase project baked in for normal sign-in and Canvas calendar use.

You only need to touch frontend env if:

- you want to point the app at a different Supabase project
- you are doing admin/deploy work from your own machine

If you do want local overrides, in Supabase:

1. Open `Project Settings`
2. Open `API`
3. Copy:
   - `Project URL`
   - `anon public` key

Put them into:
[.env](C:\Users\vikra\OneDrive\Desktop\coding projects\studyplanner\.env)

```text
EXPO_PUBLIC_SUPABASE_URL=https://ywnnxsfztmjmpyauzlry.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=<paste-anon-key>
SUPABASE_ACCESS_TOKEN=<your-personal-supabase-access-token>
```

`SUPABASE_PROJECT_REF` is optional now.
The deploy helper can derive it from `EXPO_PUBLIC_SUPABASE_URL`.
If you want to keep it explicit, use:

```text
SUPABASE_PROJECT_REF=ywnnxsfztmjmpyauzlry
```

Optional for local web-only fallback:

```text
EXPO_PUBLIC_CALENDAR_PROXY_URL=http://localhost:8787
```

`SUPABASE_ACCESS_TOKEN` is your personal Supabase dashboard access token.
Get it from `Supabase Dashboard -> Account -> Access Tokens`.

## 2. Enable email/password auth

In Supabase:

1. Open `Authentication`
2. Open `Providers`
3. Make sure `Email` is enabled
4. For the smoothest demo flow, disable email confirmation if you want sign-up to land in the app immediately

Study Planner now uses a real student account flow first, then Canvas setup second.

## 3. Add backend secrets

In Supabase:

1. Open `Project Settings`
2. Open `Edge Functions`
3. Add:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`

Values:

```text
SUPABASE_URL=https://ywnnxsfztmjmpyauzlry.supabase.co
SUPABASE_ANON_KEY=<same anon key as above>
SUPABASE_SERVICE_ROLE_KEY=<service role key from API page>
```

For calendar-feed mode only, you do not need Canvas client ID or Canvas secret.

You can also add this now if you want automatic background refresh:

```text
SYNC_CRON_SECRET=<long-random-secret>
```

That powers automatic background calendar sync. It is not required for the hosted
manual connect-and-refresh path used in the app demo.

## 4. Deploy the schema and functions

From the repo root:

```cmd
cd /d "C:\Users\vikra\OneDrive\Desktop\coding projects\studyplanner"
npm run supabase:setup
```

This will:

- link the project using your personal Supabase access token
- apply any missing SQL migrations through Supabase's management API
- deploy `calendar-feed-sync` and the related functions

It does not require a local database password.

## 5. Confirm these tables exist

In `Table Editor`, make sure you see:

- `calendar_feed_connections`
- `calendar_assignments`

If those are missing, the new migration did not run yet.

## 6. Confirm the new function exists

In `Edge Functions`, make sure you see:

- `calendar-feed-sync`

## 6.5 Optional but recommended: turn on automatic background sync

The repo already includes a GitHub Actions scheduler in:
[scheduled-sync.yml](C:\Users\vikra\OneDrive\Desktop\coding projects\studyplanner\.github\workflows\scheduled-sync.yml)

In GitHub repo secrets, add:

- `SCHEDULED_SYNC_URL`
  Use:
  `https://ywnnxsfztmjmpyauzlry.supabase.co/functions/v1/scheduled-sync`
- `SYNC_CRON_SECRET`
  Use the same value you put in Supabase function secrets

Once this is set, saved calendar feeds will auto-refresh in the background every 15 minutes.

## 7. Test one real student

Start the app:

```cmd
cd /d "C:\Users\vikra\OneDrive\Desktop\coding projects\studyplanner"
npm run web -- --port 8083
```

Then in the app:

1. Paste a student's Canvas feed URL
2. Press `Connect Canvas calendar`

Success means:

- a row appears in `calendar_feed_connections`
- events appear in `calendar_assignments`
- the dashboard shows `Canvas calendar feed`

You do not need the local calendar proxy for this hosted Supabase path.
That proxy is only for local fallback testing when Supabase is not configured.

## 8. What still needs manual work from you

- paste the real `anon` key into `.env`
- paste a personal `SUPABASE_ACCESS_TOKEN` into `.env`
- paste the real `service role` key into Supabase function secrets
- make sure email/password auth is enabled
- run the deploy command once

Everything else is already prepared in the codebase.

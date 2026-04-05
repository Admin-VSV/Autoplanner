# Mobile OAuth Wiring

This repo does not contain the React Native / Expo app yet, so the actual screen and navigation changes cannot be committed here.

What follows is the exact mobile contract the frontend should implement to connect Canvas.

## Required frontend env

- `EXPO_PUBLIC_SUPABASE_URL`
- `EXPO_PUBLIC_SUPABASE_ANON_KEY`
- `EXPO_PUBLIC_CANVAS_REDIRECT_URL`

`EXPO_PUBLIC_CANVAS_REDIRECT_URL` must match `CANVAS_REDIRECT_URI` on the backend and should point to the deployed `canvas-oauth-callback` function.

Example:

```text
https://<project-ref>.supabase.co/functions/v1/canvas-oauth-callback
```

## Expected flow in Expo

1. User signs in with Supabase Auth.
2. User enters their Canvas domain, for example `school.instructure.com`.
3. App calls `canvas-oauth-start` with the user session JWT.
4. App receives `authorizeUrl`.
5. App opens `authorizeUrl` in the system browser with `WebBrowser.openAuthSessionAsync(...)`.
6. Canvas redirects to the hosted callback URL.
7. Backend stores tokens and returns success text.
8. App calls `canvas-sync` after browser close to pull first data set.

## Example service code

```ts
import * as WebBrowser from 'expo-web-browser';
import { supabase } from './supabase';

export async function connectCanvas(canvasDomain: string) {
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;

  if (!accessToken) {
    throw new Error('User session missing');
  }

  const startResponse = await fetch(
    `${process.env.EXPO_PUBLIC_SUPABASE_URL}/functions/v1/canvas-oauth-start`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ canvasDomain }),
    },
  );

  if (!startResponse.ok) {
    throw new Error(await startResponse.text());
  }

  const { authorizeUrl } = await startResponse.json();
  await WebBrowser.openAuthSessionAsync(authorizeUrl);

  const syncResponse = await fetch(
    `${process.env.EXPO_PUBLIC_SUPABASE_URL}/functions/v1/canvas-sync`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  );

  if (!syncResponse.ok) {
    throw new Error(await syncResponse.text());
  }

  return await syncResponse.json();
}
```

## Frontend UX notes

- validate the Canvas domain before calling the backend
- show a loading state while the browser session is open
- after callback returns, immediately show `Syncing your classes...`
- if `canvas-sync` returns partial warnings, still show success with a softer message like `Most of your classes are ready. A few items are still syncing.`

## Trust-sensitive frontend behavior

- never tell the student Canvas is connected until `canvas-oauth-callback` succeeds
- never show `All caught up` until the first sync finishes
- if sync status is `partial`, do not hide the warning, surface it in a calm way
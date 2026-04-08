import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

import {
  type CalendarFeedConnectionRecord,
  runCalendarFeedSyncForConnection,
} from "../shared/calendar-feed.ts";
import { getEnv, requireEnv } from "../shared/env.ts";
import { createSyncRun, markSyncFailure, runCanvasSyncForConnection } from "../shared/sync.ts";

Deno.serve(async (request) => {
  try {
    const env = getEnv();
    const supabaseUrl = requireEnv(env.supabaseUrl, "SUPABASE_URL");
    const supabaseServiceRoleKey = requireEnv(env.supabaseServiceRoleKey, "SUPABASE_SERVICE_ROLE_KEY");
    const syncCronSecret = requireEnv(env.syncCronSecret, "SYNC_CRON_SECRET");

    if (request.headers.get("x-sync-secret") !== syncCronSecret) {
      return json({ error: "forbidden" }, 403);
    }

    const adminClient = createClient(supabaseUrl, supabaseServiceRoleKey);
    const body = request.method === "POST" ? await request.json().catch(() => ({})) : {};
    const parsedLimitCount = Number(body.limitCount ?? 10);
    const limitCount = Number.isFinite(parsedLimitCount) && parsedLimitCount > 0
      ? parsedLimitCount
      : 10;

    const { data: dueConnections, error: dueError } = await adminClient.rpc(
      "get_due_canvas_connections",
      { limit_count: limitCount },
    );

    if (dueError) {
      throw dueError;
    }

    const { data: dueCalendarConnections, error: dueCalendarError } = await adminClient.rpc(
      "get_due_calendar_feed_connections",
      { limit_count: limitCount },
    );

    if (dueCalendarError) {
      throw dueCalendarError;
    }

    const results = [];

    for (const connection of dueCalendarConnections ?? []) {
      try {
        const summary = await runCalendarFeedSyncForConnection({
          adminClient,
          connection: connection as CalendarFeedConnectionRecord,
          userId: connection.user_id,
        });

        results.push({
          connectionId: connection.id,
          connectionType: "calendar_feed",
          ok: true,
          ...summary,
        });
      } catch (error) {
        results.push({
          connectionId: connection.id,
          connectionType: "calendar_feed",
          ok: false,
          error: error instanceof Error ? error.message : "unknown error",
        });
      }
    }

    if ((dueConnections ?? []).length > 0) {
      requireEnv(env.canvasClientId, "CANVAS_CLIENT_ID");
      requireEnv(env.canvasClientSecret, "CANVAS_CLIENT_SECRET");
    }

    for (const connection of dueConnections ?? []) {
      const syncRunId = await createSyncRun(adminClient, connection.user_id, connection.id, "scheduled");

      try {
        const summary = await runCanvasSyncForConnection({
          adminClient,
          connection,
          syncRunId,
          userId: connection.user_id,
          triggerSource: "scheduled",
          env: {
            canvasClientId: env.canvasClientId,
            canvasClientSecret: env.canvasClientSecret,
          },
        });

        results.push({
          connectionId: connection.id,
          connectionType: "canvas_api",
          ok: true,
          ...summary,
        });
      } catch (error) {
        await markSyncFailure(adminClient, connection.id, syncRunId, error);
        results.push({
          connectionId: connection.id,
          connectionType: "canvas_api",
          ok: false,
          error: error instanceof Error ? error.message : "unknown error",
        });
      }
    }

    return json({ ok: true, processed: results.length, results });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "unknown error" }, 500);
  }
});

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json",
    },
  });
}

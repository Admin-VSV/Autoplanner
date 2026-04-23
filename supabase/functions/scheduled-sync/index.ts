import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

import {
  type CalendarFeedConnectionRecord,
  runCalendarFeedSyncForConnection,
} from "../shared/calendar-feed.ts";
import { getEnv, requireEnv } from "../shared/env.ts";
import { createSyncRun, markSyncFailure, runCanvasSyncForConnection } from "../shared/sync.ts";

const DEFAULT_LIMIT_COUNT = 10;
const MAX_LIMIT_COUNT = 100;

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
    const limitCount = clampPositiveInteger(
      body.limitCount,
      DEFAULT_LIMIT_COUNT,
      MAX_LIMIT_COUNT,
    );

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

    for (const connection of dueConnections ?? []) {
      let syncRunId: string | null = null;

      try {
        syncRunId = await createSyncRun(adminClient, connection.user_id, connection.id, "scheduled");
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
        if (syncRunId) {
          await markSyncFailure(adminClient, connection.id, syncRunId, error);
        } else {
          await markConnectionFailure(adminClient, connection.id, error);
        }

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

function clampPositiveInteger(value: unknown, defaultValue: number, maxValue: number) {
  const parsed = Number(value ?? defaultValue);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    return defaultValue;
  }

  return Math.min(Math.floor(parsed), maxValue);
}

async function markConnectionFailure(adminClient: any, connectionId: string, error: unknown) {
  const message = error instanceof Error ? error.message : "unknown sync failure";

  await adminClient
    .from("canvas_connections")
    .update({
      sync_status: "error",
      last_sync_error_at: new Date().toISOString(),
      last_sync_error_message: message,
      next_sync_at: new Date(Date.now() + (10 * 60 * 1000)).toISOString(),
    })
    .eq("id", connectionId);
}

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json",
    },
  });
}

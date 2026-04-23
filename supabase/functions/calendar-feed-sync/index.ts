import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

import { buildCorsPreflightResponse, corsHeaders } from "../shared/cors.ts";
import { isCanvasHost } from "../shared/canvas-domain.ts";
import {
  type CalendarFeedConnectionRecord,
  runCalendarFeedSyncForConnection,
} from "../shared/calendar-feed.ts";
import { getEnv, requireEnv } from "../shared/env.ts";

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return buildCorsPreflightResponse();
  }

  try {
    const authHeader = request.headers.get("Authorization");
    if (!authHeader) {
      return json({ error: "missing authorization" }, 401);
    }

    const env = getEnv();
    const supabaseUrl = requireEnv(env.supabaseUrl, "SUPABASE_URL");
    const supabaseAnonKey = requireEnv(env.supabaseAnonKey, "SUPABASE_ANON_KEY");
    const supabaseServiceRoleKey = requireEnv(env.supabaseServiceRoleKey, "SUPABASE_SERVICE_ROLE_KEY");

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: {
        headers: {
          Authorization: authHeader,
        },
      },
    });

    const adminClient = createClient(supabaseUrl, supabaseServiceRoleKey);

    const {
      data: { user },
      error: userError,
    } = await userClient.auth.getUser();

    if (userError || !user) {
      return json({ error: "unauthorized" }, 401);
    }

    const body = await request.json().catch(() => ({}));
    const feedUrl = String(body.feedUrl ?? "").trim();

    if (!feedUrl) {
      return json({ error: "feedUrl is required" }, 400);
    }

    if (!isValidCanvasFeedUrl(feedUrl)) {
      return json(
        {
          error:
            "invalid Canvas calendar feed URL. Use your personal .ics link from your school.instructure.com account",
        },
        400,
      );
    }

    const { data: connection, error: connectionError } = await adminClient
      .from("calendar_feed_connections")
      .upsert({
        user_id: user.id,
        feed_url: feedUrl,
        provider: "canvas_calendar",
        is_active: true,
      }, { onConflict: "user_id" })
      .select("id,user_id,feed_url")
      .single();

    if (connectionError || !connection) {
      throw connectionError ?? new Error("could not upsert calendar feed connection");
    }

    const summary = await runCalendarFeedSyncForConnection({
      adminClient,
      connection: connection as CalendarFeedConnectionRecord,
      userId: user.id,
    });

    return json({ ok: true, ...summary });
  } catch (error) {
    return json(
      { error: error instanceof Error ? error.message : "unknown error" },
      500,
    );
  }
});

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...corsHeaders,
    },
  });
}

function isValidCanvasFeedUrl(feedUrl: string) {
  try {
    const url = new URL(feedUrl);
    return (
      (url.protocol === "https:" || url.protocol === "http:") &&
      isCanvasHost(url.hostname) &&
      /\/feeds\/calendars\/.+\.ics(\?.*)?$/i.test(url.pathname + url.search)
    );
  } catch {
    return false;
  }
}

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

import { buildCorsPreflightResponse, corsHeaders } from "../shared/cors.ts";
import { getEnv, requireEnv } from "../shared/env.ts";
import { buildStudyPlannerSnapshotPayload } from "../shared/studyplanner.ts";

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

    const payload = await buildStudyPlannerSnapshotPayload({
      adminClient,
      userId: user.id,
    });

    return json({
      assignments: payload.assignments,
      reminderHistory: payload.reminderHistory,
      dailyPushCount: payload.dailyPushCount,
      maxDailyPushes: payload.maxDailyPushes,
      lastSyncAt: payload.lastSyncAt,
      canvasDomain: payload.canvasDomain,
      syncStatus: payload.syncStatus,
      lastSyncErrorMessage: payload.lastSyncErrorMessage,
      nextSyncAt: payload.nextSyncAt,
      snapshot: payload.snapshot,
    });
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

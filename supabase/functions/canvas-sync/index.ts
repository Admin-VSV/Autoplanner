import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

import { buildCorsPreflightResponse, corsHeaders } from "../shared/cors.ts";
import { getEnv, requireEnv } from "../shared/env.ts";
import { createSyncRun, markSyncFailure, runCanvasSyncForConnection } from "../shared/sync.ts";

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
    requireEnv(env.canvasClientId, "CANVAS_CLIENT_ID");
    requireEnv(env.canvasClientSecret, "CANVAS_CLIENT_SECRET");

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

    const { data: connection, error: connectionError } = await adminClient
      .from("canvas_connections")
      .select("id, user_id, canvas_domain, access_token, refresh_token, token_expires_at")
      .eq("user_id", user.id)
      .eq("is_active", true)
      .maybeSingle();

    if (connectionError) {
      throw connectionError;
    }

    if (!connection) {
      return json({ error: "canvas connection not found" }, 404);
    }

    const syncRunId = await createSyncRun(adminClient, user.id, connection.id, "manual");

    try {
      const summary = await runCanvasSyncForConnection({
        adminClient,
        connection,
        syncRunId,
        userId: user.id,
        triggerSource: "manual",
        env: {
          canvasClientId: env.canvasClientId,
          canvasClientSecret: env.canvasClientSecret,
        },
      });

      return json({ ok: true, ...summary });
    } catch (error) {
      await markSyncFailure(adminClient, connection.id, syncRunId, error);
      throw error;
    }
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

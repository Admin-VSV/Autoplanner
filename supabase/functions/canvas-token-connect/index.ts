import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

import { normalizeCanvasDomain } from "../shared/canvas-domain.ts";
import { buildCorsPreflightResponse, corsHeaders } from "../shared/cors.ts";
import { fetchCanvasUserProfile } from "../shared/canvas.ts";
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

    const body = await request.json();
    const canvasDomain = normalizeCanvasDomain(String(body.canvasDomain ?? ""));
    const accessToken = String(body.accessToken ?? "").trim();

    if (!canvasDomain || !accessToken) {
      return json({ error: "Enter a valid Canvas domain and API access key" }, 400);
    }

    const profile = await fetchCanvasUserProfile(canvasDomain, accessToken);

    const { error: connectionError } = await adminClient
      .from("canvas_connections")
      .upsert({
        user_id: user.id,
        canvas_domain: canvasDomain,
        access_token: accessToken,
        refresh_token: null,
        token_expires_at: null,
        canvas_user_id: profile.id,
        is_active: true,
        auth_method: "personal_token",
        token_last_validated_at: new Date().toISOString(),
        next_sync_at: new Date().toISOString(),
        sync_status: "idle",
      }, { onConflict: "user_id" });

    if (connectionError) {
      throw connectionError;
    }

    const { error: profileError } = await adminClient
      .from("profiles")
      .upsert({
        user_id: user.id,
        display_name: profile.name ?? null,
      }, { onConflict: "user_id" });

    if (profileError) {
      throw profileError;
    }

    return json({ ok: true, canvasUserId: profile.id, name: profile.name ?? null });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "unknown error" }, 500);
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

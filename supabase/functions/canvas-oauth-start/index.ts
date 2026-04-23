import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

import { normalizeCanvasDomain } from "../shared/canvas-domain.ts";
import { buildCorsPreflightResponse, corsHeaders } from "../shared/cors.ts";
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
    requireEnv(env.canvasClientId, "CANVAS_CLIENT_ID");
    requireEnv(env.canvasRedirectUri, "CANVAS_REDIRECT_URI");

    const body = await request.json();
    const canvasDomain = normalizeCanvasDomain(String(body.canvasDomain ?? ""));
    const appRedirectUrl = typeof body.appRedirectUrl === "string"
      ? body.appRedirectUrl.trim()
      : "";

    if (!canvasDomain) {
      return json({ error: "Enter a valid Canvas domain like school.instructure.com" }, 400);
    }

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: {
        headers: {
          Authorization: authHeader,
        },
      },
    });

    const {
      data: { user },
      error: userError,
    } = await userClient.auth.getUser();

    if (userError || !user) {
      return json({ error: "unauthorized" }, 401);
    }

    const state = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + (15 * 60 * 1000)).toISOString();

    const { error: stateError } = await userClient
      .from("canvas_oauth_states")
      .insert({
        state,
        user_id: user.id,
        canvas_domain: canvasDomain,
        expires_at: expiresAt,
        app_redirect_url: appRedirectUrl || null,
      });

    if (stateError) {
      throw stateError;
    }

    const authorizeUrl = new URL(`https://${canvasDomain}/login/oauth2/auth`);
    authorizeUrl.searchParams.set("client_id", env.canvasClientId);
    authorizeUrl.searchParams.set("response_type", "code");
    authorizeUrl.searchParams.set("redirect_uri", env.canvasRedirectUri);
    authorizeUrl.searchParams.set("state", state);

    return json({ authorizeUrl: authorizeUrl.toString(), state });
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

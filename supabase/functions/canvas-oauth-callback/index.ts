import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

import { exchangeCanvasCode, mapTokenFields } from "../shared/canvas-auth.ts";
import { fetchCanvasUserProfile } from "../shared/canvas.ts";
import { getEnv, requireEnv } from "../shared/env.ts";

Deno.serve(async (request) => {
  try {
    const url = new URL(request.url);
    const code = url.searchParams.get("code") ?? "";
    const state = url.searchParams.get("state") ?? "";

    if (!code || !state) {
      return text("Missing Canvas OAuth code or state", 400);
    }

    const env = getEnv();
    const supabaseUrl = requireEnv(env.supabaseUrl, "SUPABASE_URL");
    const supabaseServiceRoleKey = requireEnv(env.supabaseServiceRoleKey, "SUPABASE_SERVICE_ROLE_KEY");
    const canvasClientId = requireEnv(env.canvasClientId, "CANVAS_CLIENT_ID");
    const canvasClientSecret = requireEnv(env.canvasClientSecret, "CANVAS_CLIENT_SECRET");
    const canvasRedirectUri = requireEnv(env.canvasRedirectUri, "CANVAS_REDIRECT_URI");

    const adminClient = createClient(supabaseUrl, supabaseServiceRoleKey);
    const { data: stateRows, error: stateError } = await adminClient
      .rpc("consume_canvas_oauth_state", { target_state: state });

    if (stateError) {
      throw stateError;
    }

    const oauthState = stateRows?.[0];
    if (!oauthState) {
      return text("Canvas OAuth state expired or invalid", 400);
    }

    const token = await exchangeCanvasCode({
      canvasDomain: oauthState.canvas_domain,
      code,
      clientId: canvasClientId,
      clientSecret: canvasClientSecret,
      redirectUri: canvasRedirectUri,
    });

    const profile = await fetchCanvasUserProfile(oauthState.canvas_domain, token.access_token);

    const { error: connectionError } = await adminClient
      .from("canvas_connections")
      .upsert({
        user_id: oauthState.user_id,
        canvas_domain: oauthState.canvas_domain,
        is_active: true,
        next_sync_at: new Date().toISOString(),
        sync_status: "idle",
        ...mapTokenFields({
          ...token,
          user: { id: profile.id, name: profile.name ?? undefined },
        }),
      }, { onConflict: "user_id" });

    if (connectionError) {
      throw connectionError;
    }

    const { error: profileError } = await adminClient
      .from("profiles")
      .upsert({
        user_id: oauthState.user_id,
        display_name: profile.name ?? null,
      }, { onConflict: "user_id" });

    if (profileError) {
      throw profileError;
    }

    if (oauthState.app_redirect_url) {
      const redirectUrl = new URL(oauthState.app_redirect_url);
      redirectUrl.searchParams.set("canvas", "success");
      return Response.redirect(redirectUrl.toString(), 302);
    }

    return text("Canvas connected successfully. You can return to Study Planner.");
  } catch (error) {
    return text(error instanceof Error ? error.message : "unknown error", 500);
  }
});

function text(message: string, status = 200) {
  return new Response(message, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
    },
  });
}

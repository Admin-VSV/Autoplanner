export type Env = {
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseServiceRoleKey: string;
  canvasClientId: string;
  canvasClientSecret: string;
  canvasRedirectUri: string;
  syncCronSecret: string;
  reminderCronSecret: string;
};

export function getEnv(): Env {
  return {
    supabaseUrl: Deno.env.get("SUPABASE_URL") ?? "",
    supabaseAnonKey: Deno.env.get("SUPABASE_ANON_KEY") ?? "",
    supabaseServiceRoleKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    canvasClientId: Deno.env.get("CANVAS_CLIENT_ID") ?? "",
    canvasClientSecret: Deno.env.get("CANVAS_CLIENT_SECRET") ?? "",
    canvasRedirectUri: Deno.env.get("CANVAS_REDIRECT_URI") ?? "",
    syncCronSecret: Deno.env.get("SYNC_CRON_SECRET") ?? "",
    reminderCronSecret: Deno.env.get("REMINDER_CRON_SECRET") ?? "",
  };
}

export function requireEnv(value: string, name: string): string {
  if (!value) {
    throw new Error(`missing environment variable: ${name}`);
  }

  return value;
}

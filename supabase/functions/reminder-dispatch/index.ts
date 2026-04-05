import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

import { getEnv, requireEnv } from "../shared/env.ts";

type ReminderCandidate = {
  user_id: string;
  assignment_id: string;
  device_push_token_id: string;
  expo_push_token: string;
  assignment_name: string;
  course_name: string;
  due_at: string | null;
  importance_score: number;
  priority: string;
  message: string;
};

Deno.serve(async (request) => {
  try {
    const env = getEnv();
    const supabaseUrl = requireEnv(env.supabaseUrl, "SUPABASE_URL");
    const supabaseServiceRoleKey = requireEnv(env.supabaseServiceRoleKey, "SUPABASE_SERVICE_ROLE_KEY");
    const reminderCronSecret = requireEnv(env.reminderCronSecret, "REMINDER_CRON_SECRET");

    if (request.headers.get("x-reminder-secret") !== reminderCronSecret) {
      return json({ error: "forbidden" }, 403);
    }

    const adminClient = createClient(supabaseUrl, supabaseServiceRoleKey);
    const { data: candidates, error } = await adminClient.rpc("get_due_reminder_candidates", {
      limit_count: 50,
    });

    if (error) {
      throw error;
    }

    const results = [];

    for (const candidate of (candidates ?? []) as ReminderCandidate[]) {
      try {
        const expoResponse = await fetch("https://exp.host/--/api/v2/push/send", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            to: candidate.expo_push_token,
            sound: "default",
            title: candidate.course_name,
            body: candidate.message,
            data: {
              assignmentId: candidate.assignment_id,
              importanceScore: candidate.importance_score,
              priority: candidate.priority,
            },
          }),
        });

        const providerBody = await expoResponse.text();

        if (!expoResponse.ok) {
          await logDelivery(adminClient, candidate, "failed", providerBody, null);
          results.push({ assignmentId: candidate.assignment_id, ok: false, error: providerBody });
          continue;
        }

        await logDelivery(adminClient, candidate, "sent", null, providerBody);
        await adminClient.rpc("mark_reminder_sent", {
          target_assignment_id: candidate.assignment_id,
        });

        results.push({ assignmentId: candidate.assignment_id, ok: true });
      } catch (sendError) {
        const message = sendError instanceof Error ? sendError.message : "unknown reminder send error";
        await logDelivery(adminClient, candidate, "failed", message, null);
        results.push({ assignmentId: candidate.assignment_id, ok: false, error: message });
      }
    }

    return json({ ok: true, processed: results.length, results });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "unknown error" }, 500);
  }
});

async function logDelivery(
  adminClient: any,
  candidate: ReminderCandidate,
  status: "sent" | "failed",
  errorMessage: string | null,
  providerMessageId: string | null,
) {
  await adminClient.from("reminder_deliveries").insert({
    user_id: candidate.user_id,
    assignment_id: candidate.assignment_id,
    device_push_token_id: candidate.device_push_token_id,
    channel: "push",
    priority: candidate.priority,
    status,
    message: candidate.message,
    error_message: errorMessage,
    provider_message_id: providerMessageId,
    sent_at: status === "sent" ? new Date().toISOString() : null,
  });
}

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json",
    },
  });
}

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

import { getEnv, requireEnv } from "../shared/env.ts";
import { buildStudyPlannerSnapshotPayload } from "../shared/studyplanner.ts";

type DevicePushTokenRow = {
  id: string;
  user_id: string;
  expo_push_token: string;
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
    const { data: deviceTokens, error: deviceTokenError } = await adminClient
      .from("device_push_tokens")
      .select("id,user_id,expo_push_token")
      .eq("is_active", true)
      .returns<DevicePushTokenRow[]>();

    if (deviceTokenError) {
      throw deviceTokenError;
    }

    const tokensByUser = new Map<string, DevicePushTokenRow[]>();
    for (const token of deviceTokens ?? []) {
      const nextList = tokensByUser.get(token.user_id) ?? [];
      nextList.push(token);
      tokensByUser.set(token.user_id, nextList);
    }

    const results = [];

    for (const [userId, userTokens] of tokensByUser.entries()) {
      const payload = await buildStudyPlannerSnapshotPayload({
        adminClient,
        userId,
      });

      if (payload.snapshot.reminders.length === 0) {
        continue;
      }

      for (const reminder of payload.snapshot.reminders) {
        let sentToAtLeastOneDevice = false;

        for (const token of userTokens) {
          try {
            const expoResponse = await fetch("https://exp.host/--/api/v2/push/send", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                to: token.expo_push_token,
                sound: "default",
                title: reminder.courseName,
                body: reminder.message,
                data: {
                  assignmentId: reminder.assignmentId,
                  courseId: reminder.courseId,
                  priority: reminder.priority,
                  importanceScore: reminder.importanceScore,
                  explanation: reminder.explanation,
                },
              }),
            });

            const providerBody = await expoResponse.text();

            if (!expoResponse.ok) {
              await logDelivery(adminClient, {
                userId,
                assignmentId: reminder.assignmentId,
                devicePushTokenId: token.id,
                priority: reminder.priority,
                message: reminder.message,
                status: "failed",
                errorMessage: providerBody,
                providerMessageId: null,
              });

              results.push({ assignmentId: reminder.assignmentId, ok: false, error: providerBody });
              continue;
            }

            await logDelivery(adminClient, {
              userId,
              assignmentId: reminder.assignmentId,
              devicePushTokenId: token.id,
              priority: reminder.priority,
              message: reminder.message,
              status: "sent",
              errorMessage: null,
              providerMessageId: providerBody,
            });

            sentToAtLeastOneDevice = true;
            results.push({ assignmentId: reminder.assignmentId, ok: true });
          } catch (sendError) {
            const message = sendError instanceof Error ? sendError.message : "unknown reminder send error";
            await logDelivery(adminClient, {
              userId,
              assignmentId: reminder.assignmentId,
              devicePushTokenId: token.id,
              priority: reminder.priority,
              message: reminder.message,
              status: "failed",
              errorMessage: message,
              providerMessageId: null,
            });

            results.push({ assignmentId: reminder.assignmentId, ok: false, error: message });
          }
        }

        if (sentToAtLeastOneDevice) {
          await adminClient.rpc("mark_reminder_sent", {
            target_assignment_id: reminder.assignmentId,
          });
        }
      }
    }

    return json({ ok: true, processed: results.length, results });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "unknown error" }, 500);
  }
});

async function logDelivery(
  adminClient: any,
  params: {
    userId: string;
    assignmentId: string;
    devicePushTokenId: string;
    priority: "critical" | "high" | "medium";
    message: string;
    status: "sent" | "failed";
    errorMessage: string | null;
    providerMessageId: string | null;
  },
) {
  await adminClient.from("reminder_deliveries").insert({
    user_id: params.userId,
    assignment_id: params.assignmentId,
    device_push_token_id: params.devicePushTokenId,
    channel: "push",
    priority: params.priority,
    status: params.status,
    message: params.message,
    error_message: params.errorMessage,
    provider_message_id: params.providerMessageId,
    sent_at: params.status === "sent" ? new Date().toISOString() : null,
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

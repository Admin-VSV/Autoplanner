import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

import { getEnv, requireEnv } from "../shared/env.ts";
import { buildStudyPlannerSnapshotPayload } from "../shared/studyplanner.ts";

type DevicePushTokenRow = {
  id: string;
  user_id: string;
  expo_push_token: string;
};

type ReminderUserRow = {
  user_id: string;
};

const DEFAULT_USER_LIMIT = 100;
const MAX_USER_LIMIT = 500;
const DEFAULT_PUSH_LIMIT = 500;
const MAX_PUSH_LIMIT = 500;
const MAX_RESULT_DETAILS = 100;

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
    const body = request.method === "POST" ? await request.json().catch(() => ({})) : {};
    const limitUsers = clampPositiveInteger(body.limitUsers, DEFAULT_USER_LIMIT, MAX_USER_LIMIT);
    const maxPushes = clampPositiveInteger(body.maxPushes, DEFAULT_PUSH_LIMIT, MAX_PUSH_LIMIT);
    const shardCount = clampPositiveInteger(body.shardCount, 1, 4096);
    const shardIndex = clampInteger(body.shardIndex, 0, Math.max(0, shardCount - 1));
    const cursorUserId = typeof body.cursorUserId === "string" && body.cursorUserId.trim()
      ? body.cursorUserId.trim()
      : null;

    const { data: reminderUsers, error: reminderUsersError } = await adminClient.rpc(
      "get_active_reminder_user_batch",
      {
        limit_count: limitUsers,
        cursor_user_id: cursorUserId,
        shard_count: shardCount,
        shard_index: shardIndex,
      },
    );

    if (reminderUsersError) {
      throw reminderUsersError;
    }

    const userIds = ((reminderUsers ?? []) as ReminderUserRow[])
      .map((row) => row.user_id)
      .filter(Boolean);

    if (userIds.length === 0) {
      return json({
        ok: true,
        processedUsers: 0,
        attemptedPushes: 0,
        nextCursorUserId: null,
        shardCount,
        shardIndex,
        stoppedEarly: false,
        results: [],
      });
    }

    const { data: deviceTokens, error: deviceTokenError } = await adminClient
      .from("device_push_tokens")
      .select("id,user_id,expo_push_token")
      .eq("is_active", true)
      .in("user_id", userIds)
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

    const results: Array<Record<string, unknown>> = [];
    let attemptedPushes = 0;
    let sentPushes = 0;
    let failedPushes = 0;
    let stoppedEarly = false;

    for (const userId of userIds) {
      if (attemptedPushes >= maxPushes) {
        stoppedEarly = true;
        break;
      }

      const userTokens = tokensByUser.get(userId) ?? [];
      if (userTokens.length === 0) {
        continue;
      }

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
          if (attemptedPushes >= maxPushes) {
            stoppedEarly = true;
            break;
          }

          attemptedPushes += 1;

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

              failedPushes += 1;
              pushResult(results, {
                userId,
                assignmentId: reminder.assignmentId,
                ok: false,
                error: providerBody,
              });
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
            sentPushes += 1;
            pushResult(results, { userId, assignmentId: reminder.assignmentId, ok: true });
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

            failedPushes += 1;
            pushResult(results, {
              userId,
              assignmentId: reminder.assignmentId,
              ok: false,
              error: message,
            });
          }
        }

        if (sentToAtLeastOneDevice) {
          await adminClient.rpc("mark_reminder_sent", {
            target_assignment_id: reminder.assignmentId,
          });
        }

        if (stoppedEarly) {
          break;
        }
      }
    }

    return json({
      ok: true,
      processedUsers: userIds.length,
      attemptedPushes,
      sentPushes,
      failedPushes,
      nextCursorUserId: userIds[userIds.length - 1] ?? null,
      shardCount,
      shardIndex,
      stoppedEarly,
      results,
    });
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

function clampInteger(value: unknown, defaultValue: number, maxValue: number) {
  const parsed = Number(value ?? defaultValue);

  if (!Number.isFinite(parsed)) {
    return defaultValue;
  }

  return Math.min(Math.max(Math.floor(parsed), 0), maxValue);
}

function pushResult(results: Array<Record<string, unknown>>, result: Record<string, unknown>) {
  if (results.length < MAX_RESULT_DETAILS) {
    results.push(result);
  }
}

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

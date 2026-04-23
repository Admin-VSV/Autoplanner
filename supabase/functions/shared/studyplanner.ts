import { createStudyPlannerSnapshot } from "../../../studyplanner/service.ts";
import type {
  ManualOverrideState,
  ReminderHistoryEntry,
  StudyPlannerAssignment,
} from "../../../studyplanner/recommendation-engine.ts";

type AssignmentRow = {
  id: string;
  course_id: string;
  course_name: string;
  name: string;
  due_at: string | null;
  points_possible: number | null;
  canvas_submission_state: string | null;
  override_status: string | null;
  missing: boolean | null;
};

type AssignmentMetadataRow = {
  id: string;
  html_url: string | null;
};

type ReminderDeliveryRow = {
  assignment_id: string;
  sent_at: string | null;
  priority: string;
};

type ReminderPreferenceRow = {
  reminders_enabled: boolean;
  max_daily_reminders: number;
};

type CanvasConnectionSummaryRow = {
  canvas_domain: string;
  last_synced_at: string | null;
  sync_status: string;
  last_sync_error_message: string | null;
  next_sync_at: string | null;
};

export type StudyPlannerSnapshotPayload = {
  assignments: StudyPlannerAssignment[];
  reminderHistory: ReminderHistoryEntry[];
  dailyPushCount: number;
  maxDailyPushes: number;
  lastSyncAt: string | null;
  canvasDomain: string | null;
  syncStatus: string | null;
  lastSyncErrorMessage: string | null;
  nextSyncAt: string | null;
  snapshot: ReturnType<typeof createStudyPlannerSnapshot>;
};

export async function buildStudyPlannerSnapshotPayload(params: {
  adminClient: any;
  userId: string;
  now?: Date;
}): Promise<StudyPlannerSnapshotPayload> {
  const now = params.now ?? new Date();
  await ensureReminderPreferences(params.adminClient, params.userId);
  const [
    assignments,
    reminderHistory,
    dailyPushCount,
    reminderPreferences,
    connectionSummary,
  ] = await Promise.all([
    loadRecommendationAssignments(params.adminClient, params.userId),
    loadReminderHistory(params.adminClient, params.userId),
    loadDailyPushCount(params.adminClient, params.userId, now),
    loadReminderPreferences(params.adminClient, params.userId),
    loadCanvasConnectionSummary(params.adminClient, params.userId),
  ]);

  const maxDailyPushes = reminderPreferences?.reminders_enabled === false
    ? 0
    : reminderPreferences?.max_daily_reminders ?? 2;

  const snapshot = createStudyPlannerSnapshot(assignments, {
    now,
    lastSyncAt: connectionSummary?.last_synced_at ?? null,
    reminderHistory,
    dailyPushCount,
    maxDailyPushes,
  });

  return {
    assignments,
    reminderHistory,
    dailyPushCount,
    maxDailyPushes,
    lastSyncAt: connectionSummary?.last_synced_at ?? null,
    canvasDomain: connectionSummary?.canvas_domain ?? null,
    syncStatus: connectionSummary?.sync_status ?? null,
    lastSyncErrorMessage: connectionSummary?.last_sync_error_message ?? null,
    nextSyncAt: connectionSummary?.next_sync_at ?? null,
    snapshot,
  };
}

async function ensureReminderPreferences(adminClient: any, userId: string) {
  const { error } = await adminClient
    .from("reminder_preferences")
    .upsert({
      user_id: userId,
      reminders_enabled: true,
      preferred_channel: "push",
      max_daily_reminders: 2,
    }, { onConflict: "user_id", ignoreDuplicates: true });

  if (error) {
    throw error;
  }
}

async function loadRecommendationAssignments(
  adminClient: any,
  userId: string,
): Promise<StudyPlannerAssignment[]> {
  const { data, error } = await adminClient
    .from("dashboard_assignment_candidates")
    .select(
      "id,course_id,course_name,name,due_at,points_possible,canvas_submission_state,override_status,missing",
    )
    .eq("user_id", userId)
    .eq("is_actionable", true)
    .order("due_at", { ascending: true, nullsFirst: false })
    .limit(200);

  if (error) {
    throw error;
  }

  const rows = (data ?? []) as AssignmentRow[];
  if (rows.length === 0) {
    return [];
  }

  const { data: metadataData, error: metadataError } = await adminClient
    .from("assignments")
    .select("id,html_url")
    .in("id", rows.map((row) => row.id));

  if (metadataError) {
    throw metadataError;
  }

  const metadataRows = (metadataData ?? []) as AssignmentMetadataRow[];
  const metadataById = new Map<string, AssignmentMetadataRow>(
    metadataRows.map((row) => [row.id, row]),
  );

  return rows.map((row) => mapAssignmentRow(row, metadataById.get(row.id)));
}

async function loadReminderHistory(adminClient: any, userId: string): Promise<ReminderHistoryEntry[]> {
  const { data, error } = await adminClient
    .from("reminder_deliveries")
    .select("assignment_id,sent_at,priority")
    .eq("user_id", userId)
    .eq("status", "sent")
    .not("sent_at", "is", null)
    .order("sent_at", { ascending: false, nullsFirst: false })
    .limit(25);

  if (error) {
    throw error;
  }

  return ((data ?? []) as ReminderDeliveryRow[])
    .map((row) => {
      if (!row.sent_at) {
        return null;
      }

      if (row.priority !== "critical" && row.priority !== "high" && row.priority !== "medium") {
        return null;
      }

      return {
        assignmentId: row.assignment_id,
        sentAt: row.sent_at,
        priority: row.priority,
      } satisfies ReminderHistoryEntry;
    })
    .filter((row): row is ReminderHistoryEntry => row !== null);
}

async function loadDailyPushCount(adminClient: any, userId: string, now: Date) {
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const dayEnd = new Date(dayStart.getTime() + (24 * 60 * 60 * 1000));

  const { count, error } = await adminClient
    .from("reminder_deliveries")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("status", "sent")
    .gte("sent_at", dayStart.toISOString())
    .lt("sent_at", dayEnd.toISOString());

  if (error) {
    throw error;
  }

  return count ?? 0;
}

async function loadReminderPreferences(
  adminClient: any,
  userId: string,
): Promise<ReminderPreferenceRow | null> {
  const { data, error } = await adminClient
    .from("reminder_preferences")
    .select("reminders_enabled,max_daily_reminders")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data as ReminderPreferenceRow | null;
}

async function loadCanvasConnectionSummary(
  adminClient: any,
  userId: string,
): Promise<CanvasConnectionSummaryRow | null> {
  const { data, error } = await adminClient
    .from("canvas_connections")
    .select("canvas_domain,last_synced_at,sync_status,last_sync_error_message,next_sync_at")
    .eq("user_id", userId)
    .eq("is_active", true)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data as CanvasConnectionSummaryRow | null;
}

function mapAssignmentRow(
  row: AssignmentRow,
  metadata?: AssignmentMetadataRow,
): StudyPlannerAssignment {
  return {
    assignmentId: row.id,
    courseId: row.course_id,
    courseName: row.course_name,
    title: row.name,
    dueAt: row.due_at,
    pointsPossible: row.points_possible,
    submissionState: mapSubmissionState(row.canvas_submission_state),
    manualOverrideState: mapOverrideState(row.override_status),
    missing: row.missing ?? false,
    sourceType: "canvas_api",
    confidenceLevel: "high",
    canvasUrl: metadata?.html_url ?? null,
  };
}

function mapSubmissionState(value: string | null): StudyPlannerAssignment["submissionState"] {
  if (value === "submitted" || value === "graded" || value === "missing") {
    return value;
  }

  if (value === "not_submitted") {
    return "not_submitted";
  }

  return "unknown";
}

function mapOverrideState(value: string | null): ManualOverrideState {
  if (value === "done" || value === "already_submitted") {
    return value;
  }

  if (value === "snoozed") {
    return "dismissed_today";
  }

  return null;
}

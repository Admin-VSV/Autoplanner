import type {
  ReminderPriority,
  StudyPlannerAssignment,
} from "../studyplanner/recommendation-engine";

export type DashboardFeedRow = {
  id: string;
  course_id: string;
  course_name: string;
  name: string;
  due_at: string | null;
  points_possible: number | null;
  canvas_submission_state: string | null;
  override_status: string | null;
  missing: boolean | null;
  computed_importance_score: number;
  recommendation_reason: string | null;
};

export type CanvasConnectionStatusRow = {
  last_synced_at: string | null;
  sync_status: "idle" | "syncing" | "error" | null;
  last_sync_error_message: string | null;
  next_sync_at: string | null;
};

export type CanvasConnectionDetailsRow = CanvasConnectionStatusRow & {
  canvas_domain: string | null;
};

export type ReminderPreferenceRow = {
  reminders_enabled: boolean;
  preferred_channel?: "push" | "email" | null;
  quiet_hours_start?: string | null;
  quiet_hours_end?: string | null;
  max_daily_reminders: number;
};

export type ReminderDeliveryRow = {
  assignment_id: string;
  priority: "critical" | "high" | "medium" | string;
  sent_at: string | null;
};

export type ProfileRow = {
  display_name: string | null;
};

export type ReminderPreferences = {
  remindersEnabled: boolean;
  preferredChannel: "push" | "email";
  quietHoursStart: string | null;
  quietHoursEnd: string | null;
  maxDailyReminders: number;
};

export type ReminderPreferencesUpdate = ReminderPreferences;

export type StudyPlannerSnapshotResponse = {
  assignments: StudyPlannerAssignment[];
  reminderHistory: Array<{
    assignmentId: string;
    sentAt: string;
    priority: ReminderPriority;
  }>;
  dailyPushCount: number;
  maxDailyPushes: number;
  lastSyncAt: string | null;
  canvasDomain: string | null;
  syncStatus: string | null;
  lastSyncErrorMessage: string | null;
  nextSyncAt: string | null;
};

import type {
  ReminderPriority,
  StudyPlannerAssignment,
} from "../studyplanner/recommendation-engine";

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

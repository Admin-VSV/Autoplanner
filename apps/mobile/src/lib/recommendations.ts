import { createStudyPilotSnapshot, type StudyPilotServiceResult } from "../../../../studypilot/service";
import type { StudyPilotAssignment } from "../../../../studypilot/recommendation-engine";

import type { DashboardAssignmentRecord } from "./types";

export function normalizeAssignments(records: DashboardAssignmentRecord[]): StudyPilotAssignment[] {
  return records.map((record) => ({
    assignmentId: record.id,
    courseId: record.course_id,
    courseName: record.course_name,
    title: record.name,
    dueAt: record.due_at,
    pointsPossible: record.points_possible,
    submissionState: toSubmissionState(record.canvas_submission_state, record.missing),
    manualOverrideState: toManualOverrideState(record.override_status),
    missing: record.missing,
  }));
}

export function buildSnapshot(
  records: DashboardAssignmentRecord[],
  lastSyncAt: string | null,
): StudyPilotServiceResult {
  return createStudyPilotSnapshot(normalizeAssignments(records), {
    now: new Date(),
    lastSyncAt,
    dailyPushCount: 0,
    maxDailyPushes: 2,
  });
}

function toSubmissionState(
  value: string | null,
  missing: boolean,
): StudyPilotAssignment["submissionState"] {
  if (missing) {
    return "missing";
  }

  if (value === "submitted" || value === "graded") {
    return value;
  }

  return "not_submitted";
}

function toManualOverrideState(
  value: string | null,
): StudyPilotAssignment["manualOverrideState"] {
  if (value === "done" || value === "already_submitted") {
    return value;
  }

  return null;
}

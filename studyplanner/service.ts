import {
  buildReminderCandidates,
  buildTopThree,
  getSyncFreshness,
  rankAssignments,
  type RankedAssignment,
  type ReminderCandidate,
  type ReminderContext,
  type StudyPlannerAssignment,
} from "./recommendation-engine.ts";

export interface StudyPlannerServiceResult {
  rankedAssignments: RankedAssignment[];
  topThree: RankedAssignment[];
  reminders: ReminderCandidate[];
  meta: {
    activeAssignmentCount: number;
    syncFreshness: "fresh" | "warning" | "stale" | "very_stale";
    lastSyncAt: string | null;
    generatedAt: string;
    dailyPushCount: number;
    maxDailyPushes: number;
  };
  emptyState: {
    title: string;
    detail: string;
  } | null;
}

export function createStudyPlannerSnapshot(
  assignments: StudyPlannerAssignment[],
  context: ReminderContext = {},
): StudyPlannerServiceResult {
  const now = context.now ?? new Date();
  const rankedAssignments = rankAssignments(assignments, context);
  const topThree = buildTopThree(assignments, context);
  const reminders = buildReminderCandidates(assignments, context);
  const syncFreshness = getSyncFreshness(context.lastSyncAt, now);
  const lastSyncAt = context.lastSyncAt ?? null;
  const dailyPushCount = context.dailyPushCount ?? 0;
  const maxDailyPushes = context.maxDailyPushes ?? 2;

  return {
    rankedAssignments,
    topThree,
    reminders,
    meta: {
      activeAssignmentCount: rankedAssignments.length,
      syncFreshness,
      lastSyncAt,
      generatedAt: now.toISOString(),
      dailyPushCount,
      maxDailyPushes,
    },
    emptyState: buildEmptyState(rankedAssignments, syncFreshness),
  };
}

function buildEmptyState(
  rankedAssignments: RankedAssignment[],
  syncFreshness: StudyPlannerServiceResult["meta"]["syncFreshness"],
): StudyPlannerServiceResult["emptyState"] {
  if (rankedAssignments.length > 0) {
    return null;
  }

  if (syncFreshness === "stale" || syncFreshness === "very_stale") {
    return {
      title: "Recommendations may be outdated",
      detail: "Sync Canvas again to refresh what matters most right now.",
    };
  }

  return {
    title: "You're in good shape right now",
    detail: "There is no strong assignment recommendation at the moment.",
  };
}

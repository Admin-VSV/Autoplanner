import { describe, expect, test } from "bun:test";

import {
  buildTopThree,
  buildReminderCandidates,
  computeRecommendationDetails,
  classifyAssignmentState,
  getSyncFreshness,
  type StudyPlannerAssignment,
} from "./recommendation-engine";
import {
  balancedStudentAssignments,
  fixtureNow,
  recentReminderHistory,
} from "./fixtures";

const NOW = new Date("2026-04-05T10:00:00-07:00");

function hoursFromNow(hours: number): string {
  return new Date(NOW.getTime() + hours * 60 * 60 * 1000).toISOString();
}

function assignment(
  overrides: Partial<StudyPlannerAssignment>,
): StudyPlannerAssignment {
  return {
    assignmentId: "a1",
    courseId: "c1",
    courseName: "Math",
    title: "Default assignment",
    dueAt: hoursFromNow(24),
    pointsPossible: 10,
    submissionState: "not_submitted",
    ...overrides,
  };
}

describe("classifyAssignmentState", () => {
  test("treats submitted work as submitted", () => {
    expect(
      classifyAssignmentState(
        assignment({ submissionState: "submitted" }),
        NOW,
      ),
    ).toBe("submitted");
  });

  test("treats manual completion as completed_manually", () => {
    expect(
      classifyAssignmentState(
        assignment({ manualOverrideState: "already_submitted" }),
        NOW,
      ),
    ).toBe("completed_manually");
  });

  test("flags missing assignments before due-date buckets", () => {
    expect(
      classifyAssignmentState(
        assignment({ missing: true, dueAt: hoursFromNow(48) }),
        NOW,
      ),
    ).toBe("missing");
  });
});

describe("buildTopThree", () => {
  test("never recommends submitted assignments", () => {
    const topThree = buildTopThree(
      [
        assignment({
          assignmentId: "submitted",
          title: "Science worksheet",
          submissionState: "submitted",
        }),
        assignment({
          assignmentId: "live",
          title: "Math quiz",
          dueAt: hoursFromNow(6),
        }),
      ],
      { now: NOW, lastSyncAt: NOW.toISOString() },
    );

    expect(topThree.map((item) => item.assignmentId)).toEqual(["live"]);
  });

  test("prioritizes a quick win when one exists", () => {
    const topThree = buildTopThree(
      [
        assignment({
          assignmentId: "essay",
          courseId: "eng",
          courseName: "English",
          title: "Final essay",
          dueAt: hoursFromNow(12),
          pointsPossible: 50,
        }),
        assignment({
          assignmentId: "quiz",
          courseId: "math",
          courseName: "Math",
          title: "Unit quiz",
          dueAt: hoursFromNow(8),
          pointsPossible: 10,
        }),
        assignment({
          assignmentId: "history",
          courseId: "hist",
          courseName: "History",
          title: "Reading notes",
          dueAt: hoursFromNow(60),
          pointsPossible: 15,
        }),
      ],
      { now: NOW, lastSyncAt: NOW.toISOString() },
    );

    expect(topThree[0]?.assignmentId).toBe("quiz");
    expect(topThree[0]?.bucket).toBe("quick_win");
  });

  test("lets high-impact work outrank tiny future tasks", () => {
    const topThree = buildTopThree(
      [
        assignment({
          assignmentId: "tiny",
          courseId: "math",
          title: "Math worksheet",
          dueAt: hoursFromNow(20),
          pointsPossible: 5,
        }),
        assignment({
          assignmentId: "big",
          courseId: "eng",
          courseName: "English",
          title: "Research essay",
          dueAt: hoursFromNow(60),
          pointsPossible: 100,
        }),
        assignment({
          assignmentId: "third",
          courseId: "sci",
          courseName: "Science",
          title: "Lab reflection",
          dueAt: hoursFromNow(30),
          pointsPossible: 15,
        }),
      ],
      { now: NOW, lastSyncAt: NOW.toISOString() },
    );

    expect(topThree.some((item) => item.assignmentId === "big")).toBe(true);
    expect(topThree.find((item) => item.assignmentId === "big")?.bucket).toBe(
      "grade_boost",
    );
  });

  test("respects manual overrides immediately", () => {
    const topThree = buildTopThree(
      [
        assignment({
          assignmentId: "hidden",
          title: "Biology quiz",
          manualOverrideState: "already_submitted",
        }),
        assignment({
          assignmentId: "visible",
          courseId: "eng",
          courseName: "English",
          title: "Reading quiz",
          dueAt: hoursFromNow(4),
        }),
      ],
      { now: NOW, lastSyncAt: NOW.toISOString() },
    );

    expect(topThree.map((item) => item.assignmentId)).toEqual(["visible"]);
  });

  test("softens explanation wording when sync is very stale", () => {
    const topThree = buildTopThree(
      [
        assignment({
          assignmentId: "stale",
          title: "History quiz",
          dueAt: hoursFromNow(6),
        }),
      ],
      {
        now: NOW,
        lastSyncAt: new Date(NOW.getTime() - 60 * 60 * 1000 * 72).toISOString(),
      },
    );

    expect(topThree[0]?.explanation.startsWith("Based on your last sync,")).toBe(
      true,
    );
  });

  test("makes missing high-point work sound more specific", () => {
    const details = computeRecommendationDetails(
      assignment({
        title: "Research essay",
        dueAt: hoursFromNow(-6),
        pointsPossible: 100,
        submissionState: "missing",
        missing: true,
      }),
      { now: NOW, lastSyncAt: NOW.toISOString() },
    );

    expect(details.explanation).toBe(
      "Why this matters: it may already be missing and it could hit your grade hard.",
    );
  });

  test("still recommends upcoming Canvas feed work when point values are unknown", () => {
    const topThree = buildTopThree(
      [
        assignment({
          assignmentId: "calendar-soon",
          courseId: "math",
          courseName: "Math",
          title: "Canvas calendar worksheet",
          dueAt: hoursFromNow(96),
          pointsPossible: null,
          sourceType: "calendar_feed",
          confidenceLevel: "medium",
        }),
        assignment({
          assignmentId: "calendar-later",
          courseId: "eng",
          courseName: "English",
          title: "Canvas calendar essay checkpoint",
          dueAt: hoursFromNow(180),
          pointsPossible: null,
          sourceType: "calendar_feed",
          confidenceLevel: "medium",
        }),
      ],
      { now: NOW, lastSyncAt: NOW.toISOString() },
    );

    expect(topThree.map((item) => item.assignmentId)).toContain("calendar-soon");
    expect(topThree.length).toBeGreaterThan(0);
  });

  test("calls out quick wins more clearly for near-term work", () => {
    const details = computeRecommendationDetails(
      assignment({
        title: "Unit quiz",
        dueAt: hoursFromNow(8),
        pointsPossible: 10,
      }),
      { now: NOW, lastSyncAt: NOW.toISOString() },
    );

    expect(details.explanation).toBe(
      "Why this matters: it's due tomorrow and looks like a quick win.",
    );
  });

  test("explains high-point due-soon work more clearly", () => {
    const details = computeRecommendationDetails(
      assignment({
        title: "Final essay",
        dueAt: hoursFromNow(60),
        pointsPossible: 100,
      }),
      { now: NOW, lastSyncAt: NOW.toISOString() },
    );

    expect(details.explanation).toBe(
      "Why this matters: it's due soon and worth enough points to matter.",
    );
  });
});

describe("getSyncFreshness", () => {
  test("marks fresh sync correctly", () => {
    expect(
      getSyncFreshness(
        new Date(NOW.getTime() - 4 * 60 * 60 * 1000).toISOString(),
        NOW,
      ),
    ).toBe("fresh");
  });

  test("marks very stale sync correctly", () => {
    expect(
      getSyncFreshness(
        new Date(NOW.getTime() - 3 * 24 * 60 * 60 * 1000).toISOString(),
        NOW,
      ),
    ).toBe("very_stale");
  });
});

describe("buildReminderCandidates", () => {
  test("returns the strongest reminders from the top recommendation pool", () => {
    const reminders = buildReminderCandidates(balancedStudentAssignments, {
      now: fixtureNow,
      lastSyncAt: fixtureNow.toISOString(),
    });

    expect(reminders.length).toBeGreaterThan(0);
    expect(reminders[0]?.priority).toBe("critical");
  });

  test("suppresses reminders when sync is stale", () => {
    const reminders = buildReminderCandidates(balancedStudentAssignments, {
      now: fixtureNow,
      lastSyncAt: new Date(fixtureNow.getTime() - 30 * 60 * 60 * 1000).toISOString(),
    });

    expect(reminders).toEqual([]);
  });

  test("respects reminder cooldowns for the same assignment", () => {
    const reminders = buildReminderCandidates(balancedStudentAssignments, {
      now: fixtureNow,
      lastSyncAt: fixtureNow.toISOString(),
      reminderHistory: recentReminderHistory,
    });

    expect(reminders.some((item) => item.assignmentId === "math-quiz")).toBe(false);
  });

  test("respects the daily push cap", () => {
    const reminders = buildReminderCandidates(balancedStudentAssignments, {
      now: fixtureNow,
      lastSyncAt: fixtureNow.toISOString(),
      dailyPushCount: 2,
      maxDailyPushes: 2,
    });

    expect(reminders).toEqual([]);
  });
});

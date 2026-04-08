import { describe, expect, test } from "bun:test";

import {
  balancedStudentAssignments,
  fixtureNow,
  mostlyDoneStudentAssignments,
} from "./fixtures";
import { createStudyPlannerSnapshot } from "./service";

describe("createStudyPlannerSnapshot", () => {
  test("returns one consolidated payload for product surfaces", () => {
    const snapshot = createStudyPlannerSnapshot(balancedStudentAssignments, {
      now: fixtureNow,
      lastSyncAt: fixtureNow.toISOString(),
    });

    expect(snapshot.rankedAssignments.length).toBeGreaterThan(0);
    expect(snapshot.topThree.length).toBeGreaterThan(0);
    expect(snapshot.reminders.length).toBeGreaterThan(0);
    expect(snapshot.meta.syncFreshness).toBe("fresh");
    expect(snapshot.emptyState).toBeNull();
  });

  test("returns a reassuring empty state when no strong tasks remain", () => {
    const snapshot = createStudyPlannerSnapshot(mostlyDoneStudentAssignments, {
      now: fixtureNow,
      lastSyncAt: fixtureNow.toISOString(),
    });

    expect(snapshot.rankedAssignments).toHaveLength(1);
    expect(snapshot.topThree).toHaveLength(1);
    expect(snapshot.emptyState).toBeNull();
  });

  test("returns a stale-sync empty state when nothing eligible remains", () => {
    const snapshot = createStudyPlannerSnapshot([], {
      now: fixtureNow,
      lastSyncAt: new Date(fixtureNow.getTime() - 72 * 60 * 60 * 1000).toISOString(),
    });

    expect(snapshot.topThree).toEqual([]);
    expect(snapshot.emptyState?.title).toBe("Recommendations may be outdated");
  });
});

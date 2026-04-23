import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

import { computeAssignmentScore } from "../scoring.ts";

Deno.test("computeAssignmentScore prioritizes missing work", () => {
  const score = computeAssignmentScore({
    dueAt: new Date(Date.now() + (2 * 60 * 60 * 1000)).toISOString(),
    pointsPossible: 10,
    missing: true,
  });

  assertEquals(score.bucket, "urgent");
  assertEquals(score.urgencyScore, 26);
});

Deno.test("computeAssignmentScore uses the same grade-boost bucket vocabulary as the app", () => {
  const score = computeAssignmentScore({
    dueAt: new Date(Date.now() + (48 * 60 * 60 * 1000)).toISOString(),
    pointsPossible: 100,
    submittedState: "submitted",
  });

  assertEquals(score.bucket, "grade_boost");
  assertEquals(score.impactScore, 25);
  assertEquals(
    score.recommendationReason,
    "Why this matters: it's worth a lot of points, so it can move your grade more than smaller tasks.",
  );
});

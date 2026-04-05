import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

import { computeAssignmentScore } from "../scoring.ts";

Deno.test("computeAssignmentScore prioritizes missing work", () => {
  const score = computeAssignmentScore({
    dueAt: new Date(Date.now() + (2 * 60 * 60 * 1000)).toISOString(),
    pointsPossible: 10,
    missing: true,
  });

  assertEquals(score.bucket, "urgent");
  assertEquals(score.urgencyScore, 100);
});

Deno.test("computeAssignmentScore penalizes already submitted work", () => {
  const score = computeAssignmentScore({
    dueAt: new Date(Date.now() + (12 * 60 * 60 * 1000)).toISOString(),
    pointsPossible: 100,
    submittedState: "submitted",
  });

  assertEquals(score.recommendationReason, "Due very soon");
  assertEquals(score.importanceScore, 41);
});

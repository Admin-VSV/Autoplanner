# Study Planner Part 3 Teammate Summary

Here is the part 3 recommendation module handoff in short form.

## What Is Done

I built the recommendation side of Study Planner V1:

- assignment eligibility filtering
- importance scoring
- bucketed top 3 selection
- explanation copy
- reminder candidate generation with throttling
- sync freshness handling
- test fixtures, demo runner, and tests

## Main Entry Point

Use:

```ts
import { createStudyPlannerSnapshot } from "./service";
```

Call:

```ts
const snapshot = createStudyPlannerSnapshot(assignments, {
  now: new Date(),
  lastSyncAt,
  reminderHistory,
  dailyPushCount: 0,
  maxDailyPushes: 2,
});
```

## What You Get Back

- `snapshot.topThree`
  The 3 tasks to show the student first.
- `snapshot.reminders`
  The reminder candidates that are allowed to fire right now.
- `snapshot.rankedAssignments`
  All eligible assignments after filtering and scoring.
- `snapshot.meta`
  Sync freshness, assignment count, and reminder cap info.
- `snapshot.emptyState`
  Fallback UI copy when there is no strong recommendation.

## Files

- [README.md](/Users/vikra/OneDrive/Desktop/coding%20projects/studyplanner/studyplanner/README.md)
  Quickstart for teammates.
- [service.ts](/Users/vikra/OneDrive/Desktop/coding%20projects/studyplanner/studyplanner/service.ts)
  Main integration API.
- [recommendation-engine.ts](/Users/vikra/OneDrive/Desktop/coding%20projects/studyplanner/studyplanner/recommendation-engine.ts)
  Core logic.
- [fixtures.ts](/Users/vikra/OneDrive/Desktop/coding%20projects/studyplanner/studyplanner/fixtures.ts)
  Example students.
- [demo.ts](/Users/vikra/OneDrive/Desktop/coding%20projects/studyplanner/studyplanner/demo.ts)
  Terminal demo.
- [STUDYPLANNER_PART3_RECOMMENDATION_LOGIC.md](/Users/vikra/OneDrive/Desktop/coding%20projects/studyplanner/STUDYPLANNER_PART3_RECOMMENDATION_LOGIC.md)
  Full product spec.

## How To Run It

From the repo root:

```bash
npm run demo:balanced
npm run demo:overwhelmed
npm run demo:mostly-done
```

Tests:

```bash
bun test studyplanner/recommendation-engine.test.ts studyplanner/service.test.ts
```

## What Frontend Needs

- feed normalized assignments into `createStudyPlannerSnapshot()`
- render `snapshot.topThree`
- use `snapshot.emptyState` when needed
- wire `Mark done` / `Already submitted` into `manualOverrideState`

## What Backend Needs

- normalize Canvas assignments into this shape:
  `assignmentId`, `courseId`, `courseName`, `title`, `dueAt`, `pointsPossible`, `submissionState`, `manualOverrideState`, `missing`
- pass real `lastSyncAt`
- store reminder history and daily push counts

## Current V1 Heuristics

- effort is inferred from title keywords
- grade impact is inferred from `pointsPossible`
- course balancing improves if we later store real recommendation history

## One-Line Summary

Part 3 is ready as a standalone recommendation service that can already score assignments, choose the top 3, explain why, and decide which reminders are safe to send.

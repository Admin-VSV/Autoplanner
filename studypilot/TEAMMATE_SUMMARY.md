# StudyPilot Part 3 Teammate Summary

Here is the part 3 recommendation module handoff in short form.

## What Is Done

I built the recommendation side of StudyPilot V1:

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
import { createStudyPilotSnapshot } from "./service";
```

Call:

```ts
const snapshot = createStudyPilotSnapshot(assignments, {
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

- [README.md](/Users/Subha/Desktop/Coding%20Projects/AppTBD/studypilot/README.md)
  Quickstart for teammates.
- [service.ts](/Users/Subha/Desktop/Coding%20Projects/AppTBD/studypilot/service.ts)
  Main integration API.
- [recommendation-engine.ts](/Users/Subha/Desktop/Coding%20Projects/AppTBD/studypilot/recommendation-engine.ts)
  Core logic.
- [fixtures.ts](/Users/Subha/Desktop/Coding%20Projects/AppTBD/studypilot/fixtures.ts)
  Example students.
- [demo.ts](/Users/Subha/Desktop/Coding%20Projects/AppTBD/studypilot/demo.ts)
  Terminal demo.
- [STUDYPILOT_PART3_RECOMMENDATION_LOGIC.md](/Users/Subha/Desktop/Coding%20Projects/AppTBD/STUDYPILOT_PART3_RECOMMENDATION_LOGIC.md)
  Full product spec.

## How To Run It

From [gstack](/Users/Subha/Desktop/Coding%20Projects/AppTBD/gstack):

```bash
bun run studypilot:demo:balanced
bun run studypilot:demo:overwhelmed
bun run studypilot:demo:mostly-done
```

Tests:

```bash
bun test studypilot/recommendation-engine.test.ts studypilot/service.test.ts
```

## What Frontend Needs

- feed normalized assignments into `createStudyPilotSnapshot()`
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

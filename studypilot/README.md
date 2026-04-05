# StudyPilot Recommendation Module

This folder contains the part 3 implementation for StudyPilot:

- recommendation scoring
- top 3 task selection
- reminder selection and throttling
- explanation copy
- demo fixtures and tests

If you only want the main entry point, use:

```ts
import { createStudyPilotSnapshot } from "./service";
```

## Main API

The recommended integration point is `createStudyPilotSnapshot()`.

Example:

```ts
import { createStudyPilotSnapshot } from "./service";

const snapshot = createStudyPilotSnapshot(assignments, {
  now: new Date(),
  lastSyncAt: "2026-04-05T17:00:00.000Z",
  reminderHistory: [
    {
      assignmentId: "math-quiz",
      priority: "high",
      sentAt: "2026-04-05T14:00:00.000Z",
    },
  ],
  dailyPushCount: 0,
  maxDailyPushes: 2,
});
```

It returns:

- `rankedAssignments`: every eligible assignment after filtering and scoring
- `topThree`: the 3 tasks the student should see first
- `reminders`: reminder candidates allowed to fire now
- `meta`: sync freshness, counts, generation time, push cap info
- `emptyState`: fallback UI copy when nothing strong should be shown

## Input Shape

Each assignment should look like this:

```ts
{
  assignmentId: "math-quiz",
  courseId: "math",
  courseName: "Math",
  title: "Unit quiz",
  dueAt: "2026-04-05T23:00:00.000Z",
  pointsPossible: 15,
  submissionState: "not_submitted",
  manualOverrideState: null,
  isLocked: false,
  isArchivedCourse: false,
  missing: false,
}
```

Important fields:

- `submissionState`: used to hide submitted work
- `manualOverrideState`: lets the student instantly hide work they marked done or already submitted
- `dueAt`: drives urgency
- `pointsPossible`: drives grade impact
- `missing`: gives extra risk weight

## Files

- [service.ts](/Users/Subha/Desktop/Coding%20Projects/AppTBD/studypilot/service.ts)
  Main service wrapper for app/backend integration.
- [recommendation-engine.ts](/Users/Subha/Desktop/Coding%20Projects/AppTBD/studypilot/recommendation-engine.ts)
  Core ranking, top-3, reminder, and copy logic.
- [fixtures.ts](/Users/Subha/Desktop/Coding%20Projects/AppTBD/studypilot/fixtures.ts)
  Sample students for demoing and QA.
- [demo.ts](/Users/Subha/Desktop/Coding%20Projects/AppTBD/studypilot/demo.ts)
  Terminal demo output for scenarios.
- [service.test.ts](/Users/Subha/Desktop/Coding%20Projects/AppTBD/studypilot/service.test.ts)
  Service-level tests.
- [recommendation-engine.test.ts](/Users/Subha/Desktop/Coding%20Projects/AppTBD/studypilot/recommendation-engine.test.ts)
  Lower-level engine behavior tests.
- [STUDYPILOT_PART3_RECOMMENDATION_LOGIC.md](/Users/Subha/Desktop/Coding%20Projects/AppTBD/STUDYPILOT_PART3_RECOMMENDATION_LOGIC.md)
  Product spec and decision rules.

## Run The Demo

From [gstack](/Users/Subha/Desktop/Coding%20Projects/AppTBD/gstack):

```bash
bun run studypilot:demo:balanced
bun run studypilot:demo:overwhelmed
bun run studypilot:demo:mostly-done
```

These print:

- the top 3 recommendations
- explanation copy
- reminder candidates
- sync freshness and assignment counts

## Run Tests

From the repo root:

```bash
bun test studypilot/recommendation-engine.test.ts studypilot/service.test.ts
```

## Product Behavior Summary

This module is tuned for the StudyPilot V1 promise:

> Never miss important assignments again.

Key behaviors:

- submitted work is excluded
- manual overrides are trusted immediately
- the top 3 is not just a due-date sort
- one quick win is preferred when possible
- one higher-impact assignment is preferred when possible
- reminders are capped and throttled to avoid spam
- stale sync suppresses reminder behavior

## Best Next Integration

Frontend teammate:

- use `snapshot.topThree` to render the dashboard
- use `snapshot.emptyState` for the no-strong-task screen
- wire card actions to `manualOverrideState`

Backend teammate:

- normalize Canvas assignments into this input shape
- pass real `lastSyncAt`
- persist reminder history and daily push counts

## Current Limits

This is V1 logic, so a few things are still heuristic:

- effort is inferred from title keywords
- grade impact is inferred from `pointsPossible`
- course guardrails need real recommendation history to be fully useful

That is intentional for now. The goal is to get trustworthy behavior quickly, then improve with real student data.

# Study Planner Backend Plan

## Goal

Build a backend that reliably pulls Canvas work into Study Planner, keeps submission state trustworthy, and gives the frontend a clean way to show the top assignments that matter today.

This matters because the user is not asking for a giant school dashboard. They are asking for one thing that works every day: do not let me forget important work.

## CEO Review Outcome

Mode: HOLD SCOPE with one small selective expansion.

What we keep for V1:

- Canvas-only integration
- reliable course and assignment sync
- submission-state trust
- manual override for "already submitted"
- recommendation-ready assignment scores
- reminder candidate reads

What we add because it directly protects the promise:

- sync run tracking, so we can detect stale or broken imports before trust erodes
- reminder preferences, so notification logic has guardrails and does not become spammy

What we explicitly do not add:

- multi-LMS support
- parent or admin surfaces
- complex grade forecasting
- OCR or email ingestion
- advanced AI difficulty estimates

Reason: none of that helps the student trust the daily answer more than a reliable Canvas sync does.

## Eng Review Outcome

The clean V1 backend is a Supabase-first design with all student data duplicated per user row set.

That is intentionally boring. Good. It keeps row isolation easy, RLS easy, and sync logic easy to debug. No shared course graph. No clever deduping. No "maybe we normalize schools later" detour.

### Architecture

```text
[Mobile App]
    |
    | Supabase Auth JWT
    v
[Supabase Edge Function: canvas-sync]
    |
    | reads active Canvas connection
    v
[Canvas API]
    |
    | courses, assignments, submissions/self
    v
[Postgres tables]
    |
    | scores + filters actionable work
    v
[Dashboard queries / reminder queries]
    |
    v
[Frontend Top 3 + reminders]
```

### Data Model

```text
auth.users
   |
   +--> profiles
   +--> canvas_connections
   +--> reminder_preferences
   +--> sync_runs
   +--> courses
            |
            +--> assignments
                     |
                     +--> assignment_states
```

### Why this shape is right

- Every row has `user_id`, so RLS is simple and safe.
- `assignments` stores the computed recommendation inputs the frontend needs fast.
- `assignment_states` keeps mutable status and manual overrides separate from assignment metadata.
- `sync_runs` gives you an audit trail when users say "this app missed something."

## What Already Exists

The repo was empty when this started.

So there was nothing to reuse and no old architecture to preserve. That is actually an advantage here. We can build the clean version first instead of reverse-engineering around yesterday's shortcut.

## API Surface For V1

### Reads

- `get_dashboard_candidates(limit_count)`
- `get_reminder_candidates(limit_count)`

### Writes

- `mark_assignment_override(target_assignment_id, next_status, note)`
- `canvas-sync` edge function

That is enough for V1. The frontend can fetch candidate work, mark items done or already submitted, and trigger sync.

## Trust Rules In Backend Terms

1. A submitted or graded assignment should not remain actionable unless Canvas says it is still missing.
2. A manual override must win over stale upstream data for user-facing recommendations.
3. Every sync attempt must be logged with success or failure.
4. Broken syncs must fail loudly in logs, not silently drift.

## Sync Pipeline

```text
1. App calls canvas-sync with user JWT
2. Function loads active canvas connection
3. Function creates sync_runs row with status=running
4. Fetch Canvas courses
5. Upsert courses
6. For each course, fetch assignments
7. For each assignment, fetch self submission
8. Compute urgency + impact + importance
9. Upsert assignment
10. Upsert assignment_state
11. Mark connection last_synced_at
12. Mark sync run succeeded or failed
```

Files that should keep inline ASCII comments later:

- `supabase/functions/canvas-sync/index.ts`
- future reminder worker file
- future recommendation service file if scoring logic moves out of the sync path

## Failure Modes

| Codepath | Production failure | Test cover needed | Error handling exists | User-visible? | Critical gap |
|----------|--------------------|-------------------|-----------------------|---------------|--------------|
| Canvas connection lookup | user connected account is missing or inactive | yes | yes | clear error | no |
| Canvas course fetch | token expired or Canvas 401 | yes | partial | clear if surfaced by frontend | no |
| Assignment fetch loop | one course fails and stops whole sync | yes | partial | likely stale dashboard | yes |
| Submission fetch loop | Canvas rate limit or timeout | yes | partial | stale or incomplete data | yes |
| Assignment upsert | schema drift or bad type coercion | yes | yes | sync failure | no |
| Manual override RPC | wrong assignment id or user mismatch | yes | yes | clear error | no |
| Reminder query | reminders sent for already submitted work due to stale state | yes | partial | trust loss | yes |

Critical gaps to close next:

1. Partial sync resilience. Right now one bad course or assignment can fail the whole run.
2. Smarter per-course failure isolation, so one flaky class does not stall every other class.
3. Reminder delivery worker and send logging.

## Performance Notes

- This design favors correctness over aggressive optimization.
- For a typical student load, course count is small enough that one sync per user is fine even with per-assignment submission fetches.
- The first real scaling pressure will be Canvas rate limits, not Postgres.
- If sync time starts to hurt, batch submission fetches per course before touching the schema.

## NOT In Scope

- push notification delivery worker: deferred until reminder wording and cadence are approved.
- cross-user course deduplication: not worth the complexity in V1.
- webhook ingestion from Canvas: defer until polling sync proves insufficient.
- grade trend analytics: useful later, not tied tightly enough to the core promise right now.

## Test Plan

### SQL tests

- `assignment_is_actionable` respects overrides over Canvas submission state
- `get_dashboard_candidates` excludes done and already_submitted items
- `mark_assignment_override` only updates rows for `auth.uid()`

### Function tests

- sync succeeds with one course and multiple assignments
- sync marks run failed on Canvas auth error
- sync preserves existing manual override status during repeated imports
- sync handles assignments with no due date

### Manual QA

- connect Canvas
- run sync
- verify classes appear
- mark one assignment `already_submitted`
- re-run sync
- verify item stays out of actionable dashboard candidates

## Worktree Parallelization Strategy

| Step | Modules touched | Depends on |
|------|-----------------|------------|
| Schema and RLS | `supabase/migrations/` | - |
| Sync function | `supabase/functions/` | Schema and RLS |
| Frontend integration queries | app data layer, dashboard screens | Schema and RLS |
| Reminder worker | future jobs/functions | Schema and sync function |

Parallel lanes:

- Lane A: Schema and RLS -> Sync function
- Lane B: Frontend integration queries (can start once schema is stable)
- Lane C: Reminder worker (waits for A)

Execution order:

Launch Lane A first. Once schema settles, Lane B can run in parallel with the second half of Lane A. Lane C waits until the sync path is proven.

Conflict flags:

- Lane A and Lane B both depend on schema contracts. If someone changes SQL column names mid-stream, merge pain follows fast.

## Implemented Next Steps

1. Canvas OAuth exchange and token refresh flow added.
2. Scheduled sync entry point added.
3. Deno unit tests and pgTAP SQL regression test added.
4. Retry and backoff added for Canvas rate limits and transient network failures.

Still to do:

1. Partial-failure sync resilience, so one bad course does not poison the whole run.
2. Real scheduler wiring in the Supabase project or deploy platform.
3. Production-safe token encryption or vaulting strategy.

## Review Summary

- Step 0: Scope Challenge, scope accepted with two trust-preserving additions
- Architecture Review: 0 structural blockers, 1 remaining hardening gap
- Code Quality Review: 0 style blockers, shared sync engine added to reduce drift
- Test Review: pipeline documented, Deno + pgTAP tests added
- Performance Review: 0 immediate blockers, backoff added for rate-limit pressure
- NOT in scope: written
- What already exists: written
- TODOS.md updates: not created because the repo has no TODO system yet
- Failure modes: 2 critical gaps flagged
- Outside voice: skipped, no separate model review run
- Parallelization: 3 lanes, 2 parallel-capable, 1 sequential after dependencies
- Lake Score: complete V1 backend foundation chosen over shortcut docs-only planning

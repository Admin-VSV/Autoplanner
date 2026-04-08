# Study Planner Part 3: Recommendation Logic, Reminders, Copy, and QA

This document turns the teammate handoff into an implementable V1 spec for the recommendation layer of Study Planner.

It is optimized for the core promise:

> Never miss important assignments again.

## 1. Part 3 Scope

Role 3 owns:

- scoring logic for important assignments
- top 3 recommendation selection
- reminder rules
- explanation copy
- QA criteria for whether recommendations feel correct and trustworthy

This spec assumes:

- Canvas data includes course, assignment title, due date, points possible, submission status, and last sync time
- the backend can provide a normalized assignment list per student
- the frontend can display a ranked list with short explanation text

## 2. Product Principles

Every recommendation should be judged against these rules:

1. Trust beats cleverness.
2. A submitted assignment should never be recommended unless sync confidence is low and the UI clearly says so.
3. The app should reduce overwhelm, not create it.
4. The first task should often feel doable.
5. The top 3 should be diverse enough to feel useful, not like a dumb due-date sort.

## 3. Assignment States

Each assignment should be classified into one of these states before scoring:

- `submitted`
- `completed_manually`
- `missing`
- `overdue`
- `due_today`
- `due_soon`
- `upcoming`
- `undated`

Rules:

- If Canvas says submitted, treat it as done.
- If the student marked "already submitted" or "done", hide it from recommendations unless Canvas later shows a clear conflicting state.
- `overdue` means due date is in the past and not submitted.
- `due_today` means due before 11:59 PM local time today.
- `due_soon` means due within the next 72 hours.
- `upcoming` means due more than 72 hours away.
- `undated` means no due date is available.

## 4. Eligibility Filter

Only eligible assignments can enter the recommendation pool.

Exclude:

- submitted assignments
- manually completed assignments
- assignments with a locked or unavailable status
- assignments from archived or inactive courses

Include:

- overdue assignments
- due today assignments
- due soon assignments
- upcoming assignments with meaningful grade impact
- undated assignments only if they appear missing or high value

## 5. Importance Score

Each eligible assignment gets an `importance_score` from 0 to 100.

Suggested weighted formula:

```text
importance_score =
  urgency_score       (0-35)
  + impact_score      (0-25)
  + status_score      (0-20)
  + effort_score      (0-10)
  + course_guardrail  (0-10)
```

### 5.1 Urgency Score

Purpose: make sure near-term deadlines matter.

- overdue by more than 24h: 35
- overdue by less than 24h: 32
- due today: 30
- due in <= 24h: 26
- due in <= 48h: 20
- due in <= 72h: 14
- due in <= 7 days: 8
- no due date: 0

### 5.2 Impact Score

Purpose: make high-value work matter even if not due first.

Use the best available proxy:

- high points possible relative to that course: 18-25
- medium points possible: 10-17
- low points possible: 1-9
- no point data: 5 default

If the backend has better grade context later, this can evolve into:

- estimated grade swing
- assignment category weight
- current course grade risk

For V1, points possible is enough.

### 5.3 Status Score

Purpose: surface assignments that are already becoming risky.

- missing flag from Canvas: 20
- overdue without missing flag: 16
- due today and not started: 12
- due soon and not started: 8
- upcoming: 3
- undated: 2

### 5.4 Effort Score

Purpose: preserve one quick win for momentum.

This score is intentionally inverted so easier work can rise.

- very small or simple task: 10
- normal assignment: 6
- large project or essay: 2
- unknown effort: 5

V1 effort heuristics:

- title contains quiz, worksheet, reflection, check-in, exit ticket: likely quick
- title contains project, essay, lab report, presentation, final: likely large
- no signal: normal

### 5.5 Course Guardrail

Purpose: avoid ignoring one class too long.

If a course has not appeared in the top 3 recently, boost it slightly.

- course ignored for 3 days: +4
- course ignored for 5 days: +7
- course ignored for 7+ days: +10

Do not let this override hard trust rules. A low-value far-future task should not outrank a truly urgent missing assignment just because of class balance.

## 6. Recommendation Buckets

After scoring, assignments should also be labeled into recommendation buckets:

- `quick_win`
- `grade_boost`
- `urgent`
- `general`

Bucket rules:

- `quick_win`: highest scoring assignment with high effort score and due within 7 days, or overdue
- `grade_boost`: highest impact assignment not already chosen
- `urgent`: highest urgency assignment not already chosen
- `general`: next best remaining assignment if one of the above buckets has no good candidate

## 7. Top 3 Selection Logic

The app should choose the top 3 using bucketed selection, not raw sorting.

### Step 1: Build candidate pool

Sort all eligible assignments by `importance_score` descending.

### Step 2: Pick one quick win

Choose the best `quick_win` candidate if it meets one of these:

- due within 7 days
- overdue
- impact score >= 6

If no good quick win exists, fall back to the highest overall assignment.

### Step 3: Pick one grade boost

Choose the best `grade_boost` candidate from remaining assignments.

If it is the same assignment type as the first pick and the next option is close in score, prefer diversity across courses or task types.

### Step 4: Pick one urgent task

Choose the best `urgent` candidate from remaining assignments.

If there is no urgent candidate, use the next highest overall assignment.

### Step 5: Final sanity pass

Before displaying the top 3:

- remove duplicates
- do not show more than 2 items from the same course unless only one course has active work
- ensure at least 1 item is due within 72 hours if any such work exists
- ensure at least 1 item feels achievable if any quick win exists

## 8. Tie-Breakers

If two assignments have similar scores, prefer:

1. not submitted confidence is higher
2. due sooner
3. higher impact
4. easier task
5. course not seen recently

## 9. Trust and Conflict Rules

If Canvas and manual student state disagree:

- if student says "already submitted", remove it immediately from top 3
- mark it as `manual_override`
- on next successful sync, reconcile with Canvas

If sync is stale:

- if last sync is older than 12 hours, show a freshness label
- if last sync is older than 24 hours, suppress aggressive reminders
- if last sync is older than 48 hours, show recommendations with softer wording like "Based on your last sync"

If due date is missing:

- never place an undated assignment first unless it has a strong impact or missing signal

## 10. Explanation Copy

Each recommendation should explain itself in one short sentence.

Template:

`Why this matters: [reason 1] and [reason 2].`

Approved reason fragments:

- `it's due today`
- `it's due tomorrow`
- `it's overdue`
- `it looks like it may be missing`
- `it's worth a lot of points`
- `it should be quick to finish`
- `you haven't had a task from this class in a few days`

Examples:

- `Why this matters: it's due today and should be quick to finish.`
- `Why this matters: it's worth a lot of points and due tomorrow.`
- `Why this matters: it looks like it may be missing and is already overdue.`

## 11. Top Card Wording

The tone should reduce stress and build momentum.

Recommended labels:

- `Start here`
- `Big grade boost`
- `Due soon`

Recommended card CTA labels:

- `Mark done`
- `Already submitted`
- `View class`

Recommended first-card helper copy:

- `Start with this one to build momentum.`
- `This is the fastest useful win right now.`

Avoid:

- guilt-heavy copy
- alarmist all-caps language
- fake certainty when sync confidence is weak

## 12. Reminder Rules

The reminder system should help without becoming spammy.

### 12.1 Reminder Eligibility

Only remind for assignments that are:

- not submitted
- not manually completed
- synced recently enough to trust
- still in the top recommendation pool

### 12.2 Reminder Priority Levels

#### Critical

Send if:

- overdue and missing
- or due within 12 hours with high importance

Cadence:

- at most 1 critical reminder per assignment per day

#### High

Send if:

- due within 24 hours
- or high-impact assignment due within 72 hours

Cadence:

- at most 1 reminder in a 24-hour window

#### Medium

Send if:

- meaningful assignment due within 3 days

Cadence:

- at most 1 reminder in a 48-hour window

### 12.3 Daily Caps

- max 2 push notifications per day
- max 1 push within quiet hours boundaries
- if multiple tasks compete, remind only the single strongest task or the daily top 3 summary

### 12.4 Reminder Content

Examples:

- `Math quiz due today. This looks like a quick win.`
- `English essay due tomorrow. It could have a big grade impact.`
- `You may have a missing history assignment. Check it before it gets worse.`

Avoid:

- `You are behind`
- `Urgent!!!`
- `Failure` or shame-based wording

## 13. Edge Cases

### Many assignments due at once

Still show only top 3, but offer a `See all important work` action.

### Only one course has active work

Allow all top 3 from the same course if justified.

### No strong candidates

Show:

- `You're in good shape right now.`
- then list the next best optional task if one exists

### Sync is stale

Show:

- `Last synced yesterday. Recommendations may be slightly outdated.`

### Student manually dismisses a task

Do not resurface it the same day unless new sync data strongly suggests it still needs attention.

## 14. Backend Contract Recommendation

The backend should ideally return recommendation-ready fields so frontend rendering stays simple.

Suggested response shape:

```json
{
  "assignment_id": "string",
  "course_id": "string",
  "course_name": "Biology",
  "title": "Cell Quiz",
  "due_at": "2026-04-06T16:00:00Z",
  "points_possible": 25,
  "submission_state": "not_submitted",
  "manual_override_state": null,
  "importance_score": 78,
  "bucket": "quick_win",
  "reasons": ["due_tomorrow", "quick_to_finish"],
  "explanation": "Why this matters: it's due tomorrow and should be quick to finish."
}
```

## 15. Pseudocode

```ts
function buildTopThree(assignments, courseHistory, lastSyncAt) {
  const eligible = assignments
    .filter(isEligible)
    .map((assignment) => ({
      ...assignment,
      importanceScore: scoreAssignment(assignment, courseHistory),
      bucket: classifyBucket(assignment),
    }))
    .sort((a, b) => b.importanceScore - a.importanceScore);

  const topThree = [];

  const quickWin = pickBest(eligible, "quick_win", topThree);
  if (quickWin) topThree.push(quickWin);

  const gradeBoost = pickBest(eligible, "grade_boost", topThree);
  if (gradeBoost) topThree.push(gradeBoost);

  const urgent = pickBest(eligible, "urgent", topThree);
  if (urgent) topThree.push(urgent);

  while (topThree.length < 3) {
    const fallback = pickBestRemaining(eligible, topThree);
    if (!fallback) break;
    topThree.push(fallback);
  }

  return applyFinalSanityPass(topThree, eligible, lastSyncAt);
}
```

## 16. QA Plan

QA should answer one question:

> Would a real student look at these recommendations and say, "Yes, that does seem like the right thing to do next"?

### 16.1 Core QA Scenarios

1. Submitted assignment is never shown.
2. Manually marked "already submitted" assignment disappears immediately.
3. Overdue missing work outranks low-value future homework.
4. A high-point assignment due in 3 days can outrank a tiny assignment due in 1 day.
5. At least one quick win appears when such a task exists.
6. Top 3 does not become three giant projects unless that is truly all the student has.
7. One class is not ignored for a full week when meaningful work exists in it.
8. Reminder system respects daily caps.
9. Stale sync suppresses strong reminder behavior.
10. Explanation copy matches the actual recommendation reason.

### 16.2 Test Data Sets To Create

- balanced student with 5 classes
- overwhelmed student with 20+ active assignments
- student with mostly submitted work
- student with stale sync
- student with no due dates on some assignments
- student with one class dominating workload

### 16.3 Manual Product QA Checklist

- Read the top 3 without looking at the raw scores. Do they still feel right?
- Is the first recommendation low stress and actionable?
- Would the student understand why each task is listed?
- Are any recommendations embarrassing because they appear obviously wrong?
- Do reminder messages sound helpful rather than judgmental?

### 16.4 Success Metrics For V1

The product is succeeding if:

- students rarely report "it told me to do something already submitted"
- students interact with the first recommendation
- reminder open rates are healthy without opt-out spikes
- students complete recommended tasks at a meaningful rate

## 17. V1 Defaults

If the team needs simple defaults now, use these:

- due soon window: 72 hours
- stale sync warning: 12 hours
- stale sync reminder suppression: 24 hours
- max pushes per day: 2
- top 3 buckets: quick win, grade boost, urgent

## 18. What To Build First

Implementation order:

1. eligibility filter
2. importance scoring
3. bucketed top 3 selection
4. explanation generation
5. manual override trust rules
6. reminder throttling
7. QA fixture data and scenario tests

## 19. Future Improvements After V1

Not required now, but strong future upgrades:

- infer assignment difficulty from student history
- use category weights from Canvas gradebook data
- personalize quick wins based on completion habits
- adapt reminder timing to actual student engagement windows

## 20. Bottom Line

For V1, the recommendation engine should feel:

- trustworthy
- simple
- slightly encouraging
- better than a plain due-date list

If a student opens the app and immediately knows what to do next, this part is doing its job.

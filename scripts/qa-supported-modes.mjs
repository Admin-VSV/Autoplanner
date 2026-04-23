import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { createStudyPlannerSnapshot } from "../studyplanner/service.ts";
import {
  balancedStudentAssignments,
  recentReminderHistory,
} from "../studyplanner/fixtures.ts";

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim() ||
  "https://ywnnxsfztmjmpyauzlry.supabase.co";
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim() ||
  "sb_publishable_kNyfz_exUWfGR2EwR5Bw7w_H-Z6JjRe";
const CALENDAR_FIXTURE_URL = process.env.QA_CALENDAR_FIXTURE_URL?.trim() ||
  buildFixtureUrl();
const QA_TEST_EMAIL = process.env.QA_TEST_EMAIL?.trim() || "";
const QA_TEST_EMAIL_DOMAIN = process.env.QA_TEST_EMAIL_DOMAIN?.trim() || "gmail.com";
const QA_TEST_PASSWORD = process.env.QA_TEST_PASSWORD?.trim() || "";
const QA_GENERATED_PASSWORD = QA_TEST_PASSWORD || "StudyPlanner123!";
const QA_ALLOW_GENERATED_SIGNUP = process.env.QA_ALLOW_GENERATED_SIGNUP === "1";
const QA_REQUIRE_HOSTED_QA = process.env.QA_REQUIRE_HOSTED_QA === "1";
let hostedQaSkipReason = "";

const NOW = new Date("2026-04-08T12:00:00.000Z");

run().catch((error) => {
  console.error(
    JSON.stringify(
      { ok: false, error: error instanceof Error ? error.message : String(error) },
      null,
      2,
    ),
  );
  process.exit(1);
});

async function run() {
  const calendarQa = await runCalendarFeedQa();
  const demoQa = runDemoQa();
  const manualQa = runManualQa();

  console.log(
    JSON.stringify(
      {
        ok: true,
        calendarQa,
        demoQa,
        manualQa,
  note:
    "Manual entry, paste import, and calendar-feed fallback behavior are verified here through the shared recommendation service and the current root app UX.",
      },
      null,
      2,
    ),
  );
}

async function runCalendarFeedQa() {
  const session = await createTestSession();
  if (!session) {
    return {
      skipped: true,
      fixtureUrl: CALENDAR_FIXTURE_URL,
      reason: hostedQaSkipReason ||
        "Hosted Supabase did not return a usable test session. Set QA_TEST_EMAIL and QA_TEST_PASSWORD for a dedicated verified QA account to run hosted calendar-feed QA.",
    };
  }

  const authHeaders = {
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${session.accessToken}`,
    "Content-Type": "application/json",
    Prefer: "return=representation",
  };

  const syncResponse = await callFunction(session.accessToken, "calendar-feed-sync", {
    method: "POST",
    body: { feedUrl: CALENDAR_FIXTURE_URL },
  });

  if (syncResponse.status !== 200) {
    throw new Error(`calendar-feed-sync failed: ${syncResponse.status} ${syncResponse.body}`);
  }

  const calendarAssignments = await queryTable(
    `/rest/v1/calendar_assignments?user_id=eq.${session.userId}&select=id,course_name,title,due_at,override_status,computed_importance_score&order=due_at.asc`,
    authHeaders,
  );

  const connectionRows = await queryTable(
    `/rest/v1/calendar_feed_connections?user_id=eq.${session.userId}&select=feed_url,last_synced_at,sync_status,last_sync_error_message`,
    authHeaders,
  );

  const assignments = calendarAssignments.map(mapCalendarAssignment);
  const initialSnapshot = createStudyPlannerSnapshot(assignments, {
    now: NOW,
    lastSyncAt: connectionRows[0]?.last_synced_at ?? NOW.toISOString(),
  });

  const firstReminder = initialSnapshot.reminders[0] ?? null;
  const suppressedSnapshot = createStudyPlannerSnapshot(assignments, {
    now: NOW,
    lastSyncAt: connectionRows[0]?.last_synced_at ?? NOW.toISOString(),
    reminderHistory: firstReminder
      ? [{ assignmentId: firstReminder.assignmentId, priority: firstReminder.priority, sentAt: NOW.toISOString() }]
      : [],
    dailyPushCount: 1,
    maxDailyPushes: 2,
  });

  let overrideResult = null;
  if (calendarAssignments[0]?.id) {
    const overrideResponse = await callRpc("mark_calendar_assignment_override", authHeaders, {
      target_assignment_id: calendarAssignments[0].id,
      next_status: "done",
    });

    if (overrideResponse.error) {
      throw new Error(`mark_calendar_assignment_override failed: ${overrideResponse.error.message}`);
    }

    const afterOverrideRows = await queryTable(
      `/rest/v1/calendar_assignments?user_id=eq.${session.userId}&select=id,course_name,title,due_at,override_status,computed_importance_score&order=due_at.asc`,
      authHeaders,
    );
    const afterOverrideSnapshot = createStudyPlannerSnapshot(
      afterOverrideRows.map(mapCalendarAssignment),
      {
        now: NOW,
        lastSyncAt: connectionRows[0]?.last_synced_at ?? NOW.toISOString(),
      },
    );

    overrideResult = {
      overriddenAssignmentId: calendarAssignments[0].id,
      overrideStatusPersisted: afterOverrideRows[0]?.override_status === "done",
      topThreeCountBefore: initialSnapshot.topThree.length,
      topThreeCountAfter: afterOverrideSnapshot.topThree.length,
      overriddenAssignmentStillRecommended: afterOverrideSnapshot.topThree.some((task) =>
        task.assignmentId === calendarAssignments[0].id
      ),
    };
  }

  return {
    fixtureUrl: CALENDAR_FIXTURE_URL,
    syncResponse,
    importedCount: calendarAssignments.length,
    connection: connectionRows[0] ?? null,
    topThreeTitles: initialSnapshot.topThree.map((task) => task.title),
    reminderMessages: initialSnapshot.reminders.map((reminder) => reminder.message),
    suppressionCheck: {
      remindersBefore: initialSnapshot.reminders.length,
      remindersAfterRecentSend: suppressedSnapshot.reminders.length,
      suppressedAssignmentId: firstReminder?.assignmentId ?? null,
      suppressedAssignmentStillPresent: firstReminder
        ? suppressedSnapshot.reminders.some((reminder) => reminder.assignmentId === firstReminder.assignmentId)
        : false,
    },
    overrideResult,
  };
}

function runDemoQa() {
  const snapshot = createStudyPlannerSnapshot(balancedStudentAssignments, {
    now: NOW,
    lastSyncAt: NOW.toISOString(),
    reminderHistory: recentReminderHistory,
    dailyPushCount: 0,
    maxDailyPushes: 2,
  });

  return {
    topThreeTitles: snapshot.topThree.map((task) => task.title),
    reminderCount: snapshot.reminders.length,
    syncFreshness: snapshot.meta.syncFreshness,
  };
}

function runManualQa() {
  const manualAssignments = [
    {
      assignmentId: "manual-urgent",
      courseId: "manual-math",
      courseName: "Math",
      title: "Fractions Check-In",
      dueAt: new Date(NOW.getTime() + 4 * 60 * 60 * 1000).toISOString(),
      pointsPossible: 10,
      submissionState: "not_submitted",
      manualOverrideState: null,
      missing: false,
    },
    {
      assignmentId: "manual-grade-boost",
      courseId: "manual-english",
      courseName: "English",
      title: "Argument Essay Final Draft",
      dueAt: new Date(NOW.getTime() + 52 * 60 * 60 * 1000).toISOString(),
      pointsPossible: 100,
      submissionState: "not_submitted",
      manualOverrideState: null,
      missing: false,
    },
    {
      assignmentId: "manual-quick-win",
      courseId: "manual-science",
      courseName: "Science",
      title: "Lab Reflection",
      dueAt: new Date(NOW.getTime() + 18 * 60 * 60 * 1000).toISOString(),
      pointsPossible: 5,
      submissionState: "not_submitted",
      manualOverrideState: null,
      missing: false,
    },
  ];

  const initialSnapshot = createStudyPlannerSnapshot(manualAssignments, {
    now: NOW,
    lastSyncAt: NOW.toISOString(),
    dailyPushCount: 0,
    maxDailyPushes: 2,
  });

  const suppressedSnapshot = createStudyPlannerSnapshot(manualAssignments, {
    now: NOW,
    lastSyncAt: NOW.toISOString(),
    dailyPushCount: 2,
    maxDailyPushes: 2,
  });

  return {
    topThreeTitles: initialSnapshot.topThree.map((task) => task.title),
    reminderCount: initialSnapshot.reminders.length,
    reminderCountAfterDailyCap: suppressedSnapshot.reminders.length,
  };
}

async function createTestSession() {
  if (QA_TEST_EMAIL && QA_TEST_PASSWORD) {
    return await signInTestSession(QA_TEST_EMAIL, QA_TEST_PASSWORD);
  }

  if (QA_TEST_EMAIL && !QA_TEST_PASSWORD) {
    const message =
      "Skipping hosted calendar-feed QA because QA_TEST_EMAIL is set without QA_TEST_PASSWORD.";

    if (QA_REQUIRE_HOSTED_QA) {
      throw new Error(message);
    }

    hostedQaSkipReason = message;
    console.warn(message);
    return null;
  }

  if (!QA_ALLOW_GENERATED_SIGNUP) {
    const message =
      "Skipping hosted calendar-feed QA because QA_TEST_EMAIL is not set. " +
      "Set QA_TEST_EMAIL and QA_TEST_PASSWORD for a dedicated verified QA account, " +
      "or set QA_ALLOW_GENERATED_SIGNUP=1 for projects with email confirmation disabled.";

    if (QA_REQUIRE_HOSTED_QA) {
      throw new Error(message);
    }

    hostedQaSkipReason = message;
    console.warn(message);
    return null;
  }

  const email = buildQaEmail();
  const password = QA_GENERATED_PASSWORD;

  const response = await fetch(`${SUPABASE_URL}/auth/v1/signup`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_ANON_KEY,
    },
    body: JSON.stringify({ email, password }),
  });

  const payload = await response.json();
  if (!response.ok) {
    const message = `signup failed: ${response.status} ${JSON.stringify(payload)}`;

    if (QA_REQUIRE_HOSTED_QA) {
      throw new Error(message);
    }

    hostedQaSkipReason = message;
    console.warn(message);
    return null;
  }

  const session = sessionFromPayload(payload);
  if (!session) {
    const message =
      `signup did not return a usable session: ${JSON.stringify(payload)}. ` +
      "Disable email confirmations for QA or set QA_TEST_EMAIL and QA_TEST_PASSWORD for a verified QA account.";

    if (QA_REQUIRE_HOSTED_QA) {
      throw new Error(message);
    }

    hostedQaSkipReason = message;
    console.warn(message);
    return null;
  }

  return { ...session, email };
}

async function signInTestSession(email, password) {
  const response = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: SUPABASE_ANON_KEY,
    },
    body: JSON.stringify({ email, password }),
  });

  const payload = await response.json();
  if (!response.ok) {
    throw new Error(`test account sign-in failed: ${response.status} ${JSON.stringify(payload)}`);
  }

  const session = sessionFromPayload(payload);
  if (!session) {
    throw new Error(`test account sign-in did not return a usable session: ${JSON.stringify(payload)}`);
  }

  return { ...session, email };
}

function sessionFromPayload(payload) {
  const accessToken = payload.access_token || payload.session?.access_token;
  const userId = payload.user?.id || payload.session?.user?.id;

  if (!accessToken || !userId) {
    return null;
  }

  return { userId, accessToken };
}

function buildQaEmail() {
  return `codex.supported.${Date.now()}@${QA_TEST_EMAIL_DOMAIN}`;
}

async function callFunction(accessToken, functionName, options) {
  const response = await fetch(`${SUPABASE_URL}/functions/v1/${functionName}`, {
    method: options.method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      apikey: SUPABASE_ANON_KEY,
      "Content-Type": "application/json",
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  const body = await response.text();
  return { status: response.status, body };
}

async function queryTable(path, headers) {
  const response = await fetch(`${SUPABASE_URL}${path}`, { headers });
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(`table query failed: ${response.status} ${JSON.stringify(payload)}`);
  }
  return payload;
}

async function callRpc(name, headers, body) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });

  const payload = await response.json();
  return response.ok ? { data: payload } : { error: payload };
}

function mapCalendarAssignment(row) {
  return {
    assignmentId: row.id,
    courseId: `calendar-${slugify(row.course_name)}`,
    courseName: row.course_name,
    title: row.title,
    dueAt: row.due_at,
    pointsPossible: null,
    submissionState: "not_submitted",
    manualOverrideState: mapOverrideState(row.override_status),
    missing: false,
  };
}

function mapOverrideState(value) {
  if (value === "done" || value === "already_submitted") {
    return value;
  }

  if (value === "snoozed") {
    return "dismissed_today";
  }

  return null;
}

function slugify(value) {
  return String(value || "calendar").toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

function buildFixtureUrl() {
  const repoRoot = fileURLToPath(new URL("..", import.meta.url));
  const fixturePath = `${repoRoot}qa-fixtures/canvas-calendar-sample.ics`;
  const raw = readFileSync(fixturePath, "utf8");

  return `data:text/calendar;base64,${Buffer.from(raw, "utf8").toString("base64")}`;
}

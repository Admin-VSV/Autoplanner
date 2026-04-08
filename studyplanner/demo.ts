import {
  balancedStudentAssignments,
  fixtureNow,
  mostlyDoneStudentAssignments,
  overwhelmedStudentAssignments,
  recentReminderHistory,
} from "./fixtures";
import {
  type RankedAssignment,
  type ReminderCandidate,
  type StudyPlannerAssignment,
} from "./recommendation-engine";
import { createStudyPlannerSnapshot } from "./service";

type ScenarioName = "balanced" | "overwhelmed" | "mostly-done";

interface DemoScenario {
  name: ScenarioName;
  title: string;
  assignments: StudyPlannerAssignment[];
  reminderHistory?: typeof recentReminderHistory;
}

const scenarios: Record<ScenarioName, DemoScenario> = {
  balanced: {
    name: "balanced",
    title: "Balanced student",
    assignments: balancedStudentAssignments,
  },
  overwhelmed: {
    name: "overwhelmed",
    title: "Overwhelmed student",
    assignments: overwhelmedStudentAssignments,
  },
  "mostly-done": {
    name: "mostly-done",
    title: "Mostly done student",
    assignments: mostlyDoneStudentAssignments,
    reminderHistory: recentReminderHistory,
  },
};

const requestedScenario = process.argv[2] as ScenarioName | undefined;
const scenario = scenarios[requestedScenario ?? "balanced"];

if (!scenario) {
  console.error(
    `Unknown scenario "${requestedScenario}". Use one of: ${Object.keys(scenarios).join(", ")}`,
  );
  process.exit(1);
}

const context = {
  now: fixtureNow,
  lastSyncAt: fixtureNow.toISOString(),
  reminderHistory: scenario.reminderHistory,
};

const snapshot = createStudyPlannerSnapshot(scenario.assignments, context);

console.log("");
console.log(`Study Planner Demo: ${scenario.title}`);
console.log(`Scenario key: ${scenario.name}`);
console.log(`Now: ${fixtureNow.toISOString()}`);
console.log(
  `Sync freshness: ${snapshot.meta.syncFreshness} | Active assignments: ${snapshot.meta.activeAssignmentCount}`,
);
console.log("");

printTopThree(snapshot.topThree);
printReminders(snapshot.reminders);

if (snapshot.emptyState) {
  console.log("Empty state");
  console.log(`  ${snapshot.emptyState.title}`);
  console.log(`  ${snapshot.emptyState.detail}`);
  console.log("");
}

function printTopThree(topThreeAssignments: RankedAssignment[]): void {
  console.log("Top 3");

  if (topThreeAssignments.length === 0) {
    console.log("  No active recommendations.");
    console.log("");
    return;
  }

  for (const [index, item] of topThreeAssignments.entries()) {
    console.log(
      `  ${index + 1}. ${item.title} (${item.courseName})`,
    );
    console.log(
      `     score=${item.importanceScore} bucket=${item.bucket} state=${item.assignmentState} due=${formatDue(item.dueInHours)}`,
    );
    console.log(`     ${item.explanation}`);
  }

  console.log("");
}

function printReminders(reminderCandidates: ReminderCandidate[]): void {
  console.log("Reminders");

  if (reminderCandidates.length === 0) {
    console.log("  No reminders should fire right now.");
    console.log("");
    return;
  }

  for (const reminder of reminderCandidates) {
    console.log(
      `  - [${reminder.priority}] ${reminder.title} (${reminder.courseName})`,
    );
    console.log(`    ${reminder.message}`);
  }

  console.log("");
}

function formatDue(dueInHours: number | null): string {
  if (dueInHours === null) {
    return "no due date";
  }

  if (dueInHours < 0) {
    return `${Math.round(Math.abs(dueInHours))}h overdue`;
  }

  if (dueInHours < 24) {
    return `in ${Math.round(dueInHours)}h`;
  }

  const days = Math.round((dueInHours / 24) * 10) / 10;
  return `in ${days}d`;
}

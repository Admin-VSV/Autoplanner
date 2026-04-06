import type { ReminderHistoryEntry, StudyPlannerAssignment } from "./recommendation-engine";

const NOW = new Date("2026-04-05T10:00:00-07:00");

function hoursFromNow(hours: number): string {
  return new Date(NOW.getTime() + hours * 60 * 60 * 1000).toISOString();
}

export const fixtureNow = NOW;

export const balancedStudentAssignments: StudyPlannerAssignment[] = [
  {
    assignmentId: "math-quiz",
    courseId: "math",
    courseName: "Math",
    title: "Unit quiz",
    dueAt: hoursFromNow(6),
    pointsPossible: 15,
    submissionState: "not_submitted",
  },
  {
    assignmentId: "eng-essay",
    courseId: "eng",
    courseName: "English",
    title: "Argument essay",
    dueAt: hoursFromNow(50),
    pointsPossible: 100,
    submissionState: "not_submitted",
  },
  {
    assignmentId: "bio-worksheet",
    courseId: "bio",
    courseName: "Biology",
    title: "Cell worksheet",
    dueAt: hoursFromNow(20),
    pointsPossible: 10,
    submissionState: "not_submitted",
  },
  {
    assignmentId: "hist-notes",
    courseId: "hist",
    courseName: "History",
    title: "Reading notes",
    dueAt: hoursFromNow(70),
    pointsPossible: 20,
    submissionState: "not_submitted",
  },
];

export const overwhelmedStudentAssignments: StudyPlannerAssignment[] = [
  {
    assignmentId: "chem-missing",
    courseId: "chem",
    courseName: "Chemistry",
    title: "Lab report",
    dueAt: hoursFromNow(-8),
    pointsPossible: 50,
    submissionState: "missing",
    missing: true,
  },
  {
    assignmentId: "geo-quiz",
    courseId: "geo",
    courseName: "Geometry",
    title: "Skills quiz",
    dueAt: hoursFromNow(4),
    pointsPossible: 10,
    submissionState: "not_submitted",
  },
  {
    assignmentId: "eng-project",
    courseId: "eng",
    courseName: "English",
    title: "Research project",
    dueAt: hoursFromNow(48),
    pointsPossible: 100,
    submissionState: "not_submitted",
  },
  {
    assignmentId: "spanish-reflection",
    courseId: "spa",
    courseName: "Spanish",
    title: "Reflection",
    dueAt: hoursFromNow(18),
    pointsPossible: 5,
    submissionState: "not_submitted",
  },
  {
    assignmentId: "history-packet",
    courseId: "hist",
    courseName: "History",
    title: "Primary source packet",
    dueAt: hoursFromNow(60),
    pointsPossible: 25,
    submissionState: "not_submitted",
  },
];

export const mostlyDoneStudentAssignments: StudyPlannerAssignment[] = [
  {
    assignmentId: "done-1",
    courseId: "math",
    courseName: "Math",
    title: "Worksheet 5",
    dueAt: hoursFromNow(6),
    pointsPossible: 10,
    submissionState: "submitted",
  },
  {
    assignmentId: "done-2",
    courseId: "eng",
    courseName: "English",
    title: "Reading quiz",
    dueAt: hoursFromNow(10),
    pointsPossible: 10,
    submissionState: "not_submitted",
    manualOverrideState: "done",
  },
  {
    assignmentId: "next-up",
    courseId: "sci",
    courseName: "Science",
    title: "Lab reflection",
    dueAt: hoursFromNow(52),
    pointsPossible: 20,
    submissionState: "not_submitted",
  },
];

export const recentReminderHistory: ReminderHistoryEntry[] = [
  {
    assignmentId: "math-quiz",
    priority: "high",
    sentAt: new Date(NOW.getTime() - 3 * 60 * 60 * 1000).toISOString(),
  },
];

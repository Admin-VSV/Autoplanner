export type SubmissionState =
  | "not_submitted"
  | "submitted"
  | "graded"
  | "missing"
  | "unknown";

export type ManualOverrideState =
  | "done"
  | "already_submitted"
  | "dismissed_today"
  | null;

export type AssignmentSourceType =
  | "canvas_api"
  | "calendar_feed"
  | "paste_import"
  | "manual"
  | "demo";

export type AssignmentConfidenceLevel = "high" | "medium" | "low";

export type AssignmentState =
  | "submitted"
  | "completed_manually"
  | "missing"
  | "overdue"
  | "due_today"
  | "due_soon"
  | "upcoming"
  | "undated";

export type RecommendationBucket =
  | "quick_win"
  | "grade_boost"
  | "urgent"
  | "general";

export type RecommendationReason =
  | "due_today"
  | "due_tomorrow"
  | "overdue"
  | "looks_missing"
  | "worth_lot_of_points"
  | "quick_to_finish"
  | "course_not_seen_recently"
  | "due_soon";

export interface StudyPlannerAssignment {
  assignmentId: string;
  courseId: string;
  courseName: string;
  title: string;
  dueAt: string | null;
  pointsPossible: number | null;
  submissionState: SubmissionState;
  manualOverrideState?: ManualOverrideState;
  isLocked?: boolean;
  isArchivedCourse?: boolean;
  missing?: boolean;
  sourceType?: AssignmentSourceType;
  confidenceLevel?: AssignmentConfidenceLevel;
  canvasUrl?: string | null;
}

export interface CourseHistory {
  daysSinceRecommended?: number;
}

export interface RecommendationContext {
  now?: Date;
  lastSyncAt?: string | null;
  courseHistory?: Record<string, CourseHistory>;
}

export type ReminderPriority = "critical" | "high" | "medium";

export interface ReminderHistoryEntry {
  assignmentId: string;
  sentAt: string;
  priority: ReminderPriority;
}

export interface ReminderContext extends RecommendationContext {
  reminderHistory?: ReminderHistoryEntry[];
  dailyPushCount?: number;
  maxDailyPushes?: number;
}

export interface ScoreBreakdown {
  urgencyScore: number;
  impactScore: number;
  statusScore: number;
  effortScore: number;
  courseGuardrail: number;
  total: number;
}

export interface RankedAssignment extends StudyPlannerAssignment {
  assignmentState: AssignmentState;
  dueInHours: number | null;
  importanceScore: number;
  bucket: RecommendationBucket;
  reasons: RecommendationReason[];
  explanation: string;
  scoreBreakdown: ScoreBreakdown;
  syncFreshness: "fresh" | "warning" | "stale" | "very_stale";
}

export interface RecommendationDetails {
  assignmentState: AssignmentState;
  dueInHours: number | null;
  bucket: RecommendationBucket;
  reasons: RecommendationReason[];
  explanation: string;
  scoreBreakdown: ScoreBreakdown;
  syncFreshness: RankedAssignment["syncFreshness"];
}

export interface ReminderCandidate {
  assignmentId: string;
  courseId: string;
  title: string;
  courseName: string;
  priority: ReminderPriority;
  message: string;
  dueAt: string | null;
  importanceScore: number;
  explanation: string;
}

const QUICK_WIN_KEYWORDS = [
  "quiz",
  "worksheet",
  "reflection",
  "check-in",
  "check in",
  "exit ticket",
  "bellringer",
];

const LARGE_TASK_KEYWORDS = [
  "project",
  "essay",
  "lab report",
  "presentation",
  "final",
  "midterm",
  "research paper",
];

const MS_PER_HOUR = 60 * 60 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;

export function buildTopThree(
  assignments: StudyPlannerAssignment[],
  context: RecommendationContext = {},
): RankedAssignment[] {
  const ranked = rankAssignments(assignments, context);
  const topThree: RankedAssignment[] = [];

  const quickWin = pickBest(ranked, topThree, "quick_win", (item) => {
    return item.dueInHours === null
      ? item.scoreBreakdown.impactScore >= 6
      : item.dueInHours <= 7 * 24 || item.assignmentState === "overdue";
  });

  if (quickWin) {
    topThree.push(quickWin);
  }

  const gradeBoost = pickBest(ranked, topThree, "grade_boost");
  if (gradeBoost) {
    topThree.push(gradeBoost);
  }

  const urgent = pickBest(ranked, topThree, "urgent");
  if (urgent) {
    topThree.push(urgent);
  }

  while (topThree.length < 3) {
    const fallback = pickBest(ranked, topThree, "general");
    if (!fallback) {
      break;
    }
    topThree.push(fallback);
  }

  return applyFinalSanityPass(topThree, ranked);
}

export function buildReminderCandidates(
  assignments: StudyPlannerAssignment[],
  context: ReminderContext = {},
): ReminderCandidate[] {
  const now = context.now ?? new Date();
  const maxDailyPushes = context.maxDailyPushes ?? 2;
  const dailyPushCount = context.dailyPushCount ?? 0;

  if (dailyPushCount >= maxDailyPushes) {
    return [];
  }

  const topThree = buildTopThree(assignments, context);

  return topThree
    .map((assignment) => toReminderCandidate(assignment, context, now))
    .filter((candidate): candidate is ReminderCandidate => candidate !== null)
    .sort(compareReminderCandidates)
    .slice(0, Math.max(0, maxDailyPushes - dailyPushCount));
}

export function rankAssignments(
  assignments: StudyPlannerAssignment[],
  context: RecommendationContext = {},
): RankedAssignment[] {
  const now = context.now ?? new Date();

  return assignments
    .map((assignment) => buildRankedAssignment(assignment, context, now))
    .filter((assignment): assignment is RankedAssignment => assignment !== null)
    .sort(compareRankedAssignments);
}

function toReminderCandidate(
  assignment: RankedAssignment,
  context: ReminderContext,
  now: Date,
): ReminderCandidate | null {
  if (assignment.syncFreshness === "stale" || assignment.syncFreshness === "very_stale") {
    return null;
  }

  const priority = getReminderPriority(assignment);
  if (!priority) {
    return null;
  }

  if (wasRemindedTooRecently(assignment.assignmentId, priority, context.reminderHistory, now)) {
    return null;
  }

  return {
    assignmentId: assignment.assignmentId,
    courseId: assignment.courseId,
    title: assignment.title,
    courseName: assignment.courseName,
    priority,
    message: buildReminderMessage(assignment, priority),
    dueAt: assignment.dueAt,
    importanceScore: assignment.importanceScore,
    explanation: assignment.explanation,
  };
}

function buildRankedAssignment(
  assignment: StudyPlannerAssignment,
  context: RecommendationContext,
  now: Date,
): RankedAssignment | null {
  const assignmentState = classifyAssignmentState(assignment, now);
  const dueInHours = getDueInHours(assignment.dueAt, now);

  if (!isEligible(assignment, assignmentState, dueInHours)) {
    return null;
  }

  const recommendation = computeRecommendationDetails(assignment, context, now);

  return {
    ...assignment,
    manualOverrideState: assignment.manualOverrideState ?? null,
    isLocked: assignment.isLocked ?? false,
    isArchivedCourse: assignment.isArchivedCourse ?? false,
    missing: assignment.missing ?? false,
    assignmentState: recommendation.assignmentState,
    dueInHours: recommendation.dueInHours,
    importanceScore: recommendation.scoreBreakdown.total,
    bucket: recommendation.bucket,
    reasons: recommendation.reasons,
    explanation: recommendation.explanation,
    scoreBreakdown: recommendation.scoreBreakdown,
    syncFreshness: recommendation.syncFreshness,
  };
}

export function computeRecommendationDetails(
  assignment: StudyPlannerAssignment,
  context: RecommendationContext = {},
  now = context.now ?? new Date(),
): RecommendationDetails {
  const assignmentState = classifyAssignmentState(assignment, now);
  const dueInHours = getDueInHours(assignment.dueAt, now);
  const scoreBreakdown = scoreAssignment(
    assignment,
    assignmentState,
    dueInHours,
    context.courseHistory?.[assignment.courseId],
  );
  const bucket = classifyBucket(scoreBreakdown, assignmentState, dueInHours);
  const syncFreshness = getSyncFreshness(context.lastSyncAt, now);
  const reasons = buildReasons(assignment, assignmentState, dueInHours, scoreBreakdown);
  const explanation = buildExplanation(reasons, syncFreshness);

  return {
    assignmentState,
    dueInHours,
    bucket,
    reasons,
    explanation,
    scoreBreakdown,
    syncFreshness,
  };
}

export function classifyAssignmentState(
  assignment: StudyPlannerAssignment,
  now = new Date(),
): AssignmentState {
  if (assignment.submissionState === "submitted" || assignment.submissionState === "graded") {
    return "submitted";
  }

  if (
    assignment.manualOverrideState === "done" ||
    assignment.manualOverrideState === "already_submitted"
  ) {
    return "completed_manually";
  }

  const dueInHours = getDueInHours(assignment.dueAt, now);

  if (assignment.missing || assignment.submissionState === "missing") {
    return "missing";
  }

  if (dueInHours === null) {
    return "undated";
  }

  if (dueInHours < 0) {
    return "overdue";
  }

  if (isDueToday(assignment.dueAt, now)) {
    return "due_today";
  }

  if (dueInHours <= 72) {
    return "due_soon";
  }

  return "upcoming";
}

export function isEligible(
  assignment: StudyPlannerAssignment,
  assignmentState = classifyAssignmentState(assignment),
  dueInHours = getDueInHours(assignment.dueAt, new Date()),
): boolean {
  if (assignment.isLocked || assignment.isArchivedCourse) {
    return false;
  }

  if (assignmentState === "submitted" || assignmentState === "completed_manually") {
    return false;
  }

  if (assignment.manualOverrideState === "dismissed_today") {
    return false;
  }

  if (assignmentState === "undated") {
    return Boolean(assignment.missing || getImpactScore(assignment.pointsPossible) >= 12);
  }

  if (assignmentState === "upcoming") {
    return getImpactScore(assignment.pointsPossible) >= 10 || isNearTermUnknownPointWork(assignment, dueInHours);
  }

  return true;
}

function isNearTermUnknownPointWork(
  assignment: StudyPlannerAssignment,
  dueInHours: number | null,
): boolean {
  if (assignment.pointsPossible !== null || dueInHours === null) {
    return false;
  }

  if (dueInHours < 0 || dueInHours > 14 * 24) {
    return false;
  }

  return assignment.sourceType === "calendar_feed" ||
    assignment.sourceType === "paste_import" ||
    assignment.sourceType === "manual" ||
    assignment.sourceType === "demo";
}

export function scoreAssignment(
  assignment: StudyPlannerAssignment,
  assignmentState: AssignmentState,
  dueInHours: number | null,
  courseHistory?: CourseHistory,
): ScoreBreakdown {
  const urgencyScore = getUrgencyScore(assignmentState, dueInHours);
  const impactScore = getImpactScore(assignment.pointsPossible);
  const statusScore = getStatusScore(assignmentState);
  const effortScore = getEffortScore(assignment.title);
  const courseGuardrail = getCourseGuardrail(courseHistory);
  const total =
    urgencyScore + impactScore + statusScore + effortScore + courseGuardrail;

  return {
    urgencyScore,
    impactScore,
    statusScore,
    effortScore,
    courseGuardrail,
    total,
  };
}

function getUrgencyScore(
  assignmentState: AssignmentState,
  dueInHours: number | null,
): number {
  if (assignmentState === "overdue") {
    return dueInHours !== null && dueInHours <= -24 ? 35 : 32;
  }

  if (assignmentState === "due_today") {
    return 30;
  }

  if (dueInHours === null) {
    return 0;
  }

  if (dueInHours <= 24) {
    return 26;
  }

  if (dueInHours <= 48) {
    return 20;
  }

  if (dueInHours <= 72) {
    return 14;
  }

  if (dueInHours <= 7 * 24) {
    return 8;
  }

  return 0;
}

function getImpactScore(pointsPossible: number | null): number {
  if (pointsPossible === null) {
    return 5;
  }

  if (pointsPossible >= 50) {
    return 25;
  }

  if (pointsPossible >= 25) {
    return 18;
  }

  if (pointsPossible >= 10) {
    return 12;
  }

  if (pointsPossible > 0) {
    return 6;
  }

  return 1;
}

function getStatusScore(assignmentState: AssignmentState): number {
  switch (assignmentState) {
    case "missing":
      return 20;
    case "overdue":
      return 16;
    case "due_today":
      return 12;
    case "due_soon":
      return 8;
    case "upcoming":
      return 3;
    case "undated":
      return 2;
    default:
      return 0;
  }
}

function getEffortScore(title: string): number {
  const normalizedTitle = title.toLowerCase();

  if (QUICK_WIN_KEYWORDS.some((keyword) => normalizedTitle.includes(keyword))) {
    return 10;
  }

  if (LARGE_TASK_KEYWORDS.some((keyword) => normalizedTitle.includes(keyword))) {
    return 2;
  }

  return 6;
}

function getCourseGuardrail(courseHistory?: CourseHistory): number {
  const daysSinceRecommended = courseHistory?.daysSinceRecommended ?? 0;

  if (daysSinceRecommended >= 7) {
    return 10;
  }

  if (daysSinceRecommended >= 5) {
    return 7;
  }

  if (daysSinceRecommended >= 3) {
    return 4;
  }

  return 0;
}

export function classifyBucket(
  scoreBreakdown: ScoreBreakdown,
  assignmentState: AssignmentState,
  dueInHours: number | null,
): RecommendationBucket {
  if (
    scoreBreakdown.effortScore >= 9 &&
    (assignmentState === "overdue" || (dueInHours !== null && dueInHours <= 7 * 24))
  ) {
    return "quick_win";
  }

  if (scoreBreakdown.impactScore >= 18) {
    return "grade_boost";
  }

  if (
    assignmentState === "missing" ||
    assignmentState === "overdue" ||
    assignmentState === "due_today" ||
    (dueInHours !== null && dueInHours <= 24)
  ) {
    return "urgent";
  }

  return "general";
}

export function buildReasons(
  assignment: StudyPlannerAssignment,
  assignmentState: AssignmentState,
  dueInHours: number | null,
  scoreBreakdown: ScoreBreakdown,
): RecommendationReason[] {
  const reasons: RecommendationReason[] = [];

  if (assignmentState === "overdue") {
    reasons.push("overdue");
  } else if (assignmentState === "due_today") {
    reasons.push("due_today");
  } else if (dueInHours !== null && dueInHours > 0 && dueInHours <= 24) {
    reasons.push("due_tomorrow");
  } else if (assignmentState === "due_soon") {
    reasons.push("due_soon");
  }

  if (assignment.missing || assignment.submissionState === "missing") {
    reasons.push("looks_missing");
  }

  if (scoreBreakdown.impactScore >= 18) {
    reasons.push("worth_lot_of_points");
  }

  if (scoreBreakdown.effortScore >= 9) {
    reasons.push("quick_to_finish");
  }

  if (scoreBreakdown.courseGuardrail > 0) {
    reasons.push("course_not_seen_recently");
  }

  return reasons.slice(0, 2);
}

export function buildExplanation(
  reasons: RecommendationReason[],
  syncFreshness: RankedAssignment["syncFreshness"],
): string {
  const base = `Why this matters: ${buildExplanationBody(reasons)}`;

  if (syncFreshness === "very_stale") {
    return `Based on your last sync, ${base.charAt(0).toLowerCase()}${base.slice(1)}`;
  }

  return base;
}

function buildExplanationBody(reasons: RecommendationReason[]): string {
  const reasonSet = new Set(reasons);

  if (reasonSet.has("looks_missing") && reasonSet.has("worth_lot_of_points")) {
    return "it may already be missing and it could hit your grade hard.";
  }

  if (reasonSet.has("overdue") && reasonSet.has("worth_lot_of_points")) {
    return "it's overdue and worth a lot of points, so it can affect your grade quickly.";
  }

  if (reasonSet.has("due_today") && reasonSet.has("quick_to_finish")) {
    return "it's due today and looks like a quick win.";
  }

  if (reasonSet.has("due_tomorrow") && reasonSet.has("quick_to_finish")) {
    return "it's due tomorrow and looks like a quick win.";
  }

  if (reasonSet.has("due_soon") && reasonSet.has("worth_lot_of_points")) {
    return "it's due soon and worth enough points to matter.";
  }

  if (reasonSet.has("overdue") && reasonSet.has("quick_to_finish")) {
    return "it's overdue and could be one of the fastest tasks to clear.";
  }

  if (reasonSet.has("looks_missing")) {
    return "it may already be missing, so it needs a quick check.";
  }

  if (reasonSet.has("worth_lot_of_points")) {
    return "it's worth a lot of points, so it can move your grade more than smaller tasks.";
  }

  if (reasonSet.has("quick_to_finish")) {
    return "it looks like a quick win you could clear fast.";
  }

  const fragments = reasons.map(reasonToFragment);
  if (fragments.length === 0) {
    return "it is one of the most important tasks right now.";
  }

  return `${joinReasonFragments(fragments)}.`;
}

function reasonToFragment(reason: RecommendationReason): string {
  switch (reason) {
    case "due_today":
      return "it's due today";
    case "due_tomorrow":
      return "it's due tomorrow";
    case "overdue":
      return "it's overdue";
    case "looks_missing":
      return "it looks like it may be missing";
    case "worth_lot_of_points":
      return "it's worth a lot of points";
    case "quick_to_finish":
      return "it should be quick to finish";
    case "course_not_seen_recently":
      return "you haven't had a task from this class in a few days";
    case "due_soon":
      return "it's due soon";
  }
}

function joinReasonFragments(fragments: string[]): string {
  if (fragments.length === 1) {
    return fragments[0];
  }

  if (fragments.length === 2) {
    return `${fragments[0]} and ${fragments[1]}`;
  }

  return `${fragments[0]}, ${fragments[1]}, and ${fragments[2]}`;
}

function pickBest(
  ranked: RankedAssignment[],
  selected: RankedAssignment[],
  preferredBucket: RecommendationBucket,
  extraFilter?: (item: RankedAssignment) => boolean,
): RankedAssignment | null {
  const selectedIds = new Set(selected.map((item) => item.assignmentId));
  const courseCounts = countCourses(selected);

  const byPreferredBucket = ranked.filter((item) => {
    return (
      item.bucket === preferredBucket &&
      !selectedIds.has(item.assignmentId) &&
      (courseCounts.get(item.courseId) ?? 0) < 2 &&
      (extraFilter ? extraFilter(item) : true)
    );
  });

  if (byPreferredBucket.length > 0) {
    return byPreferredBucket[0];
  }

  const fallback = ranked.find((item) => {
    return (
      !selectedIds.has(item.assignmentId) &&
      (courseCounts.get(item.courseId) ?? 0) < 2 &&
      (extraFilter ? extraFilter(item) : true)
    );
  });

  return fallback ?? null;
}

function applyFinalSanityPass(
  selected: RankedAssignment[],
  ranked: RankedAssignment[],
): RankedAssignment[] {
  const unique = dedupeAssignments(selected);
  const hasUrgentCandidate = ranked.some((item) => item.dueInHours !== null && item.dueInHours <= 72);
  const includesUrgent = unique.some((item) => item.dueInHours !== null && item.dueInHours <= 72);

  if (hasUrgentCandidate && !includesUrgent) {
    const urgentReplacement = ranked.find((item) => {
      return item.dueInHours !== null && item.dueInHours <= 72 && !unique.some((chosen) => chosen.assignmentId === item.assignmentId);
    });

    if (urgentReplacement) {
      unique[unique.length - 1] = urgentReplacement;
    }
  }

  const hasQuickWinCandidate = ranked.some((item) => item.scoreBreakdown.effortScore >= 9);
  const includesQuickWin = unique.some((item) => item.scoreBreakdown.effortScore >= 9);

  if (hasQuickWinCandidate && !includesQuickWin) {
    const quickWinReplacement = ranked.find((item) => {
      return item.scoreBreakdown.effortScore >= 9 && !unique.some((chosen) => chosen.assignmentId === item.assignmentId);
    });

    if (quickWinReplacement && unique.length > 0) {
      unique[0] = quickWinReplacement;
    }
  }

  return dedupeAssignments(unique).slice(0, 3);
}

function compareRankedAssignments(a: RankedAssignment, b: RankedAssignment): number {
  if (b.importanceScore !== a.importanceScore) {
    return b.importanceScore - a.importanceScore;
  }

  if (a.dueInHours !== b.dueInHours) {
    if (a.dueInHours === null) {
      return 1;
    }

    if (b.dueInHours === null) {
      return -1;
    }

    return a.dueInHours - b.dueInHours;
  }

  if (b.scoreBreakdown.impactScore !== a.scoreBreakdown.impactScore) {
    return b.scoreBreakdown.impactScore - a.scoreBreakdown.impactScore;
  }

  if (b.scoreBreakdown.effortScore !== a.scoreBreakdown.effortScore) {
    return b.scoreBreakdown.effortScore - a.scoreBreakdown.effortScore;
  }

  return b.scoreBreakdown.courseGuardrail - a.scoreBreakdown.courseGuardrail;
}

function countCourses(selected: RankedAssignment[]): Map<string, number> {
  const counts = new Map<string, number>();

  for (const item of selected) {
    counts.set(item.courseId, (counts.get(item.courseId) ?? 0) + 1);
  }

  return counts;
}

function dedupeAssignments(assignments: RankedAssignment[]): RankedAssignment[] {
  const seen = new Set<string>();
  const deduped: RankedAssignment[] = [];

  for (const assignment of assignments) {
    if (seen.has(assignment.assignmentId)) {
      continue;
    }

    seen.add(assignment.assignmentId);
    deduped.push(assignment);
  }

  return deduped;
}

export function getDueInHours(dueAt: string | null, now: Date): number | null {
  if (!dueAt) {
    return null;
  }

  const dueDate = new Date(dueAt);
  return (dueDate.getTime() - now.getTime()) / MS_PER_HOUR;
}

function isDueToday(dueAt: string | null, now: Date): boolean {
  if (!dueAt) {
    return false;
  }

  const dueDate = new Date(dueAt);
  return (
    dueDate.getFullYear() === now.getFullYear() &&
    dueDate.getMonth() === now.getMonth() &&
    dueDate.getDate() === now.getDate()
  );
}

export function getSyncFreshness(
  lastSyncAt: string | null | undefined,
  now = new Date(),
): RankedAssignment["syncFreshness"] {
  if (!lastSyncAt) {
    return "very_stale";
  }

  const ageMs = now.getTime() - new Date(lastSyncAt).getTime();

  if (ageMs <= 12 * MS_PER_HOUR) {
    return "fresh";
  }

  if (ageMs <= MS_PER_DAY) {
    return "warning";
  }

  if (ageMs <= 2 * MS_PER_DAY) {
    return "stale";
  }

  return "very_stale";
}

function getReminderPriority(
  assignment: RankedAssignment,
): ReminderPriority | null {
  if (
    (assignment.assignmentState === "missing" || assignment.assignmentState === "overdue") &&
    assignment.importanceScore >= 40
  ) {
    return "critical";
  }

  if (
    assignment.dueInHours !== null &&
    (
      assignment.dueInHours <= 12 ||
      (assignment.scoreBreakdown.impactScore >= 18 && assignment.dueInHours <= 72)
    )
  ) {
    return assignment.dueInHours <= 12 && assignment.importanceScore >= 45
      ? "critical"
      : "high";
  }

  if (assignment.dueInHours !== null && assignment.dueInHours <= 72) {
    return "medium";
  }

  return null;
}

function wasRemindedTooRecently(
  assignmentId: string,
  priority: ReminderPriority,
  history: ReminderHistoryEntry[] | undefined,
  now: Date,
): boolean {
  if (!history || history.length === 0) {
    return false;
  }

  const mostRecent = history
    .filter((entry) => entry.assignmentId === assignmentId)
    .sort((a, b) => new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime())[0];

  if (!mostRecent) {
    return false;
  }

  const elapsedHours =
    (now.getTime() - new Date(mostRecent.sentAt).getTime()) / MS_PER_HOUR;

  if (priority === "critical") {
    return elapsedHours < 24;
  }

  if (priority === "high") {
    return elapsedHours < 24;
  }

  return elapsedHours < 48;
}

function buildReminderMessage(
  assignment: RankedAssignment,
  priority: ReminderPriority,
): string {
  if (assignment.assignmentState === "missing" || assignment.assignmentState === "overdue") {
    return `You may have a missing ${assignment.courseName.toLowerCase()} assignment. Check ${assignment.title} before it gets worse.`;
  }

  if (assignment.bucket === "quick_win") {
    return `${assignment.title} is due ${describeDueTiming(assignment.dueInHours)}. This looks like a quick win.`;
  }

  if (assignment.bucket === "grade_boost") {
    return `${assignment.title} is due ${describeDueTiming(assignment.dueInHours)}. It could have a big grade impact.`;
  }

  if (priority === "critical" || priority === "high") {
    return `${assignment.title} is due ${describeDueTiming(assignment.dueInHours)}. This one should be handled soon.`;
  }

  return `${assignment.title} is due ${describeDueTiming(assignment.dueInHours)}. Keep it on your radar.`;
}

function describeDueTiming(dueInHours: number | null): string {
  if (dueInHours === null) {
    return "soon";
  }

  if (dueInHours < 0) {
    return "already";
  }

  if (dueInHours <= 24) {
    return "today";
  }

  if (dueInHours <= 48) {
    return "tomorrow";
  }

  return "soon";
}

function compareReminderCandidates(
  a: ReminderCandidate,
  b: ReminderCandidate,
): number {
  const priorityRank = { critical: 3, high: 2, medium: 1 };

  if (priorityRank[b.priority] !== priorityRank[a.priority]) {
    return priorityRank[b.priority] - priorityRank[a.priority];
  }

  return b.importanceScore - a.importanceScore;
}

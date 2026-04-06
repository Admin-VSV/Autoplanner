import {
  computeRecommendationDetails,
  type SubmissionState,
  type StudyPlannerAssignment,
} from "../../../studyplanner/recommendation-engine.ts";

export type AssignmentScoreInput = {
  title?: string | null;
  dueAt?: string | null;
  pointsPossible?: number | null;
  missing?: boolean | null;
  late?: boolean | null;
  submittedState?: string | null;
  courseNeglectDays?: number;
};

export type AssignmentScore = {
  bucket: string;
  urgencyScore: number;
  impactScore: number;
  importanceScore: number;
  recommendationReason: string;
};

function normalizeSubmissionState(submittedState?: string | null): SubmissionState {
  switch (submittedState) {
    case "submitted":
    case "graded":
    case "missing":
      return submittedState;
    default:
      return "not_submitted";
  }
}

export function computeAssignmentScore(input: AssignmentScoreInput): AssignmentScore {
  const assignment: StudyPlannerAssignment = {
    assignmentId: "scoring-preview",
    courseId: "course-preview",
    courseName: "Course",
    title: input.title ?? "Assignment",
    dueAt: input.dueAt ?? null,
    pointsPossible: input.pointsPossible ?? null,
    submissionState: normalizeSubmissionState(input.submittedState),
    missing: input.missing ?? false,
  };

  const recommendation = computeRecommendationDetails(
    assignment,
    {
      now: new Date(),
      lastSyncAt: new Date().toISOString(),
      courseHistory: {
        [assignment.courseId]: {
          daysSinceRecommended: input.courseNeglectDays ?? 0,
        },
      },
    },
  );

  return {
    bucket: recommendation.bucket,
    urgencyScore: recommendation.scoreBreakdown.urgencyScore,
    impactScore: recommendation.scoreBreakdown.impactScore,
    importanceScore: recommendation.scoreBreakdown.total,
    recommendationReason: recommendation.explanation,
  };
}

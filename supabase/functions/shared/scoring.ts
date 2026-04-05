export type AssignmentScoreInput = {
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

function hoursUntilDue(dueAt?: string | null): number | null {
  if (!dueAt) {
    return null;
  }

  const ms = new Date(dueAt).getTime() - Date.now();
  return ms / (1000 * 60 * 60);
}

function computeUrgencyScore(dueAt?: string | null, missing?: boolean | null): number {
  const hours = hoursUntilDue(dueAt);

  if (missing) {
    return 100;
  }

  if (hours === null) {
    return 20;
  }

  if (hours <= 0) {
    return 95;
  }

  if (hours <= 24) {
    return 90;
  }

  if (hours <= 72) {
    return 75;
  }

  if (hours <= 168) {
    return 55;
  }

  return 30;
}

function computeImpactScore(pointsPossible?: number | null, late?: boolean | null): number {
  const points = pointsPossible ?? 0;

  if (points >= 100) {
    return 90;
  }

  if (points >= 50) {
    return 75;
  }

  if (points >= 20) {
    return 60;
  }

  if (late) {
    return 55;
  }

  return 35;
}

function reasonLabel(urgencyScore: number, impactScore: number, hours: number | null): string {
  if (hours !== null && hours <= 24) {
    return "Due very soon";
  }

  if (impactScore >= 75) {
    return "High grade impact";
  }

  if (urgencyScore >= 75) {
    return "Urgent deadline";
  }

  return "Good quick win";
}

function computeBucket(dueAt?: string | null): string {
  const hours = hoursUntilDue(dueAt);

  if (hours === null) {
    return "someday";
  }

  if (hours <= 0) {
    return "overdue";
  }

  if (hours <= 36) {
    return "urgent";
  }

  if (hours <= 168) {
    return "soon";
  }

  return "later";
}

export function computeAssignmentScore(input: AssignmentScoreInput): AssignmentScore {
  const urgencyScore = computeUrgencyScore(input.dueAt, input.missing);
  const impactScore = computeImpactScore(input.pointsPossible, input.late);
  const hours = hoursUntilDue(input.dueAt);
  const guardrailBoost = Math.min((input.courseNeglectDays ?? 0) * 2, 12);
  const submittedPenalty = input.submittedState === "submitted" ? 40 : 0;
  const importanceScore = Math.max(
    0,
    Math.round((urgencyScore * 0.55) + (impactScore * 0.35) + guardrailBoost - submittedPenalty),
  );

  return {
    bucket: computeBucket(input.dueAt),
    urgencyScore,
    impactScore,
    importanceScore,
    recommendationReason: reasonLabel(urgencyScore, impactScore, hours),
  };
}

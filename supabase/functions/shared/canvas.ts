import { fetchWithRetry } from "./http.ts";

export type CanvasCourse = {
  id: number;
  name: string;
  course_code?: string | null;
  workflow_state?: string | null;
  enrollments?: Array<{
    type?: string | null;
    computed_current_grade?: string | null;
    computed_final_grade?: string | null;
  }>;
};

export type CanvasAssignment = {
  id: number;
  course_id: number;
  name: string;
  description?: string | null;
  html_url?: string | null;
  due_at?: string | null;
  unlock_at?: string | null;
  lock_at?: string | null;
  points_possible?: number | null;
  grading_type?: string | null;
  submission_types?: string[] | null;
  has_submitted_submissions?: boolean | null;
  is_quiz_assignment?: boolean | null;
  published?: boolean | null;
};

export type CanvasSubmission = {
  assignment_id: number;
  workflow_state?: string | null;
  score?: number | null;
  grade?: string | null;
  submitted_at?: string | null;
  missing?: boolean | null;
  late?: boolean | null;
  excused?: boolean | null;
};

const DEFAULT_HEADERS = {
  "Content-Type": "application/json",
};

async function canvasRequest<T>(
  canvasDomain: string,
  accessToken: string,
  path: string,
): Promise<T> {
  const response = await fetchWithRetry(`https://${canvasDomain}/api/v1${path}`, {
    headers: {
      ...DEFAULT_HEADERS,
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Canvas request failed (${response.status}): ${body}`);
  }

  return await response.json() as T;
}

export async function fetchCanvasCourses(
  canvasDomain: string,
  accessToken: string,
): Promise<CanvasCourse[]> {
  return await canvasRequest<CanvasCourse[]>(
    canvasDomain,
    accessToken,
    "/courses?enrollment_state=active&include[]=total_scores&per_page=100",
  );
}

export async function fetchCanvasAssignments(
  canvasDomain: string,
  accessToken: string,
  canvasCourseId: number,
): Promise<CanvasAssignment[]> {
  return await canvasRequest<CanvasAssignment[]>(
    canvasDomain,
    accessToken,
    `/courses/${canvasCourseId}/assignments?order_by=due_at&per_page=100`,
  );
}

export async function fetchCanvasSubmission(
  canvasDomain: string,
  accessToken: string,
  canvasCourseId: number,
  canvasAssignmentId: number,
): Promise<CanvasSubmission> {
  const response = await fetchWithRetry(
    `https://${canvasDomain}/api/v1/courses/${canvasCourseId}/assignments/${canvasAssignmentId}/submissions/self`,
    {
      headers: {
        ...DEFAULT_HEADERS,
        Authorization: `Bearer ${accessToken}`,
      },
    },
  );

  if (response.status === 404) {
    return { assignment_id: canvasAssignmentId };
  }

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Canvas request failed (${response.status}): ${body}`);
  }

  return await response.json() as CanvasSubmission;
}

export async function fetchCanvasUserProfile(
  canvasDomain: string,
  accessToken: string,
): Promise<{ id: number; name?: string | null }> {
  return await canvasRequest<{ id: number; name?: string | null }>(
    canvasDomain,
    accessToken,
    "/users/self/profile",
  );
}

export function mapEnrollment(course: CanvasCourse) {
  const primary = course.enrollments?.[0];

  return {
    enrollment_type: primary?.type ?? null,
    grade_current: primary?.computed_current_grade ?? null,
    grade_final: primary?.computed_final_grade ?? null,
  };
}
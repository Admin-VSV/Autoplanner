import {
  fetchCanvasAssignments,
  fetchCanvasCourses,
  fetchCanvasSubmission,
  mapEnrollment,
} from "./canvas.ts";
import {
  mapTokenFields,
  needsTokenRefresh,
  refreshCanvasAccessToken,
  type CanvasConnectionRecord,
} from "./canvas-auth.ts";
import { computeAssignmentScore } from "./scoring.ts";

export type SyncSummary = {
  coursesSeen: number;
  assignmentsSeen: number;
  assignmentsUpdated: number;
  failedCourses: number;
  failedAssignments: number;
  warningCount: number;
  warnings: SyncWarning[];
  status: "succeeded" | "partial";
};

export type SyncWarning = {
  phase: string;
  canvasCourseId?: number;
  canvasAssignmentId?: number;
  message: string;
};

type ExistingAssignmentState = {
  override_status: string;
};

export type SyncEnv = {
  canvasClientId?: string | null;
  canvasClientSecret?: string | null;
};

export async function ensureFreshCanvasConnection(
  adminClient: any,
  connection: CanvasConnectionRecord,
  env: SyncEnv,
): Promise<CanvasConnectionRecord> {
  if (!needsTokenRefresh(connection.token_expires_at)) {
    return connection;
  }

  if (!connection.refresh_token) {
    throw new Error("Canvas access token expired and no refresh token is available");
  }

  if (!env.canvasClientId || !env.canvasClientSecret) {
    throw new Error("Canvas OAuth refresh needs CANVAS_CLIENT_ID and CANVAS_CLIENT_SECRET");
  }

  const token = await refreshCanvasAccessToken({
    canvasDomain: connection.canvas_domain,
    refreshToken: connection.refresh_token,
    clientId: env.canvasClientId,
    clientSecret: env.canvasClientSecret,
  });

  const nextFields = mapTokenFields(token);
  const { data, error } = await adminClient
    .from("canvas_connections")
    .update(nextFields)
    .eq("id", connection.id)
    .select("id, user_id, canvas_domain, access_token, refresh_token, token_expires_at")
    .single();

  if (error) {
    throw error;
  }

  return data as CanvasConnectionRecord;
}

async function recordSyncIssue(params: {
  adminClient: any;
  syncRunId: string;
  userId: string;
  phase: string;
  message: string;
  canvasCourseId?: number;
  canvasAssignmentId?: number;
}) {
  await params.adminClient
    .from("sync_run_issues")
    .insert({
      sync_run_id: params.syncRunId,
      user_id: params.userId,
      phase: params.phase,
      error_message: params.message,
      canvas_course_id: params.canvasCourseId ?? null,
      canvas_assignment_id: params.canvasAssignmentId ?? null,
    });
}

function toWarning(
  phase: string,
  error: unknown,
  canvasCourseId?: number,
  canvasAssignmentId?: number,
): SyncWarning {
  return {
    phase,
    canvasCourseId,
    canvasAssignmentId,
    message: error instanceof Error ? error.message : "unknown error",
  };
}

async function loadExistingAssignmentState(
  adminClient: any,
  assignmentId: string,
): Promise<ExistingAssignmentState | null> {
  const { data, error } = await adminClient
    .from("assignment_states")
    .select("override_status")
    .eq("assignment_id", assignmentId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data as ExistingAssignmentState | null;
}

function reconcileOverrideStatus(
  currentOverrideStatus: string | null | undefined,
  canvasSubmissionState: string | null,
) {
  const submittedInCanvas = canvasSubmissionState === "submitted" || canvasSubmissionState === "graded";

  if (!currentOverrideStatus || currentOverrideStatus === "none" || currentOverrideStatus === "snoozed") {
    return {
      overrideStatus: currentOverrideStatus ?? "none",
      conflictDetected: false,
      reconciliationNote: null,
    };
  }

  if (submittedInCanvas) {
    return {
      overrideStatus: "none",
      conflictDetected: false,
      reconciliationNote: "Cleared manual override after Canvas confirmed the submission on sync.",
    };
  }

  if (currentOverrideStatus === "already_submitted") {
    return {
      overrideStatus: currentOverrideStatus,
      conflictDetected: true,
      reconciliationNote: "Canvas has not confirmed the student's manual submitted override yet, so the override is still trusted.",
    };
  }

  return {
    overrideStatus: currentOverrideStatus,
    conflictDetected: false,
    reconciliationNote: null,
  };
}

export async function runCanvasSyncForConnection(params: {
  adminClient: any;
  connection: CanvasConnectionRecord;
  syncRunId: string;
  userId: string;
  triggerSource: string;
  env: SyncEnv;
}): Promise<SyncSummary> {
  const freshConnection = await ensureFreshCanvasConnection(
    params.adminClient,
    params.connection,
    params.env,
  );

  const courses = await fetchCanvasCourses(
    freshConnection.canvas_domain,
    freshConnection.access_token,
  );

  let assignmentsSeen = 0;
  let assignmentsUpdated = 0;
  let failedCourses = 0;
  let failedAssignments = 0;
  const warnings: SyncWarning[] = [];

  for (const course of courses) {
    try {
      const enrollment = mapEnrollment(course);

      const { data: upsertedCourse, error: courseError } = await params.adminClient
        .from("courses")
        .upsert({
          user_id: params.userId,
          canvas_course_id: course.id,
          name: course.name,
          course_code: course.course_code ?? null,
          workflow_state: course.workflow_state ?? null,
          grade_current: enrollment.grade_current,
          grade_final: enrollment.grade_final,
          enrollment_type: enrollment.enrollment_type,
          last_synced_at: new Date().toISOString(),
        }, { onConflict: "user_id,canvas_course_id" })
        .select("id")
        .single();

      if (courseError) {
        throw courseError;
      }

      const assignments = await fetchCanvasAssignments(
        freshConnection.canvas_domain,
        freshConnection.access_token,
        course.id,
      );

      assignmentsSeen += assignments.length;

      for (const assignment of assignments) {
        try {
          const submission = await fetchCanvasSubmission(
            freshConnection.canvas_domain,
            freshConnection.access_token,
            course.id,
            assignment.id,
          );

          const score = computeAssignmentScore({
            title: assignment.name,
            dueAt: assignment.due_at ?? null,
            pointsPossible: assignment.points_possible ?? null,
            missing: submission.missing ?? false,
            late: submission.late ?? false,
            submittedState: submission.workflow_state ?? null,
          });

          const { data: upsertedAssignment, error: assignmentError } = await params.adminClient
            .from("assignments")
            .upsert({
              user_id: params.userId,
              course_id: upsertedCourse.id,
              canvas_assignment_id: assignment.id,
              name: assignment.name,
              description: assignment.description ?? null,
              html_url: assignment.html_url ?? null,
              due_at: assignment.due_at ?? null,
              unlock_at: assignment.unlock_at ?? null,
              lock_at: assignment.lock_at ?? null,
              points_possible: assignment.points_possible ?? null,
              grading_type: assignment.grading_type ?? null,
              submission_types: assignment.submission_types ?? [],
              has_submitted_submissions: assignment.has_submitted_submissions ?? false,
              is_quiz_assignment: assignment.is_quiz_assignment ?? false,
              published: assignment.published ?? true,
              bucket: score.bucket,
              computed_importance_score: score.importanceScore,
              computed_impact_score: score.impactScore,
              computed_urgency_score: score.urgencyScore,
              recommendation_reason: score.recommendationReason,
              last_synced_at: new Date().toISOString(),
            }, { onConflict: "user_id,canvas_assignment_id" })
            .select("id")
            .single();

          if (assignmentError) {
            throw assignmentError;
          }

          const existingState = await loadExistingAssignmentState(
            params.adminClient,
            upsertedAssignment.id,
          );
          const reconciledState = reconcileOverrideStatus(
            existingState?.override_status,
            submission.workflow_state ?? null,
          );

          const { error: upsertStateError } = await params.adminClient
            .from("assignment_states")
            .upsert({
              assignment_id: upsertedAssignment.id,
              user_id: params.userId,
              canvas_submission_state: submission.workflow_state ?? null,
              canvas_score: submission.score ?? null,
              canvas_grade: submission.grade ?? null,
              submitted_at: submission.submitted_at ?? null,
              missing: submission.missing ?? false,
              late: submission.late ?? false,
              excused: submission.excused ?? false,
              override_status: reconciledState.overrideStatus,
              override_needs_review: reconciledState.conflictDetected,
              override_last_reconciled_at: new Date().toISOString(),
              override_reconciliation_note: reconciledState.reconciliationNote,
            }, { onConflict: "assignment_id" });

          if (upsertStateError) {
            throw upsertStateError;
          }

          if (reconciledState.conflictDetected) {
            const warning = {
              phase: "override_reconciliation",
              canvasCourseId: course.id,
              canvasAssignmentId: assignment.id,
              message: reconciledState.reconciliationNote ??
                "Canvas has not confirmed a manual override yet.",
            } satisfies SyncWarning;
            await recordSyncIssue({
              adminClient: params.adminClient,
              syncRunId: params.syncRunId,
              userId: params.userId,
              phase: warning.phase,
              message: warning.message,
              canvasCourseId: course.id,
              canvasAssignmentId: assignment.id,
            });
          }

          assignmentsUpdated += 1;
        } catch (error) {
          failedAssignments += 1;
          const warning = toWarning("assignment_sync", error, course.id, assignment.id);
          warnings.push(warning);
          await recordSyncIssue({
            adminClient: params.adminClient,
            syncRunId: params.syncRunId,
            userId: params.userId,
            phase: warning.phase,
            message: warning.message,
            canvasCourseId: course.id,
            canvasAssignmentId: assignment.id,
          });
        }
      }
    } catch (error) {
      failedCourses += 1;
      const warning = toWarning("course_sync", error, course.id);
      warnings.push(warning);
      await recordSyncIssue({
        adminClient: params.adminClient,
        syncRunId: params.syncRunId,
        userId: params.userId,
        phase: warning.phase,
        message: warning.message,
        canvasCourseId: course.id,
      });
    }
  }

  const status = warnings.length > 0 ? "partial" : "succeeded";
  const nextSyncAt = new Date(Date.now() + ((warnings.length > 0 ? 10 : 30) * 60 * 1000)).toISOString();

  await params.adminClient
    .from("canvas_connections")
    .update({
      last_synced_at: new Date().toISOString(),
      sync_status: "idle",
      last_sync_error_at: warnings.length > 0 ? new Date().toISOString() : null,
      last_sync_error_message: warnings.length > 0
        ? `${warnings.length} sync warning(s). See sync_run_issues for details.`
        : null,
      next_sync_at: nextSyncAt,
    })
    .eq("id", freshConnection.id);

  await params.adminClient
    .from("sync_runs")
    .update({
      status,
      completed_at: new Date().toISOString(),
      courses_seen: courses.length,
      assignments_seen: assignmentsSeen,
      assignments_updated: assignmentsUpdated,
      failed_courses: failedCourses,
      failed_assignments: failedAssignments,
      warnings,
      error_message: warnings.length > 0 ? `${warnings.length} partial sync warning(s)` : null,
    })
    .eq("id", params.syncRunId);

  return {
    coursesSeen: courses.length,
    assignmentsSeen,
    assignmentsUpdated,
    failedCourses,
    failedAssignments,
    warningCount: warnings.length,
    warnings,
    status,
  };
}

export async function markSyncFailure(adminClient: any, connectionId: string, syncRunId: string, error: unknown) {
  const message = error instanceof Error ? error.message : "unknown sync failure";

  await adminClient
    .from("canvas_connections")
    .update({
      sync_status: "error",
      last_sync_error_at: new Date().toISOString(),
      last_sync_error_message: message,
      next_sync_at: new Date(Date.now() + (10 * 60 * 1000)).toISOString(),
    })
    .eq("id", connectionId);

  await adminClient
    .from("sync_runs")
    .update({
      status: "failed",
      completed_at: new Date().toISOString(),
      error_message: message,
    })
    .eq("id", syncRunId);
}

export async function createSyncRun(adminClient: any, userId: string, connectionId: string, triggerSource: string) {
  const { data, error } = await adminClient
    .from("sync_runs")
    .insert({
      user_id: userId,
      canvas_connection_id: connectionId,
      trigger_source: triggerSource,
      status: "running",
      started_at: new Date().toISOString(),
    })
    .select("id")
    .single();

  if (error) {
    throw error;
  }

  await adminClient
    .from("canvas_connections")
    .update({ sync_status: "syncing" })
    .eq("id", connectionId);

  return data.id as string;
}

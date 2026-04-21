import AsyncStorage from '@react-native-async-storage/async-storage';

import type { StudyPlannerAssignment } from '../studyplanner/recommendation-engine';

const STORAGE_KEY = 'studyplanner.manual-assignments.v1';

export async function loadManualAssignments(): Promise<StudyPlannerAssignment[]> {
  const raw = await AsyncStorage.getItem(STORAGE_KEY);
  if (!raw) {
    return [];
  }

  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed
      .filter((item) => item && typeof item.assignmentId === 'string')
      .map((item) => ({
        assignmentId: String(item.assignmentId),
        courseId: String(item.courseId ?? 'manual-course'),
        courseName: String(item.courseName ?? 'Manual course'),
        title: String(item.title ?? 'Untitled assignment'),
        dueAt: typeof item.dueAt === 'string' ? item.dueAt : null,
        pointsPossible: typeof item.pointsPossible === 'number' ? item.pointsPossible : null,
        submissionState:
          item.submissionState === 'submitted' ||
          item.submissionState === 'graded' ||
          item.submissionState === 'missing'
            ? item.submissionState
            : 'not_submitted',
        manualOverrideState:
          item.manualOverrideState === 'done' || item.manualOverrideState === 'already_submitted'
            ? item.manualOverrideState
            : null,
        missing: Boolean(item.missing),
        sourceType: item.sourceType === 'paste_import' ? 'paste_import' : 'manual',
        confidenceLevel:
          item.confidenceLevel === 'high' || item.confidenceLevel === 'medium'
            ? item.confidenceLevel
            : 'low',
        canvasUrl: typeof item.canvasUrl === 'string' ? item.canvasUrl : null,
      })) satisfies StudyPlannerAssignment[];
  } catch {
    return [];
  }
}

export async function saveManualAssignments(assignments: StudyPlannerAssignment[]) {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(assignments));
}

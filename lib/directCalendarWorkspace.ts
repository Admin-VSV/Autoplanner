import AsyncStorage from '@react-native-async-storage/async-storage';

import type { StudyPlannerAssignment } from '../studyplanner/recommendation-engine';

const STORAGE_KEY = 'studyplanner.direct-calendar-workspace.v1';

export type DirectCalendarWorkspace = {
  feedUrl: string;
  assignments: StudyPlannerAssignment[];
  lastSyncAt: string | null;
};

export async function loadDirectCalendarWorkspace(): Promise<DirectCalendarWorkspace | null> {
  const raw = await AsyncStorage.getItem(STORAGE_KEY);
  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.feedUrl !== 'string' || !Array.isArray(parsed.assignments)) {
      return null;
    }

    return {
      feedUrl: parsed.feedUrl,
      assignments: parsed.assignments
        .filter((item: any) => item && typeof item.assignmentId === 'string')
        .map((item: any) => ({
          assignmentId: String(item.assignmentId),
          courseId: String(item.courseId ?? 'calendar-course'),
          courseName: String(item.courseName ?? 'Canvas course'),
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
          sourceType: 'calendar_feed',
          confidenceLevel: item.confidenceLevel === 'high' ? 'high' : 'medium',
          canvasUrl: typeof item.canvasUrl === 'string' ? item.canvasUrl : null,
        })) satisfies StudyPlannerAssignment[],
      lastSyncAt: typeof parsed.lastSyncAt === 'string' ? parsed.lastSyncAt : null,
    };
  } catch {
    return null;
  }
}

export async function saveDirectCalendarWorkspace(workspace: DirectCalendarWorkspace) {
  await AsyncStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      feedUrl: workspace.feedUrl,
      assignments: workspace.assignments,
      lastSyncAt: workspace.lastSyncAt,
    }),
  );
}

export async function clearDirectCalendarWorkspace() {
  await AsyncStorage.removeItem(STORAGE_KEY);
}

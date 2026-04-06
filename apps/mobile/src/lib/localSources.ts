import AsyncStorage from "@react-native-async-storage/async-storage";

import type { StudyPilotAssignment } from "../../../../studypilot/recommendation-engine";
import {
  balancedStudentAssignments,
  mostlyDoneStudentAssignments,
  overwhelmedStudentAssignments,
} from "../../../../studypilot/fixtures";

const STORAGE_KEY = "studypilot.local-sources.v1";

export type SourceMode = "canvas" | "calendar" | "manual" | "demo";
export type DemoPreset = "balanced" | "overwhelmed" | "mostly_done";

export type LocalSourceState = {
  selectedSource: SourceMode;
  demoPreset: DemoPreset;
  demoAssignments: StudyPilotAssignment[];
  manualAssignments: StudyPilotAssignment[];
  calendarAssignments: StudyPilotAssignment[];
  calendarImportedAt: string | null;
  calendarFeedHint: string | null;
  lastUpdatedAt: string | null;
};

export type CalendarImportResult = {
  assignments: StudyPilotAssignment[];
  importedAt: string;
  sourceLabel: string | null;
};

export type ManualAssignmentInput = {
  courseName: string;
  title: string;
  dueAt: string | null;
  pointsPossible: number | null;
};

const demoPresets: Record<DemoPreset, StudyPilotAssignment[]> = {
  balanced: balancedStudentAssignments,
  overwhelmed: overwhelmedStudentAssignments,
  mostly_done: mostlyDoneStudentAssignments,
};

const defaultState: LocalSourceState = {
  selectedSource: "canvas",
  demoPreset: "balanced",
  demoAssignments: cloneAssignments(demoPresets.balanced),
  manualAssignments: [],
  calendarAssignments: [],
  calendarImportedAt: null,
  calendarFeedHint: null,
  lastUpdatedAt: null,
};

export async function loadLocalSourceState(): Promise<LocalSourceState> {
  const raw = await AsyncStorage.getItem(STORAGE_KEY);
  if (!raw) {
    return defaultState;
  }

  try {
    const parsed = JSON.parse(raw) as Partial<LocalSourceState>;
    return {
      ...defaultState,
      ...parsed,
      demoAssignments: sanitizeAssignments(parsed.demoAssignments, cloneAssignments(demoPresets.balanced)),
      manualAssignments: sanitizeAssignments(parsed.manualAssignments, []),
      calendarAssignments: sanitizeAssignments(parsed.calendarAssignments, []),
    };
  } catch {
    return defaultState;
  }
}

export async function setSelectedSource(source: SourceMode): Promise<LocalSourceState> {
  return await updateState((current) => ({
    ...current,
    selectedSource: source,
  }));
}

export async function loadDemoPreset(preset: DemoPreset): Promise<LocalSourceState> {
  return await updateState((current) => ({
    ...current,
    selectedSource: "demo",
    demoPreset: preset,
    demoAssignments: cloneAssignments(demoPresets[preset]),
    lastUpdatedAt: new Date().toISOString(),
  }));
}

export async function addManualAssignment(input: ManualAssignmentInput): Promise<LocalSourceState> {
  const assignment: StudyPilotAssignment = {
    assignmentId: `manual-${Date.now()}-${Math.round(Math.random() * 100000)}`,
    courseId: toCourseId(input.courseName),
    courseName: input.courseName.trim(),
    title: input.title.trim(),
    dueAt: input.dueAt,
    pointsPossible: input.pointsPossible,
    submissionState: "not_submitted",
    manualOverrideState: null,
  };

  return await updateState((current) => ({
    ...current,
    selectedSource: "manual",
    manualAssignments: sortAssignments([...current.manualAssignments, assignment]),
    lastUpdatedAt: new Date().toISOString(),
  }));
}

export async function updateManualAssignment(
  assignmentId: string,
  input: ManualAssignmentInput,
): Promise<LocalSourceState> {
  return await updateState((current) => ({
    ...current,
    selectedSource: "manual",
    manualAssignments: sortAssignments(
      current.manualAssignments.map((assignment) => {
        if (assignment.assignmentId !== assignmentId) {
          return assignment;
        }

        return {
          ...assignment,
          courseId: toCourseId(input.courseName),
          courseName: input.courseName.trim(),
          title: input.title.trim(),
          dueAt: input.dueAt,
          pointsPossible: input.pointsPossible,
        };
      }),
    ),
    lastUpdatedAt: new Date().toISOString(),
  }));
}

export async function deleteManualAssignment(assignmentId: string): Promise<LocalSourceState> {
  return await updateState((current) => ({
    ...current,
    selectedSource: "manual",
    manualAssignments: current.manualAssignments.filter((assignment) => assignment.assignmentId !== assignmentId),
    lastUpdatedAt: new Date().toISOString(),
  }));
}

export async function clearSourceAssignments(source: Extract<SourceMode, "manual" | "calendar">): Promise<LocalSourceState> {
  return await updateState((current) => ({
    ...current,
    [source === "manual" ? "manualAssignments" : "calendarAssignments"]: [],
    ...(source === "calendar"
      ? { calendarImportedAt: null, calendarFeedHint: null }
      : {}),
    lastUpdatedAt: new Date().toISOString(),
  }));
}

export async function importCalendarFeed(input: string): Promise<CalendarImportResult> {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error("Paste a Canvas calendar feed URL or raw .ics calendar text.");
  }

  const text = isLikelyUrl(trimmed)
    ? await fetchCalendarFeed(trimmed)
    : trimmed;

  const assignments = parseCalendarAssignments(text);
  if (assignments.length === 0) {
    throw new Error("No assignments were found in that calendar feed.");
  }

  return {
    assignments,
    importedAt: new Date().toISOString(),
    sourceLabel: isLikelyUrl(trimmed) ? trimmed : "pasted iCal text",
  };
}

export async function saveImportedCalendar(result: CalendarImportResult): Promise<LocalSourceState> {
  return await updateState((current) => ({
    ...current,
    selectedSource: "calendar",
    calendarAssignments: sortAssignments(result.assignments),
    calendarImportedAt: result.importedAt,
    calendarFeedHint: result.sourceLabel,
    lastUpdatedAt: result.importedAt,
  }));
}

export async function updateLocalAssignmentOverride(
  source: Extract<SourceMode, "demo" | "manual" | "calendar">,
  assignmentId: string,
  override: StudyPilotAssignment["manualOverrideState"],
): Promise<LocalSourceState> {
  return await updateState((current) => {
    const key = sourceKey(source);
    return {
      ...current,
      [key]: current[key].map((assignment) => {
        if (assignment.assignmentId !== assignmentId) {
          return assignment;
        }

        return {
          ...assignment,
          manualOverrideState: override,
        };
      }),
      lastUpdatedAt: new Date().toISOString(),
    };
  });
}

export function getAssignmentsForSource(state: LocalSourceState, source: SourceMode): StudyPilotAssignment[] {
  switch (source) {
    case "demo":
      return state.demoAssignments;
    case "manual":
      return state.manualAssignments;
    case "calendar":
      return state.calendarAssignments;
    default:
      return [];
  }
}

async function updateState(mutator: (current: LocalSourceState) => LocalSourceState): Promise<LocalSourceState> {
  const current = await loadLocalSourceState();
  const next = mutator(current);
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  return next;
}

async function fetchCalendarFeed(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(
      `Could not fetch that calendar feed (${response.status}). If your device blocks the URL, paste the raw .ics text instead.`,
    );
  }

  return await response.text();
}

function parseCalendarAssignments(text: string): StudyPilotAssignment[] {
  const unfolded = unfoldIcsLines(text);
  const events = splitEvents(unfolded);

  return sortAssignments(
    events
      .map((event, index) => toCalendarAssignment(event, index))
      .filter((assignment): assignment is StudyPilotAssignment => assignment !== null),
  );
}

function unfoldIcsLines(text: string): string[] {
  const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines = normalized.split("\n");
  const unfolded: string[] = [];

  for (const line of lines) {
    if ((line.startsWith(" ") || line.startsWith("\t")) && unfolded.length > 0) {
      unfolded[unfolded.length - 1] += line.slice(1);
    } else {
      unfolded.push(line);
    }
  }

  return unfolded;
}

function splitEvents(lines: string[]): Record<string, string>[] {
  const events: Record<string, string>[] = [];
  let current: Record<string, string> | null = null;

  for (const line of lines) {
    if (line === "BEGIN:VEVENT") {
      current = {};
      continue;
    }

    if (line === "END:VEVENT") {
      if (current) {
        events.push(current);
      }
      current = null;
      continue;
    }

    if (!current) {
      continue;
    }

    const separatorIndex = line.indexOf(":");
    if (separatorIndex <= 0) {
      continue;
    }

    const rawKey = line.slice(0, separatorIndex);
    const value = line.slice(separatorIndex + 1);
    const baseKey = rawKey.split(";")[0].toUpperCase();
    current[baseKey] = current[baseKey]
      ? `${current[baseKey]}\n${unescapeIcsValue(value)}`
      : unescapeIcsValue(value);
  }

  return events;
}

function unescapeIcsValue(value: string): string {
  return value
    .replace(/\\n/gi, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\");
}

function toCalendarAssignment(event: Record<string, string>, index: number): StudyPilotAssignment | null {
  const summary = event.SUMMARY?.trim();
  if (!summary) {
    return null;
  }

  const parsedSummary = parseCanvasSummary(summary);
  const dueAt = parseCalendarDate(event.DTSTART ?? event.DUE ?? event.DTEND ?? null);
  const courseName = inferCourseName(event, parsedSummary.courseName, summary);
  const description = [
    event.DESCRIPTION ?? "",
    event["X-ALT-DESC"] ?? "",
    event.LOCATION ?? "",
  ].join("\n");
  const pointsPossible = inferPoints(description);
  const missing = /missing|late/i.test(description);
  const uid = inferAssignmentId(event.UID?.trim(), summary, index);
  const courseId = inferCourseId(event.URL ?? null, courseName);

  return {
    assignmentId: uid,
    courseId,
    courseName,
    title: parsedSummary.title,
    dueAt,
    pointsPossible,
    submissionState: missing ? "missing" : "not_submitted",
    manualOverrideState: null,
    missing,
  };
}

function parseCalendarDate(rawValue: string | null): string | null {
  if (!rawValue) {
    return null;
  }

  if (/^\d{8}T\d{6}Z$/.test(rawValue)) {
    const year = Number(rawValue.slice(0, 4));
    const month = Number(rawValue.slice(4, 6)) - 1;
    const day = Number(rawValue.slice(6, 8));
    const hour = Number(rawValue.slice(9, 11));
    const minute = Number(rawValue.slice(11, 13));
    const second = Number(rawValue.slice(13, 15));
    return new Date(Date.UTC(year, month, day, hour, minute, second)).toISOString();
  }

  if (/^\d{8}T\d{6}$/.test(rawValue)) {
    const year = Number(rawValue.slice(0, 4));
    const month = Number(rawValue.slice(4, 6)) - 1;
    const day = Number(rawValue.slice(6, 8));
    const hour = Number(rawValue.slice(9, 11));
    const minute = Number(rawValue.slice(11, 13));
    const second = Number(rawValue.slice(13, 15));
    return new Date(year, month, day, hour, minute, second).toISOString();
  }

  if (/^\d{8}$/.test(rawValue)) {
    const year = Number(rawValue.slice(0, 4));
    const month = Number(rawValue.slice(4, 6)) - 1;
    const day = Number(rawValue.slice(6, 8));
    return new Date(year, month, day, 23, 59, 0).toISOString();
  }

  const parsed = new Date(rawValue);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function inferCourseName(
  event: Record<string, string>,
  summaryCourseName: string | null,
  summary: string,
): string {
  if (summaryCourseName) {
    return summaryCourseName;
  }

  const categories = event.CATEGORIES?.split(",").map((item) => item.trim()).filter(Boolean) ?? [];
  if (categories.length > 0) {
    return categories[0];
  }

  const description = [event.DESCRIPTION ?? "", event["X-ALT-DESC"] ?? ""].join("\n");
  const courseMatch = description.match(/course[:\s]+([^\n<]+)/i);
  if (courseMatch?.[1]) {
    return courseMatch[1].trim();
  }

  const contextMatch = description.match(/calendar[:\s]+([^\n<]+)/i);
  if (contextMatch?.[1]) {
    return contextMatch[1].trim();
  }

  const titleMatch = summary.match(/^([^:|-]{2,40})[:|-]\s+.+$/);
  if (titleMatch?.[1]) {
    return titleMatch[1].trim();
  }

  return "Imported calendar";
}

function inferPoints(description: string): number | null {
  const match = description.match(/(\d+(?:\.\d+)?)\s*(?:points?|pts?)/i);
  if (!match) {
    return null;
  }

  return Number(match[1]);
}

function sanitizeAssignments(
  value: StudyPilotAssignment[] | undefined,
  fallback: StudyPilotAssignment[],
): StudyPilotAssignment[] {
  if (!Array.isArray(value)) {
    return fallback;
  }

  return value
    .filter((item): item is StudyPilotAssignment => Boolean(item?.assignmentId && item?.courseId && item?.title))
    .map((item) => ({
      ...item,
      manualOverrideState: item.manualOverrideState ?? null,
      submissionState: item.submissionState ?? "not_submitted",
      dueAt: item.dueAt ?? null,
      pointsPossible: item.pointsPossible ?? null,
      courseName: item.courseName ?? "Unknown course",
    }));
}

function sourceKey(source: Extract<SourceMode, "demo" | "manual" | "calendar">) {
  switch (source) {
    case "demo":
      return "demoAssignments";
    case "manual":
      return "manualAssignments";
    case "calendar":
      return "calendarAssignments";
  }
}

function sortAssignments(assignments: StudyPilotAssignment[]): StudyPilotAssignment[] {
  return [...assignments].sort((left, right) => {
    if (left.dueAt && right.dueAt) {
      return new Date(left.dueAt).getTime() - new Date(right.dueAt).getTime();
    }

    if (left.dueAt) {
      return -1;
    }

    if (right.dueAt) {
      return 1;
    }

    return left.title.localeCompare(right.title);
  });
}

function cloneAssignments(assignments: StudyPilotAssignment[]): StudyPilotAssignment[] {
  return assignments.map((assignment) => ({ ...assignment }));
}

function toCourseId(courseName: string): string {
  const slug = slugify(courseName);
  return slug.length > 0 ? slug : `course-${Date.now()}`;
}

function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function isLikelyUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

function parseCanvasSummary(summary: string): { title: string; courseName: string | null } {
  const match = summary.match(/^(.*?)\s+\[([^\[\]]+)\s+\[[^\]]+\]\]$/);
  if (!match) {
    return {
      title: summary,
      courseName: null,
    };
  }

  return {
    title: match[1].trim(),
    courseName: match[2].trim(),
  };
}

function inferAssignmentId(uid: string | undefined, summary: string, index: number): string {
  const assignmentMatch = uid?.match(/event-assignment-(\d+)/i);
  if (assignmentMatch?.[1]) {
    return `calendar-assignment-${assignmentMatch[1]}`;
  }

  return `calendar-${slugify(summary)}-${index}`;
}

function inferCourseId(url: string | null, courseName: string): string {
  const courseMatch = url?.match(/include_contexts=course_(\d+)/i);
  if (courseMatch?.[1]) {
    return `canvas-course-${courseMatch[1]}`;
  }

  return toCourseId(courseName);
}

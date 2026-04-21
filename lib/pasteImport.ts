import type {
  StudyPlannerAssignment,
} from '../studyplanner/recommendation-engine';

export type PasteImportResult = {
  assignments: StudyPlannerAssignment[];
  warnings: string[];
};

const COURSE_LABEL_REGEX = /^(course|class|subject|context)\s*[:\-]\s*(.+)$/i;
const POINTS_REGEX = /(\d+(?:\.\d+)?)\s*(?:pts?|points?)\b/i;
const URL_REGEX = /(https?:\/\/[^\s)]+)(?:\)|\s|$)/i;
const ISO_DATE_REGEX = /\b\d{4}-\d{2}-\d{2}(?:[ T]\d{1,2}:\d{2})?\b/;
const MONTH_DATE_REGEX = /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}(?:,\s*\d{4})?(?:\s*(?:at)?\s*\d{1,2}:\d{2}\s*(?:am|pm)?)?/i;

export function importAssignmentsFromCanvasPaste(
  raw: string,
  now = new Date(),
): PasteImportResult {
  const normalized = raw.replace(/\r/g, '').trim();
  if (!normalized) {
    return {
      assignments: [],
      warnings: ['Paste a Canvas assignment list or assignment details first.'],
    };
  }

  const blocks = normalized
    .split(/\n\s*\n+/)
    .map((block) => block.trim())
    .filter(Boolean);

  const parsedAssignments = blocks
    .map((block, index) => parsePasteBlock(block, now, index))
    .filter((assignment): assignment is StudyPlannerAssignment => assignment !== null);

  if (parsedAssignments.length > 0) {
    return {
      assignments: dedupeAssignments(parsedAssignments),
      warnings: [],
    };
  }

  const fallbackAssignments = normalized
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 3)
    .slice(0, 20)
    .map((line, index) => buildImportedAssignment({
      title: stripSummaryCourseSuffix(line),
      courseName: inferCourseNameFromTitle(line) ?? 'Imported from Canvas',
      dueAt: null,
      pointsPossible: null,
      canvasUrl: extractFirstUrl(line),
      now,
      index,
    }));

  return {
    assignments: dedupeAssignments(fallbackAssignments),
    warnings: [
      'Study Planner could not find clean due dates in that paste, so these came in as low-confidence imports.',
    ],
  };
}

function parsePasteBlock(
  block: string,
  now: Date,
  index: number,
): StudyPlannerAssignment | null {
  const lines = block
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return null;
  }

  const courseLine = lines.find((line) => COURSE_LABEL_REGEX.test(line));
  const courseName = courseLine
    ? courseLine.match(COURSE_LABEL_REGEX)?.[2]?.trim() ?? null
    : inferCourseNameFromTitle(lines[0]);

  const title = findTitle(lines);
  if (!title) {
    return null;
  }

  const dueAt = findDueAt(lines, now);
  const pointsPossible = findPointsPossible(lines);
  const canvasUrl = lines
    .map(extractFirstUrl)
    .find((value): value is string => Boolean(value)) ?? null;

  return buildImportedAssignment({
    title,
    courseName: courseName ?? 'Imported from Canvas',
    dueAt,
    pointsPossible,
    canvasUrl,
    now,
    index,
  });
}

function findTitle(lines: string[]) {
  for (const line of lines) {
    if (COURSE_LABEL_REGEX.test(line)) {
      continue;
    }

    if (/^(due|available until|until|points?|score|grade|url)\b/i.test(line)) {
      continue;
    }

    const stripped = stripSummaryCourseSuffix(line)
      .replace(URL_REGEX, '')
      .trim();

    if (stripped.length >= 3) {
      return stripped;
    }
  }

  return null;
}

function findDueAt(lines: string[], now: Date) {
  for (const line of lines) {
    const normalized = line
      .replace(/^(due|available until|until|deadline)\s*[:\-]?\s*/i, '')
      .trim();

    const direct = parseDateCandidate(normalized, now);
    if (direct) {
      return direct;
    }

    const isoMatch = normalized.match(ISO_DATE_REGEX)?.[0] ?? null;
    if (isoMatch) {
      const parsedIso = parseDateCandidate(isoMatch, now);
      if (parsedIso) {
        return parsedIso;
      }
    }

    const monthMatch = normalized.match(MONTH_DATE_REGEX)?.[0] ?? null;
    if (monthMatch) {
      const parsedMonth = parseDateCandidate(monthMatch, now);
      if (parsedMonth) {
        return parsedMonth;
      }
    }
  }

  return null;
}

function findPointsPossible(lines: string[]) {
  for (const line of lines) {
    const match = line.match(POINTS_REGEX);
    if (match) {
      return Number(match[1]);
    }
  }

  return null;
}

function parseDateCandidate(value: string, now: Date) {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return new Date(`${trimmed}T23:59:00`).toISOString();
  }

  if (/^\d{4}-\d{2}-\d{2} \d{1,2}:\d{2}$/.test(trimmed)) {
    return new Date(trimmed.replace(' ', 'T')).toISOString();
  }

  const withYear = /\b\d{4}\b/.test(trimmed)
    ? trimmed
    : `${trimmed.replace(/\bat\b/i, ' ')} ${now.getFullYear()}`;
  const parsed = new Date(withYear);

  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return parsed.toISOString();
}

function inferCourseNameFromTitle(value: string) {
  const match = value.match(/\[(.+)\]\s*$/);
  return match?.[1]?.trim() ?? null;
}

function stripSummaryCourseSuffix(value: string) {
  return value.replace(/\s*\[[^\]]+\]\s*$/, '').trim();
}

function extractFirstUrl(value: string) {
  const match = value.match(URL_REGEX);
  return match?.[1] ?? null;
}

function buildImportedAssignment(params: {
  title: string;
  courseName: string;
  dueAt: string | null;
  pointsPossible: number | null;
  canvasUrl: string | null;
  now: Date;
  index: number;
}): StudyPlannerAssignment {
  const slug = slugify(`${params.courseName}-${params.title}-${params.dueAt ?? params.index}`);

  return {
    assignmentId: `paste-${params.now.getTime()}-${params.index}-${slug}`,
    courseId: `paste-${slugify(params.courseName)}`,
    courseName: params.courseName,
    title: params.title,
    dueAt: params.dueAt,
    pointsPossible: params.pointsPossible,
    submissionState: 'not_submitted',
    manualOverrideState: null,
    missing: false,
    sourceType: 'paste_import',
    confidenceLevel: 'low',
    canvasUrl: params.canvasUrl,
  };
}

function dedupeAssignments(assignments: StudyPlannerAssignment[]) {
  const seen = new Set<string>();

  return assignments.filter((assignment) => {
    const key = [assignment.courseName, assignment.title, assignment.dueAt ?? 'none'].join('::');
    if (seen.has(key)) {
      return false;
    }

    seen.add(key);
    return true;
  });
}

function slugify(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}

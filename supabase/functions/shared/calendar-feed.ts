import { computeAssignmentScore } from "./scoring.ts";

export type CalendarFeedConnectionRecord = {
  id: string;
  user_id: string;
  feed_url: string;
};

type CalendarEvent = {
  id: string;
  title: string;
  startsAt: string | null;
  description: string | null;
  url: string | null;
};

type ExistingCalendarAssignmentRow = {
  id: string;
  external_event_id: string;
};

export async function runCalendarFeedSyncForConnection(params: {
  adminClient: any;
  connection: CalendarFeedConnectionRecord;
  userId: string;
}) {
  await params.adminClient
    .from("calendar_feed_connections")
    .update({
      sync_status: "syncing",
      last_sync_error_at: null,
      last_sync_error_message: null,
    })
    .eq("id", params.connection.id);

  try {
    const feedResponse = await fetch(params.connection.feed_url);
    if (!feedResponse.ok) {
      throw new Error(`calendar feed request failed with ${feedResponse.status}`);
    }

    const raw = await feedResponse.text();
    const allEvents = parseIcs(raw);
    const assignmentEvents = allEvents.filter(looksLikeAssignment);

    const { data: existingAssignments, error: existingAssignmentsError } = await params.adminClient
      .from("calendar_assignments")
      .select("id,external_event_id")
      .eq("user_id", params.userId)
      .eq("calendar_feed_connection_id", params.connection.id);

    if (existingAssignmentsError) {
      throw existingAssignmentsError;
    }

    const activeIds = new Set(assignmentEvents.map((event) => event.id));
    const existingAssignmentRows = (existingAssignments ?? []) as ExistingCalendarAssignmentRow[];
    const staleIds = existingAssignmentRows
      .filter((assignment) => !activeIds.has(assignment.external_event_id))
      .map((assignment) => assignment.id);

    if (staleIds.length > 0) {
      const { error: deleteError } = await params.adminClient
        .from("calendar_assignments")
        .delete()
        .in("id", staleIds);

      if (deleteError) {
        throw deleteError;
      }
    }

    const rows = assignmentEvents.map((event) => {
      const score = computeAssignmentScore({
        title: stripCourseName(event.title),
        dueAt: event.startsAt,
        pointsPossible: null,
        missing: false,
        late: false,
        submittedState: "not_submitted",
      });

      return {
        user_id: params.userId,
        calendar_feed_connection_id: params.connection.id,
        external_event_id: event.id,
        course_name: extractCourseName(event.title),
        title: stripCourseName(event.title),
        description: event.description,
        due_at: event.startsAt,
        html_url: event.url,
        bucket: score.bucket,
        computed_importance_score: score.importanceScore,
        computed_impact_score: score.impactScore,
        computed_urgency_score: score.urgencyScore,
        recommendation_reason: score.recommendationReason,
        last_synced_at: new Date().toISOString(),
      };
    });

    if (rows.length > 0) {
      const { error: assignmentError } = await params.adminClient
        .from("calendar_assignments")
        .upsert(rows, { onConflict: "user_id,external_event_id" });

      if (assignmentError) {
        throw assignmentError;
      }
    }

    await params.adminClient
      .from("calendar_feed_connections")
      .update({
        last_synced_at: new Date().toISOString(),
        last_sync_error_at: null,
        last_sync_error_message: null,
        sync_status: "idle",
        next_sync_at: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
      })
      .eq("id", params.connection.id);

    return {
      syncedCount: rows.length,
      lastSyncedAt: new Date().toISOString(),
    };
  } catch (error) {
    await markCalendarFeedSyncFailure(params.adminClient, params.connection.id, error);
    throw error;
  }
}

export async function markCalendarFeedSyncFailure(
  adminClient: any,
  connectionId: string,
  error: unknown,
) {
  const message = error instanceof Error ? error.message : "unknown calendar feed sync failure";

  await adminClient
    .from("calendar_feed_connections")
    .update({
      sync_status: "error",
      last_sync_error_at: new Date().toISOString(),
      last_sync_error_message: message,
      next_sync_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    })
    .eq("id", connectionId);
}

function parseIcs(raw: string): CalendarEvent[] {
  const unfolded = raw.replace(/\r?\n[ \t]/g, "");
  const eventBlocks = unfolded.split("BEGIN:VEVENT").slice(1);

  return eventBlocks
    .map((block) => {
      const title = readField(block, "SUMMARY");
      if (!title) {
        return null;
      }

      return {
        id: readField(block, "UID") ?? `${title}-${readField(block, "DTSTART") ?? "unknown"}`,
        title,
        startsAt: normalizeIcsDate(readField(block, "DTSTART")),
        description: readField(block, "DESCRIPTION"),
        url: normalizeExternalUrl(readField(block, "URL")),
      };
    })
    .filter((event): event is CalendarEvent => event !== null);
}

function readField(block: string, fieldName: string) {
  const regex = new RegExp(`${fieldName}(;[^:]+)?:([^\\n\\r]+)`);
  const match = block.match(regex);
  return match ? decodeIcsText(match[2].trim()) : null;
}

function decodeIcsText(value: string) {
  return value
    .replace(/\\n/g, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\");
}

function normalizeExternalUrl(value: string | null) {
  if (!value) {
    return null;
  }

  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? value : null;
  } catch {
    return null;
  }
}

function normalizeIcsDate(value: string | null) {
  if (!value) {
    return null;
  }

  if (/^\d{8}T\d{6}Z$/.test(value)) {
    const year = value.slice(0, 4);
    const month = value.slice(4, 6);
    const day = value.slice(6, 8);
    const hour = value.slice(9, 11);
    const minute = value.slice(11, 13);
    const second = value.slice(13, 15);
    return `${year}-${month}-${day}T${hour}:${minute}:${second}Z`;
  }

  if (/^\d{8}$/.test(value)) {
    const year = value.slice(0, 4);
    const month = value.slice(4, 6);
    const day = value.slice(6, 8);
    return `${year}-${month}-${day}T00:00:00`;
  }

  return value;
}

function looksLikeAssignment(event: CalendarEvent) {
  return event.id.startsWith("event-assignment-") || /\[[^\]]+\]\s*$/.test(event.title);
}

function extractCourseName(title: string) {
  const match = title.match(/\[([^\]]+)\]\s*$/);
  return match ? match[1].trim() : "Canvas calendar";
}

function stripCourseName(title: string) {
  return title.replace(/\s*\[[^\]]+\]\s*$/, "").trim();
}

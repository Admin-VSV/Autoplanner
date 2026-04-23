import { Platform } from 'react-native';

export type CalendarEvent = {
  id: string;
  title: string;
  startsAt: string | null;
  description: string | null;
  url: string | null;
};

export function getDefaultCalendarFeedUrl() {
  const directUrl = process.env.EXPO_PUBLIC_CANVAS_CALENDAR_FEED_URL?.trim();
  return directUrl || '';
}

export function hasCalendarConfig(feedUrl?: string | null) {
  return Boolean((feedUrl ?? getDefaultCalendarFeedUrl()).trim());
}

export function isValidCanvasFeedUrl(feedUrl: string) {
  const trimmed = feedUrl.trim();
  if (!trimmed) {
    return false;
  }

  try {
    const url = new URL(trimmed);
    return (
      (url.protocol === 'https:' || url.protocol === 'http:') &&
      url.hostname.toLowerCase().includes('instructure.com') &&
      /\/feeds\/calendars\/.+\.ics(\?.*)?$/i.test(url.pathname + url.search)
    );
  } catch {
    return false;
  }
}

export async function loadCalendarEvents(
  feedUrl?: string | null,
  limit = 50,
): Promise<CalendarEvent[]> {
  const resolvedFeedUrl = (feedUrl ?? getDefaultCalendarFeedUrl()).trim();
  if (!resolvedFeedUrl) {
    return [];
  }

  let response: Response;

  try {
    response = await fetch(resolveCalendarRequestUrl(resolvedFeedUrl));
  } catch (error) {
    if (Platform.OS === 'web') {
      throw new Error(
        'Calendar proxy is not reachable. Run "npm run calendar-proxy" in another terminal, then refresh the page.',
      );
    }

    throw error;
  }

  if (!response.ok) {
    if (Platform.OS === 'web' && response.status === 502) {
      throw new Error(
        'Calendar proxy could not reach Canvas. Double-check the feed URL and try again.',
      );
    }

    throw new Error(`Calendar feed request failed with ${response.status}.`);
  }

  const raw = await response.text();
  return parseIcs(raw).slice(0, limit);
}

function resolveCalendarRequestUrl(feedUrl: string) {
  if (Platform.OS !== 'web') {
    return feedUrl;
  }

  const proxyBase =
    process.env.EXPO_PUBLIC_CALENDAR_PROXY_URL?.trim() || 'http://localhost:8787';

  return `${proxyBase.replace(/\/$/, '')}/calendar-feed?url=${encodeURIComponent(feedUrl)}`;
}

function parseIcs(raw: string): CalendarEvent[] {
  const unfolded = raw.replace(/\r?\n[ \t]/g, '');
  const eventBlocks = unfolded.split('BEGIN:VEVENT').slice(1);

  return eventBlocks
    .map((block) => {
      const title = readField(block, 'SUMMARY');
      const startsAt = readField(block, 'DTSTART');
      const endsAt = readField(block, 'DTEND');
      const description = readField(block, 'DESCRIPTION') ?? readField(block, 'X-ALT-DESC');
      const url = normalizeExternalUrl(readField(block, 'URL')) ?? extractFirstUrl(description);
      const normalizedStart = normalizeIcsDate(startsAt) ?? normalizeIcsDate(endsAt);
      const uid = readField(block, 'UID') ?? `${title ?? 'event'}-${normalizedStart ?? 'unknown'}`;

      if (!title) {
        return null;
      }

      return {
        id: uid,
        title,
        startsAt: normalizedStart,
        description: cleanCalendarText(description),
        url,
      };
    })
    .filter((event): event is CalendarEvent => event !== null)
    .sort((a, b) => {
      if (!a.startsAt && !b.startsAt) {
        return 0;
      }

      if (!a.startsAt) {
        return 1;
      }

      if (!b.startsAt) {
        return -1;
      }

      return a.startsAt.localeCompare(b.startsAt);
    });
}

function readField(block: string, fieldName: string) {
  const regex = new RegExp(`${fieldName}(;[^:]+)?:([^\\n\\r]+)`);
  const match = block.match(regex);
  return match ? decodeIcsText(match[2].trim()) : null;
}

function decodeIcsText(value: string) {
  return value
    .replace(/\\n/g, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\');
}

function cleanCalendarText(value: string | null) {
  if (!value) {
    return null;
  }

  return value
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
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

  if (/^\d{8}T\d{6}$/.test(value)) {
    const year = value.slice(0, 4);
    const month = value.slice(4, 6);
    const day = value.slice(6, 8);
    const hour = value.slice(9, 11);
    const minute = value.slice(11, 13);
    const second = value.slice(13, 15);
    return new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}`).toISOString();
  }

  if (/^\d{8}$/.test(value)) {
    const year = value.slice(0, 4);
    const month = value.slice(4, 6);
    const day = value.slice(6, 8);
    return `${year}-${month}-${day}T00:00:00`;
  }

  return value;
}

function extractFirstUrl(value: string | null) {
  if (!value) {
    return null;
  }

  const match = value.match(/https?:\/\/[^\s)]+/i);
  return match?.[0] ?? null;
}

function normalizeExternalUrl(value: string | null) {
  if (!value) {
    return null;
  }

  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? value : null;
  } catch {
    return null;
  }
}

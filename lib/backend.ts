import * as WebBrowser from 'expo-web-browser';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';

import type {
  ManualOverrideState,
  ReminderHistoryEntry,
  StudyPlannerAssignment,
} from '../studyplanner/recommendation-engine';
import type {
  CanvasConnectionDetailsRow,
  CanvasConnectionStatusRow,
  DashboardFeedRow,
  ProfileRow,
  ReminderDeliveryRow,
  ReminderPreferenceRow,
} from './contracts';

WebBrowser.maybeCompleteAuthSession();

const DEFAULT_SUPABASE_URL = 'https://ywnnxsfztmjmpyauzlry.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inl3bm54c2Z6dG1qbXB5YXV6bHJ5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU0MjU5NjMsImV4cCI6MjA5MTAwMTk2M30.a63zuz0Yvo6z52hXQb8h73lUpSu_n8k0RyDyXuJyELk';

type CalendarConnectionRow = {
  feed_url: string;
  last_synced_at: string | null;
};

type CalendarAssignmentRow = {
  id: string;
  course_name: string;
  title: string;
  due_at: string | null;
  computed_importance_score: number | null;
  override_status: string | null;
};

let cachedClient: SupabaseClient | null = null;
let authSubscriptionCleanup: (() => void) | null = null;

export type BackendSnapshot = {
  assignments: StudyPlannerAssignment[];
  lastSyncAt: string | null;
  canvasDomain: string | null;
};

export type CalendarBackendSnapshot = {
  assignments: StudyPlannerAssignment[];
  lastSyncAt: string | null;
  feedUrl: string | null;
};

export type ReminderSettings = {
  remindersEnabled: boolean;
  maxDailyReminders: number;
};

export async function loadStudentProfileName(): Promise<string> {
  const client = getBackendClient();
  const session = await requireStudentSession();

  const { data, error } = await client
    .from('profiles')
    .select('display_name')
    .eq('user_id', session.user.id)
    .maybeSingle<ProfileRow>();

  if (error) {
    throw new Error(error.message);
  }

  return data?.display_name?.trim() ?? '';
}

export async function saveStudentProfileName(displayName: string): Promise<string> {
  const client = getBackendClient();
  const session = await requireStudentSession();
  const trimmed = displayName.trim();

  const { data, error } = await client
    .from('profiles')
    .upsert(
      {
        user_id: session.user.id,
        display_name: trimmed || null,
      },
      { onConflict: 'user_id' },
    )
    .select('display_name')
    .single<ProfileRow>();

  if (error) {
    throw new Error(error.message);
  }

  return data.display_name?.trim() ?? '';
}

export async function updateStudentEmail(nextEmail: string): Promise<void> {
  const client = getBackendClient();
  await requireStudentSession();

  const { error } = await client.auth.updateUser({
    email: nextEmail.trim().toLowerCase(),
  });

  if (error) {
    throw new Error(error.message);
  }
}

function getSupabaseUrl() {
  return process.env.EXPO_PUBLIC_SUPABASE_URL?.trim() || DEFAULT_SUPABASE_URL;
}

function getSupabaseAnonKey() {
  return process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim() || DEFAULT_SUPABASE_ANON_KEY;
}

export function hasBackendConfig() {
  return Boolean(getSupabaseUrl() && getSupabaseAnonKey());
}

export function getBackendClient() {
  if (!hasBackendConfig()) {
    throw new Error('Supabase environment variables are missing.');
  }

  if (!cachedClient) {
    cachedClient = createClient(
      getSupabaseUrl(),
      getSupabaseAnonKey(),
      {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: Platform.OS === 'web',
          storage: Platform.OS === 'web' ? undefined : AsyncStorage,
        },
      },
    );
  }

  return cachedClient;
}

export async function getStudentSession() {
  const client = getBackendClient();
  const {
    data: { session },
    error,
  } = await client.auth.getSession();

  if (error) {
    throw new Error(error.message);
  }

  if (session?.user?.is_anonymous) {
    await client.auth.signOut();
    return null;
  }

  return session;
}

export async function requireStudentSession() {
  const session = await getStudentSession();

  if (session) {
    return session;
  }

  throw new Error('Sign in to your Study Planner account before connecting Canvas.');
}

export async function signUpStudent(email: string, password: string) {
  const client = getBackendClient();
  const { data, error } = await client.auth.signUp({
    email: email.trim(),
    password,
  });

  if (error) {
    throw new Error(error.message);
  }

  if (data.session) {
    return {
      session: data.session,
      needsEmailConfirmation: false,
    };
  }

  try {
    const signedIn = await signInStudent(email, password);
    return {
      session: signedIn,
      needsEmailConfirmation: false,
    };
  } catch (signInError) {
    const message =
      signInError instanceof Error ? signInError.message : 'Check your email to finish sign-up.';

    if (/confirm|verified|not confirmed/i.test(message)) {
      return {
        session: null,
        needsEmailConfirmation: true,
      };
    }

    throw signInError;
  }
}

export async function signInStudent(email: string, password: string) {
  const client = getBackendClient();
  const { data, error } = await client.auth.signInWithPassword({
    email: email.trim(),
    password,
  });

  if (error || !data.session) {
    throw new Error(error?.message ?? 'Could not sign you in right now.');
  }

  return data.session;
}

export async function signOutStudent() {
  const client = getBackendClient();
  const { error } = await client.auth.signOut();

  if (error) {
    throw new Error(error.message);
  }
}

export function subscribeToStudentAuthChanges(onChange: (session: Session | null) => void) {
  const client = getBackendClient();

  authSubscriptionCleanup?.();

  const {
    data: { subscription },
  } = client.auth.onAuthStateChange((_event, session) => {
    if (session?.user?.is_anonymous) {
      void client.auth.signOut().then(() => onChange(null));
      return;
    }

    onChange(session);
  });

  authSubscriptionCleanup = () => {
    subscription.unsubscribe();
    authSubscriptionCleanup = null;
  };

  return authSubscriptionCleanup;
}

export async function connectCanvasAndSync(canvasDomain: string) {
  const client = getBackendClient();
  const session = await requireStudentSession();

  const startResponse = await fetch(
    `${getSupabaseUrl()}/functions/v1/canvas-oauth-start`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ canvasDomain }),
    },
  );

  if (!startResponse.ok) {
    throw new Error(await readError(startResponse));
  }

  const { authorizeUrl } = await startResponse.json();
  const authResult = await WebBrowser.openAuthSessionAsync(authorizeUrl);

  if (authResult.type !== 'success' && authResult.type !== 'dismiss') {
    throw new Error('Canvas authorization did not complete.');
  }

  const syncResponse = await fetch(
    `${getSupabaseUrl()}/functions/v1/canvas-sync`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
      },
    },
  );

  if (!syncResponse.ok) {
    throw new Error(await readError(syncResponse));
  }

  return syncResponse.json();
}

export async function loadBackendSnapshot(): Promise<BackendSnapshot> {
  const client = getBackendClient();
  await requireStudentSession();

  const { data: assignments, error: assignmentsError } = await client.rpc(
    'get_dashboard_feed',
    {
      limit_count: 40,
    },
  );

  if (assignmentsError) {
    throw new Error(assignmentsError.message);
  }

  const { data: connectionDetails, error: connectionDetailsError } = await client.rpc(
    'get_canvas_connection_details',
  );

  if (connectionDetailsError) {
    throw new Error(connectionDetailsError.message);
  }

  const detailsRow = (connectionDetails?.[0] ?? null) as CanvasConnectionDetailsRow | null;

  const { data: connectionStatus, error: connectionStatusError } = await client.rpc(
    'get_canvas_connection_status',
  );

  if (connectionStatusError) {
    throw new Error(connectionStatusError.message);
  }

  const statusRow =
    (connectionStatus?.[0] as CanvasConnectionStatusRow | undefined) ??
    detailsRow;

  return {
    assignments: ((assignments ?? []) as DashboardFeedRow[]).map(mapCandidateToAssignment),
    lastSyncAt: statusRow?.last_synced_at ?? null,
    canvasDomain: detailsRow?.canvas_domain ?? null,
  };
}

export async function markAssignmentOverride(
  assignmentId: string,
  override: Exclude<ManualOverrideState, 'dismissed_today' | null>,
) {
  const client = getBackendClient();

  const { error } = await client.rpc('mark_assignment_override', {
    target_assignment_id: assignmentId,
    next_status: override,
    note: 'Updated from mobile UI',
  });

  if (error) {
    throw new Error(error.message);
  }
}

export async function saveCalendarFeedAndSync(feedUrl: string) {
  const session = await requireStudentSession();

  const response = await fetch(
    `${getSupabaseUrl()}/functions/v1/calendar-feed-sync`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ feedUrl }),
    },
  );

  if (!response.ok) {
    throw new Error(await readError(response));
  }

  return response.json();
}

export async function loadCalendarBackendSnapshot(): Promise<CalendarBackendSnapshot> {
  const client = getBackendClient();
  const session = await requireStudentSession();

  const { data: connection, error: connectionError } = await client
    .from('calendar_feed_connections')
    .select('feed_url,last_synced_at')
    .eq('user_id', session.user.id)
    .eq('is_active', true)
    .maybeSingle<CalendarConnectionRow>();

  if (connectionError) {
    throw new Error(connectionError.message);
  }

  const { data: assignments, error: assignmentsError } = await client
    .from('calendar_assignments')
    .select('id,course_name,title,due_at,computed_importance_score,override_status')
    .eq('user_id', session.user.id)
    .order('computed_importance_score', { ascending: false })
    .order('due_at', { ascending: true, nullsFirst: false })
    .limit(40)
    .returns<CalendarAssignmentRow[]>();

  if (assignmentsError) {
    throw new Error(assignmentsError.message);
  }

  return {
    assignments: (assignments ?? []).map(mapCalendarAssignmentToAssignment),
    lastSyncAt: connection?.last_synced_at ?? null,
    feedUrl: connection?.feed_url ?? null,
  };
}

export async function markCalendarAssignmentOverride(
  assignmentId: string,
  override: Exclude<ManualOverrideState, 'dismissed_today' | null>,
) {
  const client = getBackendClient();

  const { error } = await client.rpc('mark_calendar_assignment_override', {
    target_assignment_id: assignmentId,
    next_status: override,
  });

  if (error) {
    throw new Error(error.message);
  }
}

export async function loadReminderSettings(): Promise<ReminderSettings> {
  const client = getBackendClient();
  const session = await requireStudentSession();

  const { data, error } = await client
    .from('reminder_preferences')
    .select('reminders_enabled,max_daily_reminders')
    .eq('user_id', session.user.id)
    .maybeSingle<ReminderPreferenceRow>();

  if (error) {
    throw new Error(error.message);
  }

  if (data) {
    return {
      remindersEnabled: data.reminders_enabled,
      maxDailyReminders: data.max_daily_reminders,
    };
  }

  const defaults = {
    user_id: session.user.id,
    reminders_enabled: true,
    max_daily_reminders: 2,
  };

  const { data: created, error: createError } = await client
    .from('reminder_preferences')
    .upsert(defaults, { onConflict: 'user_id' })
    .select('reminders_enabled,max_daily_reminders')
    .single<ReminderPreferenceRow>();

  if (createError) {
    throw new Error(createError.message);
  }

  return {
    remindersEnabled: created.reminders_enabled,
    maxDailyReminders: created.max_daily_reminders,
  };
}

export async function saveReminderSettings(settings: ReminderSettings): Promise<ReminderSettings> {
  const client = getBackendClient();
  const session = await requireStudentSession();

  const { data, error } = await client
    .from('reminder_preferences')
    .upsert(
      {
        user_id: session.user.id,
        reminders_enabled: settings.remindersEnabled,
        max_daily_reminders: settings.maxDailyReminders,
      },
      { onConflict: 'user_id' },
    )
    .select('reminders_enabled,max_daily_reminders')
    .single<ReminderPreferenceRow>();

  if (error) {
    throw new Error(error.message);
  }

  return {
    remindersEnabled: data.reminders_enabled,
    maxDailyReminders: data.max_daily_reminders,
  };
}

export async function loadReminderHistory(limit = 50): Promise<ReminderHistoryEntry[]> {
  const client = getBackendClient();
  const session = await requireStudentSession();

  const { data, error } = await client
    .from('reminder_deliveries')
    .select('assignment_id,priority,sent_at')
    .eq('user_id', session.user.id)
    .eq('status', 'sent')
    .not('sent_at', 'is', null)
    .order('sent_at', { ascending: false })
    .limit(limit)
    .returns<ReminderDeliveryRow[]>();

  if (error) {
    throw new Error(error.message);
  }

  return (data ?? [])
    .filter((row) => row.sent_at)
    .map((row) => ({
      assignmentId: row.assignment_id,
      priority: row.priority === 'critical' || row.priority === 'high' ? row.priority : 'medium',
      sentAt: row.sent_at as string,
    }));
}

export async function loadTodayReminderCount(): Promise<number> {
  const client = getBackendClient();
  const session = await requireStudentSession();
  const startOfDayIso = new Date(new Date().setHours(0, 0, 0, 0)).toISOString();

  const { count, error } = await client
    .from('reminder_deliveries')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', session.user.id)
    .eq('status', 'sent')
    .gte('sent_at', startOfDayIso);

  if (error) {
    throw new Error(error.message);
  }

  return count ?? 0;
}

export async function registerDevicePushToken(token: string, platformName: string) {
  const client = getBackendClient();
  await requireStudentSession();

  const { error } = await client.rpc('register_device_push_token', {
    token,
    platform_name: platformName,
  });

  if (error) {
    throw new Error(error.message);
  }
}

function mapCandidateToAssignment(row: DashboardFeedRow): StudyPlannerAssignment {
  return {
    assignmentId: row.id,
    courseId: row.course_id,
    courseName: row.course_name,
    title: row.name,
    dueAt: row.due_at,
    pointsPossible: row.points_possible,
    submissionState: mapSubmissionState(row.canvas_submission_state),
    manualOverrideState: mapOverrideState(row.override_status),
    missing: row.missing ?? false,
  };
}

function mapSubmissionState(
  value: string | null,
): StudyPlannerAssignment['submissionState'] {
  if (value === 'submitted' || value === 'graded' || value === 'missing') {
    return value;
  }

  if (value === 'not_submitted') {
    return 'not_submitted';
  }

  return 'unknown';
}

function mapOverrideState(value: string | null): ManualOverrideState {
  if (value === 'done' || value === 'already_submitted') {
    return value;
  }

  if (value === 'snoozed') {
    return 'dismissed_today';
  }

  return null;
}

function mapCalendarAssignmentToAssignment(row: CalendarAssignmentRow): StudyPlannerAssignment {
  return {
    assignmentId: row.id,
    courseId: `calendar-${slugify(row.course_name)}`,
    courseName: row.course_name,
    title: row.title,
    dueAt: row.due_at,
    pointsPossible: null,
    submissionState: 'not_submitted',
    manualOverrideState: mapOverrideState(row.override_status),
    missing: false,
  };
}

function slugify(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-');
}

async function readError(response: Response) {
  try {
    const payload = await response.json();
    return payload.error ?? JSON.stringify(payload);
  } catch {
    return await response.text();
  }
}

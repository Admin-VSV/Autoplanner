import * as WebBrowser from 'expo-web-browser';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createClient,
  type AuthChangeEvent,
  type Session,
  type SupabaseClient,
  type User,
} from '@supabase/supabase-js';
import { Platform } from 'react-native';

import type {
  ProfileRow,
  ReminderPreferences,
  ReminderPreferencesUpdate,
  StudyPlannerSnapshotResponse,
} from './contracts';
import type {
  ManualOverrideState,
  StudyPlannerAssignment,
} from '../studyplanner/recommendation-engine';

WebBrowser.maybeCompleteAuthSession();

const DEFAULT_SUPABASE_URL = 'https://ywnnxsfztmjmpyauzlry.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inl3bm54c2Z6dG1qbXB5YXV6bHJ5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU0MjU5NjMsImV4cCI6MjA5MTAwMTk2M30.a63zuz0Yvo6z52hXQb8h73lUpSu_n8k0RyDyXuJyELk';
const DEFAULT_NATIVE_AUTH_REDIRECT_URL = 'studyplanner://auth/callback';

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
  html_url: string | null;
  description: string | null;
};

let cachedClient: SupabaseClient | null = null;
let authSubscriptionCleanup: (() => void) | null = null;

export type SocialAuthProvider = 'apple' | 'google' | 'azure';

const SOCIAL_PROVIDER_LABELS: Record<SocialAuthProvider, string> = {
  apple: 'Apple',
  google: 'Google',
  azure: 'Microsoft',
};

export type BackendSnapshot = {
  assignments: StudyPlannerAssignment[];
  lastSyncAt: string | null;
  canvasDomain: string | null;
  reminderHistory: StudyPlannerSnapshotResponse['reminderHistory'];
  dailyPushCount: number;
  maxDailyPushes: number;
  syncStatus: string | null;
  lastSyncErrorMessage: string | null;
  nextSyncAt: string | null;
};

export type CalendarBackendSnapshot = {
  assignments: StudyPlannerAssignment[];
  lastSyncAt: string | null;
  feedUrl: string | null;
};

export type StudentProfile = {
  displayName: string | null;
  email: string | null;
};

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
          flowType: 'pkce',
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
  const redirectTo = getEmailConfirmationRedirectUrl();
  const { data, error } = await client.auth.signUp({
    email: email.trim(),
    password,
    options: redirectTo ? { emailRedirectTo: redirectTo } : undefined,
  });

  if (error) {
    throw new Error(error.message);
  }

  if (!data.user) {
    throw new Error('Study Planner could not start email verification right now.');
  }

  if (!isConfirmedEmailUser(data.user)) {
    if (data.session) {
      await client.auth.signOut();
    }

    return {
      session: null,
      needsEmailConfirmation: true,
    };
  }

  await client.auth.signOut();
  throw new Error(
    'Email verification must stay required for password sign-up. Check Supabase Auth settings before continuing.',
  );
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

  if (!isConfirmedEmailUser(data.session.user)) {
    await client.auth.signOut();
    throw new Error('Verify your email from the sign-up link before signing in.');
  }

  return data.session;
}

export async function signInWithSocialProvider(
  provider: SocialAuthProvider,
): Promise<Session | null> {
  const client = getBackendClient();
  const providerLabel = SOCIAL_PROVIDER_LABELS[provider];
  const redirectTo = getSocialAuthRedirectUrl();

  const { data, error } = await client.auth.signInWithOAuth({
    provider,
    options: {
      redirectTo,
      scopes: getSocialProviderScopes(provider),
      queryParams: getSocialProviderQueryParams(provider),
      skipBrowserRedirect: true,
    },
  });

  if (error) {
    throw new Error(error.message);
  }

  if (!data?.url) {
    throw new Error(`${providerLabel} sign-in could not start right now.`);
  }

  return completeOAuthBrowserSession(data.url, redirectTo, `${providerLabel} sign-in`);
}

export async function linkStudentSocialProvider(
  provider: SocialAuthProvider,
): Promise<Session | null> {
  const client = getBackendClient();
  const providerLabel = SOCIAL_PROVIDER_LABELS[provider];
  const redirectTo = getSocialAuthRedirectUrl();

  const { data, error } = await client.auth.linkIdentity({
    provider,
    options: {
      redirectTo,
      scopes: getSocialProviderScopes(provider),
      queryParams: getSocialProviderQueryParams(provider),
      skipBrowserRedirect: true,
    },
  });

  if (error) {
    throw new Error(normalizeLinkedIdentityError(error.message, providerLabel));
  }

  if (!data?.url) {
    throw new Error(`${providerLabel} setup could not start right now.`);
  }

  return completeOAuthBrowserSession(data.url, redirectTo, `${providerLabel} setup`);
}

export async function signOutStudent() {
  const client = getBackendClient();
  const { error } = await client.auth.signOut();

  if (error) {
    throw new Error(error.message);
  }
}

export function subscribeToStudentAuthChanges(
  onChange: (event: AuthChangeEvent, session: Session | null) => void,
) {
  const client = getBackendClient();

  authSubscriptionCleanup?.();

  const {
    data: { subscription },
  } = client.auth.onAuthStateChange((event, session) => {
    if (session?.user?.is_anonymous) {
      void client.auth.signOut().then(() => onChange('SIGNED_OUT', null));
      return;
    }

    onChange(event, session);
  });

  authSubscriptionCleanup = () => {
    subscription.unsubscribe();
    authSubscriptionCleanup = null;
  };

  return authSubscriptionCleanup;
}

export async function sendPasswordResetEmail(email: string) {
  const client = getBackendClient();
  const redirectTo = getPasswordResetRedirectUrl();
  const { error } = await client.auth.resetPasswordForEmail(email.trim(), redirectTo
    ? { redirectTo }
    : undefined);

  if (error) {
    throw new Error(error.message);
  }
}

export async function updateStudentPassword(nextPassword: string) {
  const client = getBackendClient();
  const { error } = await client.auth.updateUser({
    password: nextPassword,
  });

  if (error) {
    throw new Error(error.message);
  }
}

export async function changeStudentPassword(
  currentPassword: string,
  nextPassword: string,
) {
  const client = getBackendClient();
  const session = await requireStudentSession();
  const accountEmail = session.user.email?.trim().toLowerCase();

  if (!accountEmail) {
    throw new Error('Study Planner needs your account email before it can confirm a password change.');
  }

  const reauth = await client.auth.signInWithPassword({
    email: accountEmail,
    password: currentPassword,
  });

  if (reauth.error || !reauth.data.session) {
    throw new Error('Your current password does not match this Study Planner account.');
  }

  const { error } = await client.auth.updateUser({
    password: nextPassword,
  });

  if (error) {
    throw new Error(error.message);
  }

  return reauth.data.session;
}

export async function loadStudentProfile(): Promise<StudentProfile> {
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

  return {
    displayName:
      data?.display_name
      ?? session.user.user_metadata?.display_name
      ?? session.user.user_metadata?.full_name
      ?? null,
    email: session.user.email ?? null,
  };
}

export async function updateStudentDisplayName(nextDisplayName: string) {
  const client = getBackendClient();
  const session = await requireStudentSession();
  const trimmedDisplayName = nextDisplayName.trim();
  const { error } = await client
    .from('profiles')
    .upsert({
      user_id: session.user.id,
      display_name: trimmedDisplayName || null,
    });

  if (error) {
    throw new Error(error.message);
  }
}

export async function updateStudentEmail(nextEmail: string) {
  const client = getBackendClient();
  const redirectTo = getEmailConfirmationRedirectUrl();
  const { error } = await client.auth.updateUser({
    email: nextEmail.trim().toLowerCase(),
  }, redirectTo ? { emailRedirectTo: redirectTo } : undefined);

  if (error) {
    throw new Error(error.message);
  }
}

export async function createSessionFromAuthRedirectUrl(url: string) {
  const client = getBackendClient();
  const params = getAuthRedirectParams(url);
  const authError = params.get('error_description') ?? params.get('error');

  if (authError) {
    throw new Error(authError);
  }

  const accessToken = params.get('access_token');
  const refreshToken = params.get('refresh_token');
  const code = params.get('code');
  const flowType = params.get('type');

  if (accessToken && refreshToken) {
    const { data, error } = await client.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });

    if (error) {
      throw new Error(error.message);
    }

    return {
      session: data.session,
      flowType,
    };
  }

  if (code) {
    const exchange = await client.auth.exchangeCodeForSession(code);

    if (exchange.error) {
      throw new Error(exchange.error.message);
    }

    return {
      session: exchange.data.session,
      flowType,
    };
  }

  return {
    session: null,
    flowType,
  };
}

export async function loadStudentProfileName() {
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

  return data?.display_name ?? '';
}

export async function saveStudentProfileName(displayName: string) {
  const client = getBackendClient();
  const session = await requireStudentSession();
  const nextDisplayName = displayName.trim();

  const { data, error } = await client
    .from('profiles')
    .upsert({
      user_id: session.user.id,
      display_name: nextDisplayName || null,
    })
    .select('display_name')
    .single<ProfileRow>();

  if (error) {
    throw new Error(error.message);
  }

  return data.display_name ?? '';
}

export function hasPasswordRecoveryLink() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') {
    return false;
  }

  const search = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));

  return search.get('type') === 'recovery' || hash.get('type') === 'recovery';
}

export function clearAuthRedirectState() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') {
    return;
  }

  window.history.replaceState({}, document.title, window.location.pathname);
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

  return refreshCanvasSyncWithToken(session.access_token);
}

export async function connectCanvasWithAccessKeyAndSync(
  canvasDomain: string,
  accessToken: string,
) {
  const session = await requireStudentSession();

  const connectResponse = await fetch(
    `${getSupabaseUrl()}/functions/v1/canvas-token-connect`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        canvasDomain,
        accessToken,
      }),
    },
  );

  if (!connectResponse.ok) {
    throw new Error(await readError(connectResponse));
  }

  return refreshCanvasSyncWithToken(session.access_token);
}

export async function loadBackendSnapshot(): Promise<BackendSnapshot> {
  const session = await requireStudentSession();
  const response = await fetch(
    `${getSupabaseUrl()}/functions/v1/studyplanner-snapshot`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
      },
    },
  );

  if (!response.ok) {
    throw new Error(await readError(response));
  }

  const payload = await response.json() as StudyPlannerSnapshotResponse;

  return {
    assignments: (payload.assignments ?? []).map(normalizeLiveBackendAssignment),
    lastSyncAt: payload.lastSyncAt ?? null,
    canvasDomain: payload.canvasDomain ?? null,
    reminderHistory: payload.reminderHistory ?? [],
    dailyPushCount: payload.dailyPushCount ?? 0,
    maxDailyPushes: payload.maxDailyPushes ?? 2,
    syncStatus: payload.syncStatus ?? null,
    lastSyncErrorMessage: payload.lastSyncErrorMessage ?? null,
    nextSyncAt: payload.nextSyncAt ?? null,
  };
}

export async function loadReminderPreferences(): Promise<ReminderPreferences> {
  const client = getBackendClient();
  const { data, error } = await client.rpc('get_reminder_preferences');

  if (error) {
    throw new Error(error.message);
  }

  return mapReminderPreferencesRow(data);
}

export async function saveReminderPreferences(
  input: ReminderPreferencesUpdate,
): Promise<ReminderPreferences> {
  const client = getBackendClient();
  const { data, error } = await client.rpc('upsert_reminder_preferences', {
    next_reminders_enabled: input.remindersEnabled,
    next_preferred_channel: input.preferredChannel,
    next_quiet_hours_start: input.quietHoursStart,
    next_quiet_hours_end: input.quietHoursEnd,
    next_max_daily_reminders: input.maxDailyReminders,
  });

  if (error) {
    throw new Error(error.message);
  }

  return mapReminderPreferencesRow(data);
}

export async function registerDevicePushToken(token: string, platformName: string) {
  const client = getBackendClient();
  const { data, error } = await client.rpc('register_device_push_token', {
    token,
    platform_name: platformName,
  });

  if (error) {
    throw new Error(error.message);
  }

  return data;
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
    .select('id,course_name,title,due_at,computed_importance_score,override_status,html_url,description')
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

export async function refreshCanvasSync() {
  const session = await requireStudentSession();
  return refreshCanvasSyncWithToken(session.access_token);
}

function getSocialAuthRedirectUrl() {
  const configuredRedirect = process.env.EXPO_PUBLIC_SOCIAL_AUTH_REDIRECT_URL?.trim();

  if (configuredRedirect) {
    return configuredRedirect;
  }

  if (
    Platform.OS === 'web'
    && typeof window !== 'undefined'
    && !isLocalDevelopmentHost(window.location.hostname)
  ) {
    return `${window.location.origin}${window.location.pathname}`;
  }

  return getNativeAuthRedirectUrl();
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

function mapReminderPreferencesRow(row: any): ReminderPreferences {
  return {
    remindersEnabled: row?.reminders_enabled ?? true,
    preferredChannel: row?.preferred_channel === 'email' ? 'email' : 'push',
    quietHoursStart: row?.quiet_hours_start ?? null,
    quietHoursEnd: row?.quiet_hours_end ?? null,
    maxDailyReminders: typeof row?.max_daily_reminders === 'number'
      ? row.max_daily_reminders
      : 2,
  };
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
    sourceType: 'calendar_feed',
    confidenceLevel: 'medium',
    canvasUrl: row.html_url ?? extractFirstUrl(row.description),
  };
}

function normalizeLiveBackendAssignment(assignment: StudyPlannerAssignment): StudyPlannerAssignment {
  const sourceType = assignment.sourceType
    ?? inferLiveAssignmentSourceType(assignment);
  const confidenceLevel = assignment.confidenceLevel
    ?? inferConfidenceLevelForSource(sourceType);

  return {
    ...assignment,
    sourceType,
    confidenceLevel,
  };
}

function inferLiveAssignmentSourceType(assignment: StudyPlannerAssignment): StudyPlannerAssignment['sourceType'] {
  if (assignment.confidenceLevel === 'high') {
    return 'canvas_api';
  }

  if (assignment.confidenceLevel === 'medium') {
    return 'calendar_feed';
  }

  if (assignment.canvasUrl || assignment.submissionState !== 'unknown') {
    return 'canvas_api';
  }

  return 'canvas_api';
}

function inferConfidenceLevelForSource(
  sourceType: StudyPlannerAssignment['sourceType'],
): StudyPlannerAssignment['confidenceLevel'] {
  switch (sourceType) {
    case 'canvas_api':
      return 'high';
    case 'calendar_feed':
      return 'medium';
    case 'paste_import':
    case 'manual':
    case 'demo':
    default:
      return 'low';
  }
}

function extractFirstUrl(value: string | null) {
  if (!value) {
    return null;
  }

  const match = value.match(/https?:\/\/[^\s)]+/i);
  return match?.[0] ?? null;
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

async function refreshCanvasSyncWithToken(accessToken: string) {
  const syncResponse = await fetch(
    `${getSupabaseUrl()}/functions/v1/canvas-sync`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  );

  if (!syncResponse.ok) {
    throw new Error(await readError(syncResponse));
  }

  return syncResponse.json();
}

function getPasswordResetRedirectUrl() {
  const configuredRedirect = process.env.EXPO_PUBLIC_PASSWORD_RESET_REDIRECT_URL?.trim();

  if (configuredRedirect) {
    return configuredRedirect;
  }

  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    return window.location.origin;
  }

  return getNativeAuthRedirectUrl();
}

function getEmailConfirmationRedirectUrl() {
  const configuredRedirect = process.env.EXPO_PUBLIC_EMAIL_CONFIRMATION_REDIRECT_URL?.trim();

  if (configuredRedirect) {
    return configuredRedirect;
  }

  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    return `${window.location.origin}${window.location.pathname}`;
  }

  return getNativeAuthRedirectUrl();
}

function isConfirmedEmailUser(user: User | null | undefined) {
  return Boolean(user?.email_confirmed_at);
}

function getNativeAuthRedirectUrl() {
  return process.env.EXPO_PUBLIC_NATIVE_AUTH_REDIRECT_URL?.trim()
    || DEFAULT_NATIVE_AUTH_REDIRECT_URL;
}

function getSocialProviderScopes(provider: SocialAuthProvider) {
  return provider === 'azure' ? 'email' : undefined;
}

function getSocialProviderQueryParams(provider: SocialAuthProvider) {
  return provider === 'google' ? { prompt: 'select_account' } : undefined;
}

function isLocalDevelopmentHost(hostname: string) {
  return hostname === 'localhost' || hostname === '127.0.0.1';
}

function normalizeLinkedIdentityError(message: string, providerLabel: string) {
  const normalizedMessage = message.toLowerCase();

  if (normalizedMessage.includes('manual linking')) {
    return `Supabase needs manual identity linking enabled before ${providerLabel} can be added from Settings.`;
  }

  if (normalizedMessage.includes('already')) {
    return `${providerLabel} is already connected to this Study Planner account.`;
  }

  if (normalizedMessage.includes('provider') && normalizedMessage.includes('disabled')) {
    return `${providerLabel} sign-in is not enabled in Supabase yet.`;
  }

  return message;
}

async function completeOAuthBrowserSession(
  authUrl: string,
  redirectTo: string,
  actionLabel: string,
): Promise<Session | null> {
  const client = getBackendClient();

  if (Platform.OS === 'web') {
    if (typeof window === 'undefined') {
      throw new Error(`${actionLabel} could not open in this environment.`);
    }

    window.location.assign(authUrl);
    return null;
  }

  const authResult = await WebBrowser.openAuthSessionAsync(authUrl, redirectTo);

  if (authResult.type !== 'success') {
    throw new Error(`${actionLabel} was canceled before it completed.`);
  }

  const callbackUrl = new URL(authResult.url);
  const code = callbackUrl.searchParams.get('code');
  const oauthError =
    callbackUrl.searchParams.get('error_description') ??
    callbackUrl.searchParams.get('error');

  if (oauthError) {
    throw new Error(oauthError);
  }

  if (!code) {
    throw new Error(`${actionLabel} returned without an auth code.`);
  }

  const exchange = await client.auth.exchangeCodeForSession(code);

  if (exchange.error || !exchange.data.session) {
    throw new Error(exchange.error?.message ?? `${actionLabel} could not finish.`);
  }

  return exchange.data.session;
}

function getAuthRedirectParams(url: string) {
  const parsedUrl = new URL(url);
  const params = new URLSearchParams(parsedUrl.search);
  const hashParams = new URLSearchParams(parsedUrl.hash.replace(/^#/, ''));

  for (const [key, value] of hashParams.entries()) {
    if (!params.has(key)) {
      params.set(key, value);
    }
  }

  return params;
}

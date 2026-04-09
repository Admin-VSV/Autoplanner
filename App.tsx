import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  ActivityIndicator,
  Linking,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  balancedStudentAssignments,
} from './studyplanner/fixtures';
import {
  connectCanvasAndSync,
  getStudentSession,
  hasBackendConfig,
  loadCalendarBackendSnapshot,
  loadBackendSnapshot,
  loadReminderHistory,
  loadReminderSettings,
  loadStudentProfileName,
  loadTodayReminderCount,
  markCalendarAssignmentOverride,
  markAssignmentOverride,
  registerDevicePushToken,
  saveCalendarFeedAndSync,
  saveReminderSettings,
  saveStudentProfileName,
  signInStudent,
  signOutStudent,
  signUpStudent,
  subscribeToStudentAuthChanges,
  updateStudentEmail,
} from './lib/backend';
import {
  getDefaultCalendarFeedUrl,
  hasCalendarConfig,
  isValidCanvasFeedUrl,
  loadCalendarEvents,
  type CalendarEvent,
} from './lib/calendar';
import { createStudyPlannerSnapshot } from './studyplanner/service';
import type {
  ManualOverrideState,
  RankedAssignment,
  ReminderHistoryEntry,
  StudyPlannerAssignment,
} from './studyplanner/recommendation-engine';

type PlannerScreen = 'home' | 'today' | 'upcoming' | 'signals' | 'reminders';
type Screen = 'auth' | 'onboarding' | 'connect' | PlannerScreen | 'tutorial' | 'settings';
type SyncState = 'idle' | 'connecting' | 'syncing' | 'partial' | 'error';
type DataMode = 'demo' | 'calendar' | 'live';
type AuthMode = 'sign_in' | 'sign_up';
type AuthState = 'checking' | 'signed_out' | 'signed_in' | 'demo';
type CalendarConnectionMode = 'backend' | 'direct';
type ClassSignal = {
  name: string;
  count: string;
  note: string;
  accent: string;
};
type UpcomingAssignment = {
  assignmentId: string;
  courseName: string;
  title: string;
  dueAt: string | null;
  assignmentState: StudyPlannerAssignment['submissionState'];
};

const SECTION_TABS: Array<{
  screen: Exclude<PlannerScreen, 'home'>;
  label: string;
  kicker: string;
  homeDescription: string;
}> = [
  {
    screen: 'today',
    label: 'What matters today',
    kicker: 'Top 3',
    homeDescription: 'Your strongest moves today, without the panic spiral.',
  },
  {
    screen: 'upcoming',
    label: 'Upcoming assignments',
    kicker: 'Canvas feed',
    homeDescription: 'A calmer look at what is coming up next from Canvas.',
  },
  {
    screen: 'signals',
    label: 'Fast signals',
    kicker: 'No clutter',
    homeDescription: 'Quick class-by-class signals so you can scan what needs attention.',
  },
  {
    screen: 'reminders',
    label: 'Reminders',
    kicker: 'Useful nudges',
    homeDescription: 'See the reminders worth sending, without notification spam.',
  },
];

const INITIAL_ASSIGNMENTS = balancedStudentAssignments.map((assignment) => ({
  ...assignment,
}));

const CANVAS_LINK_HELP_VIDEO_URL =
  process.env.EXPO_PUBLIC_CANVAS_LINK_HELP_VIDEO_URL?.trim() ||
  '';
const CANVAS_LINK_HELP_EMAIL =
  process.env.EXPO_PUBLIC_CANVAS_LINK_HELP_EMAIL?.trim() ||
  'admin.git.26@gmail.com';

export default function App() {
  const [screen, setScreen] = useState<Screen>(hasBackendConfig() ? 'auth' : 'onboarding');
  const [canvasDomain, setCanvasDomain] = useState('school.instructure.com');
  const [studentName, setStudentName] = useState('');
  const [authState, setAuthState] = useState<AuthState>(hasBackendConfig() ? 'checking' : 'demo');
  const [authMode, setAuthMode] = useState<AuthMode>('sign_up');
  const [authSession, setAuthSession] = useState<Session | null>(null);
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authConfirmPassword, setAuthConfirmPassword] = useState('');
  const [authMessage, setAuthMessage] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [settingsNameDraft, setSettingsNameDraft] = useState('');
  const [settingsEmailDraft, setSettingsEmailDraft] = useState('');
  const [assignments, setAssignments] = useState<StudyPlannerAssignment[]>([]);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [syncState, setSyncState] = useState<SyncState>('idle');
  const [syncMessage, setSyncMessage] = useState('');
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [reminderHistory, setReminderHistory] = useState<ReminderHistoryEntry[]>([]);
  const [dailyPushCount, setDailyPushCount] = useState(0);
  const [maxDailyPushes, setMaxDailyPushes] = useState(2);
  const [hasRegisteredPushToken, setHasRegisteredPushToken] = useState(false);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [dataMode, setDataMode] = useState<DataMode>('demo');
  const [calendarFeedUrl, setCalendarFeedUrl] = useState(getDefaultCalendarFeedUrl());
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>([]);
  const [calendarState, setCalendarState] = useState<'idle' | 'loading' | 'ready' | 'error'>(
    'idle',
  );
  const [calendarMessage, setCalendarMessage] = useState('');
  const [calendarConnectionMode, setCalendarConnectionMode] =
    useState<CalendarConnectionMode>('backend');
  const [hasRestoredRemoteSource, setHasRestoredRemoteSource] = useState(false);
  const previousUserIdRef = useRef<string | null>(null);

  async function refreshReminderContext() {
    if (!hasBackendConfig() || authState !== 'signed_in') {
      return;
    }

    const [settings, history, todayCount] = await Promise.all([
      loadReminderSettings(),
      loadReminderHistory(75),
      loadTodayReminderCount(),
    ]);

    setNotificationsEnabled(settings.remindersEnabled);
    setMaxDailyPushes(settings.maxDailyReminders);
    setReminderHistory(history);
    setDailyPushCount(todayCount);
  }

  function resetStudentWorkspace() {
    setAssignments([]);
    setLastSyncAt(null);
    setSyncState('idle');
    setSyncMessage('');
    setStudentName('');
    setSettingsNameDraft('');
    setSettingsEmailDraft('');
    setReminderHistory([]);
    setDailyPushCount(0);
    setMaxDailyPushes(2);
    setHasRegisteredPushToken(false);
    setSelectedTaskId(null);
    setDataMode('demo');
    setCalendarEvents([]);
    setCalendarState('idle');
    setCalendarMessage('');
    setCalendarConnectionMode('backend');
    setHasRestoredRemoteSource(false);
  }

  const snapshot = useMemo(() => {
    const now = new Date();

    return createStudyPlannerSnapshot(assignments, {
      now,
      lastSyncAt,
      reminderHistory,
      dailyPushCount,
      maxDailyPushes: notificationsEnabled ? maxDailyPushes : 0,
    });
  }, [assignments, lastSyncAt, reminderHistory, dailyPushCount, maxDailyPushes, notificationsEnabled]);

  const selectedTask =
    snapshot.topThree.find((task) => task.assignmentId === selectedTaskId) ?? null;
  const classSignals = useMemo(
    () => buildClassSummary(snapshot.rankedAssignments),
    [snapshot.rankedAssignments],
  );
  const upcomingAssignments = useMemo(
    () => buildUpcomingAssignments(assignments),
    [assignments],
  );

  useEffect(() => {
    if (!hasBackendConfig()) {
      setAuthState('demo');
      setScreen('onboarding');
      return;
    }

    let active = true;

    async function bootstrapAuth() {
      try {
        const existingSession = await getStudentSession();
        if (!active) {
          return;
        }

        setAuthSession(existingSession);
        setAuthState(existingSession ? 'signed_in' : 'signed_out');
        setScreen(existingSession ? 'home' : 'auth');
      } catch (error) {
        if (!active) {
          return;
        }

        setAuthSession(null);
        setAuthState('signed_out');
        setAuthMessage(
          error instanceof Error
            ? error.message
            : 'Study Planner could not restore your session. Please sign in again.',
        );
        setScreen('auth');
      }
    }

    void bootstrapAuth();

    const unsubscribe = subscribeToStudentAuthChanges((session) => {
      if (!active) {
        return;
      }

      const nextUserId = session?.user.id ?? null;
      const hasUserSwitched =
        previousUserIdRef.current !== null && nextUserId !== previousUserIdRef.current;
      previousUserIdRef.current = nextUserId;

      if (hasUserSwitched) {
        resetStudentWorkspace();
      }

      setAuthSession(session);
      setAuthState(session ? 'signed_in' : 'signed_out');
      setSettingsEmailDraft(session?.user.email ?? '');

      if (session) {
        setAuthMessage('');
        setHasRestoredRemoteSource(false);
        if (screen === 'auth') {
          setScreen('home');
        }
        return;
      }

      resetStudentWorkspace();
      setScreen('auth');
    });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  useEffect(() => {
    if (!hasBackendConfig() || authState !== 'signed_in' || hasRestoredRemoteSource) {
      return;
    }

    let active = true;

    async function restoreRemoteSource() {
      try {
        const [calendarResult, liveResult] = await Promise.allSettled([
          loadCalendarBackendSnapshot(),
          loadBackendSnapshot(),
        ]);

        if (!active) {
          return;
        }

        if (liveResult.status === 'fulfilled') {
          const liveSnapshot = liveResult.value;
          if (liveSnapshot.assignments.length > 0 || liveSnapshot.canvasDomain) {
            setAssignments(liveSnapshot.assignments);
            setLastSyncAt(liveSnapshot.lastSyncAt);
            if (liveSnapshot.canvasDomain) {
              setCanvasDomain(liveSnapshot.canvasDomain);
            }
            setDataMode('live');
            setCalendarState('idle');
            setCalendarMessage('');
            setScreen('home');
            setHasRestoredRemoteSource(true);
            return;
          }
        }

        if (calendarResult.status === 'fulfilled') {
          const calendarSnapshot = calendarResult.value;
          if (calendarSnapshot.assignments.length > 0 || calendarSnapshot.feedUrl) {
            setAssignments(calendarSnapshot.assignments);
            setCalendarEvents(assignmentsToCalendarEvents(calendarSnapshot.assignments));
            setLastSyncAt(calendarSnapshot.lastSyncAt);
            if (calendarSnapshot.feedUrl) {
              setCalendarFeedUrl(calendarSnapshot.feedUrl);
            }
            setDataMode('calendar');
            setCalendarConnectionMode('backend');
            setCalendarState('ready');
            setCalendarMessage('');
            setScreen('home');
            setHasRestoredRemoteSource(true);
            return;
          }
        }

        resetStudentWorkspace();
        setScreen('onboarding');
      } finally {
        if (active) {
          setHasRestoredRemoteSource(true);
        }
      }
    }

    void restoreRemoteSource();

    return () => {
      active = false;
    };
  }, [authState, hasRestoredRemoteSource]);

  useEffect(() => {
    if (!hasBackendConfig()) {
      setCalendarState('idle');
      setCalendarMessage('');
      return;
    }
  }, [calendarFeedUrl]);

  useEffect(() => {
    if (!hasBackendConfig() || authState !== 'signed_in') {
      return;
    }

    let active = true;

    async function hydrateReminderContext() {
      try {
        await refreshReminderContext();
      } catch (error) {
        if (!active) {
          return;
        }

        setSyncState('error');
        setSyncMessage(
          error instanceof Error
            ? error.message
            : 'Could not load reminder settings right now.',
        );
      }
    }

    void hydrateReminderContext();

    return () => {
      active = false;
    };
  }, [authState]);

  useEffect(() => {
    if (!hasBackendConfig() || authState !== 'signed_in') {
      return;
    }

    let active = true;

    async function hydrateProfile() {
      try {
        const displayName = await loadStudentProfileName();
        if (!active) {
          return;
        }

        setStudentName(displayName);
        setSettingsNameDraft(displayName);
      } catch {
        if (!active) {
          return;
        }

        setStudentName('');
        setSettingsNameDraft('');
      }
    }

    void hydrateProfile();

    return () => {
      active = false;
    };
  }, [authState]);

  useEffect(() => {
    setSettingsEmailDraft(authSession?.user.email ?? '');
  }, [authSession?.user.email]);

  useEffect(() => {
    if (!hasBackendConfig() || authState !== 'signed_in' || hasRegisteredPushToken) {
      return;
    }

    if (Platform.OS === 'web' || !notificationsEnabled) {
      return;
    }

    let active = true;

    async function ensurePushTokenRegistered() {
      try {
        const permissionStatus = await Notifications.getPermissionsAsync();
        let finalStatus = permissionStatus.status;

        if (finalStatus !== 'granted') {
          const requested = await Notifications.requestPermissionsAsync();
          finalStatus = requested.status;
        }

        if (finalStatus !== 'granted') {
          return;
        }

        const tokenResponse = await Notifications.getExpoPushTokenAsync();
        if (!active || !tokenResponse.data) {
          return;
        }

        await registerDevicePushToken(tokenResponse.data, Platform.OS);
        if (!active) {
          return;
        }

        setHasRegisteredPushToken(true);
      } catch {
        // Non-fatal. Simulator/browser/no push service is expected in dev.
      }
    }

    void ensurePushTokenRegistered();

    return () => {
      active = false;
    };
  }, [authState, hasRegisteredPushToken, notificationsEnabled]);

  async function handleAuthSubmit() {
    if (!hasBackendConfig()) {
      setAuthMessage('Study Planner could not find a usable backend configuration.');
      return;
    }

    const trimmedEmail = authEmail.trim().toLowerCase();

    if (!trimmedEmail || !authPassword) {
      setAuthMessage('Enter your email and password to continue.');
      return;
    }

    if (authMode === 'sign_up') {
      if (authPassword.length < 8) {
        setAuthMessage('Use at least 8 characters so your account is safe and easy to trust.');
        return;
      }

      if (authPassword !== authConfirmPassword) {
        setAuthMessage('Your passwords do not match yet.');
        return;
      }
    }

    try {
      setAuthBusy(true);
      setAuthMessage('');

      if (authMode === 'sign_up') {
        const result = await signUpStudent(trimmedEmail, authPassword);

        if (!result.session && result.needsEmailConfirmation) {
          setAuthMode('sign_in');
          setAuthPassword('');
          setAuthConfirmPassword('');
          setAuthMessage('Check your inbox to confirm your account, then sign in here.');
          return;
        }

        setAuthSession(result.session);
        setAuthState('signed_in');
        setHasRestoredRemoteSource(false);
        setScreen('onboarding');
        setAuthMessage("Account created. Let's set up your Study Planner.");
        return;
      }

      const session = await signInStudent(trimmedEmail, authPassword);
      setAuthSession(session);
      setAuthState('signed_in');
      setHasRestoredRemoteSource(false);
      setScreen('onboarding');
      setAuthMessage("Welcome back. Let's get your setup ready.");
    } catch (error) {
      setAuthMessage(
        error instanceof Error ? error.message : 'Could not sign you in right now.',
      );
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSignOut() {
    try {
      setSyncState('idle');
      setSyncMessage('');
      await signOutStudent();
    } catch (error) {
      setSyncState('error');
      setSyncMessage(
        error instanceof Error ? error.message : 'Could not sign you out right now.',
      );
    }
  }

  async function connectCalendarDirect(feedUrl: string, reason?: string) {
    setCalendarState('loading');
    setCalendarMessage('Loading your Canvas calendar directly...');

    const events = await loadCalendarEvents(feedUrl, 50);
    const directAssignments = calendarEventsToAssignments(events);

    setAssignments(directAssignments);
    setCalendarEvents(events);
    setLastSyncAt(new Date().toISOString());
    setCalendarFeedUrl(feedUrl);
    setCalendarConnectionMode('direct');
    setCalendarState('ready');
    setCalendarMessage('');
    setDataMode('calendar');
    setSyncState(reason ? 'partial' : 'idle');
    setSyncMessage(
      reason
        ? `${reason} Study Planner switched to direct calendar mode on this device so you can keep testing.`
        : '',
    );
    setScreen('home');
  }

  async function handleCanvasConnect() {
    const trimmedDomain = canvasDomain.trim();
    const trimmedCalendarFeedUrl = calendarFeedUrl.trim();

    if (trimmedCalendarFeedUrl && !isValidCanvasFeedUrl(trimmedCalendarFeedUrl)) {
      setSyncState('error');
      setSyncMessage(
        'That Canvas link looks invalid. Paste your personal Canvas calendar feed URL ending in .ics from your school.instructure.com account.',
      );
      return;
    }

    if (hasBackendConfig() && !authSession) {
      setAuthState('signed_out');
      setSyncState('error');
      setSyncMessage('Sign in to your Study Planner account before connecting Canvas.');
      setScreen('auth');
      return;
    }

    if (!trimmedCalendarFeedUrl && !trimmedDomain) {
      setSyncState('error');
      setSyncMessage('Paste your Canvas calendar feed URL to connect, or enter a Canvas domain if your school supports API access.');
      return;
    }

    try {
      setSyncState('connecting');
      setSyncMessage('Connecting your Canvas source...');

      if (trimmedCalendarFeedUrl) {
        if (hasBackendConfig()) {
          try {
            await saveCalendarFeedAndSync(trimmedCalendarFeedUrl);
            const backendSnapshot = await loadCalendarBackendSnapshot();
            setAssignments(backendSnapshot.assignments);
            setCalendarEvents(assignmentsToCalendarEvents(backendSnapshot.assignments));
            setLastSyncAt(backendSnapshot.lastSyncAt);
            if (backendSnapshot.feedUrl) {
              setCalendarFeedUrl(backendSnapshot.feedUrl);
            }
            setCalendarConnectionMode('backend');
            setCalendarState('ready');
            setCalendarMessage('');
            setDataMode('calendar');
            setSyncState('idle');
            setSyncMessage('');
            setScreen('home');
            return;
          } catch (error) {
            const backendMessage = normalizeCalendarConnectError(error);
            try {
              await connectCalendarDirect(trimmedCalendarFeedUrl, backendMessage);
              return;
            } catch (directError) {
              throw new Error(
                `${backendMessage} ${normalizeDirectCalendarError(directError)}`.trim(),
              );
            }
          }
        }

        try {
          await connectCalendarDirect(trimmedCalendarFeedUrl);
          return;
        } catch (directError) {
          throw new Error(normalizeDirectCalendarError(directError));
        }
      }

      if (!hasBackendConfig()) {
        await delay(900);
        setAssignments(INITIAL_ASSIGNMENTS.map((assignment) => ({ ...assignment })));
        setLastSyncAt(new Date().toISOString());
        setDataMode('demo');
        setSyncState('partial');
        setSyncMessage(
          'Canvas API sync is not configured yet, so this is running in demo mode for now.',
        );
        setScreen('home');
        return;
      }

      await connectCanvasAndSync(trimmedDomain);

      setSyncState('syncing');
      setSyncMessage('Syncing your classes and finding what matters first...');

      const backendSnapshot = await loadBackendSnapshot();
      setAssignments(backendSnapshot.assignments);
      setLastSyncAt(backendSnapshot.lastSyncAt);
      if (backendSnapshot.canvasDomain) {
        setCanvasDomain(backendSnapshot.canvasDomain);
      }
      setDataMode('live');
      setSyncState('idle');
      setSyncMessage('');
      setScreen('home');
    } catch (error) {
      setCalendarMessage(
        error instanceof Error ? error.message : 'Could not load the Canvas calendar feed.',
      );
      setCalendarState('error');
      setSyncState('error');
      setSyncMessage(
        error instanceof Error
          ? error.message
          : 'Canvas connection failed.',
      );
    }
  }

  async function handleOpenCanvasLinkVideo() {
    try {
      if (!CANVAS_LINK_HELP_VIDEO_URL) {
        throw new Error(
          'Canvas link help video is not configured yet. Add EXPO_PUBLIC_CANVAS_LINK_HELP_VIDEO_URL.',
        );
      }

      const canOpen = await Linking.canOpenURL(CANVAS_LINK_HELP_VIDEO_URL);
      if (!canOpen) {
        throw new Error('Could not open the Canvas link tutorial video on this device.');
      }

      await Linking.openURL(CANVAS_LINK_HELP_VIDEO_URL);
      setSyncState('idle');
      setSyncMessage('Watch the video, copy your Canvas calendar feed link, then paste it above.');
    } catch (error) {
      setSyncState('error');
      setSyncMessage(
        error instanceof Error
          ? error.message
          : 'Could not open the Canvas link tutorial video.',
      );
    }
  }

  async function handleEmailForCanvasLink() {
    const subject = encodeURIComponent('Need help finding Canvas calendar feed link');
    const body = encodeURIComponent(
      "Hi, I don't have my Canvas calendar feed link yet. Please help me find it.",
    );
    const mailtoUrl = `mailto:${CANVAS_LINK_HELP_EMAIL}?subject=${subject}&body=${body}`;

    try {
      const canOpen = await Linking.canOpenURL(mailtoUrl);
      if (!canOpen) {
        throw new Error('No email app was found. Please send an email manually.');
      }

      await Linking.openURL(mailtoUrl);
    } catch (error) {
      setSyncState('error');
      setSyncMessage(
        error instanceof Error
          ? error.message
          : `Could not open email. Contact ${CANVAS_LINK_HELP_EMAIL} manually.`,
      );
    }
  }

  async function handleNotificationsChange(nextValue: boolean) {
    setNotificationsEnabled(nextValue);

    if (!hasBackendConfig() || authState !== 'signed_in') {
      return;
    }

    try {
      const saved = await saveReminderSettings({
        remindersEnabled: nextValue,
        maxDailyReminders: maxDailyPushes,
      });
      setNotificationsEnabled(saved.remindersEnabled);
      setMaxDailyPushes(saved.maxDailyReminders);
    } catch (error) {
      setNotificationsEnabled((current) => !current);
      setSyncState('error');
      setSyncMessage(
        error instanceof Error
          ? error.message
          : 'Could not save your reminder preference right now.',
      );
    }
  }

  async function handleSaveCalendarFeedFromSettings() {
    const trimmedCalendarFeedUrl = calendarFeedUrl.trim();

    if (!trimmedCalendarFeedUrl) {
      setCalendarState('error');
      setCalendarMessage('Paste a Canvas calendar feed URL before saving.');
      return;
    }

    if (!isValidCanvasFeedUrl(trimmedCalendarFeedUrl)) {
      setCalendarState('error');
      setCalendarMessage(
        'Invalid Canvas link. Use your personal Canvas calendar feed URL ending in .ics from your school.instructure.com account.',
      );
      setSyncState('error');
      setSyncMessage(
        'That Canvas link is invalid. Please paste your Canvas .ics feed URL.',
      );
      return;
    }

    if (!hasBackendConfig() || !authSession) {
      setAuthState('signed_out');
      setScreen('auth');
      setSyncState('error');
      setSyncMessage('Sign in before saving your Canvas calendar feed.');
      return;
    }

    try {
      setSyncState('syncing');
      setSyncMessage('Saving your Canvas calendar feed...');
      await saveCalendarFeedAndSync(trimmedCalendarFeedUrl);
      const calendarSnapshot = await loadCalendarBackendSnapshot();
      setAssignments(calendarSnapshot.assignments);
      setCalendarEvents(assignmentsToCalendarEvents(calendarSnapshot.assignments));
      setLastSyncAt(calendarSnapshot.lastSyncAt);
      setCalendarConnectionMode('backend');
      setCalendarState('ready');
      setCalendarMessage('Calendar feed saved and synced.');
      setDataMode('calendar');
      setSyncState('idle');
      setSyncMessage('');
    } catch (error) {
      setCalendarState('error');
      setCalendarMessage(
        error instanceof Error
          ? error.message
          : 'Could not save the Canvas calendar feed.',
      );
      setSyncState('error');
      setSyncMessage(
        error instanceof Error ? error.message : 'Could not save your Canvas source.',
      );
    }
  }

  async function handleSaveProfileName() {
    if (!hasBackendConfig() || authState !== 'signed_in') {
      setStudentName(settingsNameDraft.trim());
      return;
    }

    try {
      const savedName = await saveStudentProfileName(settingsNameDraft);
      setStudentName(savedName);
      setSettingsNameDraft(savedName);
      setSyncMessage('Your display name was updated.');
      setSyncState('idle');
    } catch (error) {
      setSyncState('error');
      setSyncMessage(
        error instanceof Error ? error.message : 'Could not save your name right now.',
      );
    }
  }

  async function handleSaveAccountEmail() {
    const trimmedEmail = settingsEmailDraft.trim().toLowerCase();
    if (!trimmedEmail) {
      setSyncState('error');
      setSyncMessage('Enter an email before saving.');
      return;
    }

    if (!hasBackendConfig() || authState !== 'signed_in') {
      setSyncState('error');
      setSyncMessage('Sign in before changing your email.');
      return;
    }

    try {
      await updateStudentEmail(trimmedEmail);
      const refreshedSession = await getStudentSession();
      setAuthSession(refreshedSession);
      setSettingsEmailDraft(refreshedSession?.user.email ?? trimmedEmail);
      setSyncState('idle');
      setSyncMessage('Email update requested. Check your inbox for confirmation if prompted.');
    } catch (error) {
      setSyncState('error');
      setSyncMessage(
        error instanceof Error ? error.message : 'Could not update your email right now.',
      );
    }
  }

  async function handleRefresh() {
    try {
      setSyncState('syncing');
      setSyncMessage('Refreshing Canvas so your top 3 stays trustworthy...');

      if (hasBackendConfig() && !authSession) {
        setAuthState('signed_out');
        setScreen('auth');
        throw new Error('Sign back in before refreshing Canvas.');
      }

      if (!hasBackendConfig() || dataMode === 'demo') {
        await delay(900);
        setLastSyncAt(new Date().toISOString());
        setSyncState('idle');
        setSyncMessage('');
        return;
      }

      if (dataMode === 'calendar') {
        if (calendarConnectionMode === 'direct') {
          if (!calendarFeedUrl.trim()) {
            setCalendarState('error');
            setCalendarMessage('Paste a Canvas calendar feed URL before refreshing.');
            throw new Error('Canvas calendar feed URL is missing.');
          }

          await connectCalendarDirect(
            calendarFeedUrl.trim(),
            'Hosted calendar sync is still unavailable.',
          );
          setSyncState('idle');
          return;
        }

        if (calendarFeedUrl.trim()) {
          await saveCalendarFeedAndSync(calendarFeedUrl.trim());
          const calendarSnapshot = await loadCalendarBackendSnapshot();
          setAssignments(calendarSnapshot.assignments);
          setCalendarEvents(assignmentsToCalendarEvents(calendarSnapshot.assignments));
          setLastSyncAt(calendarSnapshot.lastSyncAt);
          if (calendarSnapshot.feedUrl) {
            setCalendarFeedUrl(calendarSnapshot.feedUrl);
          }
          setCalendarState('ready');
          setCalendarMessage('');
        } else {
          setCalendarState('error');
          setCalendarMessage('Paste a Canvas calendar feed URL before refreshing.');
          throw new Error('Canvas calendar feed URL is missing.');
        }
        setSyncState('idle');
        setSyncMessage('Refreshed from your Canvas calendar feed.');
        return;
      }

      const backendSnapshot = await loadBackendSnapshot();
      setAssignments(backendSnapshot.assignments);
      setLastSyncAt(backendSnapshot.lastSyncAt);
      if (backendSnapshot.canvasDomain) {
        setCanvasDomain(backendSnapshot.canvasDomain);
      }
      setSyncState('idle');
      setSyncMessage('');
      await refreshReminderContext();
    } catch (error) {
      setSyncState('error');
      setSyncMessage(error instanceof Error ? error.message : 'Canvas refresh failed.');
    }
  }

  async function updateOverride(assignmentId: string, override: ManualOverrideState) {
    setAssignments((current) =>
      current.map((assignment) =>
        assignment.assignmentId === assignmentId
          ? { ...assignment, manualOverrideState: override }
          : assignment,
      ),
    );

    setSelectedTaskId((current) => (current === assignmentId ? null : current));

    if (!hasBackendConfig() || dataMode === 'demo') {
      return;
    }

    if (!authSession) {
      setAuthState('signed_out');
      setScreen('auth');
      setSyncState('error');
      setSyncMessage('Sign back in before updating task status.');
      return;
    }

    if (dataMode === 'calendar' && calendarConnectionMode === 'direct') {
      return;
    }

    if (override === 'done' || override === 'already_submitted') {
      try {
        if (dataMode === 'calendar') {
          await markCalendarAssignmentOverride(assignmentId, override);
          return;
        }
        await markAssignmentOverride(assignmentId, override);
      } catch (error) {
        setSyncState('error');
        setSyncMessage(
          error instanceof Error
            ? error.message
            : 'Could not save your task update to the backend.',
        );
      }
    }
  }

  if (authState === 'checking') {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="dark" />
        <View style={styles.backgroundOrbTop} />
        <View style={styles.backgroundOrbBottom} />
        <LoadingScreen message="Restoring your Study Planner account..." />
      </SafeAreaView>
    );
  }

  if (hasBackendConfig() && authState === 'signed_in' && !hasRestoredRemoteSource) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="dark" />
        <View style={styles.backgroundOrbTop} />
        <View style={styles.backgroundOrbBottom} />
        <LoadingScreen message="Loading your Study Planner workspace..." />
      </SafeAreaView>
    );
  }

  if (hasBackendConfig() && authState !== 'signed_in') {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="dark" />
        <View style={styles.backgroundOrbTop} />
        <View style={styles.backgroundOrbBottom} />
        <AuthScreen
          authMode={authMode}
          email={authEmail}
          password={authPassword}
          confirmPassword={authConfirmPassword}
          message={authMessage}
          isBusy={authBusy}
          onEmailChange={setAuthEmail}
          onPasswordChange={setAuthPassword}
          onConfirmPasswordChange={setAuthConfirmPassword}
          onModeChange={setAuthMode}
          onSubmit={handleAuthSubmit}
        />
      </SafeAreaView>
    );
  }

  if (screen === 'onboarding') {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="dark" />
        <View style={styles.backgroundOrbTop} />
        <View style={styles.backgroundOrbBottom} />
        <OnboardingScreen
          studentName={studentName}
          onStudentNameChange={setStudentName}
          onContinue={() => setScreen('connect')}
        />
      </SafeAreaView>
    );
  }

  if (screen === 'connect') {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="dark" />
        <View style={styles.backgroundOrbTop} />
        <View style={styles.backgroundOrbBottom} />
        <ConnectCanvasScreen
          studentName={studentName}
          canvasDomain={canvasDomain}
          calendarFeedUrl={calendarFeedUrl}
          syncState={syncState}
          syncMessage={syncMessage}
          onCanvasDomainChange={setCanvasDomain}
          onCalendarFeedUrlChange={setCalendarFeedUrl}
          onBack={() => setScreen('onboarding')}
          onConnect={handleCanvasConnect}
          onOpenHelpVideo={handleOpenCanvasLinkVideo}
          onEmailForLink={handleEmailForCanvasLink}
        />
      </SafeAreaView>
    );
  }

  if (screen === 'settings') {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="dark" />
        <View style={styles.backgroundOrbTop} />
        <View style={styles.backgroundOrbBottom} />
        <SettingsScreen
          accountEmail={authSession?.user.email ?? null}
          studentName={studentName}
          nameDraft={settingsNameDraft}
          emailDraft={settingsEmailDraft}
          notificationsEnabled={notificationsEnabled}
          canvasDomain={canvasDomain}
          calendarFeedUrl={calendarFeedUrl}
          calendarConnectionMode={calendarConnectionMode}
          syncFreshness={snapshot.meta.syncFreshness}
          lastSyncAt={lastSyncAt}
          calendarState={calendarState}
          calendarMessage={calendarMessage}
          calendarEvents={calendarEvents}
          onCalendarFeedUrlChange={setCalendarFeedUrl}
          onNameDraftChange={setSettingsNameDraft}
          onEmailDraftChange={setSettingsEmailDraft}
          onSaveName={() => {
            void handleSaveProfileName();
          }}
          onSaveEmail={() => {
            void handleSaveAccountEmail();
          }}
          onNotificationsChange={(value) => {
            void handleNotificationsChange(value);
          }}
          onSaveCalendarFeed={() => {
            void handleSaveCalendarFeedFromSettings();
          }}
          onOpenTutorial={() => setScreen('tutorial')}
          onBack={() => setScreen('home')}
          onRefresh={handleRefresh}
          onSignOut={handleSignOut}
        />
      </SafeAreaView>
    );
  }

  if (screen === 'home') {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="dark" />
        <View style={styles.backgroundOrbTop} />
        <View style={styles.backgroundOrbBottom} />
        <HomeScreen
          studentName={studentName}
          snapshot={snapshot}
          dataMode={dataMode}
          calendarConnectionMode={calendarConnectionMode}
          syncState={syncState}
          syncMessage={syncMessage}
          calendarEvents={calendarEvents}
          upcomingAssignments={upcomingAssignments}
          classSignals={classSignals}
          onOpenSection={(nextScreen) => setScreen(nextScreen)}
          onOpenTutorial={() => setScreen('tutorial')}
          onRefresh={handleRefresh}
          onOpenSettings={() => setScreen('settings')}
        />
      </SafeAreaView>
    );
  }

  if (screen === 'tutorial') {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="dark" />
        <View style={styles.backgroundOrbTop} />
        <View style={styles.backgroundOrbBottom} />
        <TutorialScreen
          onNavigate={setScreen}
          onOpenSettings={() => setScreen('settings')}
        />
      </SafeAreaView>
    );
  }

  if (screen === 'today') {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="dark" />
        <View style={styles.backgroundOrbTop} />
        <View style={styles.backgroundOrbBottom} />
        <TodayScreen
          studentName={studentName}
          snapshot={snapshot}
          syncState={syncState}
          syncMessage={syncMessage}
          dataMode={dataMode}
          calendarConnectionMode={calendarConnectionMode}
          selectedTask={selectedTask}
          onNavigate={setScreen}
          onOpenTask={setSelectedTaskId}
          onCloseTask={() => setSelectedTaskId(null)}
          onDone={(assignmentId) => {
            void updateOverride(assignmentId, 'done');
          }}
          onSubmitted={(assignmentId) => {
            void updateOverride(assignmentId, 'already_submitted');
          }}
          onRefresh={handleRefresh}
          onOpenSettings={() => setScreen('settings')}
        />
      </SafeAreaView>
    );
  }

  if (screen === 'upcoming') {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="dark" />
        <View style={styles.backgroundOrbTop} />
        <View style={styles.backgroundOrbBottom} />
        <UpcomingAssignmentsScreen
          dataMode={dataMode}
          calendarConnectionMode={calendarConnectionMode}
          calendarState={calendarState}
          calendarMessage={calendarMessage}
          calendarEvents={calendarEvents}
          upcomingAssignments={upcomingAssignments}
          onNavigate={setScreen}
          onRefresh={handleRefresh}
          onOpenSettings={() => setScreen('settings')}
        />
      </SafeAreaView>
    );
  }

  if (screen === 'signals') {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="dark" />
        <View style={styles.backgroundOrbTop} />
        <View style={styles.backgroundOrbBottom} />
        <SignalsScreen
          snapshot={snapshot}
          classSignals={classSignals}
          dataMode={dataMode}
          calendarConnectionMode={calendarConnectionMode}
          onNavigate={setScreen}
          onRefresh={handleRefresh}
          onOpenSettings={() => setScreen('settings')}
        />
      </SafeAreaView>
    );
  }

  if (screen === 'reminders') {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="dark" />
        <View style={styles.backgroundOrbTop} />
        <View style={styles.backgroundOrbBottom} />
        <RemindersScreen
          snapshot={snapshot}
          notificationsEnabled={notificationsEnabled}
          onNavigate={setScreen}
          onRefresh={handleRefresh}
          onOpenSettings={() => setScreen('settings')}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <View style={styles.backgroundOrbTop} />
      <View style={styles.backgroundOrbBottom} />
      <HomeScreen
        studentName={studentName.trim() || 'there'}
        snapshot={snapshot}
        dataMode={dataMode}
        calendarConnectionMode={calendarConnectionMode}
        syncState={syncState}
        syncMessage={syncMessage}
        calendarEvents={calendarEvents}
        upcomingAssignments={upcomingAssignments}
        classSignals={classSignals}
        onOpenSection={(nextScreen) => setScreen(nextScreen)}
        onOpenTutorial={() => setScreen('tutorial')}
        onRefresh={handleRefresh}
        onOpenSettings={() => setScreen('settings')}
      />
    </SafeAreaView>
  );
}

function OnboardingScreen({
  studentName,
  onStudentNameChange,
  onContinue,
}: {
  studentName: string;
  onStudentNameChange: (value: string) => void;
  onContinue: () => void;
}) {
  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.content}
    >
      <HeaderBadge label="Study Planner" actionLabel="V1" />

      <View style={styles.heroCard}>
        <Text style={styles.eyebrow}>WELCOME</Text>
        <Text style={styles.heroTitle}>Never miss important assignments again.</Text>
        <Text style={styles.heroBody}>
          Study Planner turns Canvas into a calmer daily plan so students know what to
          do first without digging through every class.
        </Text>

        <View style={styles.bulletList}>
          <FeaturePill text="See the top 3 things to do today" />
          <FeaturePill text="Catch missing work before it turns into panic" />
          <FeaturePill text="Mark tasks done or already submitted instantly" />
        </View>

        <Text style={styles.inputLabel}>Student first name</Text>
        <TextInput
          value={studentName}
          onChangeText={onStudentNameChange}
          placeholder="Enter your first name"
          placeholderTextColor="#8C7A69"
          style={styles.input}
        />

        <Pressable style={styles.primaryButton} onPress={onContinue}>
          <Text style={styles.primaryButtonText}>Continue to Canvas setup</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

function AuthScreen({
  authMode,
  email,
  password,
  confirmPassword,
  message,
  isBusy,
  onEmailChange,
  onPasswordChange,
  onConfirmPasswordChange,
  onModeChange,
  onSubmit,
}: {
  authMode: AuthMode;
  email: string;
  password: string;
  confirmPassword: string;
  message: string;
  isBusy: boolean;
  onEmailChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onConfirmPasswordChange: (value: string) => void;
  onModeChange: (value: AuthMode) => void;
  onSubmit: () => void;
}) {
  const isSignUp = authMode === 'sign_up';

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.content}
    >
      <HeaderBadge label="Study Planner" actionLabel={isSignUp ? 'Sign up' : 'Sign in'} />

      <View style={styles.heroCard}>
        <Text style={styles.eyebrow}>ACCOUNT ACCESS</Text>
        <Text style={styles.heroTitle}>
          {isSignUp ? 'Create your Study Planner account.' : 'Sign in and pick up where you left off.'}
        </Text>
        <Text style={styles.heroBody}>
          Your Canvas setup now starts behind a real student account, so the app can
          keep your feed, recommendations, and overrides tied to you instead of
          relying on anonymous sessions.
        </Text>

        <View style={styles.authModeRow}>
          <Pressable
            style={[styles.authModeButton, isSignUp && styles.authModeButtonActive]}
            onPress={() => onModeChange('sign_up')}
          >
            <Text
              style={[styles.authModeButtonText, isSignUp && styles.authModeButtonTextActive]}
            >
              Create account
            </Text>
          </Pressable>
          <Pressable
            style={[styles.authModeButton, !isSignUp && styles.authModeButtonActive]}
            onPress={() => onModeChange('sign_in')}
          >
            <Text
              style={[styles.authModeButtonText, !isSignUp && styles.authModeButtonTextActive]}
            >
              Sign in
            </Text>
          </Pressable>
        </View>

        <Text style={styles.inputLabel}>Email</Text>
        <TextInput
          value={email}
          onChangeText={onEmailChange}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          textContentType="emailAddress"
          placeholder="student@example.com"
          placeholderTextColor="#8C7A69"
          style={styles.input}
          editable={!isBusy}
        />

        <Text style={styles.inputLabel}>Password</Text>
        <TextInput
          value={password}
          onChangeText={onPasswordChange}
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry
          textContentType={isSignUp ? 'newPassword' : 'password'}
          placeholder={isSignUp ? 'At least 8 characters' : 'Enter your password'}
          placeholderTextColor="#8C7A69"
          style={styles.input}
          editable={!isBusy}
        />

        {isSignUp ? (
          <>
            <Text style={styles.inputLabel}>Confirm password</Text>
            <TextInput
              value={confirmPassword}
              onChangeText={onConfirmPasswordChange}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry
              textContentType="newPassword"
              placeholder="Re-enter your password"
              placeholderTextColor="#8C7A69"
              style={styles.input}
              editable={!isBusy}
            />
          </>
        ) : null}

        <View style={styles.lowStressCard}>
          <Text style={styles.lowStressTitle}>What happens next</Text>
          <Text style={styles.lowStressBody}>
            {isSignUp
              ? 'Create your account, then Study Planner takes you into setup so you can connect your Canvas calendar and personalize the app.'
              : 'Sign back in and Study Planner restores your saved Canvas setup before you continue working.'}
          </Text>
        </View>

        {message ? (
          <StatusBanner
            tone={message.toLowerCase().includes('welcome') || message.toLowerCase().includes('created')
              ? 'success'
              : 'warning'}
            text={message}
          />
        ) : null}

        <Pressable
          style={[styles.primaryButton, isBusy && styles.primaryButtonDisabled]}
          onPress={onSubmit}
          disabled={isBusy}
        >
          <Text style={styles.primaryButtonText}>
            {isBusy
              ? isSignUp
                ? 'Creating account...'
                : 'Signing you in...'
              : isSignUp
                ? 'Create account and continue'
                : 'Sign in to Study Planner'}
          </Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

function LoadingScreen({ message }: { message: string }) {
  return (
    <View style={styles.loadingWrap}>
      <View style={styles.heroCard}>
        <Text style={styles.eyebrow}>SECURE SETUP</Text>
        <Text style={styles.heroTitle}>Getting your account ready.</Text>
        <View style={styles.loadingRow}>
          <ActivityIndicator size="small" color="#21352C" />
          <Text style={styles.loadingText}>{message}</Text>
        </View>
      </View>
    </View>
  );
}

function ConnectCanvasScreen({
  studentName,
  canvasDomain,
  calendarFeedUrl,
  syncState,
  syncMessage,
  onCanvasDomainChange,
  onCalendarFeedUrlChange,
  onBack,
  onConnect,
  onOpenHelpVideo,
  onEmailForLink,
}: {
  studentName: string;
  canvasDomain: string;
  calendarFeedUrl: string;
  syncState: SyncState;
  syncMessage: string;
  onCanvasDomainChange: (value: string) => void;
  onCalendarFeedUrlChange: (value: string) => void;
  onBack: () => void;
  onConnect: () => void;
  onOpenHelpVideo: () => void;
  onEmailForLink: () => void;
}) {
  const isBusy = syncState === 'connecting' || syncState === 'syncing';
  const displayName = studentName.trim() || 'there';

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.content}
    >
      <HeaderBadge label="Canvas Setup" actionLabel="Back" onPress={onBack} />

      <View style={styles.heroCard}>
        <Text style={styles.eyebrow}>CONNECT CANVAS</Text>
        <Text style={styles.heroTitle}>Hi {displayName}, let&apos;s connect your Canvas calendar.</Text>
        <Text style={styles.heroBody}>
          Paste your personal Canvas calendar feed URL and Study Planner will connect
          it the best available way: hosted sync through Supabase when that is live,
          or direct device mode when you just need to keep moving.
        </Text>

        <Text style={styles.inputLabel}>Canvas calendar feed URL</Text>
        <Text style={styles.helperText}>
          Need help finding it? Watch the video, copy your link, then paste it here.
        </Text>
        <View style={styles.connectHelpActions}>
          <Pressable style={styles.secondaryButtonTight} onPress={onOpenHelpVideo}>
            <Text style={styles.secondaryButtonText}>Watch video to find link</Text>
          </Pressable>
          <Pressable style={styles.secondaryButtonTight} onPress={onEmailForLink}>
            <Text style={styles.secondaryButtonText}>I do not have this link</Text>
          </Pressable>
        </View>
        <TextInput
          value={calendarFeedUrl}
          onChangeText={onCalendarFeedUrlChange}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="https://school.instructure.com/feeds/calendars/user_xxx.ics"
          placeholderTextColor="#8C7A69"
          style={styles.input}
          editable={!isBusy}
        />

        <Text style={styles.inputLabel}>Canvas domain (optional)</Text>
        <TextInput
          value={canvasDomain}
          onChangeText={onCanvasDomainChange}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="school.instructure.com"
          placeholderTextColor="#8C7A69"
          style={styles.input}
          editable={!isBusy}
        />

        <View style={styles.lowStressCard}>
          <Text style={styles.lowStressTitle}>What happens next</Text>
          <Text style={styles.lowStressBody}>
            1. Paste your Canvas calendar feed URL. 2. Study Planner tries hosted sync
            first, then falls back to direct device mode if needed. 3. You get a
            calmer top-3 dashboard built from your real Canvas assignment dates. If
            your school later allows API access, the Canvas domain field is ready
            for that too.
          </Text>
        </View>

        {syncMessage ? (
          <StatusBanner
            tone={
              syncState === 'error'
                ? 'warning'
                : syncState === 'connecting' || syncState === 'syncing'
                  ? 'info'
                  : 'success'
            }
            text={syncMessage}
          />
        ) : null}

        <Pressable
          style={[styles.primaryButton, isBusy && styles.primaryButtonDisabled]}
          onPress={onConnect}
          disabled={isBusy}
        >
          <Text style={styles.primaryButtonText}>
            {syncState === 'connecting'
              ? 'Checking calendar feed...'
              : syncState === 'syncing'
                ? 'Syncing classes...'
                : 'Connect Canvas calendar'}
          </Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

function HomeScreen({
  studentName,
  snapshot,
  dataMode,
  calendarConnectionMode,
  syncState,
  syncMessage,
  calendarEvents,
  upcomingAssignments,
  classSignals,
  onOpenSection,
  onOpenTutorial,
  onRefresh,
  onOpenSettings,
}: {
  studentName: string;
  snapshot: ReturnType<typeof createStudyPlannerSnapshot>;
  dataMode: DataMode;
  calendarConnectionMode: CalendarConnectionMode;
  syncState: SyncState;
  syncMessage: string;
  calendarEvents: CalendarEvent[];
  upcomingAssignments: UpcomingAssignment[];
  classSignals: ClassSignal[];
  onOpenSection: (screen: Exclude<PlannerScreen, 'home'>) => void;
  onOpenTutorial: () => void;
  onRefresh: () => void;
  onOpenSettings: () => void;
}) {
  const displayName = studentName.trim() || 'there';
  const syncBanner = buildSyncBanner(snapshot.meta.syncFreshness, syncState, syncMessage);
  const nextUpcoming = calendarEvents[0] ?? null;
  const strongestMove = snapshot.topThree[0] ?? null;

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
      <HeaderBadge label="Study Planner" actionLabel="Settings" onPress={onOpenSettings} />

      <View style={styles.heroCard}>
        <Text style={styles.eyebrow}>HOME BASE</Text>
        <Text style={styles.heroTitle}>Choose the view that matches your headspace.</Text>
        <Text style={styles.heroBody}>
          One calm place for what matters today, what is coming up, the fast signals,
          and the reminders worth sending.
        </Text>

        <View style={styles.modePill}>
          <Text style={styles.modePillText}>
            {dataMode === 'live'
              ? 'Live Canvas data'
              : dataMode === 'calendar'
                ? calendarConnectionMode === 'direct'
                  ? 'Canvas calendar feed | direct device mode'
                  : 'Canvas calendar feed'
                : 'Demo preview data'}
          </Text>
        </View>

        <View style={styles.heroActions}>
          <Pressable style={styles.primaryButtonInline} onPress={onRefresh}>
            <Text style={styles.primaryButtonText}>Refresh Canvas</Text>
          </Pressable>
          <Pressable
            style={styles.secondaryButton}
            onPress={() => onOpenSection('today')}
          >
            <Text style={styles.secondaryButtonText}>Open today</Text>
          </Pressable>
        </View>

        <Pressable style={styles.inlineTextButton} onPress={onOpenTutorial}>
          <Text style={styles.inlineTextButtonText}>Take the quick tour</Text>
        </Pressable>
      </View>

      {syncBanner ? <StatusBanner tone={syncBanner.tone} text={syncBanner.text} /> : null}

      <SectionTitle kicker="Views" title={`Pick where you want to focus, ${displayName}`} />
      <SectionTabs currentScreen={null} onNavigate={onOpenSection} />

      <Text style={styles.homeTabHint}>
        Tap any section above to jump straight in, or use the cards below if you want
        more context first.
      </Text>

      <View style={styles.homeCardGrid}>
        <HomeShortcutCard
          kicker="Top 3"
          title="What matters today"
          body="Your strongest moves today, without the panic spiral."
          value={String(snapshot.topThree.length)}
          detail={strongestMove ? strongestMove.title : 'No strong task yet'}
          onPress={() => onOpenSection('today')}
        />
        <HomeShortcutCard
          kicker="Canvas feed"
          title="Upcoming assignments"
          body="A calmer look at what is coming up next from Canvas."
          value={String(calendarEvents.length || upcomingAssignments.length)}
          detail={nextUpcoming ? nextUpcoming.title : 'Nothing upcoming yet'}
          onPress={() => onOpenSection('upcoming')}
        />
        <HomeShortcutCard
          kicker="No clutter"
          title="Fast signals"
          body="Quick class-by-class signals so you can scan what needs attention."
          value={String(classSignals.length)}
          detail={classSignals[0]?.name ?? 'No class signal yet'}
          onPress={() => onOpenSection('signals')}
        />
        <HomeShortcutCard
          kicker="Useful nudges"
          title="Reminders"
          body="See the reminders worth sending, without notification spam."
          value={String(snapshot.reminders.length)}
          detail={snapshot.reminders[0]?.message ?? 'Quiet until it matters'}
          onPress={() => onOpenSection('reminders')}
        />
        <HomeShortcutCard
          kicker="Quick tour"
          title="Learn the buttons"
          body="A simple walkthrough of what each main button and view actually does."
          value="Guide"
          detail="Best for first-time demos and new users"
          onPress={onOpenTutorial}
        />
      </View>

      <View style={styles.panelCard}>
        <Text style={styles.settingTitle}>Right now</Text>
        <Text style={styles.settingDetail}>
          {strongestMove
            ? `Best next move: ${strongestMove.title}`
            : snapshot.emptyState?.detail ?? 'You are in good shape right now.'}
        </Text>
        <Text style={styles.settingDetail}>
          {nextUpcoming
            ? `Next from Canvas: ${nextUpcoming.title}`
            : 'Add or refresh your Canvas feed to keep the home view current.'}
        </Text>
      </View>
    </ScrollView>
  );
}

function TutorialScreen({
  onNavigate,
  onOpenSettings,
}: {
  onNavigate: (screen: Screen) => void;
  onOpenSettings: () => void;
}) {
  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
      <PlannerHeader title="Quick tour" onOpenHome={() => onNavigate('home')} onOpenSettings={onOpenSettings} />

      <View style={styles.heroCard}>
        <Text style={styles.eyebrow}>HOW STUDY PLANNER WORKS</Text>
        <Text style={styles.heroTitle}>A fast tutorial for what every main button does.</Text>
        <Text style={styles.heroBody}>
          This tour keeps the app easy to demo. It explains the real controls students
          will use, without forcing them through a long walkthrough every time.
        </Text>
      </View>

      <SectionTitle kicker="Core controls" title="Start here before you demo the flow" />

      <View style={styles.tutorialList}>
        <TutorialStepCard
          label="Home"
          detail="Returns you to the main chooser screen so you can switch between views quickly."
        />
        <TutorialStepCard
          label="Settings"
          detail="Lets you update the Canvas calendar feed URL, control reminders, refresh, and log out."
        />
        <TutorialStepCard
          label="Refresh Canvas"
          detail="Pulls the latest assignment dates so the app can rebuild what matters most right now."
        />
        <TutorialStepCard
          label="Connect Canvas calendar"
          detail="Saves the student's personal Canvas calendar feed and loads real upcoming assignment dates."
        />
      </View>

      <SectionTitle kicker="Main views" title="What each section is for" />

      <View style={styles.tutorialList}>
        <TutorialStepCard
          label="What matters today"
          detail="Shows the top 3 tasks that deserve attention first, using the existing recommendation logic."
        />
        <TutorialStepCard
          label="Upcoming assignments"
          detail="Shows the calmer full list of what is coming up from the Canvas feed."
        />
        <TutorialStepCard
          label="Fast signals"
          detail="Gives the quick class-by-class scan so students can spot where the pressure is building."
        />
        <TutorialStepCard
          label="Reminders"
          detail="Shows the nudges the app thinks are worth sending, without cluttering everything else."
        />
      </View>

      <SectionTitle kicker="Task actions" title="What the task buttons do" />

      <View style={styles.tutorialList}>
        <TutorialStepCard
          label="Mark done"
          detail="Tells Study Planner the work is finished so it drops out of the daily focus list."
        />
        <TutorialStepCard
          label="Already submitted"
          detail="Use this when Canvas has not caught up yet but the student already turned it in."
        />
        <TutorialStepCard
          label="Tabs across the top"
          detail="Once you are inside a section, the top tabs let you jump between views without returning home first."
        />
      </View>

      <Pressable style={styles.primaryButton} onPress={() => onNavigate('home')}>
        <Text style={styles.primaryButtonText}>Back to home</Text>
      </Pressable>
    </ScrollView>
  );
}

function TodayScreen({
  studentName,
  snapshot,
  syncState,
  syncMessage,
  dataMode,
  calendarConnectionMode,
  selectedTask,
  onNavigate,
  onOpenTask,
  onCloseTask,
  onDone,
  onSubmitted,
  onRefresh,
  onOpenSettings,
}: {
  studentName: string;
  snapshot: ReturnType<typeof createStudyPlannerSnapshot>;
  syncState: SyncState;
  syncMessage: string;
  dataMode: DataMode;
  calendarConnectionMode: CalendarConnectionMode;
  selectedTask: RankedAssignment | null;
  onNavigate: (screen: Screen) => void;
  onOpenTask: (assignmentId: string) => void;
  onCloseTask: () => void;
  onDone: (assignmentId: string) => void;
  onSubmitted: (assignmentId: string) => void;
  onRefresh: () => void;
  onOpenSettings: () => void;
}) {
  const displayName = studentName.trim() || 'YOU';
  const syncBanner = buildSyncBanner(snapshot.meta.syncFreshness, syncState, syncMessage);

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
      <PlannerHeader title="What matters today" onOpenHome={() => onNavigate('home')} onOpenSettings={onOpenSettings} />

      <View style={styles.heroCard}>
        <Text style={styles.eyebrow}>TOP 3 FOR {displayName.toUpperCase()}</Text>
        <Text style={styles.heroTitle}>What matters today, without the panic.</Text>
        <Text style={styles.heroBody}>
          Study Planner surfaces work that is urgent or meaningful so you can focus on
          the next best move instead of guessing.
        </Text>

        <View style={styles.modePill}>
          <Text style={styles.modePillText}>
            {dataMode === 'live'
              ? 'Live Canvas data'
              : dataMode === 'calendar'
                ? calendarConnectionMode === 'direct'
                  ? 'Canvas calendar feed | direct device mode'
                  : 'Canvas calendar feed'
                : 'Demo preview data'}
          </Text>
        </View>

        <View style={styles.metricsRow}>
          <MetricCard label="Top tasks" value={String(snapshot.topThree.length)} detail="for today" />
          <MetricCard
            label="Active work"
            value={String(snapshot.meta.activeAssignmentCount)}
            detail="still in play"
          />
          <MetricCard
            label="Reminder room"
            value={String(snapshot.reminders.length)}
            detail={`${snapshot.meta.maxDailyPushes} daily max`}
          />
        </View>
      </View>

      <SectionTabs currentScreen="today" onNavigate={onNavigate} />
      {syncBanner ? <StatusBanner tone={syncBanner.tone} text={syncBanner.text} /> : null}

      <SectionTitle kicker="Today" title="The top 3 tasks to protect your week" />

      {snapshot.topThree.length > 0 ? (
        <View style={styles.taskList}>
          {snapshot.topThree.map((task, index) => (
            <TaskCard
              key={task.assignmentId}
              rank={index + 1}
              task={task}
              onPress={() => onOpenTask(task.assignmentId)}
              onDone={() => onDone(task.assignmentId)}
              onSubmitted={() => onSubmitted(task.assignmentId)}
            />
          ))}
        </View>
      ) : (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>
            {snapshot.emptyState?.title ?? 'You are in good shape right now'}
          </Text>
          <Text style={styles.emptyBody}>
            {snapshot.emptyState?.detail ??
              'There is no strong assignment recommendation at the moment.'}
          </Text>
          <Pressable style={styles.primaryButtonInline} onPress={onRefresh}>
            <Text style={styles.primaryButtonText}>Refresh Canvas</Text>
          </Pressable>
        </View>
      )}

      {selectedTask ? (
        <TaskDetailCard
          task={selectedTask}
          onClose={onCloseTask}
          onDone={() => onDone(selectedTask.assignmentId)}
          onSubmitted={() => onSubmitted(selectedTask.assignmentId)}
        />
      ) : null}
    </ScrollView>
  );
}

function UpcomingAssignmentsScreen({
  dataMode,
  calendarConnectionMode,
  calendarState,
  calendarMessage,
  calendarEvents,
  upcomingAssignments,
  onNavigate,
  onRefresh,
  onOpenSettings,
}: {
  dataMode: DataMode;
  calendarConnectionMode: CalendarConnectionMode;
  calendarState: 'idle' | 'loading' | 'ready' | 'error';
  calendarMessage: string;
  calendarEvents: CalendarEvent[];
  upcomingAssignments: UpcomingAssignment[];
  onNavigate: (screen: Screen) => void;
  onRefresh: () => void;
  onOpenSettings: () => void;
}) {
  const hasCalendarEvents = calendarEvents.length > 0;
  const nextCalendarEvent = hasCalendarEvents ? calendarEvents[0] : null;
  const nextAssignment = hasCalendarEvents ? null : upcomingAssignments[0];
  const nextUpcomingReadyLabel =
    nextCalendarEvent?.startsAt || nextAssignment?.dueAt ? 'Ready' : 'Quiet';
  const nextUpcomingTime = formatCalendarTime(
    nextCalendarEvent?.startsAt ?? nextAssignment?.dueAt ?? null,
  );

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
      <PlannerHeader title="Upcoming assignments" onOpenHome={() => onNavigate('home')} onOpenSettings={onOpenSettings} />

      <View style={styles.heroCard}>
        <Text style={styles.eyebrow}>CANVAS FEED</Text>
        <Text style={styles.heroTitle}>See what is coming up before it sneaks up on you.</Text>
        <Text style={styles.heroBody}>
          This view pulls the upcoming assignment dates into one calmer list, so you do
          not have to bounce between classes to figure out the week.
        </Text>

        <View style={styles.metricsRow}>
          <MetricCard
            label="Upcoming"
            value={String(hasCalendarEvents ? calendarEvents.length : upcomingAssignments.length)}
            detail="items in view"
          />
          <MetricCard
            label="Source"
            value={dataMode === 'calendar' ? 'Feed' : dataMode === 'live' ? 'Live' : 'Demo'}
            detail={
              dataMode === 'calendar' && calendarConnectionMode === 'direct'
                ? 'device mode'
                : 'current mode'
            }
          />
          <MetricCard
            label="Next due"
            value={nextUpcomingReadyLabel}
            detail={nextCalendarEvent || nextAssignment ? nextUpcomingTime : 'no due date yet'}
          />
        </View>
      </View>

      <SectionTabs currentScreen="upcoming" onNavigate={onNavigate} />

      <View style={styles.panelCard}>
        {calendarState === 'loading' ? (
          <Text style={styles.reminderEmpty}>{calendarMessage}</Text>
        ) : calendarState === 'error' ? (
          <Text style={styles.settingsWarning}>{calendarMessage}</Text>
        ) : hasCalendarEvents ? (
          calendarEvents.map((event) => (
            <UpcomingItemCard
              key={event.id}
              title={event.title}
              subtitle="From your Canvas calendar feed"
              dueText={formatCalendarTime(event.startsAt)}
            />
          ))
        ) : upcomingAssignments.length > 0 ? (
          upcomingAssignments.map((assignment) => (
            <UpcomingItemCard
              key={assignment.assignmentId}
              title={assignment.title}
              subtitle={`${assignment.courseName} | ${formatSubmissionState(
                assignment.assignmentState,
              )}`}
              dueText={formatCalendarTime(assignment.dueAt)}
            />
          ))
        ) : (
          <Text style={styles.reminderEmpty}>
            Add your Canvas calendar feed URL in setup or settings to surface dates here.
          </Text>
        )}
      </View>

      <Pressable style={styles.primaryButtonInline} onPress={onRefresh}>
        <Text style={styles.primaryButtonText}>Refresh Canvas</Text>
      </Pressable>
    </ScrollView>
  );
}

function SignalsScreen({
  snapshot,
  classSignals,
  dataMode,
  calendarConnectionMode,
  onNavigate,
  onRefresh,
  onOpenSettings,
}: {
  snapshot: ReturnType<typeof createStudyPlannerSnapshot>;
  classSignals: ClassSignal[];
  dataMode: DataMode;
  calendarConnectionMode: CalendarConnectionMode;
  onNavigate: (screen: Screen) => void;
  onRefresh: () => void;
  onOpenSettings: () => void;
}) {
  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
      <PlannerHeader title="Fast signals" onOpenHome={() => onNavigate('home')} onOpenSettings={onOpenSettings} />

      <View style={styles.heroCard}>
        <Text style={styles.eyebrow}>NO CLUTTER</Text>
        <Text style={styles.heroTitle}>Fast signals without the clutter.</Text>
        <Text style={styles.heroBody}>
          This is the quick scan view. Which classes are active, which one feels loudest,
          and whether your sync still looks trustworthy.
        </Text>

        <View style={styles.metricsRow}>
          <MetricCard
            label="Classes"
            value={String(classSignals.length)}
            detail="in play"
          />
          <MetricCard
            label="Freshness"
            value={describeFreshness(snapshot.meta.syncFreshness).split('.')[0]}
            detail="sync trust"
          />
          <MetricCard
            label="Source"
            value={dataMode === 'calendar' ? 'Feed' : dataMode === 'live' ? 'Live' : 'Demo'}
            detail={
              dataMode === 'calendar' && calendarConnectionMode === 'direct'
                ? 'device mode'
                : 'current mode'
            }
          />
        </View>
      </View>

      <SectionTabs currentScreen="signals" onNavigate={onNavigate} />

      <View style={styles.panelCard}>
        <Text style={styles.settingTitle}>Quick read</Text>
        <Text style={styles.settingDetail}>
          {classSignals.length > 0
            ? `${classSignals[0].name} is the loudest signal right now.`
            : snapshot.emptyState?.detail ?? 'No strong class signal right now.'}
        </Text>
      </View>

      <View style={styles.classGrid}>
        {classSignals.length > 0 ? (
          classSignals.map((item) => (
            <View key={item.name} style={styles.classCard}>
              <View style={[styles.classAccent, { backgroundColor: item.accent }]} />
              <Text style={styles.className}>{item.name}</Text>
              <Text style={styles.classGrade}>{item.count}</Text>
              <Text style={styles.classNote}>{item.note}</Text>
            </View>
          ))
        ) : (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyTitle}>Signals will show up here once work lands.</Text>
            <Text style={styles.emptyBody}>
              Connect or refresh Canvas to build the class-by-class scan view.
            </Text>
          </View>
        )}
      </View>

      <Pressable style={styles.primaryButtonInline} onPress={onRefresh}>
        <Text style={styles.primaryButtonText}>Refresh Canvas</Text>
      </Pressable>
    </ScrollView>
  );
}

function RemindersScreen({
  snapshot,
  notificationsEnabled,
  onNavigate,
  onRefresh,
  onOpenSettings,
}: {
  snapshot: ReturnType<typeof createStudyPlannerSnapshot>;
  notificationsEnabled: boolean;
  onNavigate: (screen: Screen) => void;
  onRefresh: () => void;
  onOpenSettings: () => void;
}) {
  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
      <PlannerHeader title="Reminders" onOpenHome={() => onNavigate('home')} onOpenSettings={onOpenSettings} />

      <View style={styles.heroCard}>
        <Text style={styles.eyebrow}>USEFUL NUDGES</Text>
        <Text style={styles.heroTitle}>Reminders should help, not become wallpaper.</Text>
        <Text style={styles.heroBody}>
          This view keeps the nudge logic visible so the app stays trustworthy and does
          not turn into just another noisy notification source.
        </Text>

        <View style={styles.metricsRow}>
          <MetricCard
            label="Ready now"
            value={String(snapshot.reminders.length)}
            detail="safe nudges"
          />
          <MetricCard
            label="Daily max"
            value={String(snapshot.meta.maxDailyPushes)}
            detail="cap"
          />
          <MetricCard
            label="Notifications"
            value={notificationsEnabled ? 'On' : 'Off'}
            detail="student choice"
          />
        </View>
      </View>

      <SectionTabs currentScreen="reminders" onNavigate={onNavigate} />

      <View style={styles.panelCard}>
        {snapshot.reminders.length > 0 ? (
          snapshot.reminders.map((reminder) => (
            <View key={reminder.assignmentId} style={styles.reminderRow}>
              <Text style={styles.reminderPriority}>{reminder.priority.toUpperCase()}</Text>
              <Text style={styles.reminderCopy}>{reminder.message}</Text>
            </View>
          ))
        ) : (
          <Text style={styles.reminderEmpty}>
            No reminder should fire right now. That keeps the app quiet until it can be
            useful again.
          </Text>
        )}
      </View>

      <Pressable style={styles.primaryButtonInline} onPress={onRefresh}>
        <Text style={styles.primaryButtonText}>Refresh Canvas</Text>
      </Pressable>
    </ScrollView>
  );
}

function SettingsScreen({
  accountEmail,
  studentName,
  nameDraft,
  emailDraft,
  notificationsEnabled,
  canvasDomain,
  calendarFeedUrl,
  calendarConnectionMode,
  syncFreshness,
  lastSyncAt,
  calendarState,
  calendarMessage,
  calendarEvents,
  onCalendarFeedUrlChange,
  onNameDraftChange,
  onEmailDraftChange,
  onSaveName,
  onSaveEmail,
  onNotificationsChange,
  onSaveCalendarFeed,
  onOpenTutorial,
  onBack,
  onRefresh,
  onSignOut,
}: {
  accountEmail: string | null;
  studentName: string;
  nameDraft: string;
  emailDraft: string;
  notificationsEnabled: boolean;
  canvasDomain: string;
  calendarFeedUrl: string;
  calendarConnectionMode: CalendarConnectionMode;
  syncFreshness: ReturnType<typeof createStudyPlannerSnapshot>['meta']['syncFreshness'];
  lastSyncAt: string | null;
  calendarState: 'idle' | 'loading' | 'ready' | 'error';
  calendarMessage: string;
  calendarEvents: CalendarEvent[];
  onCalendarFeedUrlChange: (value: string) => void;
  onNameDraftChange: (value: string) => void;
  onEmailDraftChange: (value: string) => void;
  onSaveName: () => void;
  onSaveEmail: () => void;
  onNotificationsChange: (value: boolean) => void;
  onSaveCalendarFeed: () => void;
  onOpenTutorial: () => void;
  onBack: () => void;
  onRefresh: () => void;
  onSignOut: () => void;
}) {
  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.content}
    >
      <HeaderBadge label="Settings" actionLabel="Back" onPress={onBack} />

      <View style={styles.heroCard}>
        <Text style={styles.eyebrow}>SETTINGS</Text>
        <Text style={styles.heroTitle}>Keep the experience calm and trustworthy.</Text>
        <Text style={styles.heroBody}>
          Keep reminders understandable, keep sync visible, and update your calendar
          feed anytime without rejoining the app.
        </Text>

        {!hasBackendConfig() ? (
          <Text style={styles.settingsWarning}>
            Add the Expo public Supabase env variables before expecting real backend
            connection on device.
          </Text>
        ) : null}
      </View>

      <View style={styles.panelCard}>
        <View style={styles.settingRowStack}>
          <Text style={styles.settingTitle}>Account</Text>
          <Text style={styles.settingDetail}>
            {accountEmail ? `Signed in as ${accountEmail}` : 'Signed in to your Study Planner account'}
          </Text>
        </View>

        <View style={styles.settingDivider} />

        <View style={styles.settingRowStack}>
          <Text style={styles.settingTitle}>Display name</Text>
          <Text style={styles.settingDetail}>
            This is how Study Planner addresses the student in the app.
          </Text>
          <TextInput
            value={nameDraft}
            onChangeText={onNameDraftChange}
            autoCapitalize="words"
            autoCorrect={false}
            placeholder="Enter your name"
            placeholderTextColor="#8C7A69"
            style={styles.input}
          />
          <Pressable style={styles.secondaryButtonTight} onPress={onSaveName}>
            <Text style={styles.secondaryButtonText}>Save name</Text>
          </Pressable>
        </View>

        <View style={styles.settingDivider} />

        <View style={styles.settingRowStack}>
          <Text style={styles.settingTitle}>Account email</Text>
          <Text style={styles.settingDetail}>
            Change the login email for this Study Planner account.
          </Text>
          <TextInput
            value={emailDraft}
            onChangeText={onEmailDraftChange}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            placeholder="you@example.com"
            placeholderTextColor="#8C7A69"
            style={styles.input}
          />
          <Pressable style={styles.secondaryButtonTight} onPress={onSaveEmail}>
            <Text style={styles.secondaryButtonText}>Save email</Text>
          </Pressable>
          <Text style={styles.settingDetail}>
            Current profile name: {studentName.trim() || 'not set'}
          </Text>
        </View>

        <View style={styles.settingDivider} />

        <View style={styles.settingRow}>
          <View style={styles.settingCopy}>
            <Text style={styles.settingTitle}>Important reminders</Text>
            <Text style={styles.settingDetail}>
              Only send reminders when the recommendation engine says they are safe to
              send.
            </Text>
          </View>
          <Switch value={notificationsEnabled} onValueChange={onNotificationsChange} />
        </View>

        <View style={styles.settingDivider} />

        <View style={styles.settingRowStack}>
          <Text style={styles.settingTitle}>Canvas source</Text>
          <Text style={styles.settingDetail}>
            {calendarFeedUrl
              ? calendarConnectionMode === 'direct'
                ? 'Canvas calendar feed connected in direct device mode'
                : 'Canvas calendar feed connected'
              : canvasDomain || 'No Canvas source connected'}
          </Text>
          {canvasDomain ? <Text style={styles.settingDetail}>{canvasDomain}</Text> : null}
        </View>

        <View style={styles.settingDivider} />

        <View style={styles.settingRowStack}>
          <Text style={styles.settingTitle}>Sync freshness</Text>
          <Text style={styles.settingDetail}>{describeFreshness(syncFreshness)}</Text>
          <Text style={styles.settingDetail}>
            {lastSyncAt ? `Last sync: ${formatTimestamp(lastSyncAt)}` : 'No sync yet'}
          </Text>
        </View>

        <View style={styles.settingDivider} />

        <View style={styles.settingRowStack}>
          <Text style={styles.settingTitle}>Calendar feed integration</Text>
          <Text style={styles.settingDetail}>
            {hasCalendarConfig(calendarFeedUrl)
              ? 'Calendar feed found. The app can load upcoming Canvas events.'
              : 'Paste a Canvas calendar feed URL here or set a default in .env.'}
          </Text>
          <TextInput
            value={calendarFeedUrl}
            onChangeText={onCalendarFeedUrlChange}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="https://school.instructure.com/feeds/calendars/user_xxx.ics"
            placeholderTextColor="#8C7A69"
            style={styles.input}
          />
          <Text style={styles.settingDetail}>
            {calendarState === 'ready'
              ? `${calendarEvents.length} calendar items loaded`
              : hasBackendConfig() && calendarFeedUrl
                ? 'Calendar feed saved in Supabase. Connect or refresh to sync new items.'
                : calendarMessage || 'No calendar feed loaded yet'}
          </Text>
          <Pressable style={styles.secondaryButtonTight} onPress={onSaveCalendarFeed}>
            <Text style={styles.secondaryButtonText}>Save Canvas feed link</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.actionRow}>
        <Pressable style={styles.primaryButtonInline} onPress={onRefresh}>
          <Text style={styles.primaryButtonText}>Refresh Canvas now</Text>
        </Pressable>
        <Pressable style={styles.secondaryButtonWide} onPress={onSignOut}>
          <Text style={styles.secondaryButtonText}>Log out</Text>
        </Pressable>
      </View>

      <Pressable style={styles.inlineTextButton} onPress={onOpenTutorial}>
        <Text style={styles.inlineTextButtonText}>Open the quick tutorial</Text>
      </Pressable>
    </ScrollView>
  );
}

function HeaderBadge({
  label,
  actionLabel,
  onPress,
}: {
  label: string;
  actionLabel: string;
  onPress?: () => void;
}) {
  return (
    <View style={styles.headerRow}>
      <View>
        <Text style={styles.eyebrow}>{label}</Text>
      </View>

      <Pressable style={styles.profileBadge} onPress={onPress}>
        <Text style={styles.profileBadgeText}>{actionLabel}</Text>
      </Pressable>
    </View>
  );
}

function PlannerHeader({
  title,
  onOpenHome,
  onOpenSettings,
}: {
  title: string;
  onOpenHome: () => void;
  onOpenSettings: () => void;
}) {
  return (
    <View style={styles.headerRow}>
      <View style={styles.plannerHeaderTop}>
        <Pressable style={styles.profileBadge} onPress={onOpenHome}>
          <Text style={styles.profileBadgeText}>Home</Text>
        </Pressable>
        <View style={styles.plannerHeaderPill}>
          <Text style={styles.plannerHeaderPillText}>{title}</Text>
        </View>
      </View>

      <Pressable style={styles.profileBadge} onPress={onOpenSettings}>
        <Text style={styles.profileBadgeText}>Settings</Text>
      </Pressable>
    </View>
  );
}

function SectionTabs({
  currentScreen,
  onNavigate,
}: {
  currentScreen?: Exclude<PlannerScreen, 'home'> | null;
  onNavigate: (screen: Exclude<PlannerScreen, 'home'>) => void;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.tabRow}
    >
      {SECTION_TABS.map((tab) => {
        const isActive = currentScreen ? tab.screen === currentScreen : false;

        return (
          <Pressable
            key={tab.screen}
            style={[styles.tabButton, isActive && styles.tabButtonActive]}
            onPress={() => onNavigate(tab.screen)}
          >
            <Text
              style={[styles.tabButtonText, isActive && styles.tabButtonTextActive]}
            >
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

function HomeShortcutCard({
  kicker,
  title,
  body,
  value,
  detail,
  onPress,
}: {
  kicker: string;
  title: string;
  body: string;
  value: string;
  detail: string;
  onPress: () => void;
}) {
  return (
    <Pressable style={styles.homeShortcutCard} onPress={onPress}>
      <Text style={styles.homeShortcutKicker}>{kicker}</Text>
      <Text style={styles.homeShortcutTitle}>{title}</Text>
      <Text style={styles.homeShortcutBody}>{body}</Text>

      <View style={styles.homeShortcutFooter}>
        <Text style={styles.homeShortcutValue}>{value}</Text>
        <Text style={styles.homeShortcutDetail} numberOfLines={2}>
          {detail}
        </Text>
      </View>
    </Pressable>
  );
}

function UpcomingItemCard({
  title,
  subtitle,
  dueText,
}: {
  title: string;
  subtitle: string;
  dueText: string;
}) {
  return (
    <View style={styles.upcomingItemCard}>
      <Text style={styles.upcomingItemTitle}>{title}</Text>
      <Text style={styles.upcomingItemSubtitle}>{subtitle}</Text>
      <Text style={styles.upcomingItemTime}>{dueText}</Text>
    </View>
  );
}

function TutorialStepCard({
  label,
  detail,
}: {
  label: string;
  detail: string;
}) {
  return (
    <View style={styles.tutorialStepCard}>
      <Text style={styles.tutorialStepLabel}>{label}</Text>
      <Text style={styles.tutorialStepDetail}>{detail}</Text>
    </View>
  );
}

function FeaturePill({ text }: { text: string }) {
  return (
    <View style={styles.featurePill}>
      <Text style={styles.featurePillText}>{text}</Text>
    </View>
  );
}

function MetricCard({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <View style={styles.metricCard}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
      <Text style={styles.metricDetail}>{detail}</Text>
    </View>
  );
}

function SectionTitle({ kicker, title }: { kicker: string; title: string }) {
  return (
    <View style={styles.sectionHeader}>
      <Text style={styles.sectionKicker}>{kicker}</Text>
      <Text style={styles.sectionTitle}>{title}</Text>
    </View>
  );
}

function StatusBanner({
  tone,
  text,
}: {
  tone: 'info' | 'warning' | 'success';
  text: string;
}) {
  return (
    <View
      style={[
        styles.banner,
        tone === 'info' && styles.bannerInfo,
        tone === 'warning' && styles.bannerWarning,
        tone === 'success' && styles.bannerSuccess,
      ]}
    >
      {(tone === 'info' || tone === 'warning') && (
        <ActivityIndicator
          size="small"
          color={tone === 'warning' ? '#8A5B22' : '#30524B'}
        />
      )}
      <Text
        style={[
          styles.bannerText,
          tone === 'warning' && styles.bannerTextWarning,
          tone === 'success' && styles.bannerTextSuccess,
        ]}
      >
        {text}
      </Text>
    </View>
  );
}

function TaskCard({
  rank,
  task,
  onPress,
  onDone,
  onSubmitted,
}: {
  rank: number;
  task: RankedAssignment;
  onPress: () => void;
  onDone: () => void;
  onSubmitted: () => void;
}) {
  return (
    <Pressable style={styles.taskCard} onPress={onPress}>
      <View style={[styles.taskNumber, toneForBucket(task.bucket).number]}>
        <Text style={[styles.taskNumberText, toneForBucket(task.bucket).numberText]}>
          {String(rank).padStart(2, '0')}
        </Text>
      </View>

      <View style={styles.taskCopy}>
        <Text style={styles.taskMeta}>
          {task.courseName} | {formatBucket(task.bucket)}
        </Text>
        <Text style={styles.taskTitle}>{task.title}</Text>
        <Text style={styles.taskReason}>{task.explanation}</Text>
        <Text style={styles.taskSubReason}>{formatAssignmentState(task.assignmentState)}</Text>

        <View style={styles.taskButtons}>
          <Pressable style={styles.mutedButton} onPress={onDone}>
            <Text style={styles.mutedButtonText}>Mark done</Text>
          </Pressable>
          <Pressable
            style={[styles.mutedButton, styles.mutedButtonAlt]}
            onPress={onSubmitted}
          >
            <Text style={styles.mutedButtonText}>Already submitted</Text>
          </Pressable>
        </View>
      </View>
    </Pressable>
  );
}

function TaskDetailCard({
  task,
  onClose,
  onDone,
  onSubmitted,
}: {
  task: RankedAssignment;
  onClose: () => void;
  onDone: () => void;
  onSubmitted: () => void;
}) {
  return (
    <View style={styles.detailCard}>
      <View style={styles.detailHeader}>
        <View>
          <Text style={styles.detailEyebrow}>Task detail</Text>
          <Text style={styles.detailTitle}>{task.title}</Text>
        </View>
        <Pressable style={styles.detailCloseButton} onPress={onClose}>
          <Text style={styles.detailCloseText}>Close</Text>
        </Pressable>
      </View>

      <Text style={styles.detailBody}>{task.explanation}</Text>
      <Text style={styles.detailSubBody}>
        Course: {task.courseName} | Bucket: {formatBucket(task.bucket)} | State:{' '}
        {formatAssignmentState(task.assignmentState)}
      </Text>

      <View style={styles.taskButtons}>
        <Pressable style={styles.primaryButtonTight} onPress={onDone}>
          <Text style={styles.primaryButtonText}>Mark done</Text>
        </Pressable>
        <Pressable style={styles.secondaryButtonTight} onPress={onSubmitted}>
          <Text style={styles.secondaryButtonText}>Already submitted</Text>
        </Pressable>
      </View>
    </View>
  );
}

function assignmentsToCalendarEvents(assignments: StudyPlannerAssignment[]): CalendarEvent[] {
  return assignments.slice(0, 8).map((assignment) => ({
    id: assignment.assignmentId,
    title: `${assignment.title} [${assignment.courseName}]`,
    startsAt: assignment.dueAt,
    description: null,
  }));
}

function calendarEventsToAssignments(events: CalendarEvent[]): StudyPlannerAssignment[] {
  return events.map((event) => {
    const { title, courseName } = splitCalendarEventTitle(event.title);

    return {
      assignmentId: event.id,
      courseId: `calendar-${slugify(courseName)}`,
      courseName,
      title,
      dueAt: event.startsAt,
      pointsPossible: null,
      submissionState: 'not_submitted',
      manualOverrideState: null,
      missing: false,
    };
  });
}

function buildUpcomingAssignments(
  assignments: StudyPlannerAssignment[],
): UpcomingAssignment[] {
  return assignments
    .filter((assignment) => assignment.dueAt)
    .sort((left, right) => {
      const leftTime = left.dueAt ? new Date(left.dueAt).getTime() : Number.POSITIVE_INFINITY;
      const rightTime = right.dueAt
        ? new Date(right.dueAt).getTime()
        : Number.POSITIVE_INFINITY;

      return leftTime - rightTime;
    })
    .slice(0, 12)
    .map((assignment) => ({
      assignmentId: assignment.assignmentId,
      courseName: assignment.courseName,
      title: assignment.title,
      dueAt: assignment.dueAt,
      assignmentState: assignment.submissionState,
    }));
}

function splitCalendarEventTitle(rawTitle: string) {
  const match = rawTitle.match(/^(.*)\s+\[(.+)\]\s*$/);
  if (!match) {
    return {
      title: rawTitle,
      courseName: 'Canvas course',
    };
  }

  return {
    title: match[1].trim(),
    courseName: match[2].trim(),
  };
}

function slugify(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function normalizeCalendarConnectError(error: unknown) {
  const raw =
    error instanceof Error ? error.message.trim() : 'Hosted calendar sync is unavailable.';

  if (/Requested function was not found|NOT_FOUND|Failed to fetch/i.test(raw)) {
    return 'Hosted calendar sync is not deployed yet.';
  }

  if (/Sign in to your Study Planner account/i.test(raw)) {
    return raw;
  }

  return `Hosted calendar sync hit an error: ${raw}`;
}

function normalizeDirectCalendarError(error: unknown) {
  const raw =
    error instanceof Error ? error.message.trim() : 'Direct Canvas calendar mode failed.';

  if (/Calendar proxy is not reachable/i.test(raw)) {
    return 'Start the local calendar bridge with "npm run calendar-proxy", then try again.';
  }

  if (/Calendar proxy could not reach Canvas/i.test(raw)) {
    return 'The Canvas calendar link could not be reached. Double-check the feed URL and try again.';
  }

  return `Direct calendar mode also failed: ${raw}`;
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatBucket(bucket: RankedAssignment['bucket']) {
  return bucket.replace(/_/g, ' ');
}

function formatAssignmentState(state: RankedAssignment['assignmentState']) {
  return state.replace(/_/g, ' ');
}

function formatSubmissionState(state: StudyPlannerAssignment['submissionState']) {
  return state.replace(/_/g, ' ');
}

function toneForBucket(bucket: RankedAssignment['bucket']) {
  if (bucket === 'quick_win') {
    return toneStyles.mint;
  }

  if (bucket === 'grade_boost') {
    return toneStyles.gold;
  }

  return toneStyles.rose;
}

function buildClassSummary(assignments: RankedAssignment[]): ClassSignal[] {
  const palette = ['#2F7F6D', '#C48A2C', '#B85C52', '#4D6BCB', '#7C5DA6'];
  const map = new Map<string, ClassSignal>();

  assignments.forEach((assignment, index) => {
    if (!map.has(assignment.courseId)) {
      map.set(assignment.courseId, {
        name: assignment.courseName,
        count: '0 active',
        note: assignment.explanation,
        accent: palette[index % palette.length],
      });
    }

    const item = map.get(assignment.courseId);
    if (item) {
      const currentCount = Number(item.count.split(' ')[0]);
      item.count = `${currentCount + 1} active`;
    }
  });

  return Array.from(map.values());
}

function buildSyncBanner(
  freshness: ReturnType<typeof createStudyPlannerSnapshot>['meta']['syncFreshness'],
  syncState: SyncState,
  syncMessage: string,
) {
  if (syncState === 'connecting' || syncState === 'syncing') {
    return { tone: 'info' as const, text: syncMessage };
  }

  if (syncState === 'partial') {
    return {
      tone: 'warning' as const,
      text:
        syncMessage ||
        'Most of your classes are ready. A few items are still syncing in the background.',
    };
  }

  if (syncState === 'error') {
    return {
      tone: 'warning' as const,
      text: syncMessage || 'Canvas needs attention before recommendations can be trusted.',
    };
  }

  if (freshness === 'warning') {
    return {
      tone: 'info' as const,
      text: 'Your last sync is getting old. Refresh soon to keep recommendations accurate.',
    };
  }

  if (freshness === 'stale' || freshness === 'very_stale') {
    return {
      tone: 'warning' as const,
      text: 'These recommendations may be outdated. Refresh Canvas before relying on them.',
    };
  }

  return null;
}

function describeFreshness(
  freshness: ReturnType<typeof createStudyPlannerSnapshot>['meta']['syncFreshness'],
) {
  if (freshness === 'fresh') {
    return 'Fresh and safe to trust';
  }

  if (freshness === 'warning') {
    return 'A little old, but still usable';
  }

  if (freshness === 'stale') {
    return 'Stale. Refresh before trusting everything';
  }

  return 'Very stale. Refresh before acting';
}

function formatTimestamp(timestamp: string) {
  return new Date(timestamp).toLocaleString();
}

function formatCalendarTime(timestamp: string | null) {
  if (!timestamp) {
    return 'No date';
  }

  return new Date(timestamp).toLocaleString();
}

const toneStyles = {
  mint: StyleSheet.create({
    number: { backgroundColor: '#DDF5EE' },
    numberText: { color: '#206856' },
  }),
  gold: StyleSheet.create({
    number: { backgroundColor: '#F8ECD4' },
    numberText: { color: '#8B601D' },
  }),
  rose: StyleSheet.create({
    number: { backgroundColor: '#F7E0DA' },
    numberText: { color: '#9B4A43' },
  }),
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#F6F1E8',
  },
  content: {
    paddingHorizontal: 20,
    paddingBottom: 40,
    gap: 18,
  },
  loadingWrap: {
    flex: 1,
    paddingHorizontal: 20,
    justifyContent: 'center',
  },
  backgroundOrbTop: {
    position: 'absolute',
    top: -80,
    right: -30,
    width: 220,
    height: 220,
    borderRadius: 110,
    backgroundColor: '#E8D7BD',
    opacity: 0.55,
  },
  backgroundOrbBottom: {
    position: 'absolute',
    bottom: 100,
    left: -60,
    width: 180,
    height: 180,
    borderRadius: 90,
    backgroundColor: '#DCEEE7',
    opacity: 0.45,
  },
  headerRow: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  plannerHeaderTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  plannerHeaderPill: {
    backgroundColor: '#EFE4D5',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  plannerHeaderPillText: {
    color: '#5C4D3F',
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.7,
  },
  eyebrow: {
    fontSize: 13,
    letterSpacing: 1.5,
    color: '#7C6A58',
    fontFamily: 'Georgia',
  },
  profileBadge: {
    minWidth: 64,
    height: 48,
    borderRadius: 24,
    paddingHorizontal: 14,
    backgroundColor: '#21352C',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#1A241F',
    shadowOpacity: 0.18,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  profileBadgeText: {
    color: '#F8F1E8',
    fontSize: 13,
    fontWeight: '700',
  },
  heroCard: {
    backgroundColor: '#FCFAF6',
    borderRadius: 28,
    padding: 22,
    borderWidth: 1,
    borderColor: '#E7DDCF',
    shadowColor: '#463A2C',
    shadowOpacity: 0.08,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 10 },
    elevation: 4,
  },
  heroTitle: {
    marginTop: 8,
    color: '#162019',
    fontSize: 30,
    lineHeight: 36,
    fontFamily: 'Georgia',
  },
  heroBody: {
    marginTop: 12,
    color: '#5B5145',
    fontSize: 15,
    lineHeight: 24,
  },
  bulletList: {
    marginTop: 18,
    gap: 10,
  },
  featurePill: {
    backgroundColor: '#F2E9DD',
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  featurePillText: {
    color: '#4E4133',
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
  },
  authModeRow: {
    marginTop: 18,
    flexDirection: 'row',
    gap: 10,
  },
  authModeButton: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#DDCFBE',
    backgroundColor: '#F6EEE2',
    paddingVertical: 12,
    alignItems: 'center',
  },
  authModeButtonActive: {
    backgroundColor: '#21352C',
    borderColor: '#21352C',
  },
  authModeButtonText: {
    color: '#5C4D3F',
    fontSize: 13,
    fontWeight: '700',
  },
  authModeButtonTextActive: {
    color: '#F9F3EA',
  },
  modePill: {
    marginTop: 16,
    alignSelf: 'flex-start',
    backgroundColor: '#EFE4D5',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  modePillText: {
    color: '#5F4F40',
    fontSize: 12,
    fontWeight: '700',
  },
  inputLabel: {
    marginTop: 18,
    color: '#6B5A4A',
    fontSize: 13,
    fontWeight: '700',
  },
  helperText: {
    marginTop: 8,
    color: '#6B5C4E',
    fontSize: 13,
    lineHeight: 19,
  },
  connectHelpActions: {
    marginTop: 10,
    gap: 8,
  },
  input: {
    marginTop: 8,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#DDCFBE',
    backgroundColor: '#FFFDF8',
    paddingHorizontal: 16,
    paddingVertical: 14,
    color: '#1F2A24',
    fontSize: 15,
  },
  lowStressCard: {
    marginTop: 18,
    backgroundColor: '#F3ECE2',
    borderRadius: 18,
    padding: 16,
    gap: 6,
  },
  lowStressTitle: {
    color: '#2B3B33',
    fontSize: 15,
    fontWeight: '700',
  },
  lowStressBody: {
    color: '#625547',
    fontSize: 14,
    lineHeight: 22,
  },
  primaryButton: {
    marginTop: 18,
    backgroundColor: '#21352C',
    borderRadius: 16,
    paddingVertical: 15,
    alignItems: 'center',
  },
  primaryButtonInline: {
    flex: 1,
    backgroundColor: '#21352C',
    borderRadius: 16,
    paddingVertical: 15,
    alignItems: 'center',
  },
  primaryButtonDisabled: {
    opacity: 0.7,
  },
  inlineTextButton: {
    marginTop: 14,
    alignSelf: 'flex-start',
    paddingVertical: 6,
  },
  inlineTextButtonText: {
    color: '#2F5A4C',
    fontSize: 14,
    fontWeight: '700',
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
  },
  primaryButtonTight: {
    backgroundColor: '#21352C',
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  primaryButtonText: {
    color: '#F9F3EA',
    fontSize: 14,
    fontWeight: '700',
  },
  secondaryButton: {
    backgroundColor: '#EFE4D5',
    borderRadius: 16,
    paddingHorizontal: 18,
    justifyContent: 'center',
  },
  secondaryButtonWide: {
    backgroundColor: '#EFE4D5',
    borderRadius: 16,
    paddingHorizontal: 18,
    justifyContent: 'center',
    minWidth: 110,
    alignItems: 'center',
  },
  secondaryButtonTight: {
    backgroundColor: '#EFE4D5',
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  secondaryButtonText: {
    color: '#5C4D3F',
    fontSize: 14,
    fontWeight: '600',
  },
  metricsRow: {
    marginTop: 22,
    flexDirection: 'row',
    gap: 10,
  },
  metricCard: {
    flex: 1,
    backgroundColor: '#F3ECE2',
    borderRadius: 18,
    padding: 14,
    minHeight: 92,
  },
  metricLabel: {
    color: '#7D6A57',
    fontSize: 12,
  },
  metricValue: {
    marginTop: 6,
    color: '#1C251F',
    fontSize: 25,
    fontWeight: '700',
  },
  metricDetail: {
    marginTop: 2,
    color: '#6B5C4E',
    fontSize: 12,
  },
  heroActions: {
    marginTop: 20,
    flexDirection: 'row',
    gap: 10,
  },
  homeCardGrid: {
    gap: 12,
  },
  homeTabHint: {
    color: '#6A5B4D',
    fontSize: 13,
    lineHeight: 19,
    marginTop: -4,
  },
  tutorialList: {
    gap: 12,
  },
  homeShortcutCard: {
    backgroundColor: '#FCFAF6',
    borderRadius: 24,
    padding: 18,
    borderWidth: 1,
    borderColor: '#E7DDCF',
    gap: 8,
  },
  homeShortcutKicker: {
    color: '#877664',
    fontSize: 11,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    fontWeight: '700',
  },
  homeShortcutTitle: {
    color: '#18211B',
    fontSize: 22,
    lineHeight: 28,
    fontFamily: 'Georgia',
  },
  homeShortcutBody: {
    color: '#645749',
    fontSize: 14,
    lineHeight: 21,
  },
  homeShortcutFooter: {
    marginTop: 6,
    gap: 4,
  },
  homeShortcutValue: {
    color: '#21352C',
    fontSize: 28,
    fontWeight: '800',
  },
  homeShortcutDetail: {
    color: '#756657',
    fontSize: 13,
    lineHeight: 19,
  },
  banner: {
    marginTop: 2,
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  bannerInfo: {
    backgroundColor: '#E5F0EC',
  },
  bannerWarning: {
    backgroundColor: '#F7E8D5',
  },
  bannerSuccess: {
    backgroundColor: '#E2F4EC',
  },
  bannerText: {
    flex: 1,
    color: '#30524B',
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
  },
  bannerTextWarning: {
    color: '#8A5B22',
  },
  bannerTextSuccess: {
    color: '#2C6A53',
  },
  loadingRow: {
    marginTop: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  loadingText: {
    color: '#5B5145',
    fontSize: 14,
    lineHeight: 21,
    fontWeight: '600',
  },
  sectionHeader: {
    marginTop: 10,
    gap: 4,
  },
  tabRow: {
    gap: 10,
    paddingRight: 20,
  },
  tabButton: {
    backgroundColor: '#EFE4D5',
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  tabButtonActive: {
    backgroundColor: '#21352C',
  },
  tabButtonText: {
    color: '#5C4D3F',
    fontSize: 13,
    fontWeight: '700',
  },
  tabButtonTextActive: {
    color: '#F9F3EA',
  },
  sectionKicker: {
    color: '#877664',
    fontSize: 12,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    fontWeight: '700',
  },
  sectionTitle: {
    color: '#17211B',
    fontSize: 24,
    lineHeight: 30,
    fontFamily: 'Georgia',
    maxWidth: 320,
  },
  taskList: {
    gap: 12,
  },
  taskCard: {
    backgroundColor: '#FCFAF6',
    borderRadius: 24,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E7DDCF',
    flexDirection: 'row',
    gap: 14,
  },
  taskNumber: {
    width: 50,
    height: 50,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  taskNumberText: {
    fontSize: 16,
    fontWeight: '800',
  },
  taskCopy: {
    flex: 1,
    gap: 5,
  },
  taskMeta: {
    color: '#6F6152',
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  taskTitle: {
    color: '#1A241E',
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '700',
  },
  taskReason: {
    color: '#645749',
    fontSize: 13,
    lineHeight: 19,
  },
  taskSubReason: {
    color: '#897664',
    fontSize: 12,
    lineHeight: 18,
  },
  taskButtons: {
    marginTop: 8,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  mutedButton: {
    backgroundColor: '#EAF1ED',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  mutedButtonAlt: {
    backgroundColor: '#F2EAE0',
  },
  mutedButtonText: {
    color: '#30453B',
    fontSize: 12,
    fontWeight: '700',
  },
  emptyCard: {
    backgroundColor: '#FCFAF6',
    borderRadius: 24,
    padding: 22,
    borderWidth: 1,
    borderColor: '#E7DDCF',
    gap: 10,
  },
  emptyTitle: {
    color: '#17211B',
    fontSize: 24,
    lineHeight: 30,
    fontFamily: 'Georgia',
  },
  emptyBody: {
    color: '#645749',
    fontSize: 15,
    lineHeight: 23,
  },
  detailCard: {
    backgroundColor: '#21352C',
    borderRadius: 28,
    padding: 22,
    gap: 14,
  },
  detailHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  detailEyebrow: {
    color: '#D5E6DD',
    fontSize: 12,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    fontWeight: '700',
  },
  detailTitle: {
    marginTop: 6,
    color: '#FBF6EE',
    fontSize: 24,
    lineHeight: 30,
    fontFamily: 'Georgia',
    maxWidth: 250,
  },
  detailBody: {
    color: '#F2EBDF',
    fontSize: 15,
    lineHeight: 23,
  },
  detailSubBody: {
    color: '#D9D1C5',
    fontSize: 13,
    lineHeight: 20,
  },
  detailCloseButton: {
    backgroundColor: '#2A4339',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    alignSelf: 'flex-start',
  },
  detailCloseText: {
    color: '#F2EBDF',
    fontSize: 12,
    fontWeight: '700',
  },
  classGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  classCard: {
    width: '48%',
    backgroundColor: '#FCFAF6',
    borderRadius: 24,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E7DDCF',
    gap: 8,
  },
  classAccent: {
    width: 40,
    height: 5,
    borderRadius: 999,
  },
  className: {
    color: '#685847',
    fontSize: 13,
    textTransform: 'uppercase',
    letterSpacing: 0.7,
    fontWeight: '700',
  },
  classGrade: {
    color: '#17211B',
    fontSize: 24,
    fontWeight: '800',
  },
  classNote: {
    color: '#655949',
    fontSize: 13,
    lineHeight: 19,
  },
  panelCard: {
    backgroundColor: '#FCFAF6',
    borderRadius: 24,
    padding: 18,
    borderWidth: 1,
    borderColor: '#E7DDCF',
    gap: 12,
  },
  reminderRow: {
    backgroundColor: '#F3ECE2',
    borderRadius: 18,
    padding: 14,
    gap: 4,
  },
  reminderPriority: {
    color: '#8A5B22',
    fontSize: 11,
    letterSpacing: 1,
    textTransform: 'uppercase',
    fontWeight: '800',
  },
  reminderCopy: {
    color: '#43382E',
    fontSize: 14,
    lineHeight: 21,
  },
  reminderEmpty: {
    color: '#645749',
    fontSize: 14,
    lineHeight: 21,
  },
  upcomingItemCard: {
    backgroundColor: '#F3ECE2',
    borderRadius: 18,
    padding: 14,
    gap: 4,
  },
  upcomingItemTitle: {
    color: '#1F2A24',
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
  },
  upcomingItemSubtitle: {
    color: '#645749',
    fontSize: 13,
    lineHeight: 19,
  },
  upcomingItemTime: {
    color: '#6B5C4E',
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '600',
  },
  tutorialStepCard: {
    backgroundColor: '#FCFAF6',
    borderRadius: 22,
    padding: 18,
    borderWidth: 1,
    borderColor: '#E7DDCF',
    gap: 6,
  },
  tutorialStepLabel: {
    color: '#1C251F',
    fontSize: 16,
    fontWeight: '700',
  },
  tutorialStepDetail: {
    color: '#645749',
    fontSize: 14,
    lineHeight: 21,
  },
  calendarRow: {
    backgroundColor: '#F3ECE2',
    borderRadius: 18,
    padding: 14,
    gap: 4,
  },
  calendarTitle: {
    color: '#1F2A24',
    fontSize: 15,
    fontWeight: '700',
  },
  calendarTime: {
    color: '#6B5C4E',
    fontSize: 13,
    lineHeight: 19,
  },
  calendarDescription: {
    color: '#645749',
    fontSize: 13,
    lineHeight: 19,
  },
  settingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 16,
    alignItems: 'center',
  },
  settingRowStack: {
    gap: 6,
  },
  settingCopy: {
    flex: 1,
    gap: 6,
  },
  settingTitle: {
    color: '#1C251F',
    fontSize: 15,
    fontWeight: '700',
  },
  settingDetail: {
    color: '#645749',
    fontSize: 14,
    lineHeight: 21,
  },
  settingDivider: {
    height: 1,
    backgroundColor: '#EEE4D7',
  },
  settingsWarning: {
    marginTop: 14,
    color: '#8A5B22',
    fontSize: 13,
    lineHeight: 20,
    fontWeight: '600',
  },
});

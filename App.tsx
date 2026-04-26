import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  ActivityIndicator,
  Image,
  Linking,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';

import {
  balancedStudentAssignments,
  recentReminderHistory,
} from './studyplanner/fixtures';
import {
  changeStudentPassword,
  clearAuthRedirectState,
  createSessionFromAuthRedirectUrl,
  connectCanvasWithAccessKeyAndSync,
  getStudentSession,
  hasBackendConfig,
  hasPasswordRecoveryLink,
  loadStudentProfile,
  loadReminderPreferences,
  loadCalendarBackendSnapshot,
  loadBackendSnapshot,
  refreshCanvasSync,
  markCalendarAssignmentOverride,
  markAssignmentOverride,
  registerDevicePushToken,
  saveReminderPreferences,
  saveCalendarFeedAndSync,
  saveStudentProfileName,
  sendPasswordResetEmail,
  linkStudentSocialProvider,
  signInWithSocialProvider,
  signInStudent,
  signOutStudent,
  signUpStudent,
  subscribeToStudentAuthChanges,
  updateStudentDisplayName,
  updateStudentEmail,
  updateStudentPassword,
} from './lib/backend';
import type { SocialAuthProvider } from './lib/backend';
import type { ReminderPreferences } from './lib/contracts';
import {
  getDefaultCalendarFeedUrl,
  hasCalendarConfig,
  loadCalendarEvents,
  type CalendarEvent,
} from './lib/calendar';
import {
  loadDirectCalendarWorkspace,
  saveDirectCalendarWorkspace,
  type DirectCalendarWorkspace,
} from './lib/directCalendarWorkspace';
import {
  loadCustomReminders,
  saveCustomReminders,
  type CustomReminder,
} from './lib/customReminders';
import { loadManualAssignments, saveManualAssignments } from './lib/manualAssignments';
import {
  clearPendingSignupSetup,
  loadPendingSignupSetup,
  savePendingSignupSetup,
  type PendingSignupSetupRecord,
} from './lib/pendingSignupSetup';
import { importAssignmentsFromCanvasPaste } from './lib/pasteImport';
import { createStudyPlannerSnapshot } from './studyplanner/service';
import type {
  ManualOverrideState,
  RankedAssignment,
  StudyPlannerAssignment,
} from './studyplanner/recommendation-engine';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

type PlannerScreen = 'home' | 'today' | 'upcoming' | 'reminders';
type AppTabScreen = Exclude<PlannerScreen, 'home'> | 'canvas' | 'settings';
type Screen =
  | 'auth'
  | 'onboarding'
  | 'connect'
  | 'calendar_connect'
  | PlannerScreen
  | 'canvas'
  | 'tutorial'
  | 'settings'
  | 'password_reset';
type SyncState = 'idle' | 'connecting' | 'syncing' | 'partial' | 'error';
type DataMode = 'demo' | 'calendar' | 'live' | 'manual';
type AuthMode = 'sign_in' | 'sign_up';
type AuthState = 'checking' | 'signed_out' | 'signed_in' | 'demo';
type CalendarConnectionMode = 'backend' | 'direct';
type UpcomingAssignment = {
  assignmentId: string;
  courseName: string;
  title: string;
  dueAt: string | null;
  assignmentState: StudyPlannerAssignment['submissionState'];
  sourceType?: StudyPlannerAssignment['sourceType'];
  confidenceLevel?: StudyPlannerAssignment['confidenceLevel'];
  canvasUrl?: string | null;
};
type ManualAssignmentDraft = {
  courseName: string;
  title: string;
  dueAtInput: string;
  pointsPossibleInput: string;
};
type CustomReminderDraft = {
  title: string;
  remindAtInput: string;
};

type ConnectedIntegration = 'google' | 'microsoft' | 'apple';
type TabGlyphName = 'today' | 'upcoming' | 'reminders' | 'canvas' | 'settings';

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
    screen: 'reminders',
    label: 'Reminders',
    kicker: 'Useful nudges',
    homeDescription: 'See the reminders worth sending, without notification spam.',
  },
];

const APP_TABS: Array<{
  screen: AppTabScreen;
  label: string;
  glyph: TabGlyphName;
}> = [
  { screen: 'today', label: 'Today', glyph: 'today' },
  { screen: 'upcoming', label: 'Upcoming', glyph: 'upcoming' },
  { screen: 'reminders', label: 'Reminders', glyph: 'reminders' },
  { screen: 'canvas', label: 'Canvas', glyph: 'canvas' },
  { screen: 'settings', label: 'Settings', glyph: 'settings' },
];

const INITIAL_ASSIGNMENTS = balancedStudentAssignments.map((assignment) => ({
  ...assignment,
  sourceType: 'demo' as const,
  confidenceLevel: 'low' as const,
  canvasUrl: null,
}));

const SOCIAL_PROVIDER_COPY: Record<SocialAuthProvider, { title: string; detail: string }> = {
  apple: {
    title: 'Continue with Apple',
    detail: 'Best if you already use Apple across school and personal devices.',
  },
  google: {
    title: 'Continue with Google',
    detail: 'Fastest if your school life already sits in Google accounts.',
  },
  azure: {
    title: 'Continue with Microsoft',
    detail: 'Great for school districts using Microsoft 365 and Outlook accounts.',
  },
};

const ENABLED_SOCIAL_PROVIDERS: SocialAuthProvider[] = ['google', 'azure'];

const CANVAS_API_TUTORIAL_STEPS = [
  {
    label: 'Open the Account menu',
    detail:
      'From your Canvas dashboard, click Account in the far-left sidebar to open your personal Canvas menu.',
    image: require('./assets/canvas-help/api-step-1.png'),
  },
  {
    label: 'Choose Settings',
    detail:
      'In the Account menu, click Settings. That takes you to the page where Canvas keeps your approved integrations.',
    image: require('./assets/canvas-help/api-step-2.png'),
  },
  {
    label: 'Scroll to Approved Integrations',
    detail:
      'On the Settings page, scroll down until you see Approved Integrations. That is the section where personal API tokens are managed.',
    image: require('./assets/canvas-help/api-step-3.png'),
  },
  {
    label: 'Click New Access Token',
    detail:
      'Tap + New Access Token to start creating a personal token for Study Planner.',
    image: require('./assets/canvas-help/api-step-4.png'),
  },
  {
    label: 'Create the token',
    detail:
      'For Purpose, type StudyPlanner App. Pick an expiration date and time, then click Generate Token.',
    image: require('./assets/canvas-help/api-step-5.png'),
  },
  {
    label: 'Copy the token and domain',
    detail:
      'Copy the token right away, then copy your Canvas domain from the address bar, like school.instructure.com. Paste both into Study Planner. If you leave this page, you will need to generate a new token again.',
    image: require('./assets/canvas-help/api-step-6.png'),
  },
] as const;

const CANVAS_LINK_TUTORIAL_STEPS = [
  {
    label: 'Open Calendar from the Canvas sidebar',
    detail:
      'From your Canvas dashboard, tap Calendar in the left sidebar to open your assignment calendar.',
    image: require('./assets/canvas-help/calendar-step-1.png'),
  },
  {
    label: 'Tap Calendar Feed',
    detail:
      'On the Calendar page, look toward the lower-right side and tap Calendar Feed to open the feed popup.',
    image: require('./assets/canvas-help/calendar-step-2.png'),
  },
  {
    label: 'Copy the .ics link and paste it here',
    detail:
      'Copy the full Calendar Feed link from the popup, then paste it into Study Planner. If you need your Canvas domain too, copy it from the address bar at the top.',
    image: require('./assets/canvas-help/calendar-step-3.png'),
  },
] as const;

const BRAND_TILE = require('./assets/brand/logo-tile.png');
const BRAND_MARK = require('./assets/brand/logo-mark.png');
const SCREEN_CONTENT_WIDTH = Platform.OS === 'web' ? '90%' : '100%';
const SCREEN_CONTENT_MAX_WIDTH = Platform.OS === 'web' ? 560 : '100%';

export default function App() {
  const [showLaunchScreen, setShowLaunchScreen] = useState(true);
  const [showLaunchTitle, setShowLaunchTitle] = useState(false);
  const [screen, setScreen] = useState<Screen>(hasBackendConfig() ? 'auth' : 'onboarding');
  const [canvasDomain, setCanvasDomain] = useState('');
  const [canvasDomainInput, setCanvasDomainInput] = useState('');
  const [canvasApiAccessKey, setCanvasApiAccessKey] = useState('');
  const [studentName, setStudentName] = useState('');
  const [authState, setAuthState] = useState<AuthState>(hasBackendConfig() ? 'checking' : 'demo');
  const [authMode, setAuthMode] = useState<AuthMode>('sign_up');
  const [authSession, setAuthSession] = useState<Session | null>(null);
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authConfirmPassword, setAuthConfirmPassword] = useState('');
  const [authMessage, setAuthMessage] = useState('');
  const [authMessageTone, setAuthMessageTone] = useState<'info' | 'warning' | 'success'>(
    'info',
  );
  const [authBusy, setAuthBusy] = useState(false);
  const [authBusyProvider, setAuthBusyProvider] = useState<SocialAuthProvider | null>(null);
  const [assignments, setAssignments] = useState<StudyPlannerAssignment[]>([]);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [reminderHistory, setReminderHistory] = useState<typeof recentReminderHistory>([]);
  const [dailyPushCount, setDailyPushCount] = useState(0);
  const [maxDailyPushes, setMaxDailyPushes] = useState(2);
  const [preferredReminderChannel, setPreferredReminderChannel] =
    useState<ReminderPreferences['preferredChannel']>('push');
  const [quietHoursStart, setQuietHoursStart] = useState<string | null>(null);
  const [quietHoursEnd, setQuietHoursEnd] = useState<string | null>(null);
  const [syncState, setSyncState] = useState<SyncState>('idle');
  const [syncMessage, setSyncMessage] = useState('');
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [hasLoadedReminderPreferences, setHasLoadedReminderPreferences] = useState(
    !hasBackendConfig(),
  );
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
  const [showCanvasBackupOptions, setShowCanvasBackupOptions] = useState(false);
  const [hasRestoredRemoteSource, setHasRestoredRemoteSource] = useState(false);
  const [pendingSignupSetup, setPendingSignupSetup] = useState<PendingSignupSetupRecord | null>(
    null,
  );
  const [hasLoadedPendingSignupSetup, setHasLoadedPendingSignupSetup] = useState(
    !hasBackendConfig(),
  );
  const [manualAssignments, setManualAssignments] = useState<StudyPlannerAssignment[]>([]);
  const [hasLoadedManualAssignments, setHasLoadedManualAssignments] = useState(false);
  const [customReminders, setCustomReminders] = useState<CustomReminder[]>([]);
  const [hasLoadedCustomReminders, setHasLoadedCustomReminders] = useState(false);
  const [loadedCustomReminderOwnerKey, setLoadedCustomReminderOwnerKey] = useState<string | null>(
    null,
  );
  const [directCalendarWorkspace, setDirectCalendarWorkspace] =
    useState<DirectCalendarWorkspace | null>(null);
  const [hasLoadedDirectCalendarWorkspace, setHasLoadedDirectCalendarWorkspace] = useState(false);
  const [manualDraft, setManualDraft] = useState<ManualAssignmentDraft>({
    courseName: '',
    title: '',
    dueAtInput: '',
    pointsPossibleInput: '',
  });
  const [manualMessage, setManualMessage] = useState('');
  const [customReminderDraft, setCustomReminderDraft] = useState<CustomReminderDraft>({
    title: '',
    remindAtInput: '',
  });
  const [customReminderMessage, setCustomReminderMessage] = useState('');
  const [pasteImportText, setPasteImportText] = useState('');
  const [pasteImportMessage, setPasteImportMessage] = useState('');
  const displayStudentName = studentName.trim() || 'there';
  const [accountDisplayNameInput, setAccountDisplayNameInput] = useState('');
  const [accountEmailInput, setAccountEmailInput] = useState('');
  const [accountBusy, setAccountBusy] = useState(false);
  const [accountMessage, setAccountMessage] = useState('');
  const [accountMessageTone, setAccountMessageTone] = useState<'info' | 'warning' | 'success'>(
    'info',
  );
  const [passwordChangeCurrentInput, setPasswordChangeCurrentInput] = useState('');
  const [passwordChangeNextInput, setPasswordChangeNextInput] = useState('');
  const [passwordChangeConfirmInput, setPasswordChangeConfirmInput] = useState('');
  const [passwordChangeBusy, setPasswordChangeBusy] = useState(false);
  const [passwordChangeMessage, setPasswordChangeMessage] = useState('');
  const [passwordChangeTone, setPasswordChangeTone] = useState<'info' | 'warning' | 'success'>(
    'info',
  );
  const [passwordResetBusy, setPasswordResetBusy] = useState(false);
  const [passwordResetMessage, setPasswordResetMessage] = useState('');
  const [passwordResetTone, setPasswordResetTone] = useState<'info' | 'warning' | 'success'>(
    'info',
  );
  const [integrationBusyProvider, setIntegrationBusyProvider] =
    useState<SocialAuthProvider | null>(null);
  const [integrationMessage, setIntegrationMessage] = useState('');
  const [integrationMessageTone, setIntegrationMessageTone] = useState<
    'info' | 'warning' | 'success'
  >('info');
  const [resetPasswordInput, setResetPasswordInput] = useState('');
  const [resetPasswordConfirmInput, setResetPasswordConfirmInput] = useState('');
  const [isPasswordRecoveryFlow, setIsPasswordRecoveryFlow] = useState(
    hasPasswordRecoveryLink(),
  );
  const isCollectingPreVerificationSetup =
    hasBackendConfig()
    && authState !== 'signed_in'
    && pendingSignupSetup?.stage === 'collecting';
  const shouldShowCanvasBackupOptions =
    showCanvasBackupOptions || !hasBackendConfig() || dataMode === 'calendar' || dataMode === 'manual';

  useEffect(() => {
    const titleTimer = setTimeout(() => {
      setShowLaunchTitle(true);
    }, 360);
    const screenTimer = setTimeout(() => {
      setShowLaunchScreen(false);
    }, 1500);

    return () => {
      clearTimeout(titleTimer);
      clearTimeout(screenTimer);
    };
  }, []);

  function resetStudentWorkspace() {
    setCanvasDomainInput('');
    setCanvasApiAccessKey('');
    setAssignments([]);
    setLastSyncAt(null);
    setReminderHistory([]);
    setDailyPushCount(0);
    setMaxDailyPushes(2);
    setPreferredReminderChannel('push');
    setQuietHoursStart(null);
    setQuietHoursEnd(null);
    setNotificationsEnabled(true);
    setHasLoadedReminderPreferences(!hasBackendConfig());
    setSyncState('idle');
    setSyncMessage('');
    setSelectedTaskId(null);
    setDataMode('demo');
    setCalendarEvents([]);
    setCalendarState('idle');
    setCalendarMessage('');
    setCalendarConnectionMode('backend');
    setShowCanvasBackupOptions(false);
    setHasRestoredRemoteSource(false);
    setManualMessage('');
    setCustomReminders([]);
    setHasLoadedCustomReminders(false);
    setLoadedCustomReminderOwnerKey(null);
    setCustomReminderDraft({ title: '', remindAtInput: '' });
    setCustomReminderMessage('');
    setPasteImportMessage('');
    setAccountDisplayNameInput('');
    setAccountEmailInput('');
    setAccountBusy(false);
    setAccountMessage('');
    setAccountMessageTone('info');
    setPasswordChangeCurrentInput('');
    setPasswordChangeNextInput('');
    setPasswordChangeConfirmInput('');
    setPasswordChangeBusy(false);
    setPasswordChangeMessage('');
    setPasswordChangeTone('info');
    setPasswordResetBusy(false);
    setPasswordResetMessage('');
    setPasswordResetTone('info');
    setIntegrationBusyProvider(null);
    setIntegrationMessage('');
    setIntegrationMessageTone('info');
    setResetPasswordInput('');
    setResetPasswordConfirmInput('');
    setIsPasswordRecoveryFlow(false);
  }

  async function persistPendingSignupSetup(nextSetup: PendingSignupSetupRecord | null) {
    if (!nextSetup) {
      await clearPendingSignupSetup();
      setPendingSignupSetup(null);
      return;
    }

    await savePendingSignupSetup(nextSetup);
    setPendingSignupSetup(nextSetup);
  }

  function buildPendingSignupSetup(
    overrides: Partial<PendingSignupSetupRecord> = {},
  ): PendingSignupSetupRecord | null {
    if (!hasBackendConfig()) {
      return null;
    }

    const email = (overrides.email ?? pendingSignupSetup?.email ?? authEmail).trim().toLowerCase();
    if (!email) {
      return null;
    }

    return {
      email,
      studentName: overrides.studentName ?? pendingSignupSetup?.studentName ?? studentName.trim(),
      stage: overrides.stage ?? pendingSignupSetup?.stage ?? 'collecting',
      preferredCanvasMode:
        overrides.preferredCanvasMode ?? pendingSignupSetup?.preferredCanvasMode ?? null,
      canvasDomain:
        overrides.canvasDomain ?? pendingSignupSetup?.canvasDomain ?? canvasDomainInput.trim(),
      calendarFeedUrl:
        overrides.calendarFeedUrl ?? pendingSignupSetup?.calendarFeedUrl ?? calendarFeedUrl.trim(),
      canvasApiAccessKey:
        overrides.canvasApiAccessKey
        ?? pendingSignupSetup?.canvasApiAccessKey
        ?? null,
      updatedAt: new Date().toISOString(),
    };
  }

  const snapshot = useMemo(() => {
    const now = new Date();
    const usesBackendReminderState = hasBackendConfig() && authState === 'signed_in';
    const effectiveReminderHistory = usesBackendReminderState ? reminderHistory : recentReminderHistory;
    const effectiveDailyPushCount = usesBackendReminderState ? dailyPushCount : 0;
    const effectiveMaxDailyPushes = notificationsEnabled
      ? (usesBackendReminderState ? maxDailyPushes : 2)
      : 0;

    return createStudyPlannerSnapshot(assignments, {
      now,
      lastSyncAt,
      reminderHistory: effectiveReminderHistory,
      dailyPushCount: effectiveDailyPushCount,
      maxDailyPushes: effectiveMaxDailyPushes,
    });
  }, [assignments, authState, dailyPushCount, lastSyncAt, maxDailyPushes, notificationsEnabled, reminderHistory]);

  const selectedTask =
    snapshot.topThree.find((task) => task.assignmentId === selectedTaskId) ?? null;
  const customReminderOwnerKey = authSession?.user.id ?? 'demo';
  const upcomingAssignments = useMemo(
    () => buildUpcomingAssignments(assignments),
    [assignments],
  );
  const connectedIntegrations = useMemo(() => {
    const rawProviders = [
      ...(Array.isArray(authSession?.user.app_metadata?.providers)
        ? authSession?.user.app_metadata?.providers
        : []),
      ...(Array.isArray(authSession?.user.identities)
        ? authSession.user.identities.map((identity) => identity.provider)
        : []),
      authSession?.user.app_metadata?.provider,
    ]
      .filter(Boolean)
      .map((provider) => String(provider).toLowerCase());

    return Array.from(
      new Set(
        rawProviders.flatMap((provider) => {
          if (provider.includes('google')) {
            return ['google'] as ConnectedIntegration[];
          }
          if (provider.includes('azure') || provider.includes('microsoft')) {
            return ['microsoft'] as ConnectedIntegration[];
          }
          if (provider.includes('apple')) {
            return ['apple'] as ConnectedIntegration[];
          }
          return [];
        }),
      ),
    );
  }, [authSession]);
  const availableIntegrationProviders = useMemo(
    () =>
      ENABLED_SOCIAL_PROVIDERS.filter(
        (provider) => !connectedIntegrations.includes(mapSocialProviderToIntegration(provider)),
      ),
    [connectedIntegrations],
  );
  const activeAppTab: AppTabScreen =
    screen === 'settings'
      ? 'settings'
      : screen === 'canvas'
        ? 'canvas'
      : screen === 'home'
        ? 'today'
        : screen === 'today' || screen === 'upcoming' || screen === 'reminders'
          ? screen
          : 'today';

  function applyLiveBackendSnapshot(backendSnapshot: Awaited<ReturnType<typeof loadBackendSnapshot>>) {
    setAssignments(backendSnapshot.assignments);
    setCalendarEvents(assignmentsToCalendarEvents(backendSnapshot.assignments));
    setLastSyncAt(backendSnapshot.lastSyncAt);
    setReminderHistory(backendSnapshot.reminderHistory);
    setDailyPushCount(backendSnapshot.dailyPushCount);
    setMaxDailyPushes(backendSnapshot.maxDailyPushes);
    setDataMode('live');
    setCalendarConnectionMode('backend');
    setCalendarState('idle');
    setCalendarMessage('');
    if (backendSnapshot.canvasDomain) {
      setCanvasDomain(backendSnapshot.canvasDomain);
    }
  }

  function applyReminderPreferences(preferences: ReminderPreferences) {
    setNotificationsEnabled(preferences.remindersEnabled);
    setPreferredReminderChannel(preferences.preferredChannel);
    setQuietHoursStart(preferences.quietHoursStart);
    setQuietHoursEnd(preferences.quietHoursEnd);
    setMaxDailyPushes(preferences.maxDailyReminders);
  }

  function applyManualAssignments(nextAssignments: StudyPlannerAssignment[], activate = true) {
    setManualAssignments(nextAssignments);

    if (activate) {
      setAssignments(nextAssignments);
      setDataMode('manual');
      setLastSyncAt(new Date().toISOString());
      setCalendarEvents([]);
      setCalendarState('idle');
      setCalendarMessage('');
      setCalendarConnectionMode('backend');
    }
  }

  function applyDirectCalendarWorkspace(workspace: DirectCalendarWorkspace, activate = true) {
    setDirectCalendarWorkspace(workspace);
    setCalendarFeedUrl(workspace.feedUrl);

    if (activate) {
      setAssignments(workspace.assignments);
      setCalendarEvents(assignmentsToCalendarEvents(workspace.assignments));
      setLastSyncAt(workspace.lastSyncAt);
      setDataMode('calendar');
      setCalendarConnectionMode('direct');
      setCalendarState('ready');
      setCalendarMessage('');
    }
  }

  function resetManualDraft() {
    setManualDraft({
      courseName: '',
      title: '',
      dueAtInput: '',
      pointsPossibleInput: '',
    });
  }

  function resetCustomReminderDraft() {
    setCustomReminderDraft({
      title: '',
      remindAtInput: '',
    });
  }

  useEffect(() => {
    let active = true;

    async function restoreLocalFallbackSources() {
      const [storedAssignments, storedDirectCalendarWorkspace, storedPendingSignupSetup] = await Promise.all([
        loadManualAssignments(),
        loadDirectCalendarWorkspace(),
        loadPendingSignupSetup(),
      ]);
      if (!active) {
        return;
      }

      setManualAssignments(storedAssignments);
      setHasLoadedManualAssignments(true);
      setDirectCalendarWorkspace(storedDirectCalendarWorkspace);
      setHasLoadedDirectCalendarWorkspace(true);
      setPendingSignupSetup(storedPendingSignupSetup);
      setHasLoadedPendingSignupSetup(true);

      if (storedAssignments.length > 0 && !hasBackendConfig()) {
        setAssignments(storedAssignments);
        setDataMode('manual');
        setScreen('home');
        return;
      }

      if (storedDirectCalendarWorkspace && !hasBackendConfig()) {
        applyDirectCalendarWorkspace(storedDirectCalendarWorkspace);
        setScreen('home');
      }
    }

    void restoreLocalFallbackSources();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!hasLoadedManualAssignments) {
      return;
    }

    void saveManualAssignments(manualAssignments);
  }, [hasLoadedManualAssignments, manualAssignments]);

  useEffect(() => {
    let active = true;

    async function restoreCustomReminders() {
      setHasLoadedCustomReminders(false);
      setLoadedCustomReminderOwnerKey(null);
      const storedReminders = await loadCustomReminders(customReminderOwnerKey);
      if (!active) {
        return;
      }

      setCustomReminders(storedReminders);
      setLoadedCustomReminderOwnerKey(customReminderOwnerKey);
      setHasLoadedCustomReminders(true);
    }

    void restoreCustomReminders();

    return () => {
      active = false;
    };
  }, [customReminderOwnerKey]);

  useEffect(() => {
    if (!hasLoadedCustomReminders || loadedCustomReminderOwnerKey !== customReminderOwnerKey) {
      return;
    }

    void saveCustomReminders(customReminderOwnerKey, customReminders);
  }, [
    customReminderOwnerKey,
    customReminders,
    hasLoadedCustomReminders,
    loadedCustomReminderOwnerKey,
  ]);

  useEffect(() => {
    if (!hasLoadedDirectCalendarWorkspace || !directCalendarWorkspace) {
      return;
    }

    void saveDirectCalendarWorkspace(directCalendarWorkspace);
  }, [directCalendarWorkspace, hasLoadedDirectCalendarWorkspace]);

  useEffect(() => {
    if (!hasBackendConfig()) {
      setHasLoadedReminderPreferences(true);
      setAuthState('demo');
      setScreen(
        manualAssignments.length > 0 || directCalendarWorkspace ? 'home' : 'onboarding',
      );
      return;
    }

    let active = true;

    async function bootstrapAuth() {
      try {
        let nativeFlowType: string | null = null;

        if (Platform.OS !== 'web') {
          const initialUrl = await Linking.getInitialURL();
          if (initialUrl) {
            const redirectResult = await createSessionFromAuthRedirectUrl(initialUrl);
            nativeFlowType = redirectResult.flowType;
          }
        }

        const existingSession = await getStudentSession();
        const startedFromRecoveryLink = Platform.OS === 'web'
          ? hasPasswordRecoveryLink()
          : nativeFlowType === 'recovery';
        if (!active) {
          return;
        }

        setAuthSession(existingSession);
        setAccountEmailInput(existingSession?.user.email ?? '');
        setAuthState(existingSession ? 'signed_in' : 'signed_out');
        if (existingSession && startedFromRecoveryLink) {
          setIsPasswordRecoveryFlow(true);
          setScreen('password_reset');
          return;
        }

        setIsPasswordRecoveryFlow(false);
        setScreen(existingSession ? 'home' : 'auth');
      } catch (error) {
        if (!active) {
          return;
        }

        setAuthSession(null);
        setAuthState('signed_out');
        setIsPasswordRecoveryFlow(false);
        setAuthMessageTone('warning');
        setAuthMessage(
          error instanceof Error
            ? error.message
            : 'Study Planner could not restore your session. Please sign in again.',
        );
        setScreen('auth');
      }
    }

    void bootstrapAuth();

    const unsubscribe = subscribeToStudentAuthChanges((event, session) => {
      if (!active) {
        return;
      }

      setAuthSession(session);
      setAccountEmailInput(session?.user.email ?? '');
      setAuthState(session ? 'signed_in' : 'signed_out');

      if (event === 'PASSWORD_RECOVERY' && session) {
        setAuthMessageTone('info');
        setAuthMessage('');
        setIsPasswordRecoveryFlow(true);
        clearAuthRedirectState();
        setScreen('password_reset');
        return;
      }

      if (session) {
        setAuthMessageTone('info');
        setAuthMessage('');
        setHasRestoredRemoteSource(false);
        if (event === 'SIGNED_IN') {
          clearAuthRedirectState();
        }
        setScreen((current) => {
          if (
            current === 'auth'
            || current === 'onboarding'
            || current === 'connect'
            || current === 'calendar_connect'
          ) {
            return 'home';
          }

          return current;
        });
        return;
      }

      setIsPasswordRecoveryFlow(false);
      resetStudentWorkspace();
      setScreen('auth');
    });

    const nativeLinkSubscription = Platform.OS === 'web'
      ? null
      : Linking.addEventListener('url', ({ url }) => {
        void (async () => {
          try {
            const redirectResult = await createSessionFromAuthRedirectUrl(url);

            if (!active || !redirectResult.session) {
              return;
            }

            setAuthSession(redirectResult.session);
            setAuthState('signed_in');
            setAuthMessageTone('info');
            setAuthMessage('');
            setHasRestoredRemoteSource(false);

            if (redirectResult.flowType === 'recovery') {
              setIsPasswordRecoveryFlow(true);
              setScreen('password_reset');
              return;
            }

            setIsPasswordRecoveryFlow(false);
            setScreen('home');
          } catch (error) {
            if (!active) {
              return;
            }

            setAuthMessageTone('warning');
            setAuthMessage(
              error instanceof Error
                ? error.message
                : 'Study Planner could not finish that secure auth link.',
            );
            setScreen('auth');
          }
        })();
      });

    return () => {
      active = false;
      unsubscribe?.();
      nativeLinkSubscription?.remove();
    };
  }, [directCalendarWorkspace, manualAssignments.length]);

  useEffect(() => {
    if (
      !hasBackendConfig()
      || authState !== 'signed_out'
      || !hasLoadedPendingSignupSetup
      || !pendingSignupSetup
    ) {
      return;
    }

    setAuthEmail(pendingSignupSetup.email);
    setAccountEmailInput(pendingSignupSetup.email);
    setStudentName(pendingSignupSetup.studentName);
    setAccountDisplayNameInput(pendingSignupSetup.studentName);

    if (pendingSignupSetup.canvasDomain) {
      setCanvasDomainInput(pendingSignupSetup.canvasDomain);
    }

    if (pendingSignupSetup.calendarFeedUrl) {
      setCalendarFeedUrl(pendingSignupSetup.calendarFeedUrl);
    }

    if (pendingSignupSetup.stage === 'ready_to_verify') {
      setAuthMode('sign_in');
      setAuthMessageTone('success');
      setAuthMessage(
        `Your setup is saved. Verify ${pendingSignupSetup.email} from your inbox, then sign in here to activate Study Planner.`,
      );
      setScreen('auth');
      return;
    }

    if (screen !== 'auth') {
      return;
    }

    setAuthMessageTone('info');
    setAuthMessage('Finish personal info and Canvas setup first. You can verify your email at the end.');

    if (pendingSignupSetup.preferredCanvasMode === 'calendar') {
      setScreen('calendar_connect');
      return;
    }

    if (pendingSignupSetup.studentName.trim()) {
      setScreen('connect');
      return;
    }

    setScreen('onboarding');
  }, [authState, hasLoadedPendingSignupSetup, pendingSignupSetup, screen]);

  useEffect(() => {
    if (
      !hasBackendConfig()
      || authState !== 'signed_in'
      || hasRestoredRemoteSource
      || !hasLoadedPendingSignupSetup
      || !hasLoadedManualAssignments
      || !hasLoadedDirectCalendarWorkspace
      || screen === 'password_reset'
      || isPasswordRecoveryFlow
    ) {
      return;
    }

    let active = true;

    async function restoreRemoteSource() {
      try {
        if (pendingSignupSetup?.stage === 'ready_to_verify') {
          setSyncState('connecting');
          setSyncMessage('Finishing the setup you saved before email verification...');

          try {
            const trimmedName = pendingSignupSetup.studentName.trim();
            if (trimmedName) {
              await saveStudentProfileName(trimmedName);
              if (!active) {
                return;
              }

              setStudentName(trimmedName);
              setAccountDisplayNameInput(trimmedName);
            }

            if (
              pendingSignupSetup.preferredCanvasMode === 'api'
              && pendingSignupSetup.canvasDomain.trim()
              && pendingSignupSetup.canvasApiAccessKey?.trim()
            ) {
              await connectCanvasWithAccessKeyAndSync(
                pendingSignupSetup.canvasDomain.trim(),
                pendingSignupSetup.canvasApiAccessKey.trim(),
              );
              const liveSnapshot = await loadBackendSnapshot();
              if (!active) {
                return;
              }

              applyLiveBackendSnapshot(liveSnapshot);
              setCanvasDomain(pendingSignupSetup.canvasDomain.trim());
              setCanvasDomainInput('');
              setScreen('home');
              setSyncState('idle');
              setSyncMessage('');
              await persistPendingSignupSetup(null);
              return;
            }

            if (
              pendingSignupSetup.preferredCanvasMode === 'calendar'
              && pendingSignupSetup.calendarFeedUrl.trim()
            ) {
              await saveCalendarFeedAndSync(pendingSignupSetup.calendarFeedUrl.trim());
              const calendarSnapshot = await loadCalendarBackendSnapshot();
              if (!active) {
                return;
              }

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
              setSyncState('idle');
              setSyncMessage('');
              await persistPendingSignupSetup(null);
              return;
            }

            if (pendingSignupSetup.preferredCanvasMode === 'manual') {
              if (!active) {
                return;
              }

              setDataMode('manual');
              setScreen('canvas');
              setSyncState('idle');
              setSyncMessage(
                'Your setup is verified. Manual mode is ready whenever you want to add assignments.',
              );
              await persistPendingSignupSetup(null);
              return;
            }

            await persistPendingSignupSetup(null);
          } catch (error) {
            if (!active) {
              return;
            }

            setSyncState('error');
            setSyncMessage(
              error instanceof Error
                ? error.message
                : 'Study Planner could not finish the setup you saved before verification.',
            );
            setScreen(
              pendingSignupSetup.preferredCanvasMode === 'calendar'
                ? 'calendar_connect'
                : 'connect',
            );
            return;
          }
        }

        const [calendarResult, liveResult, reminderPreferencesResult, profileResult] = await Promise.allSettled([
          loadCalendarBackendSnapshot(),
          loadBackendSnapshot(),
          loadReminderPreferences(),
          loadStudentProfile(),
        ]);

        if (!active) {
          return;
        }

        setHasLoadedReminderPreferences(true);

        if (reminderPreferencesResult.status === 'fulfilled') {
          applyReminderPreferences(reminderPreferencesResult.value);
        }

        if (profileResult.status === 'fulfilled') {
          const profileName = profileResult.value.displayName?.trim() ?? '';
          setStudentName(profileName);
          setAccountDisplayNameInput(profileName);
          setAccountEmailInput(profileResult.value.email ?? authSession?.user.email ?? '');
        }

        if (liveResult.status === 'fulfilled') {
          const liveSnapshot = liveResult.value;
          applyLiveBackendSnapshot(liveSnapshot);
          if (liveSnapshot.assignments.length > 0 || liveSnapshot.canvasDomain) {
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

        if (directCalendarWorkspace) {
          applyDirectCalendarWorkspace(directCalendarWorkspace);
          setScreen('home');
          return;
        }

        if (manualAssignments.length > 0) {
          applyManualAssignments(manualAssignments);
          setScreen('home');
        }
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
  }, [
    authSession?.user.email,
    authState,
    directCalendarWorkspace,
    hasLoadedDirectCalendarWorkspace,
    hasLoadedManualAssignments,
    hasLoadedPendingSignupSetup,
    hasRestoredRemoteSource,
    isPasswordRecoveryFlow,
    manualAssignments,
    pendingSignupSetup,
    screen,
  ]);

  useEffect(() => {
    if (
      Platform.OS === 'web'
      || !hasBackendConfig()
      || authState !== 'signed_in'
      || !authSession
      || !hasLoadedReminderPreferences
      || !notificationsEnabled
    ) {
      return;
    }

    let active = true;

    async function ensurePushRegistration() {
      try {
        const token = await registerForPushNotificationsAsync();

        if (!active || !token) {
          return;
        }

        await registerDevicePushToken(token, Platform.OS);
      } catch (error) {
        if (!active) {
          return;
        }

        console.warn(
          error instanceof Error
            ? error.message
            : 'Study Planner could not register this device for push reminders.',
        );
      }
    }

    void ensurePushRegistration();

    const pushTokenSubscription = Notifications.addPushTokenListener((token) => {
      void registerDevicePushToken(token.data, Platform.OS).catch((error) => {
        console.warn(
          error instanceof Error
            ? error.message
            : 'Study Planner could not refresh the push token on this device.',
        );
      });
    });

    return () => {
      active = false;
      pushTokenSubscription.remove();
    };
  }, [authSession, authState, hasLoadedReminderPreferences, notificationsEnabled]);

  useEffect(() => {
    let active = true;

    if (!authSession) {
      setAccountDisplayNameInput('');
      setAccountEmailInput('');
      return () => {
        active = false;
      };
    }

    const sessionEmail = authSession.user.email ?? '';
    setAccountEmailInput(sessionEmail);

    if (!hasBackendConfig()) {
      setAccountDisplayNameInput(studentName);
      return () => {
        active = false;
      };
    }

    async function restoreAccountProfile() {
      try {
        const profile = await loadStudentProfile();

        if (!active) {
          return;
        }

        const nextDisplayName = profile.displayName ?? '';
        setAccountDisplayNameInput(nextDisplayName);
        setAccountEmailInput(profile.email ?? sessionEmail);
        if (nextDisplayName.trim().length > 0) {
          setStudentName(nextDisplayName);
        }
      } catch (error) {
        if (!active) {
          return;
        }

        console.warn(
          error instanceof Error
            ? error.message
            : 'Study Planner could not restore your account profile.',
        );
      }
    }

    void restoreAccountProfile();

    return () => {
      active = false;
    };
  }, [authSession]);

  useEffect(() => {
    if (!hasBackendConfig()) {
      setCalendarState('idle');
      setCalendarMessage('');
      return;
    }
  }, [calendarFeedUrl]);

  async function handleAuthSubmit() {
    if (!hasBackendConfig()) {
      setAuthMessageTone('warning');
      setAuthMessage('Study Planner could not find a usable backend configuration.');
      return;
    }

    const trimmedEmail = authEmail.trim().toLowerCase();

    if (!trimmedEmail || !authPassword) {
      setAuthMessageTone('warning');
      setAuthMessage('Enter your email and password to continue.');
      return;
    }

    if (authMode === 'sign_up') {
      if (authPassword.length < 8) {
        setAuthMessageTone('warning');
        setAuthMessage('Use at least 8 characters so your account is safe and easy to trust.');
        return;
      }

      if (authPassword !== authConfirmPassword) {
        setAuthMessageTone('warning');
        setAuthMessage('Your passwords do not match yet.');
        return;
      }
    }

    try {
      setAuthBusy(true);
      setAuthBusyProvider(null);
      setAuthMessageTone('info');
      setAuthMessage('');

      if (authMode === 'sign_up') {
        await signUpStudent(trimmedEmail, authPassword);
        await persistPendingSignupSetup({
          email: trimmedEmail,
          studentName: '',
          stage: 'collecting',
          preferredCanvasMode: null,
          canvasDomain: '',
          calendarFeedUrl: '',
          canvasApiAccessKey: null,
          updatedAt: new Date().toISOString(),
        });
        setAuthMode('sign_in');
        setAuthPassword('');
        setAuthConfirmPassword('');
        setAuthMessageTone('info');
        setAuthMessage('');
        setScreen('onboarding');
        return;
      }

      const session = await signInStudent(trimmedEmail, authPassword);
      setAuthSession(session);
      setAccountEmailInput(session.user.email ?? trimmedEmail);
      setAuthState('signed_in');
      setHasRestoredRemoteSource(false);
      setScreen('onboarding');
      setAuthMessageTone('success');
      setAuthMessage("Welcome back. Let's get your setup ready.");
    } catch (error) {
      setAuthMessageTone('warning');
      setAuthMessage(
        error instanceof Error ? error.message : 'Could not sign you in right now.',
      );
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSocialAuth(provider: SocialAuthProvider) {
    try {
      setAuthBusy(true);
      setAuthBusyProvider(provider);
      setAuthMessageTone('info');
      setAuthMessage('');

      const session = await signInWithSocialProvider(provider);

      if (session) {
        setAuthSession(session);
        setAccountEmailInput(session.user.email ?? '');
        setAuthState('signed_in');
        setHasRestoredRemoteSource(false);
        setScreen('onboarding');
        setAuthMessageTone('success');
        setAuthMessage(`Welcome in. ${SOCIAL_PROVIDER_COPY[provider].title.replace('Continue with ', '')} sign-in worked.`);
      }
    } catch (error) {
      setAuthMessageTone('warning');
      setAuthMessage(
        error instanceof Error
          ? error.message
          : `${SOCIAL_PROVIDER_COPY[provider].title.replace('Continue with ', '')} sign-in could not finish right now.`,
      );
    } finally {
      setAuthBusy(false);
      setAuthBusyProvider(null);
    }
  }

  async function handleForgotPasswordFromAuth() {
    const trimmedEmail = authEmail.trim().toLowerCase();

    if (!hasBackendConfig()) {
      setAuthMessageTone('warning');
      setAuthMessage('Study Planner could not find a usable backend configuration.');
      return;
    }

    if (!trimmedEmail) {
      setAuthMessageTone('warning');
      setAuthMessage('Enter your email first so Study Planner knows where to send the reset link.');
      return;
    }

    try {
      setAuthBusy(true);
      setAuthBusyProvider(null);
      setAuthMessageTone('info');
      setAuthMessage('');
      await sendPasswordResetEmail(trimmedEmail);
      setAuthPassword('');
      setAuthConfirmPassword('');
      setAuthMode('sign_in');
      setAuthMessageTone('success');
      setAuthMessage(
        `We sent a secure password reset link to ${trimmedEmail}. Open that email and come back through the reset portal.`,
      );
    } catch (error) {
      setAuthMessageTone('warning');
      setAuthMessage(
        error instanceof Error
          ? error.message
          : 'Could not send the password reset email right now.',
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

  async function handleSaveDisplayName() {
    const trimmedDisplayName = accountDisplayNameInput.trim();

    if (!trimmedDisplayName) {
      setAccountMessageTone('warning');
      setAccountMessage('Add the name you want Study Planner to use first.');
      return;
    }

    try {
      setAccountBusy(true);
      setAccountMessageTone('info');
      setAccountMessage('');

      if (hasBackendConfig() && authSession) {
        await updateStudentDisplayName(trimmedDisplayName);
      }

      setStudentName(trimmedDisplayName);
      setAccountDisplayNameInput(trimmedDisplayName);
      setAccountMessageTone('success');
      setAccountMessage('Your name is updated.');
    } catch (error) {
      setAccountMessageTone('warning');
      setAccountMessage(
        error instanceof Error
          ? error.message
          : 'Could not update your name right now.',
      );
    } finally {
      setAccountBusy(false);
    }
  }

  async function handleSaveEmail() {
    const trimmedEmail = accountEmailInput.trim().toLowerCase();

    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setAccountMessageTone('warning');
      setAccountMessage('Enter a valid email address before saving it.');
      return;
    }

    if (!hasBackendConfig() || !authSession) {
      setAccountMessageTone('warning');
      setAccountMessage('Email changes need the Study Planner account backend.');
      return;
    }

    try {
      setAccountBusy(true);
      setAccountMessageTone('info');
      setAccountMessage('');
      await updateStudentEmail(trimmedEmail);
      setAccountEmailInput(trimmedEmail);
      setAccountMessageTone('success');
      setAccountMessage(
        `Email change requested for ${trimmedEmail}. Check that inbox for the confirmation link, and if Supabase asks for it, confirm from your current email too before the change goes live.`,
      );
    } catch (error) {
      setAccountMessageTone('warning');
      setAccountMessage(
        error instanceof Error
          ? error.message
          : 'Could not update your email right now.',
      );
    } finally {
      setAccountBusy(false);
    }
  }

  async function handleChangePasswordFromSettings() {
    const currentPassword = passwordChangeCurrentInput.trim();
    const nextPassword = passwordChangeNextInput.trim();
    const confirmPassword = passwordChangeConfirmInput.trim();

    if (!hasBackendConfig() || !authSession) {
      setPasswordChangeTone('warning');
      setPasswordChangeMessage('Password changes need the Study Planner account backend.');
      return;
    }

    if (!currentPassword) {
      setPasswordChangeTone('warning');
      setPasswordChangeMessage('Enter your current password first.');
      return;
    }

    if (nextPassword.length < 8) {
      setPasswordChangeTone('warning');
      setPasswordChangeMessage('Use at least 8 characters for your new password.');
      return;
    }

    if (currentPassword === nextPassword) {
      setPasswordChangeTone('warning');
      setPasswordChangeMessage('Choose a new password that is different from the current one.');
      return;
    }

    if (nextPassword !== confirmPassword) {
      setPasswordChangeTone('warning');
      setPasswordChangeMessage('Your new passwords do not match yet.');
      return;
    }

    try {
      setPasswordChangeBusy(true);
      setPasswordChangeTone('info');
      setPasswordChangeMessage('');
      const session = await changeStudentPassword(currentPassword, nextPassword);
      setAuthSession(session);
      setPasswordChangeCurrentInput('');
      setPasswordChangeNextInput('');
      setPasswordChangeConfirmInput('');
      setPasswordChangeTone('success');
      setPasswordChangeMessage('Your password is updated.');
    } catch (error) {
      setPasswordChangeTone('warning');
      setPasswordChangeMessage(
        error instanceof Error
          ? error.message
          : 'Could not update your password right now.',
      );
    } finally {
      setPasswordChangeBusy(false);
    }
  }

  async function handleLinkIntegration(provider: SocialAuthProvider) {
    if (!hasBackendConfig() || !authSession) {
      setIntegrationMessageTone('warning');
      setIntegrationMessage('Connect sign-in providers after you sign in to your Study Planner account.');
      return;
    }

    const connectedIntegration = mapSocialProviderToIntegration(provider);
    if (connectedIntegrations.includes(connectedIntegration)) {
      setIntegrationMessageTone('info');
      setIntegrationMessage(`${describeSocialProvider(provider)} is already connected to this account.`);
      return;
    }

    try {
      setIntegrationBusyProvider(provider);
      setIntegrationMessageTone('info');
      setIntegrationMessage('');
      const session = await linkStudentSocialProvider(provider);

      if (session) {
        setAuthSession(session);
        setIntegrationMessageTone('success');
        setIntegrationMessage(`${describeSocialProvider(provider)} is ready to use for future sign-ins.`);
      }
    } catch (error) {
      setIntegrationMessageTone('warning');
      setIntegrationMessage(
        error instanceof Error
          ? error.message
          : `${describeSocialProvider(provider)} could not be added right now.`,
      );
    } finally {
      setIntegrationBusyProvider(null);
    }
  }

  async function handleSendPasswordResetEmail() {
    const accountEmail = authSession?.user.email?.trim().toLowerCase();

    if (!hasBackendConfig()) {
      setPasswordResetTone('warning');
      setPasswordResetMessage('Password reset needs the Supabase backend configuration.');
      return;
    }

    if (!accountEmail) {
      setPasswordResetTone('warning');
      setPasswordResetMessage('Sign in again before requesting a password reset email.');
      return;
    }

    try {
      setPasswordResetBusy(true);
      setPasswordResetTone('info');
      setPasswordResetMessage('');
      await sendPasswordResetEmail(accountEmail);
      setPasswordResetTone('success');
      setPasswordResetMessage(
        `We sent a secure password reset link to ${accountEmail}. Open that email and Study Planner will bring you back to the password portal.`,
      );
    } catch (error) {
      setPasswordResetTone('warning');
      setPasswordResetMessage(
        error instanceof Error
          ? error.message
          : 'Could not send the password reset email right now.',
      );
    } finally {
      setPasswordResetBusy(false);
    }
  }

  async function handleResetPasswordSubmit() {
    if (resetPasswordInput.length < 8) {
      setPasswordResetTone('warning');
      setPasswordResetMessage('Use at least 8 characters for your new password.');
      return;
    }

    if (resetPasswordInput !== resetPasswordConfirmInput) {
      setPasswordResetTone('warning');
      setPasswordResetMessage('Your new passwords do not match yet.');
      return;
    }

    try {
      setPasswordResetBusy(true);
      setPasswordResetTone('info');
      setPasswordResetMessage('');
      await updateStudentPassword(resetPasswordInput);
      clearAuthRedirectState();
      setIsPasswordRecoveryFlow(false);
      setResetPasswordInput('');
      setResetPasswordConfirmInput('');
      setPasswordResetTone('success');
      setPasswordResetMessage('Password updated. You can keep going in Study Planner.');
      setScreen('settings');
    } catch (error) {
      setPasswordResetTone('warning');
      setPasswordResetMessage(
        error instanceof Error
          ? error.message
          : 'Could not update your password right now.',
      );
    } finally {
      setPasswordResetBusy(false);
    }
  }

  async function handleStudentNameContinue() {
    const nextName = studentName.trim();
    setAccountDisplayNameInput(nextName);

    if (pendingSignupSetup?.stage === 'collecting') {
      const nextPendingSetup = buildPendingSignupSetup({
        studentName: nextName,
      });

      if (nextPendingSetup) {
        await persistPendingSignupSetup(nextPendingSetup);
      }
    }

    if (hasBackendConfig() && authSession && nextName) {
      try {
        await saveStudentProfileName(nextName);
      } catch (error) {
        setAccountMessageTone('warning');
        setAccountMessage(
          error instanceof Error
            ? error.message
            : 'Could not save your name yet. You can update it in Settings.',
        );
      }
    }

    setScreen('connect');
  }

  async function finishPendingSignupAfterSetup(
    overrides: Partial<PendingSignupSetupRecord>,
    successMessage: string,
  ) {
    const nextPendingSetup = buildPendingSignupSetup({
      ...overrides,
      stage: 'ready_to_verify',
    });

    if (!nextPendingSetup) {
      setSyncState('error');
      setSyncMessage('Study Planner could not save your setup yet. Start with a valid email address first.');
      return;
    }

    await persistPendingSignupSetup(nextPendingSetup);
    setAuthMode('sign_in');
    setAuthPassword('');
    setAuthConfirmPassword('');
    setAuthMessageTone('success');
    setAuthMessage(
      `${successMessage} Verify ${nextPendingSetup.email} from your inbox, then sign in here to activate everything.`,
    );
    setSyncState('idle');
    setSyncMessage('');
    setScreen('auth');
  }

  async function handleNotificationsChange(value: boolean) {
    setNotificationsEnabled(value);

    if (!hasBackendConfig() || !authSession) {
      return;
    }

    try {
      const preferences = await saveReminderPreferences({
        remindersEnabled: value,
        preferredChannel: preferredReminderChannel,
        quietHoursStart,
        quietHoursEnd,
        maxDailyReminders: maxDailyPushes,
      });
      applyReminderPreferences(preferences);
    } catch (error) {
      setNotificationsEnabled((current) => !value);
      setSyncState('error');
      setSyncMessage(
        error instanceof Error
          ? error.message
          : 'Could not save reminder settings right now.',
      );
    }
  }

  async function handleStartManualMode() {
    if (pendingSignupSetup?.stage === 'collecting' && !authSession) {
      await finishPendingSignupAfterSetup(
        {
          studentName: studentName.trim(),
          preferredCanvasMode: 'manual',
          canvasDomain: '',
          calendarFeedUrl: '',
          canvasApiAccessKey: null,
        },
        'Manual setup is saved.',
      );
      return;
    }

    setShowCanvasBackupOptions(true);
    setDataMode('manual');
    setAssignments(manualAssignments);
    setLastSyncAt(new Date().toISOString());
    setSyncState('idle');
    setSyncMessage('');
    setCalendarEvents([]);
    setCalendarState('idle');
    setCalendarMessage('');
    setScreen('canvas');
    setManualMessage(
      manualAssignments.length > 0
        ? 'Manual mode is ready. Add, update, or clear assignments below.'
        : 'Manual mode is ready. Add your first assignment below.',
    );
    setPasteImportMessage('');
  }

  function handleManualDraftChange<K extends keyof ManualAssignmentDraft>(
    key: K,
    value: ManualAssignmentDraft[K],
  ) {
    setManualDraft((current) => ({ ...current, [key]: value }));
  }

  function handleCustomReminderDraftChange<K extends keyof CustomReminderDraft>(
    key: K,
    value: CustomReminderDraft[K],
  ) {
    setCustomReminderDraft((current) => ({ ...current, [key]: value }));
  }

  function handleAddManualAssignment() {
    const title = manualDraft.title.trim();
    const courseName = manualDraft.courseName.trim();

    if (!title || !courseName) {
      setManualMessage('Add both a class name and assignment title so the top 3 stays useful.');
      return;
    }

    const parsedDueAt = parseManualDueAtInput(manualDraft.dueAtInput);
    if (!parsedDueAt) {
      setManualMessage('Use a due date like 2026-04-10 18:00 or 2026-04-10.');
      return;
    }

    const pointsPossible = parseManualPoints(manualDraft.pointsPossibleInput);
    if (manualDraft.pointsPossibleInput.trim() && pointsPossible === null) {
      setManualMessage('Points should be a number like 10 or 25.');
      return;
    }

    const nextAssignment: StudyPlannerAssignment = {
      assignmentId: `manual-${Date.now()}`,
      courseId: `manual-${slugify(courseName)}`,
      courseName,
      title,
      dueAt: parsedDueAt,
      pointsPossible,
      submissionState: 'not_submitted',
      manualOverrideState: null,
      missing: false,
      sourceType: 'manual',
      confidenceLevel: 'low',
      canvasUrl: null,
    };

    const nextAssignments = [nextAssignment, ...manualAssignments];
    applyManualAssignments(nextAssignments);
    resetManualDraft();
    setManualMessage(`${title} is now in your manual planner list.`);
    setPasteImportMessage('');
    setScreen('home');
  }

  function handleDeleteManualAssignment(assignmentId: string) {
    const nextAssignments = manualAssignments.filter((assignment) => assignment.assignmentId !== assignmentId);
    applyManualAssignments(nextAssignments, dataMode === 'manual');
    setManualMessage(
      nextAssignments.length > 0
        ? 'Manual assignment removed.'
        : 'Manual list is now empty. You can keep using demo mode or add another assignment.',
    );

    if (nextAssignments.length === 0 && dataMode === 'manual') {
      setDataMode('demo');
      setAssignments(INITIAL_ASSIGNMENTS.map((assignment) => ({ ...assignment })));
      setLastSyncAt(new Date().toISOString());
    }
  }

  function handleAddCustomReminder() {
    const title = customReminderDraft.title.trim();

    if (!title) {
      setCustomReminderMessage('Add a reminder title first.');
      return;
    }

    const remindAt = parseManualDueAtInput(customReminderDraft.remindAtInput);
    if (!remindAt) {
      setCustomReminderMessage('Use a reminder time like 2026-04-22 18:00 or 2026-04-22.');
      return;
    }

    const nextReminder: CustomReminder = {
      id: `custom-reminder-${Date.now()}`,
      title,
      remindAt,
      createdAt: new Date().toISOString(),
    };

    setCustomReminders((current) =>
      [...current, nextReminder].sort(
        (left, right) =>
          new Date(left.remindAt).getTime() - new Date(right.remindAt).getTime(),
      ),
    );
    resetCustomReminderDraft();
    setCustomReminderMessage(`${title} reminder added.`);
  }

  function handleDeleteCustomReminder(id: string) {
    setCustomReminders((current) => current.filter((reminder) => reminder.id !== id));
    setCustomReminderMessage('Reminder removed.');
  }

  function handlePasteImport() {
    const result = importAssignmentsFromCanvasPaste(pasteImportText);

    if (result.assignments.length === 0) {
      setPasteImportMessage(result.warnings[0] ?? 'Paste a Canvas assignment list first.');
      return;
    }

    const existingAssignments = new Map(
      manualAssignments.map((assignment) => [
        `${assignment.courseName}::${assignment.title}::${assignment.dueAt ?? 'none'}`,
        assignment,
      ]),
    );

    for (const assignment of result.assignments) {
      const key = `${assignment.courseName}::${assignment.title}::${assignment.dueAt ?? 'none'}`;
      const existing = existingAssignments.get(key);

      existingAssignments.set(
        key,
        existing
          ? {
              ...assignment,
              manualOverrideState: existing.manualOverrideState ?? assignment.manualOverrideState,
            }
          : assignment,
      );
    }

    const nextAssignments = Array.from(existingAssignments.values()).sort((left, right) => {
      const leftTime = left.dueAt ? new Date(left.dueAt).getTime() : Number.POSITIVE_INFINITY;
      const rightTime = right.dueAt ? new Date(right.dueAt).getTime() : Number.POSITIVE_INFINITY;

      return leftTime - rightTime;
    });

    applyManualAssignments(nextAssignments);
    setPasteImportText('');
    setPasteImportMessage(
      result.warnings[0] ??
        `Imported ${result.assignments.length} assignment${result.assignments.length === 1 ? '' : 's'} from your Canvas paste.`,
    );
    setManualMessage('Pasted assignments are now part of your fallback planner.');
    setScreen('home');
  }

  function mergeDirectCalendarAssignments(
    incomingAssignments: StudyPlannerAssignment[],
    existingAssignments: StudyPlannerAssignment[],
  ) {
    const existingByKey = new Map(
      existingAssignments.map((assignment) => [
        `${assignment.assignmentId}::${assignment.courseName}::${assignment.title}::${assignment.dueAt ?? 'none'}`,
        assignment,
      ]),
    );

    return incomingAssignments.map((assignment) => {
      const key = `${assignment.assignmentId}::${assignment.courseName}::${assignment.title}::${assignment.dueAt ?? 'none'}`;
      const existing = existingByKey.get(key);

      if (!existing) {
        return assignment;
      }

      return {
        ...assignment,
        manualOverrideState: existing.manualOverrideState ?? assignment.manualOverrideState,
      };
    });
  }

  async function connectCalendarDirect(feedUrl: string, reason?: string) {
    setCalendarState('loading');
    setCalendarMessage('Loading your Canvas calendar directly...');

    const events = await loadCalendarEvents(feedUrl, 50);
    const existingDirectAssignments =
      directCalendarWorkspace?.feedUrl === feedUrl
        ? directCalendarWorkspace.assignments
        : dataMode === 'calendar' && calendarConnectionMode === 'direct' && calendarFeedUrl === feedUrl
          ? assignments
          : [];
    const directAssignments = mergeDirectCalendarAssignments(
      calendarEventsToAssignments(events),
      existingDirectAssignments,
    );
    const nextLastSyncAt = new Date().toISOString();
    const nextWorkspace = {
      feedUrl,
      assignments: directAssignments,
      lastSyncAt: nextLastSyncAt,
    } satisfies DirectCalendarWorkspace;

    setAssignments(directAssignments);
    setCalendarEvents(events);
    setLastSyncAt(nextLastSyncAt);
    setCalendarFeedUrl(feedUrl);
    setCalendarConnectionMode('direct');
    setCalendarState('ready');
    setCalendarMessage('');
    setDataMode('calendar');
    setDirectCalendarWorkspace(nextWorkspace);
    setSyncState(reason ? 'partial' : 'idle');
    setSyncMessage(
      reason
        ? `${reason} Study Planner switched to direct calendar mode with local persistence so your confirmations keep sticking.`
        : 'Direct calendar mode is ready. Your confirmations will now survive refreshes on this device.',
    );
    setScreen('home');
  }

  async function handleCanvasApiConnect() {
    const trimmedDomain = canvasDomainInput.trim() || canvasDomain.trim();
    const trimmedAccessKey = canvasApiAccessKey.trim();

    if (pendingSignupSetup?.stage === 'collecting' && !authSession) {
      if (!trimmedDomain || !trimmedAccessKey) {
        setSyncState('error');
        setSyncMessage('Enter both your Canvas domain and Canvas API access key before finishing setup.');
        return;
      }

      await finishPendingSignupAfterSetup(
        {
          studentName: studentName.trim(),
          preferredCanvasMode: 'api',
          canvasDomain: trimmedDomain,
          calendarFeedUrl: '',
          canvasApiAccessKey: trimmedAccessKey,
        },
        'Canvas API setup is saved.',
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

    if (!trimmedDomain || !trimmedAccessKey) {
      setSyncState('error');
      setSyncMessage('Enter both your Canvas domain and Canvas API access key to use the strongest sync lane.');
      return;
    }

    if (!hasBackendConfig()) {
      setShowCanvasBackupOptions(true);
      setSyncState('error');
      setSyncMessage('Canvas API sync needs the Study Planner backend. Use one of the backup options below for now.');
      return;
    }

    try {
      setSyncState('connecting');
      setSyncMessage('Validating your Canvas API access key...');
      setCalendarMessage('');

      await connectCanvasWithAccessKeyAndSync(trimmedDomain, trimmedAccessKey);

      setSyncState('syncing');
      setSyncMessage('Syncing your classes and finding what matters first...');

      const backendSnapshot = await loadBackendSnapshot();
      applyLiveBackendSnapshot(backendSnapshot);
      setDataMode('live');
      setCanvasDomain(trimmedDomain);
      setCanvasDomainInput('');
      setCalendarState('idle');
      setCalendarMessage('');
      setCalendarConnectionMode('backend');
      setCanvasApiAccessKey('');
      setShowCanvasBackupOptions(false);
      setSyncState('idle');
      setSyncMessage('');
      setScreen('home');
    } catch (error) {
      setShowCanvasBackupOptions(true);
      setCalendarMessage(
        error instanceof Error ? error.message : 'Could not connect the Canvas API.',
      );
      setCalendarState('error');
      setSyncState('error');
      setSyncMessage(
        error instanceof Error
          ? error.message
          : 'Canvas API connection failed.',
      );
    }
  }

  async function handleCalendarBackupConnect() {
    const trimmedCalendarFeedUrl = calendarFeedUrl.trim();

    if (pendingSignupSetup?.stage === 'collecting' && !authSession) {
      if (!trimmedCalendarFeedUrl) {
        setSyncState('error');
        setSyncMessage('Paste your Canvas calendar feed URL before finishing setup.');
        return;
      }

      await finishPendingSignupAfterSetup(
        {
          studentName: studentName.trim(),
          preferredCanvasMode: 'calendar',
          calendarFeedUrl: trimmedCalendarFeedUrl,
          canvasDomain: '',
          canvasApiAccessKey: null,
        },
        'Calendar backup setup is saved.',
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

    if (!trimmedCalendarFeedUrl) {
      setSyncState('error');
      setSyncMessage('Paste your Canvas calendar feed URL to use the backup connection.');
      return;
    }

    try {
      setShowCanvasBackupOptions(true);
      setSyncState('connecting');
      setSyncMessage('Connecting your Canvas calendar backup...');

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
          setSyncMessage('Calendar feed backup connected. You can still switch up to Canvas API later.');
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
      } catch (directError) {
        throw new Error(normalizeDirectCalendarError(directError));
      }
    } catch (error) {
      setCalendarMessage(
        error instanceof Error ? error.message : 'Could not load the Canvas calendar feed.',
      );
      setCalendarState('error');
      setSyncState('error');
      setSyncMessage(
        error instanceof Error
          ? error.message
          : 'Calendar feed backup connection failed.',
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

      if (dataMode === 'manual') {
        await delay(250);
        setLastSyncAt(new Date().toISOString());
        setSyncState('idle');
        setSyncMessage('Manual plan refreshed. Add or update assignments any time.');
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

      await refreshCanvasSync();
      const backendSnapshot = await loadBackendSnapshot();
      applyLiveBackendSnapshot(backendSnapshot);
      setSyncState('idle');
      setSyncMessage('');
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

    if (dataMode === 'manual') {
      const nextAssignments = manualAssignments.map((assignment) =>
        assignment.assignmentId === assignmentId
          ? { ...assignment, manualOverrideState: override }
          : assignment,
      );
      applyManualAssignments(nextAssignments);
      setManualMessage(buildOverrideSavedMessage(override, 'manual'));
      return;
    }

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
      const nextAssignments = assignments.map((assignment) =>
        assignment.assignmentId === assignmentId
          ? { ...assignment, manualOverrideState: override }
          : assignment,
      );
      const nextWorkspace = calendarFeedUrl.trim()
        ? {
            feedUrl: calendarFeedUrl.trim(),
            assignments: nextAssignments,
            lastSyncAt,
          }
        : null;

      if (nextWorkspace) {
        setDirectCalendarWorkspace(nextWorkspace);
      }

      setSyncState('idle');
      setSyncMessage(
        `${buildOverrideSavedMessage(override, 'direct_calendar')} It will stay after the next direct refresh too.`,
      );
      return;
    }

    if (override === 'done' || override === 'already_submitted') {
      try {
        if (dataMode === 'calendar') {
          await markCalendarAssignmentOverride(assignmentId, override);
          setSyncState('idle');
          setSyncMessage(buildOverrideSavedMessage(override, 'calendar'));
          return;
        }
        await markAssignmentOverride(assignmentId, override);
        setSyncState('idle');
        setSyncMessage(buildOverrideSavedMessage(override, 'live'));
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

  if (showLaunchScreen) {
    return <LaunchScreen showTitle={showLaunchTitle} />;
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

  if (screen === 'password_reset') {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="dark" />
        <View style={styles.backgroundOrbTop} />
        <View style={styles.backgroundOrbBottom} />
        <PasswordResetScreen
          accountEmail={authSession?.user.email ?? null}
          password={resetPasswordInput}
          confirmPassword={resetPasswordConfirmInput}
          message={passwordResetMessage}
          messageTone={passwordResetTone}
          isBusy={passwordResetBusy}
          onPasswordChange={setResetPasswordInput}
          onConfirmPasswordChange={setResetPasswordConfirmInput}
          onSubmit={handleResetPasswordSubmit}
          onBack={() => setScreen('settings')}
        />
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

  if (hasBackendConfig() && authState !== 'signed_in' && !isCollectingPreVerificationSetup) {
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
          messageTone={authMessageTone}
          isBusy={authBusy}
          busyProvider={authBusyProvider}
          onEmailChange={setAuthEmail}
          onPasswordChange={setAuthPassword}
          onConfirmPasswordChange={setAuthConfirmPassword}
          onModeChange={setAuthMode}
          onSubmit={handleAuthSubmit}
          onForgotPassword={() => {
            void handleForgotPasswordFromAuth();
          }}
          onSocialAuth={handleSocialAuth}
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
          verificationEmail={pendingSignupSetup?.stage === 'collecting' ? pendingSignupSetup.email : null}
          onStudentNameChange={setStudentName}
          onContinue={() => {
            void handleStudentNameContinue();
          }}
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
          studentName={displayStudentName}
          verificationEmail={pendingSignupSetup?.stage === 'collecting' ? pendingSignupSetup.email : null}
          canvasDomain={canvasDomain}
          canvasDomainInput={canvasDomainInput}
          canvasApiAccessKey={canvasApiAccessKey}
          syncState={syncState}
          syncMessage={syncMessage}
          onCanvasDomainChange={setCanvasDomainInput}
          onCanvasApiAccessKeyChange={setCanvasApiAccessKey}
          onBack={() => setScreen('onboarding')}
          onConnectApi={handleCanvasApiConnect}
          onOpenCalendarBackup={() => setScreen('calendar_connect')}
          onStartManualMode={handleStartManualMode}
        />
      </SafeAreaView>
    );
  }

  if (screen === 'calendar_connect') {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="dark" />
        <View style={styles.backgroundOrbTop} />
        <View style={styles.backgroundOrbBottom} />
        <CalendarBackupScreen
          studentName={displayStudentName}
          verificationEmail={pendingSignupSetup?.stage === 'collecting' ? pendingSignupSetup.email : null}
          calendarFeedUrl={calendarFeedUrl}
          syncState={syncState}
          syncMessage={syncMessage}
          calendarState={calendarState}
          calendarMessage={calendarMessage}
          onCalendarFeedUrlChange={setCalendarFeedUrl}
          onBack={() => setScreen(authState === 'signed_in' ? 'canvas' : 'connect')}
          onConnectCalendarBackup={handleCalendarBackupConnect}
          onStartManualMode={() => {
            void handleStartManualMode();
          }}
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
        <TutorialScreen onNavigate={setScreen} />
      </SafeAreaView>
    );
  }

  let mainContent = null;

  if (screen === 'home') {
    mainContent = (
      <HomeScreen
        studentName={displayStudentName}
        snapshot={snapshot}
        dataMode={dataMode}
        calendarConnectionMode={calendarConnectionMode}
        syncState={syncState}
        syncMessage={syncMessage}
        calendarEvents={calendarEvents}
        upcomingAssignments={upcomingAssignments}
        onOpenSection={(nextScreen) => setScreen(nextScreen)}
        onOpenTutorial={() => setScreen('tutorial')}
        onRefresh={handleRefresh}
        onOpenSettings={() => setScreen('settings')}
      />
    );
  } else if (activeAppTab === 'today') {
    mainContent = (
      <TodayScreen
        studentName={displayStudentName}
        snapshot={snapshot}
        syncState={syncState}
        syncMessage={syncMessage}
        dataMode={dataMode}
        calendarConnectionMode={calendarConnectionMode}
        selectedTask={selectedTask}
        onOpenTask={setSelectedTaskId}
        onCloseTask={() => setSelectedTaskId(null)}
        onDone={(assignmentId) => {
          void updateOverride(assignmentId, 'done');
        }}
        onSubmitted={(assignmentId) => {
          void updateOverride(assignmentId, 'already_submitted');
        }}
        onRefresh={handleRefresh}
      />
    );
  } else if (activeAppTab === 'upcoming') {
    mainContent = (
      <UpcomingAssignmentsScreen
        dataMode={dataMode}
        calendarConnectionMode={calendarConnectionMode}
        calendarState={calendarState}
        calendarMessage={calendarMessage}
        calendarEvents={calendarEvents}
        upcomingAssignments={upcomingAssignments}
        onRefresh={handleRefresh}
      />
    );
  } else if (activeAppTab === 'reminders') {
    mainContent = (
      <RemindersScreen
        snapshot={snapshot}
        notificationsEnabled={notificationsEnabled}
        customReminders={customReminders}
        customReminderDraft={customReminderDraft}
        customReminderMessage={customReminderMessage}
        onCustomReminderDraftChange={handleCustomReminderDraftChange}
        onAddCustomReminder={handleAddCustomReminder}
        onDeleteCustomReminder={handleDeleteCustomReminder}
        onRefresh={handleRefresh}
      />
    );
  } else if (activeAppTab === 'canvas') {
    mainContent = (
      <CanvasSettingsScreen
        canvasDomain={canvasDomain}
        canvasDomainInput={canvasDomainInput}
        canvasApiAccessKey={canvasApiAccessKey}
        calendarFeedUrl={calendarFeedUrl}
        showBackupOptions={shouldShowCanvasBackupOptions}
        calendarConnectionMode={calendarConnectionMode}
        syncFreshness={snapshot.meta.syncFreshness}
        lastSyncAt={lastSyncAt}
        calendarState={calendarState}
        calendarMessage={calendarMessage}
        calendarEvents={calendarEvents}
        dataMode={dataMode}
        manualAssignments={manualAssignments}
        manualDraft={manualDraft}
        manualMessage={manualMessage}
        pasteImportText={pasteImportText}
        pasteImportMessage={pasteImportMessage}
        onCanvasDomainChange={setCanvasDomainInput}
        onCanvasApiAccessKeyChange={setCanvasApiAccessKey}
        onConnectApi={handleCanvasApiConnect}
        onToggleBackupOptions={() => setShowCanvasBackupOptions((current) => !current)}
        onOpenCalendarBackup={() => setScreen('calendar_connect')}
        onManualDraftChange={handleManualDraftChange}
        onAddManualAssignment={handleAddManualAssignment}
        onDeleteManualAssignment={handleDeleteManualAssignment}
        onPasteImportTextChange={setPasteImportText}
        onPasteImport={handlePasteImport}
        onStartManualMode={handleStartManualMode}
        onRefresh={handleRefresh}
      />
    );
  } else {
    mainContent = (
      <SettingsScreen
        studentName={studentName}
        accountEmail={authSession?.user.email ?? null}
        accountDisplayNameInput={accountDisplayNameInput}
        accountEmailInput={accountEmailInput}
        accountBusy={accountBusy}
        accountMessage={accountMessage}
        accountMessageTone={accountMessageTone}
        connectedIntegrations={connectedIntegrations}
        availableIntegrationProviders={availableIntegrationProviders}
        notificationsEnabled={notificationsEnabled}
        syncFreshness={snapshot.meta.syncFreshness}
        lastSyncAt={lastSyncAt}
        passwordChangeCurrentInput={passwordChangeCurrentInput}
        passwordChangeNextInput={passwordChangeNextInput}
        passwordChangeConfirmInput={passwordChangeConfirmInput}
        passwordChangeBusy={passwordChangeBusy}
        passwordChangeMessage={passwordChangeMessage}
        passwordChangeTone={passwordChangeTone}
        passwordResetBusy={passwordResetBusy}
        passwordResetMessage={passwordResetMessage}
        passwordResetTone={passwordResetTone}
        integrationBusyProvider={integrationBusyProvider}
        integrationMessage={integrationMessage}
        integrationMessageTone={integrationMessageTone}
        onDisplayNameChange={setAccountDisplayNameInput}
        onEmailChange={setAccountEmailInput}
        onPasswordChangeCurrent={setPasswordChangeCurrentInput}
        onPasswordChangeNext={setPasswordChangeNextInput}
        onPasswordChangeConfirm={setPasswordChangeConfirmInput}
        onSaveDisplayName={() => {
          void handleSaveDisplayName();
        }}
        onSaveEmail={() => {
          void handleSaveEmail();
        }}
        onSavePassword={() => {
          void handleChangePasswordFromSettings();
        }}
        onSendPasswordResetEmail={() => {
          void handleSendPasswordResetEmail();
        }}
        onLinkIntegration={(provider) => {
          void handleLinkIntegration(provider);
        }}
        onNotificationsChange={(value) => {
          void handleNotificationsChange(value);
        }}
        onOpenCanvasTab={() => setScreen('canvas')}
        onOpenTutorial={() => setScreen('tutorial')}
        onSignOut={handleSignOut}
      />
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <View style={styles.backgroundOrbTop} />
      <View style={styles.backgroundOrbBottom} />
      <View style={styles.appShell}>
        <View style={styles.appShellContent}>{mainContent}</View>
        <BottomTabBar
          currentScreen={activeAppTab}
          onNavigate={(nextScreen) => setScreen(nextScreen)}
        />
      </View>
    </SafeAreaView>
  );
}

function LaunchScreen({ showTitle }: { showTitle: boolean }) {
  return (
    <SafeAreaView style={styles.launchScreen}>
      <StatusBar style="light" />
      <View style={styles.launchScreenContent}>
        <View style={styles.launchLogoWrap}>
          <Image source={BRAND_MARK} style={styles.launchLogo} resizeMode="contain" />
        </View>
        {showTitle ? (
          <Text style={styles.launchTitle}>Study Planner</Text>
        ) : (
          <View style={styles.launchTitlePlaceholder} />
        )}
      </View>
    </SafeAreaView>
  );
}

function OnboardingScreen({
  studentName,
  verificationEmail,
  onStudentNameChange,
  onContinue,
}: {
  studentName: string;
  verificationEmail: string | null;
  onStudentNameChange: (value: string) => void;
  onContinue: () => void;
}) {
  const isNameReady = studentName.trim().length > 0;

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

        {verificationEmail ? (
          <View style={styles.lowStressCard}>
            <Text style={styles.lowStressTitle}>Verify after setup</Text>
            <Text style={styles.lowStressBody}>
              You can finish personal info and Canvas setup first. Study Planner will
              ask you to verify {verificationEmail} after these setup steps are done.
            </Text>
          </View>
        ) : null}

        <Text style={styles.inputLabel}>Student first name</Text>
        <TextInput
          value={studentName}
          onChangeText={onStudentNameChange}
          placeholder="Name"
          placeholderTextColor="#8C7A69"
          style={styles.input}
        />
        {!isNameReady ? (
          <Text style={styles.inputRequirementText}>Enter your name to continue.</Text>
        ) : null}

        <Pressable
          style={[styles.primaryButton, !isNameReady && styles.primaryButtonDisabled]}
          onPress={onContinue}
          disabled={!isNameReady}
        >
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
  messageTone,
  isBusy,
  busyProvider,
  onEmailChange,
  onPasswordChange,
  onConfirmPasswordChange,
  onModeChange,
  onSubmit,
  onForgotPassword,
  onSocialAuth,
}: {
  authMode: AuthMode;
  email: string;
  password: string;
  confirmPassword: string;
  message: string;
  messageTone: 'info' | 'warning' | 'success';
  isBusy: boolean;
  busyProvider: SocialAuthProvider | null;
  onEmailChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onConfirmPasswordChange: (value: string) => void;
  onModeChange: (value: AuthMode) => void;
  onSubmit: () => void;
  onForgotPassword: () => void;
  onSocialAuth: (provider: SocialAuthProvider) => void;
}) {
  const isSignUp = authMode === 'sign_up';
  const isEmailReady = email.trim().length > 0;
  const isPasswordReady = password.trim().length > 0;
  const isConfirmReady = confirmPassword.trim().length > 0;
  const canSubmit = isSignUp
    ? isEmailReady && isPasswordReady && isConfirmReady
    : isEmailReady && isPasswordReady;

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.content}
    >
      <HeaderBadge label="Study Planner" actionLabel={isSignUp ? 'Sign up' : 'Sign in'} />

      <View style={styles.heroCard}>
        <BrandLockup subtitle="Calm planning for real students." />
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

        <View style={styles.socialAuthGroup}>
          {ENABLED_SOCIAL_PROVIDERS.map((provider) => {
            const providerCopy = SOCIAL_PROVIDER_COPY[provider];
            const isProviderBusy = busyProvider === provider;

            return (
              <Pressable
                key={provider}
                style={[
                  styles.socialAuthButton,
                  provider === 'apple' && styles.socialAuthButtonApple,
                  provider === 'google' && styles.socialAuthButtonGoogle,
                  provider === 'azure' && styles.socialAuthButtonMicrosoft,
                  isBusy && styles.primaryButtonDisabled,
                ]}
                onPress={() => onSocialAuth(provider)}
                disabled={isBusy}
              >
                <Text style={styles.socialAuthButtonTitle}>
                  {isProviderBusy ? `${providerCopy.title}...` : providerCopy.title}
                </Text>
                <Text style={styles.socialAuthButtonDetail}>{providerCopy.detail}</Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={styles.authDividerText}>Or keep using email and password</Text>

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

        {!isSignUp ? (
          <Pressable
            style={[styles.inlineTextButton, isBusy && styles.primaryButtonDisabled]}
            onPress={onForgotPassword}
            disabled={isBusy}
          >
            <Text style={styles.inlineTextButtonText}>Forgot your password?</Text>
          </Pressable>
        ) : null}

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

        {isSignUp && !canSubmit ? (
          <Text style={styles.inputRequirementText}>
            Fill in every sign-up field before continuing.
          </Text>
        ) : null}

        <View style={styles.lowStressCard}>
          <Text style={styles.lowStressTitle}>What happens next</Text>
          <Text style={styles.lowStressBody}>
            {isSignUp
              ? 'Create your account, then finish personal info and Canvas setup. Study Planner asks you to verify your email after setup instead of interrupting you first.'
              : 'Sign back in and Study Planner restores your saved Canvas setup before you continue working.'}
          </Text>
        </View>

        {message ? (
          <StatusBanner tone={messageTone} text={message} />
        ) : null}

        <Pressable
          style={[styles.primaryButton, (isBusy || !canSubmit) && styles.primaryButtonDisabled]}
          onPress={onSubmit}
          disabled={isBusy || !canSubmit}
        >
          <Text style={styles.primaryButtonText}>
            {isBusy
              ? isSignUp
                ? 'Creating account...'
                : 'Signing you in...'
              : isSignUp
                ? 'Create account and start setup'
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
        <BrandLockup subtitle="Quiet setup, then straight back to work." compact />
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
  verificationEmail,
  canvasDomain,
  canvasDomainInput,
  canvasApiAccessKey,
  syncState,
  syncMessage,
  onCanvasDomainChange,
  onCanvasApiAccessKeyChange,
  onBack,
  onConnectApi,
  onOpenCalendarBackup,
  onStartManualMode,
}: {
  studentName: string;
  verificationEmail: string | null;
  canvasDomain: string;
  canvasDomainInput: string;
  canvasApiAccessKey: string;
  syncState: SyncState;
  syncMessage: string;
  onCanvasDomainChange: (value: string) => void;
  onCanvasApiAccessKeyChange: (value: string) => void;
  onBack: () => void;
  onConnectApi: () => void;
  onOpenCalendarBackup: () => void;
  onStartManualMode: () => void;
}) {
  const { width } = useWindowDimensions();
  const isCompactPhone = width <= 390;
  const isBusy = syncState === 'connecting' || syncState === 'syncing';
  const domainHint = canvasDomain.trim() || 'school.instructure.com';
  const canAttemptApiConnect = (canvasDomainInput.trim() || canvasDomain.trim()).length > 0
    && canvasApiAccessKey.trim().length > 0;

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={[styles.content, isCompactPhone && styles.contentCompact]}
    >
      <HeaderBadge label="Canvas Setup" actionLabel="Back" onPress={onBack} />

      <View style={[styles.heroCard, isCompactPhone && styles.heroCardCompact]}>
        <Text style={styles.eyebrow}>CONNECT CANVAS</Text>
        <Text style={[styles.heroTitle, isCompactPhone && styles.heroTitleCompact]}>
          Hi {studentName}, let&apos;s connect Canvas the strongest way first.
        </Text>
        <Text style={[styles.heroBody, isCompactPhone && styles.heroBodyCompact]}>
          Study Planner prefers direct Canvas API access because it keeps due dates,
          submission state, and your top 3 closest to real Canvas data. We only fall
          back to calendar feed, paste import, or manual mode when your school blocks
          API access.
        </Text>

        {verificationEmail ? (
          <View style={[styles.lowStressCard, isCompactPhone && styles.lowStressCardCompact]}>
            <Text style={styles.lowStressTitle}>Verify at the end</Text>
            <Text style={styles.lowStressBody}>
              Finish your personal info and Canvas setup first. After that, Study Planner
              will send you back to verify {verificationEmail} and activate everything.
            </Text>
          </View>
        ) : null}

        <Text style={styles.inputLabel}>Canvas domain</Text>
        <Text style={styles.fieldContextText}>
          {canvasDomain.trim()
            ? `Current domain: ${canvasDomain}`
            : `Example domain: ${domainHint}`}
        </Text>
        <TextInput
          value={canvasDomainInput}
          onChangeText={onCanvasDomainChange}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="Enter Canvas domain"
          placeholderTextColor="#8C7A69"
          style={[styles.input, isCompactPhone && styles.inputCompact]}
          editable={!isBusy}
        />

        <Text style={styles.inputLabel}>Canvas API access key</Text>
        <TextInput
          value={canvasApiAccessKey}
          onChangeText={onCanvasApiAccessKeyChange}
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry
          textContentType="password"
          placeholder="Paste your Canvas access token"
          placeholderTextColor="#8C7A69"
          style={[styles.input, isCompactPhone && styles.inputCompact]}
          editable={!isBusy}
        />

        <View style={[styles.lowStressCard, isCompactPhone && styles.lowStressCardCompact]}>
          <Text style={styles.lowStressTitle}>How students usually get this</Text>
          <Text style={styles.lowStressBody}>
            If your school allows personal Canvas tokens, the screenshot guide below
            shows the exact path: Account, Settings, Approved Integrations, then
            New Access Token. If your school blocks that button, the backup methods
            on this page are here for you.
          </Text>
        </View>

        <View style={[styles.lowStressCard, isCompactPhone && styles.lowStressCardCompact]}>
          <Text style={styles.lowStressTitle}>What happens next</Text>
          <Text style={styles.lowStressBody}>
            {verificationEmail
              ? '1. Paste your domain and API key. 2. Study Planner saves this setup. 3. Verify your email and sign in to activate the live sync.'
              : '1. Paste your domain and API access key. 2. Study Planner validates the key and syncs your real Canvas classes. 3. Your dashboard runs on the highest-confidence Canvas lane right away.'}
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
          style={[styles.primaryButton, (isBusy || !canAttemptApiConnect) && styles.primaryButtonDisabled]}
          onPress={onConnectApi}
          disabled={isBusy || !canAttemptApiConnect}
        >
          <Text style={styles.primaryButtonText}>
            {verificationEmail
              ? 'Save Canvas API setup'
              : syncState === 'connecting'
                ? 'Checking Canvas API access...'
                : syncState === 'syncing'
                  ? 'Syncing classes...'
                  : 'Connect Canvas API'}
          </Text>
        </Pressable>

        <Pressable style={styles.inlineTextButton} onPress={onOpenCalendarBackup}>
          <Text style={styles.inlineTextButtonText}>I can&apos;t get a Canvas API access key</Text>
        </Pressable>

        <Pressable style={styles.inlineTextButton} onPress={onStartManualMode}>
          <Text style={styles.inlineTextButtonText}>Use manual entry instead</Text>
        </Pressable>
      </View>

      <SectionTitle
        kicker="Canvas API tutorial"
        title="How to get your Canvas API access key"
      />

      <View style={[styles.lowStressCard, isCompactPhone && styles.lowStressCardCompact]}>
        <Text style={styles.lowStressTitle}>Tutorial below</Text>
        <Text style={styles.lowStressBody}>
          Scroll down through the screenshots below and match each step inside Canvas.
          If you do not see New Access Token, switch to the calendar backup setup instead.
        </Text>
      </View>

      <View style={styles.tutorialList}>
        {CANVAS_API_TUTORIAL_STEPS.map((step, index) => (
          <CanvasTutorialCard
            key={step.label}
            number={index + 1}
            label={step.label}
            detail={step.detail}
            imageSource={step.image}
            compact={isCompactPhone}
          />
        ))}
      </View>
    </ScrollView>
  );
}

function CalendarBackupScreen({
  studentName,
  verificationEmail,
  calendarFeedUrl,
  syncState,
  syncMessage,
  calendarState,
  calendarMessage,
  onCalendarFeedUrlChange,
  onBack,
  onConnectCalendarBackup,
  onStartManualMode,
}: {
  studentName: string;
  verificationEmail: string | null;
  calendarFeedUrl: string;
  syncState: SyncState;
  syncMessage: string;
  calendarState: 'idle' | 'loading' | 'ready' | 'error';
  calendarMessage: string;
  onCalendarFeedUrlChange: (value: string) => void;
  onBack: () => void;
  onConnectCalendarBackup: () => void;
  onStartManualMode: () => void;
}) {
  const { width } = useWindowDimensions();
  const isCompactPhone = width <= 390;
  const isBusy = syncState === 'connecting' || syncState === 'syncing' || calendarState === 'loading';
  const canConnectCalendar = calendarFeedUrl.trim().length > 0;

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={[styles.content, isCompactPhone && styles.contentCompact]}
    >
      <HeaderBadge label="Calendar Backup" actionLabel="Back" onPress={onBack} />

      <View style={[styles.heroCard, isCompactPhone && styles.heroCardCompact]}>
        <Text style={styles.eyebrow}>CANVAS BACKUP</Text>
        <Text style={[styles.heroTitle, isCompactPhone && styles.heroTitleCompact]}>
          Hi {studentName}, let&apos;s use the Canvas calendar backup.
        </Text>
        <Text style={[styles.heroBody, isCompactPhone && styles.heroBodyCompact]}>
          This is the clean fallback when your school blocks API keys. It keeps due
          dates strong, but you still confirm submission status yourself inside
          Study Planner.
        </Text>

        {verificationEmail ? (
          <View style={[styles.lowStressCard, isCompactPhone && styles.lowStressCardCompact]}>
            <Text style={styles.lowStressTitle}>Verify at the end</Text>
            <Text style={styles.lowStressBody}>
              Finish this calendar setup first. After that, verify {verificationEmail}
              and sign in so Study Planner can activate the saved backup connection.
            </Text>
          </View>
        ) : null}

        <Text style={styles.inputLabel}>Canvas calendar feed URL</Text>
        <Text style={styles.fieldContextText}>
          Paste the full `.ics` link from Canvas here. The tutorial is below, so scroll
          down if you need help finding it.
        </Text>
        <TextInput
          value={calendarFeedUrl}
          onChangeText={onCalendarFeedUrlChange}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="https://school.instructure.com/feeds/calendars/user_xxx.ics"
          placeholderTextColor="#8C7A69"
          style={[styles.input, isCompactPhone && styles.inputCompact]}
          editable={!isBusy}
        />

        <View style={[styles.lowStressCard, isCompactPhone && styles.lowStressCardCompact]}>
          <Text style={styles.lowStressTitle}>What happens next</Text>
          <Text style={styles.lowStressBody}>
            {verificationEmail
              ? '1. Paste your Canvas calendar feed. 2. Study Planner saves the backup setup. 3. Verify your email and sign in to activate it.'
              : '1. Paste your Canvas calendar feed. 2. Study Planner saves it. 3. Refreshing brings in your upcoming Canvas dates.'}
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

        {calendarMessage && !syncMessage ? (
          <StatusBanner
            tone={calendarState === 'error' ? 'warning' : 'info'}
            text={calendarMessage}
          />
        ) : null}

        <Pressable
          style={[styles.primaryButton, (isBusy || !canConnectCalendar) && styles.primaryButtonDisabled]}
          onPress={onConnectCalendarBackup}
          disabled={isBusy || !canConnectCalendar}
        >
          <Text style={styles.primaryButtonText}>
            {verificationEmail ? 'Save calendar backup setup' : 'Use calendar feed backup'}
          </Text>
        </Pressable>

        <Pressable style={styles.inlineTextButton} onPress={onStartManualMode}>
          <Text style={styles.inlineTextButtonText}>Use manual entry instead</Text>
        </Pressable>
      </View>

      <CalendarFeedTutorialSection compact={isCompactPhone} />
    </ScrollView>
  );
}

function CalendarFeedTutorialSection({ compact = false }: { compact?: boolean }) {
  return (
    <>
      <SectionTitle
        kicker="Calendar backup tutorial"
        title="How to get the calendar feed link"
      />

      <View style={[styles.lowStressCard, compact && styles.lowStressCardCompact]}>
        <Text style={styles.lowStressTitle}>Tutorial below</Text>
        <Text style={styles.lowStressBody}>
          Scroll down through the screenshots below and match what you see in Canvas.
          This backup is best when your school blocks API keys: due dates stay strong,
          but submission status still needs your confirmation inside Study Planner.
        </Text>
      </View>

      <View style={styles.tutorialList}>
        {CANVAS_LINK_TUTORIAL_STEPS.map((step, index) => (
          <CanvasTutorialCard
            key={step.label}
            number={index + 1}
            label={step.label}
            detail={step.detail}
            imageSource={step.image}
            compact={compact}
          />
        ))}
      </View>
    </>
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
  onOpenSection: (screen: Exclude<PlannerScreen, 'home'>) => void;
  onOpenTutorial: () => void;
  onRefresh: () => void;
  onOpenSettings: () => void;
}) {
  const syncBanner = buildSyncBanner(snapshot.meta.syncFreshness, syncState, syncMessage);
  const nextUpcoming = calendarEvents[0] ?? null;
  const strongestMove = snapshot.topThree[0] ?? null;

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.appContent}>
      <HeaderBadge label="Study Planner" actionLabel="Settings" onPress={onOpenSettings} />

      <View style={styles.heroCard}>
        <Text style={styles.eyebrow}>HOME BASE</Text>
        <Text style={styles.heroTitle}>Choose the view that matches your headspace.</Text>
        <Text style={styles.heroBody}>
          One calm place for what matters today, what is coming up, and the
          reminders worth sending.
        </Text>

        <View style={styles.modePill}>
          <Text style={styles.modePillText}>
            {describeModeSource(dataMode, calendarConnectionMode)}
          </Text>
        </View>

        <View style={styles.featurePillRow}>
          <FeaturePill text={describeModeConfidence(dataMode, calendarConnectionMode)} />
          <FeaturePill text={describeFreshness(snapshot.meta.syncFreshness)} />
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

      <SectionTitle kicker="Views" title={`Pick where you want to focus, ${studentName}`} />
      <SectionTabs currentScreen={null} onNavigate={onOpenSection} />

      <Text style={styles.homeTabHint}>
        Tap a view above to jump straight in, or use the cards below if you want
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
        {strongestMove ? (
          <Text style={styles.settingDetail}>
            {describeAssignmentSource(getAssignmentSourceType(strongestMove))} |{' '}
            {describeConfidenceLevel(getAssignmentConfidenceLevel(strongestMove))}
          </Text>
        ) : null}
        <Text style={styles.settingDetail}>
          {nextUpcoming
            ? `Next upcoming: ${nextUpcoming.title}`
            : 'Add or refresh a Canvas or fallback source to keep the home view current.'}
        </Text>
      </View>
    </ScrollView>
  );
}

function TutorialScreen({
  onNavigate,
}: {
  onNavigate: (screen: Screen) => void;
}) {
  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.appContent}>
      <PlannerHeader
        title="Quick tour"
        eyebrow="How it works"
        detail="A lightweight walkthrough of the mobile app flow."
      />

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
          label="Settings"
          detail="Lives in the bottom tab bar so account controls and Canvas setup are always one tap away."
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
          label="Reminders"
          detail="Shows app-suggested nudges and lets students add their own reminders."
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
          label="Bottom tabs"
          detail="Switch between Today, Upcoming, Reminders, Canvas, and Settings from the fixed tab bar at the bottom."
        />
      </View>

      <Pressable style={styles.primaryButton} onPress={() => onNavigate('today')}>
        <Text style={styles.primaryButtonText}>Back to today</Text>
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
  onOpenTask,
  onCloseTask,
  onDone,
  onSubmitted,
  onRefresh,
}: {
  studentName: string;
  snapshot: ReturnType<typeof createStudyPlannerSnapshot>;
  syncState: SyncState;
  syncMessage: string;
  dataMode: DataMode;
  calendarConnectionMode: CalendarConnectionMode;
  selectedTask: RankedAssignment | null;
  onOpenTask: (assignmentId: string) => void;
  onCloseTask: () => void;
  onDone: (assignmentId: string) => void;
  onSubmitted: (assignmentId: string) => void;
  onRefresh: () => void;
}) {
  const syncBanner = buildSyncBanner(snapshot.meta.syncFreshness, syncState, syncMessage);

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.appContent}>
      <PlannerHeader
        title="Today"
        eyebrow={`Top 3 for ${studentName}`}
        detail="Your strongest next moves, without the panic spiral."
      />

      <View style={styles.heroCard}>
        <Text style={styles.eyebrow}>TOP 3 FOR {studentName.toUpperCase()}</Text>
        <Text style={styles.heroTitle}>What matters today, without the panic.</Text>
        <Text style={styles.heroBody}>
          Study Planner surfaces work that is urgent or meaningful so you can focus on
          the next best move instead of guessing.
        </Text>

        <View style={styles.modePill}>
          <Text style={styles.modePillText}>
            {describeModeSource(dataMode, calendarConnectionMode)}
          </Text>
        </View>

        <View style={styles.featurePillRow}>
          <FeaturePill text={describeModeConfidence(dataMode, calendarConnectionMode)} />
          <FeaturePill text={describeFreshness(snapshot.meta.syncFreshness)} />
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
          onOpenCanvas={() => {
            void openCanvasLink(selectedTask.canvasUrl ?? null);
          }}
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
  onRefresh,
}: {
  dataMode: DataMode;
  calendarConnectionMode: CalendarConnectionMode;
  calendarState: 'idle' | 'loading' | 'ready' | 'error';
  calendarMessage: string;
  calendarEvents: CalendarEvent[];
  upcomingAssignments: UpcomingAssignment[];
  onRefresh: () => void;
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
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.appContent}>
      <PlannerHeader
        title="Upcoming"
        eyebrow="Canvas feed"
        detail="See what is coming up before it gets loud."
      />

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
            value={
              dataMode === 'calendar'
                ? 'Feed'
                : dataMode === 'live'
                  ? 'Live'
                  : dataMode === 'manual'
                    ? 'Manual'
                    : 'Demo'
            }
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

        <View style={styles.featurePillRow}>
          <FeaturePill text={describeModeSource(dataMode, calendarConnectionMode)} />
          <FeaturePill text={describeModeConfidence(dataMode, calendarConnectionMode)} />
        </View>
      </View>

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
              subtitle={`From your Canvas calendar feed | ${describeConfidenceLevel('medium')}`}
              dueText={formatCalendarTime(event.startsAt)}
              linkUrl={event.url}
            />
          ))
        ) : upcomingAssignments.length > 0 ? (
          upcomingAssignments.map((assignment) => (
            <UpcomingItemCard
              key={assignment.assignmentId}
              title={assignment.title}
              subtitle={`${assignment.courseName} | ${describeConfidenceLevel(
                getAssignmentConfidenceLevel(assignment),
              )} | ${formatSubmissionState(assignment.assignmentState)}`}
              dueText={formatCalendarTime(assignment.dueAt)}
              linkUrl={assignment.canvasUrl ?? null}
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

function RemindersScreen({
  snapshot,
  notificationsEnabled,
  customReminders,
  customReminderDraft,
  customReminderMessage,
  onCustomReminderDraftChange,
  onAddCustomReminder,
  onDeleteCustomReminder,
  onRefresh,
}: {
  snapshot: ReturnType<typeof createStudyPlannerSnapshot>;
  notificationsEnabled: boolean;
  customReminders: CustomReminder[];
  customReminderDraft: CustomReminderDraft;
  customReminderMessage: string;
  onCustomReminderDraftChange: <K extends keyof CustomReminderDraft>(
    key: K,
    value: CustomReminderDraft[K],
  ) => void;
  onAddCustomReminder: () => void;
  onDeleteCustomReminder: (id: string) => void;
  onRefresh: () => void;
}) {
  const quietRecommendations = snapshot.topThree.slice(0, 3);

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.appContent}>
      <PlannerHeader
        title="Reminders"
        eyebrow="Useful nudges"
        detail="The app stays quiet until a reminder is actually worth sending."
      />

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

        <View style={styles.featurePillRow}>
          <FeaturePill text={describeFreshness(snapshot.meta.syncFreshness)} />
          <FeaturePill text="Reminders follow source confidence before they nudge you" />
        </View>
      </View>

      <View style={styles.panelCard}>
        {snapshot.reminders.length > 0 ? (
          snapshot.reminders.map((reminder) => (
            <View key={reminder.assignmentId} style={styles.reminderRow}>
              <Text style={styles.reminderPriority}>{reminder.priority.toUpperCase()}</Text>
              <Text style={styles.reminderCopy}>{reminder.message}</Text>
            </View>
          ))
        ) : quietRecommendations.length > 0 ? (
          <View style={styles.recommendationStack}>
            <Text style={styles.settingTitle}>No push should fire, but these are still worth doing.</Text>
            <Text style={styles.settingDetail}>
              Reminders stay quiet until timing and confidence are right. These are the
              best recommendations to work from without sending a notification.
            </Text>
            {quietRecommendations.map((task, index) => (
              <RecommendationInsightCard
                key={task.assignmentId}
                rank={index + 1}
                title={task.title}
                detail={`${task.courseName} | ${formatBucket(task.bucket)} | ${formatCalendarTime(task.dueAt)}`}
                body={task.explanation}
              />
            ))}
          </View>
        ) : (
          <View style={styles.recommendationStack}>
            <Text style={styles.settingTitle}>No recommendation is ready yet.</Text>
            <Text style={styles.reminderEmpty}>
              Add or refresh Canvas so Study Planner can rank real assignments instead
              of showing an empty reminder page.
            </Text>
          </View>
        )}
      </View>

      <View style={styles.panelCard}>
        <Text style={styles.settingTitle}>Add your own reminder</Text>
        <Text style={styles.settingDetail}>
          Add personal reminders for things Canvas does not know about, like
          asking a teacher, bringing a notebook, or starting a review session.
        </Text>
        <View style={styles.customReminderForm}>
          <TextInput
            value={customReminderDraft.title}
            onChangeText={(value) => onCustomReminderDraftChange('title', value)}
            placeholder="Reminder title"
            placeholderTextColor="#9C8D7D"
            style={styles.input}
          />
          <TextInput
            value={customReminderDraft.remindAtInput}
            onChangeText={(value) => onCustomReminderDraftChange('remindAtInput', value)}
            placeholder="Reminder time, like 2026-04-22 18:00"
            placeholderTextColor="#9C8D7D"
            style={styles.input}
          />
          <Pressable style={styles.primaryButtonInline} onPress={onAddCustomReminder}>
            <Text style={styles.primaryButtonText}>Add reminder</Text>
          </Pressable>
        </View>
        {customReminderMessage ? (
          <Text style={styles.settingDetail}>{customReminderMessage}</Text>
        ) : null}
      </View>

      <View style={styles.panelCard}>
        <Text style={styles.settingTitle}>Your reminders</Text>
        {customReminders.length > 0 ? (
          <View style={styles.recommendationStack}>
            {customReminders.map((reminder) => (
              <CustomReminderCard
                key={reminder.id}
                reminder={reminder}
                onDelete={() => onDeleteCustomReminder(reminder.id)}
              />
            ))}
          </View>
        ) : (
          <Text style={styles.reminderEmpty}>
            No custom reminders yet. Add one above when you need a personal nudge
            outside the Canvas feed.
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
  studentName,
  accountEmail,
  accountDisplayNameInput,
  accountEmailInput,
  accountBusy,
  accountMessage,
  accountMessageTone,
  connectedIntegrations,
  availableIntegrationProviders,
  notificationsEnabled,
  syncFreshness,
  lastSyncAt,
  passwordChangeCurrentInput,
  passwordChangeNextInput,
  passwordChangeConfirmInput,
  passwordChangeBusy,
  passwordChangeMessage,
  passwordChangeTone,
  passwordResetBusy,
  passwordResetMessage,
  passwordResetTone,
  integrationBusyProvider,
  integrationMessage,
  integrationMessageTone,
  onDisplayNameChange,
  onEmailChange,
  onPasswordChangeCurrent,
  onPasswordChangeNext,
  onPasswordChangeConfirm,
  onSaveDisplayName,
  onSaveEmail,
  onSavePassword,
  onSendPasswordResetEmail,
  onLinkIntegration,
  onNotificationsChange,
  onOpenCanvasTab,
  onOpenTutorial,
  onSignOut,
}: {
  studentName: string;
  accountEmail: string | null;
  accountDisplayNameInput: string;
  accountEmailInput: string;
  accountBusy: boolean;
  accountMessage: string;
  accountMessageTone: 'info' | 'warning' | 'success';
  connectedIntegrations: ConnectedIntegration[];
  availableIntegrationProviders: SocialAuthProvider[];
  notificationsEnabled: boolean;
  syncFreshness: ReturnType<typeof createStudyPlannerSnapshot>['meta']['syncFreshness'];
  lastSyncAt: string | null;
  passwordChangeCurrentInput: string;
  passwordChangeNextInput: string;
  passwordChangeConfirmInput: string;
  passwordChangeBusy: boolean;
  passwordChangeMessage: string;
  passwordChangeTone: 'info' | 'warning' | 'success';
  passwordResetBusy: boolean;
  passwordResetMessage: string;
  passwordResetTone: 'info' | 'warning' | 'success';
  integrationBusyProvider: SocialAuthProvider | null;
  integrationMessage: string;
  integrationMessageTone: 'info' | 'warning' | 'success';
  onDisplayNameChange: (value: string) => void;
  onEmailChange: (value: string) => void;
  onPasswordChangeCurrent: (value: string) => void;
  onPasswordChangeNext: (value: string) => void;
  onPasswordChangeConfirm: (value: string) => void;
  onSaveDisplayName: () => void;
  onSaveEmail: () => void;
  onSavePassword: () => void;
  onSendPasswordResetEmail: () => void;
  onLinkIntegration: (provider: SocialAuthProvider) => void;
  onNotificationsChange: (value: boolean) => void;
  onOpenCanvasTab: () => void;
  onOpenTutorial: () => void;
  onSignOut: () => void;
}) {
  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.appContent}
    >
      <PlannerHeader
        title="Settings"
        eyebrow="Your account"
        detail="Personal info, sign-in details, integrations, and quiet app preferences."
      />

      <View style={styles.heroCard}>
        <Text style={styles.eyebrow}>ACCOUNT HOME</Text>
        <Text style={styles.heroTitle}>Make this feel like your planner, not a setup screen.</Text>
        <Text style={styles.heroBody}>
          Keep your name, email, password flow, and connected sign-in providers in one
          place. Canvas connection methods now live in their own tab.
        </Text>
        <View style={styles.featurePillRow}>
          <FeaturePill text={studentName.trim() ? `Hello, ${studentName}` : 'Account ready to personalize'} />
          <FeaturePill text={describeFreshness(syncFreshness)} />
        </View>
      </View>

      <View style={styles.panelCard}>
        <View style={styles.settingRowStack}>
          <Text style={styles.settingTitle}>Personal information</Text>
          <Text style={styles.settingDetail}>
            Update the name and email Study Planner should use for this account.
          </Text>
          <TextInput
            value={accountDisplayNameInput}
            onChangeText={onDisplayNameChange}
            autoCapitalize="words"
            placeholder="Your name"
            placeholderTextColor="#8C7A69"
            style={styles.input}
            editable={!accountBusy}
          />
          <View style={styles.actionRow}>
            <Pressable
              style={[styles.primaryButtonInline, accountBusy && styles.primaryButtonDisabled]}
              onPress={onSaveDisplayName}
              disabled={accountBusy}
            >
              <Text style={styles.primaryButtonText}>Save name</Text>
            </Pressable>
          </View>
          <TextInput
            value={accountEmailInput}
            onChangeText={onEmailChange}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            textContentType="emailAddress"
            placeholder="you@example.com"
            placeholderTextColor="#8C7A69"
            style={styles.input}
            editable={!accountBusy}
          />
          <View style={styles.actionRow}>
            <Pressable
              style={[styles.primaryButtonInline, accountBusy && styles.primaryButtonDisabled]}
              onPress={onSaveEmail}
              disabled={accountBusy}
            >
              <Text style={styles.primaryButtonText}>Save email</Text>
            </Pressable>
          </View>
          {accountMessage ? <StatusBanner tone={accountMessageTone} text={accountMessage} /> : null}
        </View>

        <View style={styles.settingDivider} />

        <View style={styles.settingRowStack}>
          <Text style={styles.settingTitle}>Password</Text>
          <Text style={styles.settingDetail}>
            Confirm the change with your current password, then choose the new one you want
            Study Planner to protect.
          </Text>
          <TextInput
            value={passwordChangeCurrentInput}
            onChangeText={onPasswordChangeCurrent}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
            textContentType="password"
            placeholder="Current password"
            placeholderTextColor="#8C7A69"
            style={styles.input}
            editable={!passwordChangeBusy}
          />
          <TextInput
            value={passwordChangeNextInput}
            onChangeText={onPasswordChangeNext}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
            textContentType="newPassword"
            placeholder="New password"
            placeholderTextColor="#8C7A69"
            style={styles.input}
            editable={!passwordChangeBusy}
          />
          <TextInput
            value={passwordChangeConfirmInput}
            onChangeText={onPasswordChangeConfirm}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
            textContentType="newPassword"
            placeholder="Confirm new password"
            placeholderTextColor="#8C7A69"
            style={styles.input}
            editable={!passwordChangeBusy}
          />
          <View style={styles.actionRow}>
            <Pressable
              style={[
                styles.primaryButtonInline,
                passwordChangeBusy && styles.primaryButtonDisabled,
              ]}
              onPress={onSavePassword}
              disabled={passwordChangeBusy}
            >
              <Text style={styles.primaryButtonText}>
                {passwordChangeBusy ? 'Updating password...' : 'Update password'}
              </Text>
            </Pressable>
          </View>
          {passwordChangeMessage ? (
            <StatusBanner tone={passwordChangeTone} text={passwordChangeMessage} />
          ) : null}
          <Text style={styles.settingDetail}>
            Locked out or missing the current password? Use the secure reset email instead.
          </Text>
          <Pressable
            style={[
              styles.secondaryButtonWide,
              (passwordResetBusy || !accountEmail) && styles.primaryButtonDisabled,
            ]}
            onPress={onSendPasswordResetEmail}
            disabled={passwordResetBusy || !accountEmail}
          >
            <Text style={styles.secondaryButtonText}>
              {passwordResetBusy ? 'Sending reset email...' : 'Change password'}
            </Text>
          </Pressable>
          {passwordResetMessage ? (
            <StatusBanner tone={passwordResetTone} text={passwordResetMessage} />
          ) : null}
        </View>

        <View style={styles.settingDivider} />

        <View style={styles.settingRowStack}>
          <Text style={styles.settingTitle}>Sign-in integrations</Text>
          <Text style={styles.settingDetail}>
            {accountEmail
              ? `Signed in as ${accountEmail}. Add more sign-in methods here so the same Supabase-backed account works with Google or Microsoft too.`
              : 'Signed in to your Study Planner account.'}
          </Text>
          <View style={styles.featurePillRow}>
            {connectedIntegrations.length > 0 ? (
              connectedIntegrations.map((integration) => (
                <FeaturePill key={integration} text={describeConnectedIntegration(integration)} />
              ))
            ) : (
              <FeaturePill text="No social sign-in providers connected" />
            )}
          </View>
          {availableIntegrationProviders.length > 0 ? (
            <View style={styles.actionRow}>
              {availableIntegrationProviders.map((provider) => (
                <Pressable
                  key={provider}
                  style={[
                    styles.secondaryButtonWide,
                    integrationBusyProvider !== null && styles.primaryButtonDisabled,
                  ]}
                  onPress={() => onLinkIntegration(provider)}
                  disabled={integrationBusyProvider !== null}
                >
                  <Text style={styles.secondaryButtonText}>
                    {integrationBusyProvider === provider
                      ? `Connecting ${describeSocialProvider(provider)}...`
                      : `Connect ${describeSocialProvider(provider)}`}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : (
            <FeaturePill text="Google and Microsoft are already available on this account" />
          )}
          {integrationMessage ? (
            <StatusBanner tone={integrationMessageTone} text={integrationMessage} />
          ) : null}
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
          <Text style={styles.settingTitle}>Sync freshness</Text>
          <Text style={styles.settingDetail}>{describeFreshness(syncFreshness)}</Text>
          <Text style={styles.settingDetail}>
            {lastSyncAt ? `Last sync: ${formatTimestamp(lastSyncAt)}` : 'No sync yet'}
          </Text>
        </View>
      </View>

      <View style={styles.actionRow}>
        <Pressable style={styles.primaryButtonInline} onPress={onOpenCanvasTab}>
          <Text style={styles.primaryButtonText}>Open Canvas tab</Text>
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

function CanvasSettingsScreen({
  canvasDomain,
  canvasDomainInput,
  canvasApiAccessKey,
  calendarFeedUrl,
  showBackupOptions,
  calendarConnectionMode,
  syncFreshness,
  lastSyncAt,
  calendarState,
  calendarMessage,
  calendarEvents,
  dataMode,
  manualAssignments,
  manualDraft,
  manualMessage,
  pasteImportText,
  pasteImportMessage,
  onCanvasDomainChange,
  onCanvasApiAccessKeyChange,
  onConnectApi,
  onToggleBackupOptions,
  onOpenCalendarBackup,
  onManualDraftChange,
  onAddManualAssignment,
  onDeleteManualAssignment,
  onPasteImportTextChange,
  onPasteImport,
  onStartManualMode,
  onRefresh,
}: {
  canvasDomain: string;
  canvasDomainInput: string;
  canvasApiAccessKey: string;
  calendarFeedUrl: string;
  showBackupOptions: boolean;
  calendarConnectionMode: CalendarConnectionMode;
  syncFreshness: ReturnType<typeof createStudyPlannerSnapshot>['meta']['syncFreshness'];
  lastSyncAt: string | null;
  calendarState: 'idle' | 'loading' | 'ready' | 'error';
  calendarMessage: string;
  calendarEvents: CalendarEvent[];
  dataMode: DataMode;
  manualAssignments: StudyPlannerAssignment[];
  manualDraft: ManualAssignmentDraft;
  manualMessage: string;
  pasteImportText: string;
  pasteImportMessage: string;
  onCanvasDomainChange: (value: string) => void;
  onCanvasApiAccessKeyChange: (value: string) => void;
  onConnectApi: () => void;
  onToggleBackupOptions: () => void;
  onOpenCalendarBackup: () => void;
  onManualDraftChange: <K extends keyof ManualAssignmentDraft>(
    key: K,
    value: ManualAssignmentDraft[K],
  ) => void;
  onAddManualAssignment: () => void;
  onDeleteManualAssignment: (assignmentId: string) => void;
  onPasteImportTextChange: (value: string) => void;
  onPasteImport: () => void;
  onStartManualMode: () => void;
  onRefresh: () => void;
}) {
  const { width } = useWindowDimensions();
  const isCompactPhone = width <= 390;
  const domainHint = canvasDomain.trim() || 'school.instructure.com';
  const canAttemptApiConnect = (canvasDomainInput.trim() || canvasDomain.trim()).length > 0
    && canvasApiAccessKey.trim().length > 0;

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.appContent}
    >
      <PlannerHeader
        title="Canvas"
        eyebrow="Connection methods"
        detail="Everything about API sync, calendar feeds, paste import, and manual entry lives here."
      />

      <View style={styles.heroCard}>
        <Text style={styles.eyebrow}>CANVAS CONTROL</Text>
        <Text style={styles.heroTitle}>Choose the strongest lane, then keep backups close.</Text>
        <Text style={styles.heroBody}>
          This tab keeps the primary API connection, the .ics backup, and manual fallbacks
          in one place so account settings stay clean.
        </Text>
        <View style={styles.featurePillRow}>
          <FeaturePill text={describeFreshness(syncFreshness)} />
          <FeaturePill text={describeCanvasStatus(dataMode, calendarConnectionMode, calendarFeedUrl, canvasDomain)} />
        </View>
      </View>

      <View style={styles.panelCard}>
        <View style={styles.settingRowStack}>
          <Text style={styles.settingTitle}>Current Canvas status</Text>
          <Text style={styles.settingDetail}>
            API access: {dataMode === 'live' ? 'Connected' : 'Not active'}
          </Text>
          <Text style={styles.settingDetail}>
            Calendar feed: {hasCalendarConfig(calendarFeedUrl) ? 'Saved' : 'Not saved'}
          </Text>
          <Text style={styles.settingDetail}>
            Manual assignments: {manualAssignments.length > 0 ? `${manualAssignments.length} saved` : 'None yet'}
          </Text>
          <Text style={styles.settingDetail}>
            {lastSyncAt ? `Last sync: ${formatTimestamp(lastSyncAt)}` : 'No sync yet'}
          </Text>
        </View>

        <View style={styles.settingDivider} />

        <View style={styles.settingRowStack}>
          <Text style={styles.settingTitle}>Canvas API access</Text>
          <Text style={styles.settingDetail}>
            {dataMode === 'live'
              ? 'This is your strongest sync lane. Reconnect only when your token changes.'
              : 'Paste your Canvas domain and API access key to activate the strongest sync path.'}
          </Text>
          <TextInput
            value={canvasDomainInput}
            onChangeText={onCanvasDomainChange}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="Enter Canvas domain"
            placeholderTextColor="#8C7A69"
            style={styles.input}
          />
          <Text style={styles.fieldContextText}>
            {canvasDomain.trim()
              ? `Current domain: ${canvasDomain}`
              : `Example domain: ${domainHint}`}
          </Text>
          <TextInput
            value={canvasApiAccessKey}
            onChangeText={onCanvasApiAccessKeyChange}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
            textContentType="password"
            placeholder="Paste your Canvas access token"
            placeholderTextColor="#8C7A69"
            style={styles.input}
          />
          <View style={styles.actionRow}>
            <Pressable
              style={[
                styles.primaryButtonInline,
                !canAttemptApiConnect && styles.primaryButtonDisabled,
              ]}
              onPress={onConnectApi}
              disabled={!canAttemptApiConnect}
            >
              <Text style={styles.primaryButtonText}>
                {dataMode === 'live' ? 'Reconnect Canvas API' : 'Connect Canvas API'}
              </Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.settingDivider} />

        <View style={styles.settingRowStack}>
          <Text style={styles.settingTitle}>Backup lanes</Text>
          <Text style={styles.settingDetail}>
            Reveal calendar feed, paste import, and manual entry when your school blocks the API lane.
          </Text>
          <Pressable style={styles.inlineTextButton} onPress={onToggleBackupOptions}>
            <Text style={styles.inlineTextButtonText}>
              {showBackupOptions ? 'Hide backup connection options' : 'Show backup connection options'}
            </Text>
          </Pressable>
        </View>

        <View style={styles.settingDivider} />

        {showBackupOptions ? (
          <>
            <View style={styles.settingRowStack}>
              <Text style={styles.settingTitle}>Canvas .ics calendar feed</Text>
              <Text style={styles.settingDetail}>
                {hasCalendarConfig(calendarFeedUrl)
                  ? 'Calendar feed found. The app can load upcoming Canvas events.'
                  : 'Open the calendar feed setup screen to paste your .ics link.'}
              </Text>
              <Text style={styles.settingDetail}>
                {calendarState === 'ready'
                  ? `${calendarEvents.length} calendar items loaded`
                  : hasBackendConfig() && calendarFeedUrl
                    ? 'Calendar feed saved in Supabase. Connect or refresh to sync new items.'
                    : calendarMessage || 'No calendar feed loaded yet'}
              </Text>
              <Text style={styles.settingDetail}>
                {calendarConnectionMode === 'direct'
                  ? 'Direct device mode is active for this feed.'
                  : 'Feed dates are strong, but submission state still needs your confirmation.'}
              </Text>
              <Pressable style={styles.inlineTextButton} onPress={onOpenCalendarBackup}>
                <Text style={styles.inlineTextButtonText}>Open calendar feed setup</Text>
              </Pressable>
            </View>

            <View style={styles.settingDivider} />

            <View style={styles.settingRowStack}>
              <Text style={styles.settingTitle}>Paste assignments in bulk</Text>
              <Text style={styles.settingDetail}>
                Paste a copied Canvas list or assignment text block and Study Planner will turn it into fallback assignments.
              </Text>
              <TextInput
                value={pasteImportText}
                onChangeText={onPasteImportTextChange}
                placeholder={'Paste Canvas assignment text here\\n\\nExample:\\nEssay draft [English]\\nDue Apr 24 at 11:59 PM\\n25 points'}
                placeholderTextColor="#8C7A69"
                style={[styles.input, styles.multilineInput]}
                multiline
                textAlignVertical="top"
              />
              <View style={styles.actionRow}>
                <Pressable style={styles.primaryButtonInline} onPress={onPasteImport}>
                  <Text style={styles.primaryButtonText}>Import pasted assignments</Text>
                </Pressable>
              </View>
              {pasteImportMessage ? <Text style={styles.settingDetail}>{pasteImportMessage}</Text> : null}
            </View>

            <View style={styles.settingDivider} />

            <View style={styles.settingRowStack}>
              <Text style={styles.settingTitle}>Manual assignment entry</Text>
              <Text style={styles.settingDetail}>
                Add assignments one by one when you need the planner to work even without Canvas access.
              </Text>

              <TextInput
                value={manualDraft.courseName}
                onChangeText={(value) => onManualDraftChange('courseName', value)}
                placeholder="Class name"
                placeholderTextColor="#8C7A69"
                style={styles.input}
              />
              <TextInput
                value={manualDraft.title}
                onChangeText={(value) => onManualDraftChange('title', value)}
                placeholder="Assignment title"
                placeholderTextColor="#8C7A69"
                style={styles.input}
              />
              <TextInput
                value={manualDraft.dueAtInput}
                onChangeText={(value) => onManualDraftChange('dueAtInput', value)}
                placeholder="Due date like 2026-04-10 18:00"
                placeholderTextColor="#8C7A69"
                style={styles.input}
              />
              <TextInput
                value={manualDraft.pointsPossibleInput}
                onChangeText={(value) => onManualDraftChange('pointsPossibleInput', value)}
                placeholder="Points possible (optional)"
                placeholderTextColor="#8C7A69"
                style={styles.input}
                keyboardType="numeric"
              />

              <View style={styles.actionRow}>
                <Pressable style={styles.primaryButtonInline} onPress={onAddManualAssignment}>
                  <Text style={styles.primaryButtonText}>Add manual assignment</Text>
                </Pressable>
                <Pressable style={styles.secondaryButtonWide} onPress={onStartManualMode}>
                  <Text style={styles.secondaryButtonText}>Use manual mode</Text>
                </Pressable>
              </View>

              {manualMessage ? <Text style={styles.settingDetail}>{manualMessage}</Text> : null}

              {manualAssignments.length > 0 ? (
                <View style={styles.manualAssignmentList}>
                  {manualAssignments.map((assignment) => (
                    <View key={assignment.assignmentId} style={styles.manualAssignmentRow}>
                      <View style={styles.settingCopy}>
                        <Text style={styles.settingTitle}>{assignment.title}</Text>
                        <Text style={styles.settingDetail}>
                          {assignment.courseName} | {formatCalendarTime(assignment.dueAt)}
                        </Text>
                        <Text style={styles.settingDetail}>
                          {describeAssignmentSource(getAssignmentSourceType(assignment))} |{' '}
                          {describeConfidenceLevel(getAssignmentConfidenceLevel(assignment))}
                        </Text>
                      </View>
                      <Pressable
                        style={styles.secondaryButtonTight}
                        onPress={() => onDeleteManualAssignment(assignment.assignmentId)}
                      >
                        <Text style={styles.secondaryButtonText}>Delete</Text>
                      </Pressable>
                    </View>
                  ))}
                </View>
              ) : (
                <Text style={styles.settingDetail}>
                  No manual assignments yet. Add one above to activate the fallback flow.
                </Text>
              )}
            </View>
          </>
        ) : (
          <View style={styles.settingRowStack}>
            <Text style={styles.settingTitle}>Backup options are tucked away</Text>
            <Text style={styles.settingDetail}>
              Keep the API lane as your default. If you need a fallback later, reveal the .ics feed, paste import, and manual entry tools here.
            </Text>
          </View>
        )}
      </View>

      <Pressable style={styles.primaryButtonInline} onPress={onRefresh}>
        <Text style={styles.primaryButtonText}>Refresh Canvas now</Text>
      </Pressable>
    </ScrollView>
  );
}

function PasswordResetScreen({
  accountEmail,
  password,
  confirmPassword,
  message,
  messageTone,
  isBusy,
  onPasswordChange,
  onConfirmPasswordChange,
  onSubmit,
  onBack,
}: {
  accountEmail: string | null;
  password: string;
  confirmPassword: string;
  message: string;
  messageTone: 'info' | 'warning' | 'success';
  isBusy: boolean;
  onPasswordChange: (value: string) => void;
  onConfirmPasswordChange: (value: string) => void;
  onSubmit: () => void;
  onBack: () => void;
}) {
  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.content}
    >
      <HeaderBadge label="Password Reset" actionLabel="Back" onPress={onBack} />

      <View style={styles.heroCard}>
        <Text style={styles.eyebrow}>SECURE RESET</Text>
        <Text style={styles.heroTitle}>Choose a new password in the secure reset portal.</Text>
        <Text style={styles.heroBody}>
          This recovery link came from your email so Study Planner can verify it is really
          you before changing the password.
        </Text>

        <Text style={styles.settingDetail}>
          {accountEmail
            ? `Resetting the password for ${accountEmail}`
            : 'Resetting your Study Planner account password.'}
        </Text>

        <Text style={styles.inputLabel}>New password</Text>
        <TextInput
          value={password}
          onChangeText={onPasswordChange}
          secureTextEntry
          textContentType="newPassword"
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="At least 8 characters"
          placeholderTextColor="#8C7A69"
          style={styles.input}
          editable={!isBusy}
        />

        <Text style={styles.inputLabel}>Confirm new password</Text>
        <TextInput
          value={confirmPassword}
          onChangeText={onConfirmPasswordChange}
          secureTextEntry
          textContentType="newPassword"
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="Re-enter your new password"
          placeholderTextColor="#8C7A69"
          style={styles.input}
          editable={!isBusy}
        />

        {message ? <StatusBanner tone={messageTone} text={message} /> : null}

        <Pressable
          style={[styles.primaryButton, isBusy && styles.primaryButtonDisabled]}
          onPress={onSubmit}
          disabled={isBusy}
        >
          <Text style={styles.primaryButtonText}>
            {isBusy ? 'Updating password...' : 'Save new password'}
          </Text>
        </Pressable>
      </View>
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
      <View style={styles.headerBrand}>
        <Image source={BRAND_TILE} style={styles.headerBrandIcon} />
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
  eyebrow,
  detail,
}: {
  title: string;
  eyebrow: string;
  detail: string;
}) {
  return (
    <View style={styles.plannerHeader}>
      <View style={styles.plannerHeaderCopy}>
        <Text style={styles.plannerHeaderEyebrow}>{eyebrow}</Text>
        <Text style={styles.plannerHeaderTitle}>{title}</Text>
        <Text style={styles.plannerHeaderDetail}>{detail}</Text>
      </View>
      <View style={styles.plannerHeaderMark}>
        <Image source={BRAND_TILE} style={styles.plannerHeaderMarkImage} />
      </View>
    </View>
  );
}

function BrandLockup({
  subtitle,
  compact = false,
}: {
  subtitle?: string;
  compact?: boolean;
}) {
  return (
    <View style={[styles.brandLockup, compact && styles.brandLockupCompact]}>
      <Image source={BRAND_TILE} style={[styles.brandLockupIcon, compact && styles.brandLockupIconCompact]} />
      <View style={styles.brandLockupCopy}>
        <Text style={styles.brandLockupTitle}>StudyPlanner</Text>
        {subtitle ? <Text style={styles.brandLockupSubtitle}>{subtitle}</Text> : null}
      </View>
    </View>
  );
}

function TabGlyph({ name, active }: { name: TabGlyphName; active: boolean }) {
  const markStyle = active ? styles.tabGlyphMarkActive : styles.tabGlyphMark;
  const strokeStyle = active ? styles.tabGlyphStrokeActive : styles.tabGlyphStroke;

  if (name === 'today') {
    return (
      <View style={styles.tabGlyph}>
        <View style={[styles.tabGlyphCheckShort, markStyle]} />
        <View style={[styles.tabGlyphCheckLong, markStyle]} />
      </View>
    );
  }

  if (name === 'upcoming') {
    return (
      <View style={styles.tabGlyph}>
        <View style={[styles.tabGlyphCalendar, strokeStyle]}>
          <View style={[styles.tabGlyphCalendarTop, markStyle]} />
          <View style={styles.tabGlyphCalendarDots}>
            <View style={[styles.tabGlyphMiniDot, markStyle]} />
            <View style={[styles.tabGlyphMiniDot, markStyle]} />
          </View>
        </View>
      </View>
    );
  }

  if (name === 'reminders') {
    return (
      <View style={styles.tabGlyph}>
        <View style={[styles.tabGlyphBellBody, strokeStyle]} />
        <View style={[styles.tabGlyphBellBase, markStyle]} />
        <View style={[styles.tabGlyphBellClapper, markStyle]} />
      </View>
    );
  }

  if (name === 'canvas') {
    return (
      <View style={styles.tabGlyph}>
        <View style={[styles.tabGlyphCanvasRing, strokeStyle]} />
        <View style={[styles.tabGlyphCanvasNodeTop, markStyle]} />
        <View style={[styles.tabGlyphCanvasNodeBottom, markStyle]} />
      </View>
    );
  }

  return (
    <View style={styles.tabGlyph}>
      <View style={[styles.tabGlyphSliderLineTop, markStyle]} />
      <View style={[styles.tabGlyphSliderLineMiddle, markStyle]} />
      <View style={[styles.tabGlyphSliderLineBottom, markStyle]} />
      <View style={[styles.tabGlyphSliderKnobTop, active && styles.tabGlyphSliderKnobActive]} />
      <View style={[styles.tabGlyphSliderKnobMiddle, active && styles.tabGlyphSliderKnobActive]} />
      <View style={[styles.tabGlyphSliderKnobBottom, active && styles.tabGlyphSliderKnobActive]} />
    </View>
  );
}

function BottomTabBar({
  currentScreen,
  onNavigate,
}: {
  currentScreen: AppTabScreen;
  onNavigate: (screen: AppTabScreen) => void;
}) {
  return (
    <View style={styles.bottomTabShell}>
      <View style={styles.bottomTabBar}>
        {APP_TABS.map((tab) => {
          const isActive = tab.screen === currentScreen;

          return (
            <Pressable
              key={tab.screen}
              style={styles.bottomTabButton}
              onPress={() => onNavigate(tab.screen)}
              accessibilityRole="tab"
              accessibilityLabel={`${tab.label} tab`}
              accessibilityState={{ selected: isActive }}
              hitSlop={6}
            >
              <View style={[styles.bottomTabIconWrap, isActive && styles.bottomTabIconWrapActive]}>
                <TabGlyph name={tab.glyph} active={isActive} />
              </View>
              <Text
                style={[styles.bottomTabLabel, isActive && styles.bottomTabLabelActive]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.82}
              >
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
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
  const isCompact = Boolean(currentScreen);

  return (
    <View style={[styles.viewSwitcherCard, isCompact && styles.viewSwitcherCardCompact]}>
      <View style={[styles.viewSwitcherRail, isCompact && styles.viewSwitcherRailCompact]} />
      {SECTION_TABS.map((tab) => {
        const isActive = currentScreen ? tab.screen === currentScreen : false;

        return (
          <Pressable
            key={tab.screen}
            style={[
              styles.viewSwitchItem,
              isCompact && styles.viewSwitchItemCompact,
              isActive && styles.viewSwitchItemActive,
            ]}
            onPress={() => onNavigate(tab.screen)}
          >
            <View style={[styles.viewSwitchDot, isActive && styles.viewSwitchDotActive]} />
            <View style={styles.viewSwitchCopy}>
              <Text
                style={[styles.viewSwitchTitle, isActive && styles.viewSwitchTitleActive]}
              >
                {tab.label}
              </Text>
              {isCompact ? (
                <Text
                  style={[styles.viewSwitchKicker, isActive && styles.viewSwitchDetailActive]}
                >
                  {tab.kicker}
                </Text>
              ) : (
                <Text
                  style={[styles.viewSwitchDetail, isActive && styles.viewSwitchDetailActive]}
                >
                  {tab.homeDescription}
                </Text>
              )}
            </View>
            <Text style={[styles.viewSwitchAction, isActive && styles.viewSwitchActionActive]}>
              {isActive ? 'Now' : 'Go'}
            </Text>
          </Pressable>
        );
      })}
    </View>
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

function RecommendationInsightCard({
  rank,
  title,
  detail,
  body,
}: {
  rank: number;
  title: string;
  detail: string;
  body: string;
}) {
  return (
    <View style={styles.recommendationInsightCard}>
      <View style={styles.recommendationRank}>
        <Text style={styles.recommendationRankText}>{rank}</Text>
      </View>
      <View style={styles.recommendationCopy}>
        <Text style={styles.recommendationTitle}>{title}</Text>
        <Text style={styles.recommendationDetail}>{detail}</Text>
        <Text style={styles.recommendationBody}>{body}</Text>
      </View>
    </View>
  );
}

function CustomReminderCard({
  reminder,
  onDelete,
}: {
  reminder: CustomReminder;
  onDelete: () => void;
}) {
  return (
    <View style={styles.customReminderCard}>
      <View style={styles.recommendationCopy}>
        <Text style={styles.recommendationTitle}>{reminder.title}</Text>
        <Text style={styles.recommendationDetail}>
          Remind me {formatCalendarTime(reminder.remindAt)}
        </Text>
      </View>
      <Pressable style={styles.secondaryButtonTight} onPress={onDelete}>
        <Text style={styles.secondaryButtonText}>Delete</Text>
      </Pressable>
    </View>
  );
}

function UpcomingItemCard({
  title,
  subtitle,
  dueText,
  linkUrl,
}: {
  title: string;
  subtitle: string;
  dueText: string;
  linkUrl?: string | null;
}) {
  const canOpenLink = isSafeExternalLink(linkUrl);

  return (
    <View style={styles.upcomingItemCard}>
      <Text style={styles.upcomingItemTitle}>{title}</Text>
      <Text style={styles.upcomingItemSubtitle}>{subtitle}</Text>
      <Text style={styles.upcomingItemTime}>{dueText}</Text>
      {canOpenLink ? (
        <Pressable
          style={styles.inlineTextButton}
          onPress={() => {
            void openCanvasLink(linkUrl);
          }}
        >
          <Text style={styles.inlineTextButtonText}>Open in Canvas</Text>
        </Pressable>
      ) : null}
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

function CanvasTutorialCard({
  number,
  label,
  detail,
  imageSource,
  compact = false,
}: {
  number: number;
  label: string;
  detail: string;
  imageSource: any;
  compact?: boolean;
}) {
  return (
    <View style={[styles.canvasTutorialCard, compact && styles.canvasTutorialCardCompact]}>
      <View style={[styles.canvasTutorialMedia, compact && styles.canvasTutorialMediaCompact]}>
        <Image
          source={imageSource}
          style={[styles.canvasTutorialImage, compact && styles.canvasTutorialImageCompact]}
          resizeMode="contain"
        />
      </View>
      <View style={[styles.canvasTutorialCopy, compact && styles.canvasTutorialCopyCompact]}>
        <Text style={styles.canvasTutorialStep}>Step {number}</Text>
        <Text style={[styles.canvasTutorialTitle, compact && styles.canvasTutorialTitleCompact]}>
          {label}
        </Text>
        <Text style={[styles.canvasTutorialDetail, compact && styles.canvasTutorialDetailCompact]}>
          {detail}
        </Text>
      </View>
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

function ContextPill({ text }: { text: string }) {
  return (
    <View style={styles.contextPill}>
      <Text style={styles.contextPillText}>{text}</Text>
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
  const confidenceLabel = describeConfidenceLevel(getAssignmentConfidenceLevel(task));
  const sourceLabel = describeAssignmentSource(getAssignmentSourceType(task));
  const confirmationCopy = buildTaskConfirmationCopy(task);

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
        <View style={styles.taskBadgeRow}>
          <ContextPill text={confidenceLabel} />
          <ContextPill text={sourceLabel} />
        </View>
        <Text style={styles.taskTitle}>{task.title}</Text>
        <Text style={styles.taskReason}>{task.explanation}</Text>
        <Text style={styles.taskSubReason}>
          {formatAssignmentState(task.assignmentState)} | {confirmationCopy}
        </Text>

        <View style={styles.taskButtons}>
          <Pressable style={styles.mutedButton} onPress={onDone}>
            <Text style={styles.mutedButtonText}>{getPrimaryOverrideLabel(task)}</Text>
          </Pressable>
          <Pressable
            style={[styles.mutedButton, styles.mutedButtonAlt]}
            onPress={onSubmitted}
          >
            <Text style={styles.mutedButtonText}>{getSecondaryOverrideLabel(task)}</Text>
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
  onOpenCanvas,
}: {
  task: RankedAssignment;
  onClose: () => void;
  onDone: () => void;
  onSubmitted: () => void;
  onOpenCanvas: () => void;
}) {
  const canOpenCanvas = isSafeExternalLink(task.canvasUrl);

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
      <Text style={styles.detailSubBody}>
        Source: {describeAssignmentSource(getAssignmentSourceType(task))} |{' '}
        {describeConfidenceLevel(getAssignmentConfidenceLevel(task))}
      </Text>
      <Text style={styles.detailSubBody}>{buildTaskConfirmationCopy(task)}</Text>

      <View style={styles.taskButtons}>
        <Pressable style={styles.primaryButtonTight} onPress={onDone}>
          <Text style={styles.primaryButtonText}>{getPrimaryOverrideLabel(task)}</Text>
        </Pressable>
        <Pressable style={styles.secondaryButtonTight} onPress={onSubmitted}>
          <Text style={styles.secondaryButtonText}>{getSecondaryOverrideLabel(task)}</Text>
        </Pressable>
        {canOpenCanvas ? (
          <Pressable style={styles.secondaryButtonTight} onPress={onOpenCanvas}>
            <Text style={styles.secondaryButtonText}>Open in Canvas</Text>
          </Pressable>
        ) : null}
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
    url: assignment.canvasUrl ?? null,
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
      sourceType: 'calendar_feed',
      confidenceLevel: 'medium',
      canvasUrl: event.url,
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
      sourceType: assignment.sourceType,
      confidenceLevel: assignment.confidenceLevel,
      canvasUrl: assignment.canvasUrl ?? null,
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

function parseManualDueAtInput(value: string) {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${trimmed}T23:59:00`;
  }

  if (/^\d{4}-\d{2}-\d{2}\s+\d{1,2}:\d{2}$/.test(trimmed)) {
    return trimmed.replace(/\s+/, 'T');
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return parsed.toISOString();
}

function parseManualPoints(value: string) {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function openCanvasLink(url: string | null) {
  if (!isSafeExternalLink(url)) {
    return;
  }

  await Linking.openURL(url);
}

async function registerForPushNotificationsAsync() {
  if (Platform.OS === 'web') {
    return null;
  }

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Default',
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }

  let permissions = await Notifications.getPermissionsAsync();
  let isGranted = isNotificationPermissionGranted(permissions);

  if (!isGranted) {
    permissions = await Notifications.requestPermissionsAsync();
    isGranted = isNotificationPermissionGranted(permissions);
  }

  if (!isGranted) {
    return null;
  }

  const projectId = Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId;
  const token = projectId
    ? await Notifications.getExpoPushTokenAsync({ projectId })
    : await Notifications.getExpoPushTokenAsync();

  return token.data;
}

function isNotificationPermissionGranted(
  permissions: Notifications.NotificationPermissionsStatus,
) {
  const iosStatus = permissions.ios?.status;

  return permissions.granted
    || iosStatus === Notifications.IosAuthorizationStatus.AUTHORIZED
    || iosStatus === Notifications.IosAuthorizationStatus.PROVISIONAL
    || iosStatus === Notifications.IosAuthorizationStatus.EPHEMERAL;
}

function isSafeExternalLink(url: string | null | undefined): url is string {
  if (!url) {
    return false;
  }

  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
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

function getAssignmentSourceType(
  task: Partial<
    Pick<
      StudyPlannerAssignment,
      'sourceType' | 'confidenceLevel' | 'submissionState' | 'canvasUrl'
    >
  >,
) {
  if (task.sourceType) {
    return task.sourceType;
  }

  if (task.confidenceLevel === 'high') {
    return 'canvas_api';
  }

  if (task.confidenceLevel === 'medium') {
    return 'calendar_feed';
  }

  if (
    task.canvasUrl
    && task.submissionState
    && task.submissionState !== 'unknown'
  ) {
    return 'canvas_api';
  }

  return 'manual';
}

function getAssignmentConfidenceLevel(task: Pick<StudyPlannerAssignment, 'confidenceLevel' | 'sourceType'>) {
  if (task.confidenceLevel) {
    return task.confidenceLevel;
  }

  return getAssignmentSourceType(task) === 'canvas_api'
    ? 'high'
    : getAssignmentSourceType(task) === 'calendar_feed'
      ? 'medium'
      : 'low';
}

function describeAssignmentSource(sourceType: StudyPlannerAssignment['sourceType']) {
  switch (sourceType) {
    case 'canvas_api':
      return 'Canvas API sync';
    case 'calendar_feed':
      return 'Canvas calendar feed';
    case 'paste_import':
      return 'Canvas paste import';
    case 'demo':
      return 'Demo preview';
    case 'manual':
    default:
      return 'Manual planner';
  }
}

function describeConfidenceLevel(level: StudyPlannerAssignment['confidenceLevel']) {
  switch (level) {
    case 'high':
      return 'High confidence';
    case 'medium':
      return 'Medium confidence';
    case 'low':
    default:
      return 'Low confidence';
  }
}

function describeModeSource(dataMode: DataMode, calendarConnectionMode: CalendarConnectionMode) {
  if (dataMode === 'live') {
    return 'Canvas API sync';
  }

  if (dataMode === 'calendar') {
    return calendarConnectionMode === 'direct'
      ? 'Canvas calendar feed | direct device mode'
      : 'Canvas calendar feed';
  }

  if (dataMode === 'manual') {
    return 'Manual planner fallback';
  }

  return 'Demo preview';
}

function describeModeConfidence(dataMode: DataMode, calendarConnectionMode: CalendarConnectionMode) {
  if (dataMode === 'live') {
    return 'Highest confidence | due dates and submission state come from Canvas';
  }

  if (dataMode === 'calendar') {
    return calendarConnectionMode === 'direct'
      ? 'Medium confidence | confirm submission state yourself'
      : 'Medium confidence | due dates are strongest';
  }

  if (dataMode === 'manual') {
    return 'Low confidence | built from your own entries';
  }

  return 'Low confidence | demo data only';
}

function describeConnectedIntegration(integration: ConnectedIntegration) {
  switch (integration) {
    case 'google':
      return 'Google connected';
    case 'microsoft':
      return 'Microsoft connected';
    case 'apple':
      return 'Apple connected';
    default:
      return 'Connected';
  }
}

function mapSocialProviderToIntegration(provider: SocialAuthProvider): ConnectedIntegration {
  switch (provider) {
    case 'google':
      return 'google';
    case 'azure':
      return 'microsoft';
    default:
      return 'apple';
  }
}

function describeSocialProvider(provider: SocialAuthProvider) {
  switch (provider) {
    case 'google':
      return 'Google';
    case 'azure':
      return 'Microsoft';
    default:
      return 'Apple';
  }
}

function describeCanvasStatus(
  dataMode: DataMode,
  calendarConnectionMode: CalendarConnectionMode,
  calendarFeedUrl: string,
  canvasDomain: string,
) {
  if (dataMode === 'live') {
    return canvasDomain ? `API live on ${canvasDomain}` : 'Canvas API live';
  }

  if (dataMode === 'calendar') {
    return calendarConnectionMode === 'direct'
      ? 'Calendar feed in direct mode'
      : 'Calendar feed saved';
  }

  if (dataMode === 'manual') {
    return 'Manual fallback active';
  }

  if (hasCalendarConfig(calendarFeedUrl)) {
    return 'Calendar feed ready';
  }

  return 'No Canvas connection yet';
}

function shouldPromptForConfirmation(
  task: Pick<StudyPlannerAssignment, 'sourceType' | 'manualOverrideState' | 'submissionState'>,
) {
  if (task.manualOverrideState === 'done' || task.manualOverrideState === 'already_submitted') {
    return false;
  }

  if (task.submissionState === 'submitted' || task.submissionState === 'graded') {
    return false;
  }

  return getAssignmentSourceType(task) !== 'canvas_api';
}

function buildTaskConfirmationCopy(
  task: Pick<
    RankedAssignment,
    'sourceType' | 'confidenceLevel' | 'manualOverrideState' | 'submissionState'
  >,
) {
  if (task.manualOverrideState === 'done') {
    return 'Confirmed by you as done.';
  }

  if (task.manualOverrideState === 'already_submitted') {
    return 'Confirmed by you as already submitted.';
  }

  if (getAssignmentSourceType(task) === 'canvas_api') {
    return 'Submission state is coming from the full Canvas sync.';
  }

  if (getAssignmentSourceType(task) === 'calendar_feed') {
    return 'Due dates are strong here, but submission status still needs your confirmation.';
  }

  if (getAssignmentSourceType(task) === 'paste_import') {
    return 'Imported from pasted Canvas text. Double-check details before trusting it fully.';
  }

  if (getAssignmentSourceType(task) === 'manual') {
    return 'You entered this manually, so your confirmation is the source of truth.';
  }

  if (getAssignmentSourceType(task) === 'demo') {
    return 'This is demo data for learning the flow, not a real school sync.';
  }

  return 'Study Planner still needs one more confirmation before it can fully trust this task.';
}

function buildOverrideSavedMessage(
  override: ManualOverrideState,
  mode: 'manual' | 'live' | 'calendar' | 'direct_calendar',
) {
  const action = override === 'already_submitted'
    ? 'Marked as already submitted'
    : 'Marked as done';

  if (mode === 'live') {
    return `${action}. Canvas-backed tasks will stay hidden on your next refresh too.`;
  }

  if (mode === 'calendar') {
    return `${action}. Your calendar-feed confirmation is saved in Study Planner.`;
  }

  if (mode === 'direct_calendar') {
    return `${action}. Direct calendar mode saved that confirmation on this device.`;
  }

  return `${action}. Your manual planner now reflects that confirmation.`;
}

function getPrimaryOverrideLabel(task: RankedAssignment) {
  return shouldPromptForConfirmation(task) ? 'Confirm done' : 'Mark done';
}

function getSecondaryOverrideLabel(task: RankedAssignment) {
  return shouldPromptForConfirmation(task) ? 'Confirm submitted' : 'Already submitted';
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
  launchScreen: {
    flex: 1,
    backgroundColor: '#21352C',
  },
  launchScreenContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  launchLogoWrap: {
    width: 160,
    height: 160,
    alignItems: 'center',
    justifyContent: 'center',
  },
  launchLogo: {
    width: 160,
    height: 160,
  },
  launchTitle: {
    marginTop: 20,
    color: '#FFFFFF',
    fontSize: 32,
    lineHeight: 36,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  launchTitlePlaceholder: {
    height: 56,
    marginTop: 20,
  },
  safeArea: {
    flex: 1,
    backgroundColor: '#F6F1E8',
  },
  appShell: {
    flex: 1,
  },
  appShellContent: {
    flex: 1,
  },
  content: {
    width: SCREEN_CONTENT_WIDTH,
    maxWidth: SCREEN_CONTENT_MAX_WIDTH,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingBottom: 40,
    gap: 18,
  },
  contentCompact: {
    paddingHorizontal: 16,
    paddingBottom: 28,
    gap: 14,
  },
  appContent: {
    width: SCREEN_CONTENT_WIDTH,
    maxWidth: SCREEN_CONTENT_MAX_WIDTH,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 132,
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
  headerBrand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerBrandIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
  },
  plannerHeader: {
    marginTop: 8,
    marginBottom: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
  },
  plannerHeaderCopy: {
    flex: 1,
    gap: 4,
  },
  plannerHeaderEyebrow: {
    color: '#7C6A58',
    fontSize: 12,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    fontWeight: '700',
  },
  plannerHeaderTitle: {
    color: '#17211B',
    fontSize: 30,
    lineHeight: 34,
    fontFamily: 'Georgia',
  },
  plannerHeaderDetail: {
    color: '#685B4E',
    fontSize: 14,
    lineHeight: 20,
    maxWidth: 260,
  },
  plannerHeaderMark: {
    width: 52,
    height: 52,
    borderRadius: 18,
    backgroundColor: '#FCFAF6',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#1A241F',
    shadowOpacity: 0.14,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
  plannerHeaderMarkImage: {
    width: 52,
    height: 52,
    borderRadius: 18,
  },
  brandLockup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginBottom: 18,
  },
  brandLockupCompact: {
    marginBottom: 14,
  },
  brandLockupIcon: {
    width: 72,
    height: 72,
    borderRadius: 22,
  },
  brandLockupIconCompact: {
    width: 56,
    height: 56,
    borderRadius: 18,
  },
  brandLockupCopy: {
    flex: 1,
    gap: 3,
  },
  brandLockupTitle: {
    color: '#1E2A24',
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.8,
  },
  brandLockupSubtitle: {
    color: '#6B5C4E',
    fontSize: 14,
    lineHeight: 20,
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
  heroCardCompact: {
    borderRadius: 24,
    padding: 18,
  },
  heroTitle: {
    marginTop: 8,
    color: '#162019',
    fontSize: 30,
    lineHeight: 36,
    fontFamily: 'Georgia',
  },
  heroTitleCompact: {
    fontSize: 26,
    lineHeight: 32,
  },
  heroBody: {
    marginTop: 12,
    color: '#5B5145',
    fontSize: 15,
    lineHeight: 24,
  },
  heroBodyCompact: {
    fontSize: 14,
    lineHeight: 22,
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
  contextPill: {
    backgroundColor: '#F3ECE2',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  contextPillText: {
    color: '#5E5145',
    fontSize: 11,
    lineHeight: 16,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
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
  socialAuthGroup: {
    marginTop: 18,
    gap: 10,
  },
  socialAuthButton: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#DDCFBE',
    backgroundColor: '#FFFDF8',
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 4,
  },
  socialAuthButtonApple: {
    backgroundColor: '#F4EEE5',
  },
  socialAuthButtonGoogle: {
    backgroundColor: '#F9F1E7',
  },
  socialAuthButtonMicrosoft: {
    backgroundColor: '#EEF2E8',
  },
  socialAuthButtonTitle: {
    color: '#1F2A24',
    fontSize: 15,
    fontWeight: '700',
  },
  socialAuthButtonDetail: {
    color: '#6B5C4E',
    fontSize: 13,
    lineHeight: 19,
  },
  authDividerText: {
    marginTop: 16,
    color: '#7C6A58',
    fontSize: 12,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    fontWeight: '700',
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
  inputRequirementText: {
    marginTop: 10,
    color: '#8A5B22',
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  fieldContextText: {
    marginTop: 8,
    color: '#7C6A58',
    fontSize: 12,
    lineHeight: 18,
    fontWeight: '600',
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
  inputCompact: {
    paddingHorizontal: 14,
    paddingVertical: 13,
    fontSize: 14,
  },
  multilineInput: {
    minHeight: 140,
  },
  lowStressCard: {
    marginTop: 18,
    backgroundColor: '#F3ECE2',
    borderRadius: 18,
    padding: 16,
    gap: 6,
  },
  lowStressCardCompact: {
    marginTop: 14,
    borderRadius: 16,
    padding: 14,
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
  featurePillRow: {
    marginTop: 14,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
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
    paddingVertical: 12,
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
  recommendationStack: {
    gap: 12,
  },
  recommendationInsightCard: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: '#F3ECE2',
    borderRadius: 16,
    padding: 14,
  },
  recommendationRank: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#21352C',
  },
  recommendationRankText: {
    color: '#F9F3EA',
    fontSize: 14,
    fontWeight: '800',
  },
  recommendationCopy: {
    flex: 1,
    gap: 4,
  },
  recommendationTitle: {
    color: '#1A241E',
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
  },
  recommendationDetail: {
    color: '#877664',
    fontSize: 11,
    lineHeight: 16,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  recommendationBody: {
    color: '#645749',
    fontSize: 13,
    lineHeight: 19,
  },
  customReminderForm: {
    gap: 10,
  },
  customReminderCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#F3ECE2',
    borderRadius: 16,
    padding: 14,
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
  viewSwitcherCard: {
    position: 'relative',
    backgroundColor: '#FCFAF6',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#E7DDCF',
    padding: 8,
    gap: 4,
    overflow: 'hidden',
  },
  viewSwitcherCardCompact: {
    borderRadius: 18,
    padding: 6,
    gap: 2,
  },
  viewSwitcherRail: {
    position: 'absolute',
    left: 22,
    top: 20,
    bottom: 20,
    width: 3,
    borderRadius: 3,
    backgroundColor: '#D8C9B7',
  },
  viewSwitcherRailCompact: {
    left: 19,
    top: 16,
    bottom: 16,
  },
  viewSwitchItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 12,
    minHeight: 74,
  },
  viewSwitchItemCompact: {
    minHeight: 50,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 14,
  },
  viewSwitchItemActive: {
    backgroundColor: '#21352C',
  },
  viewSwitchDot: {
    width: 18,
    height: 18,
    borderRadius: 999,
    borderWidth: 3,
    borderColor: '#FCFAF6',
    backgroundColor: '#BFAE99',
    shadowColor: '#2F2218',
    shadowOpacity: 0.12,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  viewSwitchDotActive: {
    backgroundColor: '#F6E6C8',
    borderColor: '#21352C',
  },
  viewSwitchCopy: {
    flex: 1,
    gap: 3,
  },
  viewSwitchTitle: {
    color: '#1C251F',
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
  },
  viewSwitchTitleActive: {
    color: '#FCFAF6',
  },
  viewSwitchDetail: {
    color: '#6B5C4E',
    fontSize: 12,
    lineHeight: 17,
  },
  viewSwitchKicker: {
    color: '#877664',
    fontSize: 10,
    lineHeight: 13,
    fontWeight: '800',
    letterSpacing: 0.7,
    textTransform: 'uppercase',
  },
  viewSwitchDetailActive: {
    color: '#EADFCC',
  },
  viewSwitchAction: {
    color: '#877664',
    fontSize: 11,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  viewSwitchActionActive: {
    color: '#F6E6C8',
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
  taskBadgeRow: {
    marginTop: 2,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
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
  mutedButtonCanvas: {
    backgroundColor: '#E5EDF6',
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
  canvasTutorialCard: {
    backgroundColor: '#FCFAF6',
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#E7DDCF',
  },
  canvasTutorialCardCompact: {
    borderRadius: 16,
  },
  canvasTutorialMedia: {
    padding: 12,
    backgroundColor: '#F5EEE4',
  },
  canvasTutorialMediaCompact: {
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  canvasTutorialImage: {
    width: '100%',
    aspectRatio: 16 / 9,
    alignSelf: 'center',
    backgroundColor: '#FFFDF8',
    borderRadius: 14,
  },
  canvasTutorialImageCompact: {
    width: '92%',
    aspectRatio: 16 / 9,
    borderRadius: 12,
  },
  canvasTutorialCopy: {
    padding: 14,
    gap: 6,
  },
  canvasTutorialCopyCompact: {
    padding: 12,
    gap: 4,
  },
  canvasTutorialStep: {
    color: '#877664',
    fontSize: 11,
    textTransform: 'uppercase',
    fontWeight: '700',
  },
  canvasTutorialTitle: {
    color: '#1C251F',
    fontSize: 18,
    lineHeight: 24,
    fontFamily: 'Georgia',
  },
  canvasTutorialTitleCompact: {
    fontSize: 16,
    lineHeight: 22,
  },
  canvasTutorialDetail: {
    color: '#645749',
    fontSize: 14,
    lineHeight: 21,
  },
  canvasTutorialDetailCompact: {
    fontSize: 13,
    lineHeight: 19,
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
  manualAssignmentList: {
    gap: 10,
    marginTop: 4,
  },
  manualAssignmentRow: {
    backgroundColor: '#F3ECE2',
    borderRadius: 18,
    padding: 14,
    gap: 10,
  },
  tabGlyph: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabGlyphMark: {
    backgroundColor: '#7A6856',
  },
  tabGlyphMarkActive: {
    backgroundColor: '#FCFAF6',
  },
  tabGlyphStroke: {
    borderColor: '#7A6856',
  },
  tabGlyphStrokeActive: {
    borderColor: '#FCFAF6',
  },
  tabGlyphCheckShort: {
    position: 'absolute',
    left: 5,
    top: 12,
    width: 8,
    height: 3,
    borderRadius: 999,
    transform: [{ rotate: '45deg' }],
  },
  tabGlyphCheckLong: {
    position: 'absolute',
    left: 10,
    top: 9,
    width: 13,
    height: 3,
    borderRadius: 999,
    transform: [{ rotate: '-45deg' }],
  },
  tabGlyphCalendar: {
    width: 18,
    height: 18,
    borderRadius: 5,
    borderWidth: 2,
    overflow: 'hidden',
  },
  tabGlyphCalendarTop: {
    height: 5,
    width: '100%',
  },
  tabGlyphCalendarDots: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 4,
    paddingTop: 4,
  },
  tabGlyphMiniDot: {
    width: 3,
    height: 3,
    borderRadius: 999,
  },
  tabGlyphBellBody: {
    position: 'absolute',
    top: 5,
    width: 15,
    height: 13,
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
    borderWidth: 2,
    borderBottomWidth: 0,
  },
  tabGlyphBellBase: {
    position: 'absolute',
    top: 17,
    width: 18,
    height: 3,
    borderRadius: 999,
  },
  tabGlyphBellClapper: {
    position: 'absolute',
    top: 20,
    width: 5,
    height: 3,
    borderRadius: 999,
  },
  tabGlyphCanvasRing: {
    width: 17,
    height: 17,
    borderRadius: 999,
    borderWidth: 2,
  },
  tabGlyphCanvasNodeTop: {
    position: 'absolute',
    top: 2,
    right: 2,
    width: 6,
    height: 6,
    borderRadius: 999,
  },
  tabGlyphCanvasNodeBottom: {
    position: 'absolute',
    left: 3,
    bottom: 3,
    width: 5,
    height: 5,
    borderRadius: 999,
  },
  tabGlyphSliderLineTop: {
    position: 'absolute',
    left: 3,
    top: 5,
    width: 18,
    height: 2,
    borderRadius: 999,
  },
  tabGlyphSliderLineMiddle: {
    position: 'absolute',
    left: 3,
    top: 11,
    width: 18,
    height: 2,
    borderRadius: 999,
  },
  tabGlyphSliderLineBottom: {
    position: 'absolute',
    left: 3,
    top: 17,
    width: 18,
    height: 2,
    borderRadius: 999,
  },
  tabGlyphSliderKnobTop: {
    position: 'absolute',
    top: 3,
    left: 7,
    width: 6,
    height: 6,
    borderRadius: 999,
    backgroundColor: '#7A6856',
  },
  tabGlyphSliderKnobMiddle: {
    position: 'absolute',
    top: 9,
    right: 5,
    width: 6,
    height: 6,
    borderRadius: 999,
    backgroundColor: '#7A6856',
  },
  tabGlyphSliderKnobBottom: {
    position: 'absolute',
    top: 15,
    left: 11,
    width: 6,
    height: 6,
    borderRadius: 999,
    backgroundColor: '#7A6856',
  },
  tabGlyphSliderKnobActive: {
    backgroundColor: '#FCFAF6',
  },
  bottomTabShell: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 16,
  },
  bottomTabBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(252, 250, 246, 0.96)',
    borderRadius: 28,
    borderWidth: 1,
    borderColor: '#E7DDCF',
    paddingHorizontal: 8,
    paddingVertical: 10,
    shadowColor: '#352C22',
    shadowOpacity: 0.14,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 12 },
    elevation: 10,
  },
  bottomTabButton: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
  },
  bottomTabIconWrap: {
    width: 42,
    height: 42,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F2E9DD',
  },
  bottomTabIconWrapActive: {
    backgroundColor: '#21352C',
  },
  bottomTabLabel: {
    color: '#746555',
    fontSize: 11,
    fontWeight: '700',
  },
  bottomTabLabelActive: {
    color: '#1E2A23',
  },
});

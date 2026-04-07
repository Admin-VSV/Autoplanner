import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  ActivityIndicator,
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
  recentReminderHistory,
} from './studyplanner/fixtures';
import {
  connectCanvasAndSync,
  getStudentSession,
  hasBackendConfig,
  loadCalendarBackendSnapshot,
  loadBackendSnapshot,
  markCalendarAssignmentOverride,
  markAssignmentOverride,
  saveCalendarFeedAndSync,
  signInStudent,
  signOutStudent,
  signUpStudent,
  subscribeToStudentAuthChanges,
} from './lib/backend';
import {
  getDefaultCalendarFeedUrl,
  hasCalendarConfig,
  loadCalendarEvents,
  type CalendarEvent,
} from './lib/calendar';
import { createStudyPlannerSnapshot } from './studyplanner/service';
import type {
  ManualOverrideState,
  RankedAssignment,
  StudyPlannerAssignment,
} from './studyplanner/recommendation-engine';

type Screen = 'auth' | 'onboarding' | 'connect' | 'dashboard' | 'settings';
type SyncState = 'idle' | 'connecting' | 'syncing' | 'partial' | 'error';
type DataMode = 'demo' | 'calendar' | 'live';
type AuthMode = 'sign_in' | 'sign_up';
type AuthState = 'checking' | 'signed_out' | 'signed_in' | 'demo';
type CalendarConnectionMode = 'backend' | 'direct';

const INITIAL_ASSIGNMENTS = balancedStudentAssignments.map((assignment) => ({
  ...assignment,
}));

export default function App() {
  const [screen, setScreen] = useState<Screen>(hasBackendConfig() ? 'auth' : 'onboarding');
  const [canvasDomain, setCanvasDomain] = useState('school.instructure.com');
  const [studentName, setStudentName] = useState('Vikram');
  const [authState, setAuthState] = useState<AuthState>(hasBackendConfig() ? 'checking' : 'demo');
  const [authMode, setAuthMode] = useState<AuthMode>('sign_up');
  const [authSession, setAuthSession] = useState<Session | null>(null);
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authConfirmPassword, setAuthConfirmPassword] = useState('');
  const [authMessage, setAuthMessage] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [assignments, setAssignments] = useState<StudyPlannerAssignment[]>([]);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [syncState, setSyncState] = useState<SyncState>('idle');
  const [syncMessage, setSyncMessage] = useState('');
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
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

  function resetStudentWorkspace() {
    setAssignments([]);
    setLastSyncAt(null);
    setSyncState('idle');
    setSyncMessage('');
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
      reminderHistory: recentReminderHistory,
      dailyPushCount: 0,
      maxDailyPushes: notificationsEnabled ? 2 : 0,
    });
  }, [assignments, lastSyncAt, notificationsEnabled]);

  const selectedTask =
    snapshot.topThree.find((task) => task.assignmentId === selectedTaskId) ?? null;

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
        setScreen(existingSession ? 'onboarding' : 'auth');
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

      setAuthSession(session);
      setAuthState(session ? 'signed_in' : 'signed_out');

      if (session) {
        setAuthMessage('');
        setHasRestoredRemoteSource(false);
        if (screen === 'auth') {
          setScreen('onboarding');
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
            setScreen('dashboard');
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
            setScreen('dashboard');
          }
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
  }, [authState, hasRestoredRemoteSource]);

  useEffect(() => {
    if (!hasBackendConfig()) {
      setCalendarState('idle');
      setCalendarMessage('');
      return;
    }
  }, [calendarFeedUrl]);

  async function handleAuthSubmit() {
    if (!hasBackendConfig()) {
      setAuthMessage('Add the Supabase URL and anon key before using account mode.');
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
      setAuthMessage('Welcome back. Let’s get your setup ready.');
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
    setScreen('dashboard');
  }

  async function handleCanvasConnect() {
    const trimmedDomain = canvasDomain.trim();
    const trimmedCalendarFeedUrl = calendarFeedUrl.trim();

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
            setScreen('dashboard');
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
        setScreen('dashboard');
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
      setScreen('dashboard');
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
          onNotificationsChange={setNotificationsEnabled}
          onBack={() => setScreen('dashboard')}
          onRefresh={handleRefresh}
          onSignOut={handleSignOut}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <View style={styles.backgroundOrbTop} />
      <View style={styles.backgroundOrbBottom} />
        <DashboardScreen
          studentName={studentName}
          snapshot={snapshot}
          syncState={syncState}
          syncMessage={syncMessage}
          dataMode={dataMode}
          calendarConnectionMode={calendarConnectionMode}
          calendarState={calendarState}
          calendarMessage={calendarMessage}
          calendarEvents={calendarEvents}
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
}) {
  const isBusy = syncState === 'connecting' || syncState === 'syncing';

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.content}
    >
      <HeaderBadge label="Canvas Setup" actionLabel="Back" onPress={onBack} />

      <View style={styles.heroCard}>
        <Text style={styles.eyebrow}>CONNECT CANVAS</Text>
        <Text style={styles.heroTitle}>Hi {studentName}, let&apos;s connect your Canvas calendar.</Text>
        <Text style={styles.heroBody}>
          Paste your personal Canvas calendar feed URL and Study Planner will connect
          it the best available way: hosted sync through Supabase when that is live,
          or direct device mode when you just need to keep moving.
        </Text>

        <Text style={styles.inputLabel}>Canvas calendar feed URL</Text>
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

function DashboardScreen({
  studentName,
  snapshot,
  syncState,
  syncMessage,
  dataMode,
  calendarConnectionMode,
  calendarState,
  calendarMessage,
  calendarEvents,
  selectedTask,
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
  calendarState: 'idle' | 'loading' | 'ready' | 'error';
  calendarMessage: string;
  calendarEvents: CalendarEvent[];
  selectedTask: RankedAssignment | null;
  onOpenTask: (assignmentId: string) => void;
  onCloseTask: () => void;
  onDone: (assignmentId: string) => void;
  onSubmitted: (assignmentId: string) => void;
  onRefresh: () => void;
  onOpenSettings: () => void;
}) {
  const classes = buildClassSummary(snapshot.rankedAssignments);
  const syncBanner = buildSyncBanner(snapshot.meta.syncFreshness, syncState, syncMessage);

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.content}
    >
      <HeaderBadge label="Today" actionLabel="Settings" onPress={onOpenSettings} />

      <View style={styles.heroCard}>
        <Text style={styles.eyebrow}>TOP 3 FOR {studentName.toUpperCase()}</Text>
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

        <View style={styles.heroActions}>
          <Pressable style={styles.primaryButtonInline} onPress={onRefresh}>
            <Text style={styles.primaryButtonText}>Refresh Canvas</Text>
          </Pressable>
          <Pressable style={styles.secondaryButton} onPress={onOpenSettings}>
            <Text style={styles.secondaryButtonText}>Settings</Text>
          </Pressable>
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
        />
      ) : null}

      <SectionTitle kicker="Classes" title="Fast signals without the clutter" />

      <View style={styles.classGrid}>
        {classes.map((item) => (
          <View key={item.name} style={styles.classCard}>
            <View style={[styles.classAccent, { backgroundColor: item.accent }]} />
            <Text style={styles.className}>{item.name}</Text>
            <Text style={styles.classGrade}>{item.count}</Text>
            <Text style={styles.classNote}>{item.note}</Text>
          </View>
        ))}
      </View>

      <SectionTitle kicker="Reminders" title="Useful nudges, not notification spam" />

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
            No reminder should fire right now. That keeps the app quiet until it can
            be useful again.
          </Text>
        )}
      </View>

      <SectionTitle kicker="Calendar" title="Upcoming items from your Canvas feed" />

      <View style={styles.panelCard}>
        {calendarState === 'loading' ? (
          <Text style={styles.reminderEmpty}>{calendarMessage}</Text>
        ) : calendarState === 'error' ? (
          <Text style={styles.settingsWarning}>{calendarMessage}</Text>
        ) : calendarEvents.length > 0 ? (
          calendarEvents.map((event) => (
            <View key={event.id} style={styles.calendarRow}>
              <Text style={styles.calendarTitle}>{event.title}</Text>
              <Text style={styles.calendarTime}>{formatCalendarTime(event.startsAt)}</Text>
              {event.description ? (
                <Text style={styles.calendarDescription} numberOfLines={2}>
                  {event.description}
                </Text>
              ) : null}
            </View>
          ))
        ) : (
          <Text style={styles.reminderEmpty}>
            Add your Canvas calendar feed URL in setup or settings to surface dates
            here.
          </Text>
        )}
      </View>
    </ScrollView>
  );
}

function SettingsScreen({
  accountEmail,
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
  onNotificationsChange,
  onBack,
  onRefresh,
  onSignOut,
}: {
  accountEmail: string | null;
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
  onNotificationsChange: (value: boolean) => void;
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
        <Text style={styles.taskSubReason}>
          {formatAssignmentState(task.assignmentState)} | score {task.importanceScore}
        </Text>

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

function toneForBucket(bucket: RankedAssignment['bucket']) {
  if (bucket === 'quick_win') {
    return toneStyles.mint;
  }

  if (bucket === 'grade_boost') {
    return toneStyles.gold;
  }

  return toneStyles.rose;
}

function buildClassSummary(assignments: RankedAssignment[]) {
  const palette = ['#2F7F6D', '#C48A2C', '#B85C52', '#4D6BCB', '#7C5DA6'];
  const map = new Map<
    string,
    { name: string; count: string; note: string; accent: string }
  >();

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

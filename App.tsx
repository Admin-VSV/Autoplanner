import { StatusBar } from 'expo-status-bar';
import { useMemo, useState } from 'react';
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
import { createStudyPlannerSnapshot } from './studyplanner/service';
import type {
  ManualOverrideState,
  RankedAssignment,
  StudyPlannerAssignment,
} from './studyplanner/recommendation-engine';

type Screen = 'onboarding' | 'connect' | 'dashboard' | 'settings';
type SyncState = 'idle' | 'connecting' | 'syncing' | 'partial' | 'error';

const INITIAL_ASSIGNMENTS = balancedStudentAssignments.map((assignment) => ({
  ...assignment,
}));

export default function App() {
  const [screen, setScreen] = useState<Screen>('onboarding');
  const [canvasDomain, setCanvasDomain] = useState('school.instructure.com');
  const [studentName, setStudentName] = useState('Vikram');
  const [assignments, setAssignments] = useState<StudyPlannerAssignment[]>([]);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [syncState, setSyncState] = useState<SyncState>('idle');
  const [syncMessage, setSyncMessage] = useState('');
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);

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

  async function handleCanvasConnect() {
    if (!canvasDomain.trim()) {
      setSyncState('error');
      setSyncMessage('Enter your Canvas domain first so we know where to connect.');
      return;
    }

    setSyncState('connecting');
    setSyncMessage('Opening Canvas and securing your connection...');
    await delay(900);

    setSyncState('syncing');
    setSyncMessage('Syncing your classes and finding what matters first...');
    await delay(1200);

    setAssignments(INITIAL_ASSIGNMENTS.map((assignment) => ({ ...assignment })));
    setLastSyncAt(new Date().toISOString());
    setSyncState('partial');
    setSyncMessage(
      'Most of your classes are ready. A few smaller details may still be syncing.',
    );
    setScreen('dashboard');
  }

  async function handleRefresh() {
    setSyncState('syncing');
    setSyncMessage('Refreshing Canvas so your top 3 stays trustworthy...');
    await delay(900);
    setLastSyncAt(new Date().toISOString());
    setSyncState('idle');
    setSyncMessage('');
  }

  function updateOverride(assignmentId: string, override: ManualOverrideState) {
    setAssignments((current) =>
      current.map((assignment) =>
        assignment.assignmentId === assignmentId
          ? { ...assignment, manualOverrideState: override }
          : assignment,
      ),
    );

    setSelectedTaskId((current) => (current === assignmentId ? null : current));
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
          syncState={syncState}
          syncMessage={syncMessage}
          onCanvasDomainChange={setCanvasDomain}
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
          notificationsEnabled={notificationsEnabled}
          canvasDomain={canvasDomain}
          syncFreshness={snapshot.meta.syncFreshness}
          lastSyncAt={lastSyncAt}
          onNotificationsChange={setNotificationsEnabled}
          onBack={() => setScreen('dashboard')}
          onRefresh={handleRefresh}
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
        selectedTask={selectedTask}
        onOpenTask={setSelectedTaskId}
        onCloseTask={() => setSelectedTaskId(null)}
        onDone={(assignmentId) => updateOverride(assignmentId, 'done')}
        onSubmitted={(assignmentId) => updateOverride(assignmentId, 'already_submitted')}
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
      <HeaderBadge label="StudyPlanner" actionLabel="V1" />

      <View style={styles.heroCard}>
        <Text style={styles.eyebrow}>WELCOME</Text>
        <Text style={styles.heroTitle}>Never miss important assignments again.</Text>
        <Text style={styles.heroBody}>
          StudyPlanner turns Canvas into a calmer daily plan so students know what to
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

function ConnectCanvasScreen({
  studentName,
  canvasDomain,
  syncState,
  syncMessage,
  onCanvasDomainChange,
  onBack,
  onConnect,
}: {
  studentName: string;
  canvasDomain: string;
  syncState: SyncState;
  syncMessage: string;
  onCanvasDomainChange: (value: string) => void;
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
        <Text style={styles.heroTitle}>Hi {studentName}, let&apos;s pull in your classes.</Text>
        <Text style={styles.heroBody}>
          Enter your school&apos;s Canvas domain. After that, StudyPlanner can sync your
          assignments and show what matters most today.
        </Text>

        <Text style={styles.inputLabel}>Canvas domain</Text>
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
            1. You approve Canvas access. 2. We sync your classes. 3. You get a
            clean top-3 dashboard instead of a giant homework pile.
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
              ? 'Opening Canvas...'
              : syncState === 'syncing'
                ? 'Syncing classes...'
                : 'Connect Canvas'}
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
          StudyPlanner surfaces work that is urgent or meaningful so you can focus on
          the next best move instead of guessing.
        </Text>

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
    </ScrollView>
  );
}

function SettingsScreen({
  notificationsEnabled,
  canvasDomain,
  syncFreshness,
  lastSyncAt,
  onNotificationsChange,
  onBack,
  onRefresh,
}: {
  notificationsEnabled: boolean;
  canvasDomain: string;
  syncFreshness: ReturnType<typeof createStudyPlannerSnapshot>['meta']['syncFreshness'];
  lastSyncAt: string | null;
  onNotificationsChange: (value: boolean) => void;
  onBack: () => void;
  onRefresh: () => void;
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
          The frontend role includes settings and reminders UI. This screen keeps
          notifications understandable and sync status visible.
        </Text>
      </View>

      <View style={styles.panelCard}>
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
          <Text style={styles.settingTitle}>Connected Canvas domain</Text>
          <Text style={styles.settingDetail}>{canvasDomain}</Text>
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

      <Pressable style={styles.primaryButtonInline} onPress={onRefresh}>
        <Text style={styles.primaryButtonText}>Refresh Canvas now</Text>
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
});

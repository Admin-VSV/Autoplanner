import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { type Session } from "@supabase/supabase-js";

import { createStudyPilotSnapshot, type StudyPilotServiceResult } from "../../studypilot/service";
import type {
  ReminderCandidate,
  RankedAssignment,
  StudyPilotAssignment,
} from "../../studypilot/recommendation-engine";
import { SectionCard } from "./src/components/SectionCard";
import { TaskCard } from "./src/components/TaskCard";
import {
  connectCanvasWithPersonalToken,
  connectCanvas,
  loadConnectionStatus,
  loadDashboardAssignments,
  markAssignmentAlreadySubmitted,
  markAssignmentDone,
  runManualSync,
  signIn,
  signOut,
  signUp,
} from "./src/lib/api";
import {
  addManualAssignment,
  clearSourceAssignments,
  deleteManualAssignment,
  getAssignmentsForSource,
  importCalendarFeed,
  loadDemoPreset,
  loadLocalSourceState,
  saveImportedCalendar,
  setSelectedSource,
  updateLocalAssignmentOverride,
  updateManualAssignment,
  type DemoPreset,
  type LocalSourceState,
  type SourceMode,
} from "./src/lib/localSources";
import { buildSnapshot } from "./src/lib/recommendations";
import { hasSupabaseEnv, supabase } from "./src/lib/supabase";
import type { ConnectionStatus, DashboardAssignmentRecord } from "./src/lib/types";

const SOURCE_OPTIONS: Array<{ value: SourceMode; label: string }> = [
  { value: "canvas", label: "Canvas" },
  { value: "calendar", label: "Calendar Feed" },
  { value: "manual", label: "Manual" },
  { value: "demo", label: "Demo" },
];

const DEMO_PRESETS: Array<{ value: DemoPreset; label: string; detail: string }> = [
  {
    value: "balanced",
    label: "Balanced Week",
    detail: "A normal week with one urgent, one high-impact, and one quick-win task.",
  },
  {
    value: "overwhelmed",
    label: "Overwhelmed",
    detail: "A stressful week with missing work and stacked deadlines.",
  },
  {
    value: "mostly_done",
    label: "Mostly Done",
    detail: "A calmer snapshot where the app surfaces only the real next thing.",
  },
];

const EMPTY_LOCAL_STATE: LocalSourceState = {
  selectedSource: "canvas",
  demoPreset: "balanced",
  demoAssignments: [],
  manualAssignments: [],
  calendarAssignments: [],
  calendarImportedAt: null,
  calendarFeedHint: null,
  lastUpdatedAt: null,
};

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [booting, setBooting] = useState(true);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [canvasDomain, setCanvasDomain] = useState("");
  const [canvasAccessToken, setCanvasAccessToken] = useState("");
  const [calendarFeedInput, setCalendarFeedInput] = useState("");
  const [manualCourseName, setManualCourseName] = useState("");
  const [manualTitle, setManualTitle] = useState("");
  const [manualDueAt, setManualDueAt] = useState("");
  const [manualPoints, setManualPoints] = useState("");
  const [editingManualAssignmentId, setEditingManualAssignmentId] = useState<string | null>(null);
  const [assignments, setAssignments] = useState<DashboardAssignmentRecord[]>([]);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus | null>(null);
  const [localState, setLocalState] = useState<LocalSourceState>(EMPTY_LOCAL_STATE);

  useEffect(() => {
    let mounted = true;

    const boot = async () => {
      const [{ data }, nextLocalState] = await Promise.all([
        supabase.auth.getSession(),
        loadLocalSourceState(),
      ]);

      if (!mounted) {
        return;
      }

      setSession(data.session ?? null);
      setLocalState(nextLocalState);
      setBooting(false);
    };

    void boot();

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!session || localState.selectedSource !== "canvas") {
      if (!session) {
        setAssignments([]);
        setConnectionStatus(null);
      }
      return;
    }

    void refreshDashboard();
  }, [session, localState.selectedSource]);

  const activeLocalAssignments = useMemo(() => {
    return getAssignmentsForSource(localState, localState.selectedSource);
  }, [localState]);

  const snapshot = useMemo<StudyPilotServiceResult>(() => {
    if (localState.selectedSource === "canvas") {
      return buildSnapshot(assignments, connectionStatus?.last_synced_at ?? null);
    }

    return createStudyPilotSnapshot(activeLocalAssignments, {
      now: new Date(),
      lastSyncAt: localState.lastUpdatedAt,
      dailyPushCount: 0,
      maxDailyPushes: 2,
    });
  }, [
    activeLocalAssignments,
    assignments,
    connectionStatus?.last_synced_at,
    localState.lastUpdatedAt,
    localState.selectedSource,
  ]);

  async function refreshDashboard() {
    try {
      const [nextAssignments, nextConnectionStatus] = await Promise.all([
        loadDashboardAssignments(),
        loadConnectionStatus(),
      ]);

      setAssignments(nextAssignments);
      setConnectionStatus(nextConnectionStatus);
    } catch (error) {
      Alert.alert("Refresh failed", toMessage(error));
    }
  }

  async function handleAuth(mode: "sign_in" | "sign_up") {
    if (!hasSupabaseEnv()) {
      Alert.alert("Missing config", "Add Expo public Supabase env vars before signing in.");
      return;
    }

    try {
      setBusy(true);
      if (mode === "sign_in") {
        await signIn(email.trim(), password);
      } else {
        await signUp(email.trim(), password);
      }
    } catch (error) {
      Alert.alert(mode === "sign_in" ? "Sign in failed" : "Sign up failed", toMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleCanvasConnect() {
    try {
      setBusy(true);
      await connectCanvas(canvasDomain.trim());
      await refreshDashboard();
      Alert.alert("Canvas connected", "Your classes were connected and synced.");
    } catch (error) {
      Alert.alert("Canvas connection failed", toMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleManualSync() {
    try {
      setBusy(true);
      const result = await runManualSync();
      await refreshDashboard();

      if (result.status === "partial") {
        Alert.alert(
          "Mostly synced",
          "Most of your classes are ready. A few items are still syncing.",
        );
      } else {
        Alert.alert("Sync complete", "Your StudyPilot dashboard is fresh.");
      }
    } catch (error) {
      Alert.alert("Sync failed", toMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function handlePersonalTokenConnect() {
    try {
      setBusy(true);
      await connectCanvasWithPersonalToken(canvasDomain.trim(), canvasAccessToken.trim());
      await refreshDashboard();
      Alert.alert("Canvas connected", "Your personal token was validated and synced.");
    } catch (error) {
      Alert.alert("Personal token connect failed", toMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleSourceChange(nextSource: SourceMode) {
    try {
      setBusy(true);
      const nextState = await setSelectedSource(nextSource);
      setLocalState(nextState);
    } catch (error) {
      Alert.alert("Could not switch source", toMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleLoadDemoPreset(preset: DemoPreset) {
    try {
      setBusy(true);
      const nextState = await loadDemoPreset(preset);
      setLocalState(nextState);
    } catch (error) {
      Alert.alert("Demo mode failed", toMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleAddManualAssignment() {
    if (!manualCourseName.trim() || !manualTitle.trim()) {
      Alert.alert("Missing details", "Add both a course name and assignment title.");
      return;
    }

    const parsedPoints = manualPoints.trim() ? Number(manualPoints.trim()) : null;
    if (manualPoints.trim() && Number.isNaN(parsedPoints)) {
      Alert.alert("Bad points value", "Points possible must be a number or left blank.");
      return;
    }

    const parsedDueAt = normalizeManualDueAt(manualDueAt.trim());
    if (manualDueAt.trim() && !parsedDueAt) {
      Alert.alert(
        "Bad due date",
        "Use YYYY-MM-DD or YYYY-MM-DD HH:MM so StudyPilot can sort it correctly.",
      );
      return;
    }

    try {
      setBusy(true);
      const payload = {
        courseName: manualCourseName,
        title: manualTitle,
        dueAt: parsedDueAt,
        pointsPossible: parsedPoints,
      };
      const nextState = editingManualAssignmentId
        ? await updateManualAssignment(editingManualAssignmentId, payload)
        : await addManualAssignment(payload);
      setLocalState(nextState);
      cancelManualEdit();
    } catch (error) {
      Alert.alert("Could not save assignment", toMessage(error));
    } finally {
      setBusy(false);
    }
  }

  function startEditingManualAssignment(assignment: StudyPilotAssignment) {
    setEditingManualAssignmentId(assignment.assignmentId);
    setManualCourseName(assignment.courseName);
    setManualTitle(assignment.title);
    setManualDueAt(formatManualDueAt(assignment.dueAt));
    setManualPoints(assignment.pointsPossible === null ? "" : String(assignment.pointsPossible));
  }

  function cancelManualEdit() {
    setEditingManualAssignmentId(null);
    setManualCourseName("");
    setManualTitle("");
    setManualDueAt("");
    setManualPoints("");
  }

  async function handleDeleteManualAssignment(assignmentId: string) {
    try {
      setBusy(true);
      const nextState = await deleteManualAssignment(assignmentId);
      setLocalState(nextState);
      if (editingManualAssignmentId === assignmentId) {
        cancelManualEdit();
      }
    } catch (error) {
      Alert.alert("Could not delete assignment", toMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleImportCalendar() {
    try {
      setBusy(true);
      const result = await importCalendarFeed(calendarFeedInput);
      const nextState = await saveImportedCalendar(result);
      setLocalState(nextState);
      Alert.alert(
        "Calendar imported",
        `Imported ${result.assignments.length} assignments from your calendar feed.`,
      );
    } catch (error) {
      Alert.alert("Calendar import failed", toMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleClearSource(source: Extract<SourceMode, "manual" | "calendar">) {
    try {
      setBusy(true);
      const nextState = await clearSourceAssignments(source);
      setLocalState(nextState);
      if (source === "manual") {
        cancelManualEdit();
      }
    } catch (error) {
      Alert.alert("Could not clear source", toMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleOverride(assignmentId: string, type: "done" | "already_submitted") {
    try {
      setBusy(true);
      if (localState.selectedSource === "canvas") {
        if (type === "done") {
          await markAssignmentDone(assignmentId);
        } else {
          await markAssignmentAlreadySubmitted(assignmentId);
        }
        await refreshDashboard();
      } else {
        const nextState = await updateLocalAssignmentOverride(
          localState.selectedSource,
          assignmentId,
          type === "done" ? "done" : "already_submitted",
        );
        setLocalState(nextState);
      }
    } catch (error) {
      Alert.alert("Update failed", toMessage(error));
    } finally {
      setBusy(false);
    }
  }

  if (booting) {
    return (
      <SafeAreaView style={styles.loadingScreen}>
        <StatusBar barStyle="dark-content" />
        <ActivityIndicator size="large" color="#143c64" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar barStyle="dark-content" />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.hero}>
          <Text style={styles.kicker}>StudyPilot</Text>
          <Text style={styles.title}>Never miss the important stuff again.</Text>
          <Text style={styles.subtitle}>
            Schools block Canvas in different ways, so the app now supports four paths: Canvas
            sync, calendar-feed import, manual entry, and demo mode.
          </Text>
        </View>

        {!hasSupabaseEnv() ? (
          <SectionCard
            eyebrow="Setup"
            title="Missing Expo public env"
            detail="Add EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY before running the app."
            tone="warning"
          />
        ) : null}

        {!session ? (
          <View style={styles.panel}>
            <Text style={styles.panelTitle}>Sign in to start</Text>
            <TextInput
              style={styles.input}
              placeholder="Email"
              autoCapitalize="none"
              keyboardType="email-address"
              value={email}
              onChangeText={setEmail}
            />
            <TextInput
              style={styles.input}
              placeholder="Password"
              secureTextEntry
              value={password}
              onChangeText={setPassword}
            />
            <View style={styles.rowButtons}>
              <Pressable style={[styles.bigButton, styles.primaryButton]} onPress={() => void handleAuth("sign_in")}>
                <Text style={styles.primaryButtonText}>{busy ? "Working..." : "Sign In"}</Text>
              </Pressable>
              <Pressable style={[styles.bigButton, styles.secondaryButton]} onPress={() => void handleAuth("sign_up")}>
                <Text style={styles.secondaryButtonText}>{busy ? "Working..." : "Create Account"}</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <>
            <View style={styles.panel}>
              <View style={styles.panelHeader}>
                <View style={styles.headerTextWrap}>
                  <Text style={styles.panelTitle}>Choose your assignment source</Text>
                  <Text style={styles.panelDetail}>
                    Use real Canvas sync where it works. If your school blocks that, switch to
                    calendar feed, manual entry, or demo mode.
                  </Text>
                </View>
                <Pressable onPress={() => void signOut()}>
                  <Text style={styles.signOutText}>Sign Out</Text>
                </Pressable>
              </View>
              <View style={styles.sourceGrid}>
                {SOURCE_OPTIONS.map((option) => {
                  const active = localState.selectedSource === option.value;
                  return (
                    <Pressable
                      key={option.value}
                      style={[styles.sourceChip, active ? styles.sourceChipActive : null]}
                      onPress={() => void handleSourceChange(option.value)}
                    >
                      <Text style={[styles.sourceChipText, active ? styles.sourceChipTextActive : null]}>
                        {option.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {localState.selectedSource === "canvas" ? renderCanvasPanel() : null}
            {localState.selectedSource === "calendar" ? renderCalendarPanel() : null}
            {localState.selectedSource === "manual" ? renderManualPanel() : null}
            {localState.selectedSource === "demo" ? renderDemoPanel() : null}

            {localState.selectedSource === "canvas" && connectionStatus?.last_sync_error_message ? (
              <SectionCard
                eyebrow="Sync status"
                title={connectionStatus.sync_status === "error" ? "Sync needs attention" : "Partial sync"}
                detail={connectionStatus.last_sync_error_message}
                tone="warning"
              />
            ) : null}

            {snapshot.emptyState ? (
              <SectionCard
                eyebrow={emptyStateEyebrow(localState.selectedSource)}
                title={snapshot.emptyState.title}
                detail={snapshot.emptyState.detail}
              />
            ) : null}

            {snapshot.topThree.length > 0 ? (
              <View style={styles.stack}>
                <Text style={styles.sectionTitle}>Top 3 for today</Text>
                {snapshot.topThree.map((item: RankedAssignment) => (
                  <TaskCard
                    key={item.assignmentId}
                    title={item.title}
                    courseName={item.courseName}
                    explanation={item.explanation}
                    bucketLabel={bucketLabel(item.bucket)}
                    dueLabel={dueLabel(item.dueInHours)}
                    onDone={() => void handleOverride(item.assignmentId, "done")}
                    onAlreadySubmitted={() => void handleOverride(item.assignmentId, "already_submitted")}
                  />
                ))}
              </View>
            ) : null}

            {snapshot.reminders.length > 0 ? (
              <View style={styles.stack}>
                <Text style={styles.sectionTitle}>Reminder-safe nudges</Text>
                {snapshot.reminders.map((reminder: ReminderCandidate) => (
                  <SectionCard
                    key={reminder.assignmentId}
                    eyebrow={reminder.priority}
                    title={`${reminder.title} • ${reminder.courseName}`}
                    detail={reminder.message}
                  />
                ))}
              </View>
            ) : null}

            <SectionCard
              eyebrow="Snapshot"
              title={`${snapshot.meta.activeAssignmentCount} active assignments in view`}
              detail={snapshotDetail(localState, connectionStatus, snapshot.meta.lastSyncAt)}
            />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );

  function renderCanvasPanel() {
    return (
      <View style={styles.panel}>
        <Text style={styles.panelTitle}>Canvas connection</Text>
        <Text style={styles.panelDetail}>
          Best path for supported schools. Use OAuth if your school admin has enabled apps, or use
          a student token if your school allows personal tokens.
        </Text>
        <TextInput
          style={styles.input}
          placeholder="school.instructure.com"
          autoCapitalize="none"
          value={canvasDomain}
          onChangeText={setCanvasDomain}
        />
        <View style={styles.rowButtons}>
          <Pressable
            style={[styles.bigButton, styles.primaryButton]}
            onPress={() => void handleCanvasConnect()}
          >
            <Text style={styles.primaryButtonText}>{busy ? "Connecting..." : "Connect Canvas"}</Text>
          </Pressable>
          <Pressable
            style={[styles.bigButton, styles.secondaryButton]}
            onPress={() => void handleManualSync()}
          >
            <Text style={styles.secondaryButtonText}>{busy ? "Syncing..." : "Sync Now"}</Text>
          </Pressable>
        </View>
        <SectionCard
          eyebrow="Student mode"
          title="No admin access?"
          detail="If your school still allows personal access tokens, paste one below. If not, switch to Calendar Feed or Manual mode above."
        />
        <TextInput
          style={[styles.input, styles.tokenInput]}
          placeholder="Canvas personal access token"
          autoCapitalize="none"
          secureTextEntry
          value={canvasAccessToken}
          onChangeText={setCanvasAccessToken}
        />
        <Pressable
          style={[styles.bigButton, styles.secondaryButton]}
          onPress={() => void handlePersonalTokenConnect()}
        >
          <Text style={styles.secondaryButtonText}>
            {busy ? "Validating..." : "Connect With Personal Token"}
          </Text>
        </Pressable>
      </View>
    );
  }

  function renderCalendarPanel() {
    return (
      <View style={styles.panel}>
        <Text style={styles.panelTitle}>Canvas Calendar Feed</Text>
        <Text style={styles.panelDetail}>
          If your school exposes the Calendar Feed link, paste the feed URL here. If your device
          cannot fetch it directly, paste the raw .ics text instead. The parser now handles common
          iCal fields like all-day dates, `DTEND` fallback, categories, and multiline descriptions.
        </Text>
        <TextInput
          style={[styles.input, styles.feedInput]}
          placeholder="https://...calendar.ics or raw VCALENDAR text"
          autoCapitalize="none"
          multiline
          value={calendarFeedInput}
          onChangeText={setCalendarFeedInput}
        />
        <View style={styles.rowButtons}>
          <Pressable
            style={[styles.bigButton, styles.primaryButton]}
            onPress={() => void handleImportCalendar()}
          >
            <Text style={styles.primaryButtonText}>{busy ? "Importing..." : "Import Calendar Feed"}</Text>
          </Pressable>
          <Pressable
            style={[styles.bigButton, styles.secondaryButton]}
            onPress={() => void handleClearSource("calendar")}
          >
            <Text style={styles.secondaryButtonText}>Clear Imported Feed</Text>
          </Pressable>
        </View>
        <SectionCard
          eyebrow="Tip"
          title="Best fallback for blocked schools"
          detail="Canvas calendar feeds carry assignment titles and due dates even when full API auth is blocked. StudyPilot can still rank what matters from that feed."
        />
      </View>
    );
  }

  function renderManualPanel() {
    return (
      <View style={styles.panel}>
        <Text style={styles.panelTitle}>Manual entry</Text>
        <Text style={styles.panelDetail}>
          This is the no-permissions fallback. Add the assignments you care about and StudyPilot
          will still rank your top three.
        </Text>
        <TextInput
          style={styles.input}
          placeholder="Course name"
          value={manualCourseName}
          onChangeText={setManualCourseName}
        />
        <TextInput
          style={styles.input}
          placeholder="Assignment title"
          value={manualTitle}
          onChangeText={setManualTitle}
        />
        <TextInput
          style={styles.input}
          placeholder="Due date: YYYY-MM-DD or YYYY-MM-DD HH:MM"
          autoCapitalize="none"
          value={manualDueAt}
          onChangeText={setManualDueAt}
        />
        <TextInput
          style={styles.input}
          placeholder="Points possible (optional)"
          keyboardType="numeric"
          value={manualPoints}
          onChangeText={setManualPoints}
        />
        <View style={styles.rowButtons}>
          <Pressable
            style={[styles.bigButton, styles.primaryButton]}
            onPress={() => void handleAddManualAssignment()}
          >
            <Text style={styles.primaryButtonText}>
              {busy ? "Saving..." : editingManualAssignmentId ? "Save Changes" : "Add Assignment"}
            </Text>
          </Pressable>
          <Pressable
            style={[styles.bigButton, styles.secondaryButton]}
            onPress={() => void handleClearSource("manual")}
          >
            <Text style={styles.secondaryButtonText}>Clear Manual List</Text>
          </Pressable>
        </View>
        {editingManualAssignmentId ? (
          <Pressable style={[styles.bigButton, styles.ghostButton]} onPress={cancelManualEdit}>
            <Text style={styles.ghostButtonText}>Cancel Editing</Text>
          </Pressable>
        ) : null}
        {localState.manualAssignments.length > 0 ? (
          <View style={styles.stack}>
            <Text style={styles.miniSectionTitle}>Saved manual assignments</Text>
            {localState.manualAssignments.map((assignment) => (
              <View key={assignment.assignmentId} style={styles.manualCard}>
                <View style={styles.manualCardHeader}>
                  <View style={styles.headerTextWrap}>
                    <Text style={styles.manualCardTitle}>{assignment.title}</Text>
                    <Text style={styles.manualCardMeta}>
                      {assignment.courseName} • {formatManualMeta(assignment)}
                    </Text>
                  </View>
                </View>
                <View style={styles.rowButtons}>
                  <Pressable
                    style={[styles.bigButton, styles.secondaryButton]}
                    onPress={() => startEditingManualAssignment(assignment)}
                  >
                    <Text style={styles.secondaryButtonText}>Edit</Text>
                  </Pressable>
                  <Pressable
                    style={[styles.bigButton, styles.dangerButton]}
                    onPress={() => void handleDeleteManualAssignment(assignment.assignmentId)}
                  >
                    <Text style={styles.dangerButtonText}>Delete</Text>
                  </Pressable>
                </View>
              </View>
            ))}
          </View>
        ) : null}
      </View>
    );
  }

  function renderDemoPanel() {
    return (
      <View style={styles.panel}>
        <Text style={styles.panelTitle}>Demo mode</Text>
        <Text style={styles.panelDetail}>
          Use this to show the product, test the recommendation engine, or demo the app when live
          school data is unavailable.
        </Text>
        <View style={styles.demoStack}>
          {DEMO_PRESETS.map((preset) => {
            const active = localState.demoPreset === preset.value;
            return (
              <Pressable
                key={preset.value}
                style={[styles.demoCard, active ? styles.demoCardActive : null]}
                onPress={() => void handleLoadDemoPreset(preset.value)}
              >
                <Text style={styles.demoTitle}>{preset.label}</Text>
                <Text style={styles.demoDetail}>{preset.detail}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    );
  }
}

function bucketLabel(bucket: string) {
  switch (bucket) {
    case "quick_win":
      return "Quick Win";
    case "grade_boost":
      return "Grade Boost";
    case "urgent":
      return "Urgent";
    default:
      return "Focus";
  }
}

function dueLabel(dueInHours: number | null) {
  if (dueInHours === null) {
    return "No due date";
  }

  if (dueInHours < 0) {
    return "Overdue";
  }

  if (dueInHours <= 24) {
    return "Due today";
  }

  if (dueInHours <= 48) {
    return "Due tomorrow";
  }

  return `Due in ${Math.ceil(dueInHours / 24)} days`;
}

function toMessage(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}

function emptyStateEyebrow(source: SourceMode) {
  switch (source) {
    case "calendar":
      return "Calendar feed";
    case "manual":
      return "Manual list";
    case "demo":
      return "Demo mode";
    default:
      return "Today";
  }
}

function snapshotDetail(
  localState: LocalSourceState,
  connectionStatus: ConnectionStatus | null,
  snapshotLastSyncAt: string | null,
) {
  if (localState.selectedSource === "canvas") {
    return `Sync freshness: ${connectionStatus?.last_synced_at ? "connected" : "not connected"}. Last sync: ${connectionStatus?.last_synced_at ?? "not connected yet"}.`;
  }

  if (localState.selectedSource === "calendar") {
    return `Source: Canvas calendar feed. Last import: ${localState.calendarImportedAt ?? "not imported yet"}. Feed: ${localState.calendarFeedHint ?? "not set"}.`;
  }

  if (localState.selectedSource === "manual") {
    return `Source: manual entry. Last updated: ${snapshotLastSyncAt ?? "not updated yet"}.`;
  }

  return `Source: demo mode. Preset: ${localState.demoPreset.replace("_", " ")}. Last refreshed: ${snapshotLastSyncAt ?? "not loaded yet"}.`;
}

function normalizeManualDueAt(value: string): string | null {
  if (!value) {
    return null;
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return new Date(`${value}T23:59:00`).toISOString();
  }

  if (/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}$/.test(value)) {
    const normalized = value.replace(" ", "T");
    const parsed = new Date(normalized);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function formatManualDueAt(value: string | null) {
  if (!value) {
    return "";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day} ${hours}:${minutes}`;
}

function formatManualMeta(assignment: StudyPilotAssignment) {
  const dueText = assignment.dueAt ? formatManualDueAt(assignment.dueAt) : "no due date";
  const pointsText =
    assignment.pointsPossible === null ? "points unknown" : `${assignment.pointsPossible} pts`;
  return `${dueText} • ${pointsText}`;
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#f6f1e7",
  },
  loadingScreen: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#f6f1e7",
  },
  content: {
    padding: 20,
    gap: 18,
    paddingBottom: 40,
  },
  hero: {
    backgroundColor: "#143c64",
    borderRadius: 28,
    padding: 22,
    gap: 10,
  },
  kicker: {
    color: "#ffd9b8",
    textTransform: "uppercase",
    letterSpacing: 1,
    fontWeight: "800",
    fontSize: 12,
  },
  title: {
    color: "#fff6ea",
    fontSize: 34,
    lineHeight: 40,
    fontWeight: "900",
  },
  subtitle: {
    color: "#d8e4ee",
    fontSize: 16,
    lineHeight: 23,
  },
  panel: {
    backgroundColor: "#fffaf2",
    borderRadius: 24,
    padding: 18,
    gap: 12,
    borderWidth: 1,
    borderColor: "#eadfcf",
  },
  panelHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 12,
  },
  headerTextWrap: {
    flex: 1,
  },
  panelTitle: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: "800",
    color: "#1f1b18",
  },
  panelDetail: {
    color: "#5c5852",
    marginTop: 4,
  },
  signOutText: {
    color: "#8e4b2b",
    fontWeight: "700",
  },
  input: {
    backgroundColor: "#f0ece3",
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    color: "#201b17",
  },
  tokenInput: {
    minHeight: 90,
    textAlignVertical: "top",
  },
  feedInput: {
    minHeight: 150,
    textAlignVertical: "top",
  },
  rowButtons: {
    flexDirection: "row",
    gap: 10,
  },
  bigButton: {
    flex: 1,
    borderRadius: 18,
    paddingVertical: 14,
    alignItems: "center",
  },
  primaryButton: {
    backgroundColor: "#ff8d4d",
  },
  secondaryButton: {
    backgroundColor: "#e8dfcf",
  },
  ghostButton: {
    backgroundColor: "#f6f1e7",
    borderWidth: 1,
    borderColor: "#d8cab5",
  },
  dangerButton: {
    backgroundColor: "#5a2017",
  },
  primaryButtonText: {
    color: "#25170e",
    fontWeight: "800",
  },
  secondaryButtonText: {
    color: "#22303f",
    fontWeight: "800",
  },
  ghostButtonText: {
    color: "#5b5247",
    fontWeight: "800",
  },
  dangerButtonText: {
    color: "#fff2ec",
    fontWeight: "800",
  },
  sourceGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  sourceChip: {
    minWidth: "47%",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#d8cab5",
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: "#f7f2e8",
  },
  sourceChipActive: {
    backgroundColor: "#143c64",
    borderColor: "#143c64",
  },
  sourceChipText: {
    fontWeight: "800",
    color: "#314658",
    textAlign: "center",
  },
  sourceChipTextActive: {
    color: "#fff6ea",
  },
  demoStack: {
    gap: 10,
  },
  demoCard: {
    borderRadius: 18,
    backgroundColor: "#f3ede2",
    padding: 14,
    gap: 6,
    borderWidth: 1,
    borderColor: "#e3d6c5",
  },
  demoCardActive: {
    borderColor: "#ff8d4d",
    backgroundColor: "#fff0e5",
  },
  demoTitle: {
    fontSize: 17,
    fontWeight: "800",
    color: "#1f1b18",
  },
  demoDetail: {
    color: "#514a43",
    lineHeight: 20,
  },
  stack: {
    gap: 12,
  },
  sectionTitle: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: "900",
    color: "#171411",
  },
  miniSectionTitle: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: "800",
    color: "#171411",
  },
  manualCard: {
    backgroundColor: "#f6f0e5",
    borderRadius: 18,
    padding: 14,
    gap: 10,
    borderWidth: 1,
    borderColor: "#e5d6c0",
  },
  manualCardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 12,
  },
  manualCardTitle: {
    fontSize: 17,
    lineHeight: 23,
    fontWeight: "800",
    color: "#1f1b18",
  },
  manualCardMeta: {
    color: "#5a544c",
    lineHeight: 20,
    marginTop: 4,
  },
});

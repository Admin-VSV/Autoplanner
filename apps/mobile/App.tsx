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

import type { ReminderCandidate, RankedAssignment } from "../../studypilot/recommendation-engine";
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
import { buildSnapshot } from "./src/lib/recommendations";
import { hasSupabaseEnv, supabase } from "./src/lib/supabase";
import type { ConnectionStatus, DashboardAssignmentRecord } from "./src/lib/types";

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [booting, setBooting] = useState(true);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [canvasDomain, setCanvasDomain] = useState("");
  const [canvasAccessToken, setCanvasAccessToken] = useState("");
  const [assignments, setAssignments] = useState<DashboardAssignmentRecord[]>([]);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session ?? null);
      setBooting(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });

    return () => {
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!session) {
      setAssignments([]);
      setConnectionStatus(null);
      return;
    }

    void refreshDashboard();
  }, [session]);

  const snapshot = useMemo(() => {
    return buildSnapshot(assignments, connectionStatus?.last_synced_at ?? null);
  }, [assignments, connectionStatus?.last_synced_at]);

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

  async function handleOverride(assignmentId: string, type: "done" | "already_submitted") {
    try {
      setBusy(true);
      if (type === "done") {
        await markAssignmentDone(assignmentId);
      } else {
        await markAssignmentAlreadySubmitted(assignmentId);
      }
      await refreshDashboard();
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
            Connect Canvas, sync your classes, and let the app surface the three tasks that matter most today.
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
                <View>
                  <Text style={styles.panelTitle}>Canvas connection</Text>
                  <Text style={styles.panelDetail}>Sign in, connect Canvas, then sync your dashboard.</Text>
                </View>
                <Pressable onPress={() => void signOut()}>
                  <Text style={styles.signOutText}>Sign Out</Text>
                </Pressable>
              </View>
              <TextInput
                style={styles.input}
                placeholder="school.instructure.com"
                autoCapitalize="none"
                value={canvasDomain}
                onChangeText={setCanvasDomain}
              />
              <View style={styles.rowButtons}>
                <Pressable style={[styles.bigButton, styles.primaryButton]} onPress={() => void handleCanvasConnect()}>
                  <Text style={styles.primaryButtonText}>{busy ? "Connecting..." : "Connect Canvas"}</Text>
                </Pressable>
                <Pressable style={[styles.bigButton, styles.secondaryButton]} onPress={() => void handleManualSync()}>
                  <Text style={styles.secondaryButtonText}>{busy ? "Syncing..." : "Sync Now"}</Text>
                </Pressable>
              </View>
              <SectionCard
                eyebrow="Student mode"
                title="No admin access?"
                detail="Paste a personal Canvas access token here if your school allows student tokens. This is the fastest way to test StudyPilot on your own account."
              />
              <TextInput
                style={[styles.input, styles.tokenInput]}
                placeholder="Canvas personal access token"
                autoCapitalize="none"
                secureTextEntry
                value={canvasAccessToken}
                onChangeText={setCanvasAccessToken}
              />
              <Pressable style={[styles.bigButton, styles.secondaryButton]} onPress={() => void handlePersonalTokenConnect()}>
                <Text style={styles.secondaryButtonText}>{busy ? "Validating..." : "Connect With Personal Token"}</Text>
              </Pressable>
            </View>

            {connectionStatus?.last_sync_error_message ? (
              <SectionCard
                eyebrow="Sync status"
                title={connectionStatus.sync_status === "error" ? "Sync needs attention" : "Partial sync"}
                detail={connectionStatus.last_sync_error_message}
                tone="warning"
              />
            ) : null}

            {snapshot.emptyState ? (
              <SectionCard
                eyebrow="Today"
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
              detail={`Sync freshness: ${snapshot.meta.syncFreshness}. Last sync: ${connectionStatus?.last_synced_at ?? "not connected yet"}.`}
            />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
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
  primaryButtonText: {
    color: "#25170e",
    fontWeight: "800",
  },
  secondaryButtonText: {
    color: "#22303f",
    fontWeight: "800",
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
});

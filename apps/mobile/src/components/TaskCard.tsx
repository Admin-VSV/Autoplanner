import { Pressable, StyleSheet, Text, View } from "react-native";

type TaskCardProps = {
  title: string;
  courseName: string;
  explanation: string;
  bucketLabel: string;
  dueLabel: string;
  onDone: () => void;
  onAlreadySubmitted: () => void;
};

export function TaskCard(props: TaskCardProps) {
  return (
    <View style={styles.card}>
      <View style={styles.topRow}>
        <View style={styles.bucketPill}>
          <Text style={styles.bucketText}>{props.bucketLabel}</Text>
        </View>
        <Text style={styles.dueLabel}>{props.dueLabel}</Text>
      </View>
      <Text style={styles.title}>{props.title}</Text>
      <Text style={styles.course}>{props.courseName}</Text>
      <Text style={styles.explanation}>{props.explanation}</Text>
      <View style={styles.actions}>
        <Pressable style={[styles.button, styles.primaryButton]} onPress={props.onDone}>
          <Text style={[styles.buttonText, styles.primaryButtonText]}>Mark Done</Text>
        </Pressable>
        <Pressable style={[styles.button, styles.secondaryButton]} onPress={props.onAlreadySubmitted}>
          <Text style={styles.buttonText}>Already Submitted</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: "#fffaf2",
    borderRadius: 24,
    padding: 18,
    gap: 10,
    borderWidth: 1,
    borderColor: "#eadfcf",
  },
  topRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  bucketPill: {
    backgroundColor: "#143c64",
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  bucketText: {
    color: "#f6f1e7",
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.7,
  },
  dueLabel: {
    color: "#8e4b2b",
    fontWeight: "700",
  },
  title: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: "800",
    color: "#1f1b18",
  },
  course: {
    color: "#5d5a57",
    fontWeight: "600",
  },
  explanation: {
    color: "#3b3734",
    lineHeight: 21,
  },
  actions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 8,
  },
  button: {
    flex: 1,
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 10,
    alignItems: "center",
  },
  primaryButton: {
    backgroundColor: "#ff8d4d",
  },
  primaryButtonText: {
    color: "#23170f",
  },
  secondaryButton: {
    backgroundColor: "#efe5d4",
  },
  buttonText: {
    fontWeight: "700",
    color: "#22303f",
    textAlign: "center",
  },
});
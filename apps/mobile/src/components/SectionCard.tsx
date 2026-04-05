import { StyleSheet, Text, View } from "react-native";

type SectionCardProps = {
  eyebrow: string;
  title: string;
  detail: string;
  tone?: "default" | "warning";
};

export function SectionCard({ eyebrow, title, detail, tone = "default" }: SectionCardProps) {
  return (
    <View style={[styles.card, tone === "warning" ? styles.warningCard : null]}>
      <Text style={styles.eyebrow}>{eyebrow}</Text>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.detail}>{detail}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: "#f0efe9",
    borderRadius: 22,
    padding: 18,
    gap: 8,
  },
  warningCard: {
    backgroundColor: "#ffe8d6",
  },
  eyebrow: {
    fontSize: 12,
    textTransform: "uppercase",
    letterSpacing: 0.8,
    fontWeight: "700",
    color: "#6b655f",
  },
  title: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: "800",
    color: "#181512",
  },
  detail: {
    color: "#45403b",
    lineHeight: 20,
  },
});
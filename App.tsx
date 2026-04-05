import { StatusBar } from 'expo-status-bar';
import {
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

const topTasks = [
  {
    id: '01',
    title: 'Biology lab reflection',
    meta: '12 min quick win',
    reason: 'Easy completion, still worth 18 points',
    tone: 'mint',
  },
  {
    id: '02',
    title: 'Algebra retake practice',
    meta: 'Highest grade impact',
    reason: 'Could move Algebra from 78 to 82',
    tone: 'gold',
  },
  {
    id: '03',
    title: 'History source analysis',
    meta: 'Due tomorrow at 8:00 AM',
    reason: 'Urgent and still open for full credit',
    tone: 'rose',
  },
] as const;

const classes = [
  { name: 'Biology', grade: '82', note: '1 recoverable task', accent: '#2F7F6D' },
  { name: 'Algebra', grade: '78', note: 'retake available', accent: '#C48A2C' },
  { name: 'History', grade: '89', note: 'essay due tomorrow', accent: '#B85C52' },
  { name: 'English', grade: '91', note: 'on track this week', accent: '#4D6BCB' },
] as const;

const timeline = [
  { day: 'Mon', focus: 'Catch up one missing assignment', state: 'done' },
  { day: 'Tue', focus: 'Protect upcoming deadlines', state: 'current' },
  { day: 'Wed', focus: 'Finish the high-impact retake', state: 'upcoming' },
  { day: 'Thu', focus: 'Leave room to get ahead', state: 'upcoming' },
] as const;

export default function App() {
  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <View style={styles.backgroundOrbTop} />
      <View style={styles.backgroundOrbBottom} />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.content}
      >
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.eyebrow}>StudyPilot</Text>
            <Text style={styles.headerTitle}>Never miss what matters.</Text>
          </View>

          <View style={styles.profileBadge}>
            <Text style={styles.profileBadgeText}>UI</Text>
          </View>
        </View>

        <View style={styles.heroCard}>
          <View style={styles.heroTopRow}>
            <View style={styles.heroLabel}>
              <Text style={styles.heroLabelText}>TODAY'S PLAN</Text>
            </View>
            <Text style={styles.heroDate}>Tuesday, April 5</Text>
          </View>

          <Text style={styles.heroTitle}>
            Keep the cracks closed before they turn into panic.
          </Text>
          <Text style={styles.heroBody}>
            You have three high-value tasks today. Finish the quick win first, then
            take the biggest grade lift.
          </Text>

          <View style={styles.metricsRow}>
            <MetricCard label="Priority tasks" value="3" detail="1 urgent" />
            <MetricCard label="Recoverable work" value="2" detail="still open" />
            <MetricCard label="Weekly score" value="82" detail="steady climb" />
          </View>

          <View style={styles.heroActions}>
            <Pressable style={styles.primaryButton}>
              <Text style={styles.primaryButtonText}>Open today's top 3</Text>
            </Pressable>
            <Pressable style={styles.secondaryButton}>
              <Text style={styles.secondaryButtonText}>Sync Canvas</Text>
            </Pressable>
          </View>
        </View>

        <SectionTitle
          kicker="Daily Focus"
          title="A calmer dashboard, not another homework dump"
        />

        <View style={styles.taskList}>
          {topTasks.map((task) => (
            <TaskCard key={task.id} {...task} />
          ))}
        </View>

        <View style={styles.gradeLiftCard}>
          <View>
            <Text style={styles.gradeLiftEyebrow}>Grade lift insight</Text>
            <Text style={styles.gradeLiftTitle}>
              Algebra has the cleanest upside this week.
            </Text>
            <Text style={styles.gradeLiftBody}>
              One retake and one homework recovery together matter more than four
              smaller tasks in other classes.
            </Text>
          </View>
          <Pressable style={styles.gradeLiftButton}>
            <Text style={styles.gradeLiftButtonText}>View recovery path</Text>
          </Pressable>
        </View>

        <SectionTitle
          kicker="Classes"
          title="Fast signals without making the screen noisy"
        />

        <View style={styles.classGrid}>
          {classes.map((item) => (
            <View key={item.name} style={styles.classCard}>
              <View style={[styles.classAccent, { backgroundColor: item.accent }]} />
              <Text style={styles.className}>{item.name}</Text>
              <Text style={styles.classGrade}>{item.grade}%</Text>
              <Text style={styles.classNote}>{item.note}</Text>
            </View>
          ))}
        </View>

        <SectionTitle
          kicker="This Week"
          title="The visual language stays warm, structured, and modern"
        />

        <View style={styles.timelineCard}>
          {timeline.map((item, index) => (
            <View
              key={item.day}
              style={[
                styles.timelineRow,
                index !== timeline.length - 1 && styles.timelineRowBorder,
              ]}
            >
              <View style={styles.timelineDayWrap}>
                <Text style={styles.timelineDay}>{item.day}</Text>
              </View>
              <View style={styles.timelineContent}>
                <Text style={styles.timelineFocus}>{item.focus}</Text>
                <Text
                  style={[
                    styles.timelineState,
                    item.state === 'done' && styles.timelineDone,
                    item.state === 'current' && styles.timelineCurrent,
                  ]}
                >
                  {item.state}
                </Text>
              </View>
            </View>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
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

function TaskCard({
  id,
  title,
  meta,
  reason,
  tone,
}: {
  id: string;
  title: string;
  meta: string;
  reason: string;
  tone: 'mint' | 'gold' | 'rose';
}) {
  return (
    <View style={styles.taskCard}>
      <View style={[styles.taskNumber, toneStyles[tone].number]}>
        <Text style={[styles.taskNumberText, toneStyles[tone].numberText]}>{id}</Text>
      </View>

      <View style={styles.taskCopy}>
        <Text style={styles.taskMeta}>{meta}</Text>
        <Text style={styles.taskTitle}>{title}</Text>
        <Text style={styles.taskReason}>{reason}</Text>
      </View>

      <Pressable style={[styles.taskAction, toneStyles[tone].action]}>
        <Text style={[styles.taskActionText, toneStyles[tone].actionText]}>
          Open
        </Text>
      </Pressable>
    </View>
  );
}

const toneStyles = {
  mint: StyleSheet.create({
    number: { backgroundColor: '#DDF5EE' },
    numberText: { color: '#206856' },
    action: { backgroundColor: '#EAF8F3' },
    actionText: { color: '#1E6B57' },
  }),
  gold: StyleSheet.create({
    number: { backgroundColor: '#F8ECD4' },
    numberText: { color: '#8B601D' },
    action: { backgroundColor: '#FFF5E5' },
    actionText: { color: '#855A18' },
  }),
  rose: StyleSheet.create({
    number: { backgroundColor: '#F7E0DA' },
    numberText: { color: '#9B4A43' },
    action: { backgroundColor: '#FDEEEB' },
    actionText: { color: '#95433C' },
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
  headerTitle: {
    marginTop: 4,
    fontSize: 30,
    lineHeight: 34,
    color: '#1F2A24',
    fontFamily: 'Georgia',
    maxWidth: 240,
  },
  profileBadge: {
    width: 48,
    height: 48,
    borderRadius: 24,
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
    fontSize: 15,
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
  heroTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  heroLabel: {
    backgroundColor: '#21352C',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  heroLabelText: {
    color: '#F8F1E8',
    fontSize: 11,
    letterSpacing: 1.1,
    fontWeight: '700',
  },
  heroDate: {
    color: '#877664',
    fontSize: 13,
  },
  heroTitle: {
    marginTop: 18,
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
    maxWidth: 320,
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
  primaryButton: {
    flex: 1,
    backgroundColor: '#21352C',
    borderRadius: 16,
    paddingVertical: 15,
    alignItems: 'center',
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
  secondaryButtonText: {
    color: '#5C4D3F',
    fontSize: 14,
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
    alignItems: 'center',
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
    gap: 4,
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
    maxWidth: 190,
  },
  taskAction: {
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  taskActionText: {
    fontSize: 13,
    fontWeight: '700',
  },
  gradeLiftCard: {
    backgroundColor: '#21352C',
    borderRadius: 28,
    padding: 22,
    gap: 16,
  },
  gradeLiftEyebrow: {
    color: '#D5E6DD',
    fontSize: 12,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    fontWeight: '700',
  },
  gradeLiftTitle: {
    marginTop: 8,
    color: '#FBF6EE',
    fontSize: 27,
    lineHeight: 33,
    fontFamily: 'Georgia',
    maxWidth: 280,
  },
  gradeLiftBody: {
    marginTop: 10,
    color: '#D9D1C5',
    fontSize: 15,
    lineHeight: 23,
    maxWidth: 300,
  },
  gradeLiftButton: {
    alignSelf: 'flex-start',
    backgroundColor: '#E7D1A7',
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  gradeLiftButtonText: {
    color: '#3F3222',
    fontSize: 14,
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
    fontSize: 28,
    fontWeight: '800',
  },
  classNote: {
    color: '#655949',
    fontSize: 13,
    lineHeight: 19,
  },
  timelineCard: {
    backgroundColor: '#FCFAF6',
    borderRadius: 28,
    borderWidth: 1,
    borderColor: '#E7DDCF',
    overflow: 'hidden',
  },
  timelineRow: {
    paddingHorizontal: 18,
    paddingVertical: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  timelineRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: '#EEE4D7',
  },
  timelineDayWrap: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: '#F1E7DA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  timelineDay: {
    color: '#534536',
    fontSize: 13,
    fontWeight: '700',
  },
  timelineContent: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  timelineFocus: {
    flex: 1,
    color: '#1C251F',
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '600',
  },
  timelineState: {
    color: '#7C6A58',
    fontSize: 13,
    textTransform: 'capitalize',
  },
  timelineDone: {
    color: '#2E7A69',
    fontWeight: '700',
  },
  timelineCurrent: {
    color: '#B36B37',
    fontWeight: '700',
  },
});

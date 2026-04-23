import AsyncStorage from '@react-native-async-storage/async-storage';

export type CustomReminder = {
  id: string;
  title: string;
  remindAt: string;
  createdAt: string;
};

const STORAGE_PREFIX = 'studyplanner.custom-reminders.v1';

export async function loadCustomReminders(ownerKey: string): Promise<CustomReminder[]> {
  const raw = await AsyncStorage.getItem(buildStorageKey(ownerKey));
  if (!raw) {
    return [];
  }

  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed
      .filter((item) => item && typeof item.id === 'string' && typeof item.title === 'string')
      .map((item) => ({
        id: String(item.id),
        title: String(item.title),
        remindAt: typeof item.remindAt === 'string' ? item.remindAt : new Date().toISOString(),
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
      }))
      .sort((a, b) => new Date(a.remindAt).getTime() - new Date(b.remindAt).getTime());
  } catch {
    return [];
  }
}

export async function saveCustomReminders(ownerKey: string, reminders: CustomReminder[]) {
  await AsyncStorage.setItem(buildStorageKey(ownerKey), JSON.stringify(reminders));
}

function buildStorageKey(ownerKey: string) {
  return `${STORAGE_PREFIX}:${ownerKey || 'demo'}`;
}

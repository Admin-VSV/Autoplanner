import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

export type PendingSignupCanvasMode = 'api' | 'calendar' | 'manual' | null;
export type PendingSignupStage = 'collecting' | 'ready_to_verify';

export type PendingSignupSetup = {
  email: string;
  studentName: string;
  stage: PendingSignupStage;
  preferredCanvasMode: PendingSignupCanvasMode;
  canvasDomain: string;
  calendarFeedUrl: string;
  updatedAt: string;
};

export type PendingSignupSetupRecord = PendingSignupSetup & {
  canvasApiAccessKey: string | null;
};

const PENDING_SIGNUP_SETUP_KEY = 'studyplanner.pendingSignupSetup';
const PENDING_SIGNUP_TOKEN_KEY = 'studyplanner.pendingSignupCanvasApiKey';

export async function loadPendingSignupSetup(): Promise<PendingSignupSetupRecord | null> {
  const [rawSetup, canvasApiAccessKey] = await Promise.all([
    AsyncStorage.getItem(PENDING_SIGNUP_SETUP_KEY),
    SecureStore.getItemAsync(PENDING_SIGNUP_TOKEN_KEY),
  ]);

  if (!rawSetup) {
    if (canvasApiAccessKey) {
      await SecureStore.deleteItemAsync(PENDING_SIGNUP_TOKEN_KEY);
    }
    return null;
  }

  try {
    const parsed = JSON.parse(rawSetup) as PendingSignupSetup;
    return {
      ...parsed,
      canvasApiAccessKey: canvasApiAccessKey ?? null,
    };
  } catch {
    await clearPendingSignupSetup();
    return null;
  }
}

export async function savePendingSignupSetup(
  setup: PendingSignupSetupRecord,
): Promise<void> {
  const { canvasApiAccessKey, ...persistedSetup } = setup;

  await AsyncStorage.setItem(
    PENDING_SIGNUP_SETUP_KEY,
    JSON.stringify(persistedSetup),
  );

  if (canvasApiAccessKey?.trim()) {
    await SecureStore.setItemAsync(PENDING_SIGNUP_TOKEN_KEY, canvasApiAccessKey.trim());
    return;
  }

  await SecureStore.deleteItemAsync(PENDING_SIGNUP_TOKEN_KEY);
}

export async function clearPendingSignupSetup(): Promise<void> {
  await Promise.all([
    AsyncStorage.removeItem(PENDING_SIGNUP_SETUP_KEY),
    SecureStore.deleteItemAsync(PENDING_SIGNUP_TOKEN_KEY),
  ]);
}

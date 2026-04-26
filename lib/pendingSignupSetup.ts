import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { choosePendingSignupTokenStorage } from './pendingSignupStoragePolicy';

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
    getPendingSignupCanvasApiKey(),
  ]);

  if (!rawSetup) {
    if (canvasApiAccessKey) {
      await deletePendingSignupCanvasApiKey();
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
    await setPendingSignupCanvasApiKey(canvasApiAccessKey.trim());
    return;
  }

  await deletePendingSignupCanvasApiKey();
}

export async function clearPendingSignupSetup(): Promise<void> {
  await Promise.all([
    AsyncStorage.removeItem(PENDING_SIGNUP_SETUP_KEY),
    deletePendingSignupCanvasApiKey(),
  ]);
}

async function getPendingSignupCanvasApiKey(): Promise<string | null> {
  const storageKind = await getPendingSignupTokenStorageKind();

  if (storageKind === 'secure-store') {
    return SecureStore.getItemAsync(PENDING_SIGNUP_TOKEN_KEY);
  }

  return AsyncStorage.getItem(PENDING_SIGNUP_TOKEN_KEY);
}

async function setPendingSignupCanvasApiKey(value: string): Promise<void> {
  const storageKind = await getPendingSignupTokenStorageKind();

  if (storageKind === 'secure-store') {
    await Promise.all([
      SecureStore.setItemAsync(PENDING_SIGNUP_TOKEN_KEY, value),
      AsyncStorage.removeItem(PENDING_SIGNUP_TOKEN_KEY),
    ]);
    return;
  }

  await AsyncStorage.setItem(PENDING_SIGNUP_TOKEN_KEY, value);
}

async function deletePendingSignupCanvasApiKey(): Promise<void> {
  const storageKind = await getPendingSignupTokenStorageKind();

  if (storageKind === 'secure-store') {
    await Promise.all([
      SecureStore.deleteItemAsync(PENDING_SIGNUP_TOKEN_KEY),
      AsyncStorage.removeItem(PENDING_SIGNUP_TOKEN_KEY),
    ]);
    return;
  }

  await AsyncStorage.removeItem(PENDING_SIGNUP_TOKEN_KEY);
}

async function getPendingSignupTokenStorageKind() {
  return choosePendingSignupTokenStorage(
    Platform.OS,
    await isNativeSecureStoreAvailable(),
  );
}

async function isNativeSecureStoreAvailable() {
  try {
    return await SecureStore.isAvailableAsync();
  } catch {
    return false;
  }
}

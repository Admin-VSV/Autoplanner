export type PendingSignupTokenStorageKind = 'secure-store' | 'async-storage';

export function choosePendingSignupTokenStorage(
  platformOS: string,
  secureStoreAvailable: boolean,
): PendingSignupTokenStorageKind {
  const canUseNativeSecureStore =
    secureStoreAvailable && (platformOS === 'ios' || platformOS === 'android');

  return canUseNativeSecureStore ? 'secure-store' : 'async-storage';
}

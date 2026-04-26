import assert from "node:assert/strict";

import { choosePendingSignupTokenStorage } from "../lib/pendingSignupStoragePolicy.ts";

const cases = [
  { platformOS: "ios", secureStoreAvailable: true, expected: "secure-store" },
  { platformOS: "android", secureStoreAvailable: true, expected: "secure-store" },
  { platformOS: "web", secureStoreAvailable: true, expected: "async-storage" },
  { platformOS: "web", secureStoreAvailable: false, expected: "async-storage" },
  { platformOS: "ios", secureStoreAvailable: false, expected: "async-storage" },
  { platformOS: "windows", secureStoreAvailable: true, expected: "async-storage" },
];

for (const testCase of cases) {
  assert.equal(
    choosePendingSignupTokenStorage(
      testCase.platformOS,
      testCase.secureStoreAvailable,
    ),
    testCase.expected,
    `${testCase.platformOS}/${testCase.secureStoreAvailable} should use ${testCase.expected}`,
  );
}

console.log(
  JSON.stringify(
    {
      ok: true,
      checked: cases.length,
      webUsesAsyncStorage: true,
      nativeUsesSecureStoreWhenAvailable: true,
    },
    null,
    2,
  ),
);

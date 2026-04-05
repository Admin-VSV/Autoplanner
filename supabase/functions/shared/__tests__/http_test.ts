import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { assertRejects } from "https://deno.land/std@0.224.0/assert/assert_rejects.ts";

import {
  computeRetryDelayMs,
  fetchWithRetry,
  isRetryableStatus,
} from "../http.ts";

Deno.test("isRetryableStatus covers rate limit and server failures", () => {
  assertEquals(isRetryableStatus(429), true);
  assertEquals(isRetryableStatus(500), true);
  assertEquals(isRetryableStatus(404), false);
});

Deno.test("computeRetryDelayMs respects Retry-After header", () => {
  const delay = computeRetryDelayMs(1, "2", {
    attempts: 4,
    baseDelayMs: 100,
    maxDelayMs: 5_000,
  });

  assertEquals(delay, 2000);
});

Deno.test("fetchWithRetry retries until success", async () => {
  let calls = 0;
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async () => {
    calls += 1;

    if (calls < 3) {
      return new Response("slow down", { status: 429, headers: { "Retry-After": "0" } });
    }

    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof fetch;

  try {
    const response = await fetchWithRetry("https://example.com", {}, {
      attempts: 3,
      baseDelayMs: 1,
      maxDelayMs: 5,
    });

    assertEquals(response.status, 200);
    assertEquals(calls, 3);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test("fetchWithRetry returns final retryable response when attempts are exhausted", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;

  globalThis.fetch = (async () => {
    calls += 1;
    return new Response("boom", { status: 503 });
  }) as typeof fetch;

  try {
    const response = await fetchWithRetry("https://example.com", {}, {
      attempts: 2,
      baseDelayMs: 1,
      maxDelayMs: 5,
    });

    assertEquals(response.status, 503);
    assertEquals(calls, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

Deno.test("fetchWithRetry retries thrown network errors before failing", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;

  globalThis.fetch = (async () => {
    calls += 1;
    throw new TypeError("network down");
  }) as typeof fetch;

  try {
    await assertRejects(
      () => fetchWithRetry("https://example.com", {}, {
        attempts: 2,
        baseDelayMs: 1,
        maxDelayMs: 5,
      }),
      TypeError,
      "network down",
    );

    assertEquals(calls, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

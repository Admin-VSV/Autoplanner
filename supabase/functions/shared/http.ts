export type RetryPolicy = {
  attempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
};

const DEFAULT_RETRY_POLICY: RetryPolicy = {
  attempts: 4,
  baseDelayMs: 500,
  maxDelayMs: 5_000,
};

export function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 408 || status >= 500;
}

export function computeRetryDelayMs(
  attempt: number,
  retryAfterHeader: string | null,
  policy: RetryPolicy = DEFAULT_RETRY_POLICY,
): number {
  const retryAfterSeconds = Number(retryAfterHeader);

  if (Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0) {
    return Math.min(retryAfterSeconds * 1000, policy.maxDelayMs);
  }

  const exponential = policy.baseDelayMs * (2 ** (attempt - 1));
  const jitter = Math.floor(Math.random() * 150);
  return Math.min(exponential + jitter, policy.maxDelayMs);
}

export async function fetchWithRetry(
  input: string,
  init: RequestInit,
  policy: RetryPolicy = DEFAULT_RETRY_POLICY,
): Promise<Response> {
  let lastResponse: Response | null = null;
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= policy.attempts; attempt += 1) {
    try {
      const response = await fetch(input, init);
      lastResponse = response;

      if (!isRetryableStatus(response.status) || attempt === policy.attempts) {
        return response;
      }

      const delay = computeRetryDelayMs(
        attempt,
        response.headers.get("Retry-After"),
        policy,
      );

      await new Promise((resolve) => setTimeout(resolve, delay));
    } catch (error) {
      lastError = error;

      if (attempt === policy.attempts) {
        break;
      }

      const delay = computeRetryDelayMs(attempt, null, policy);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  if (lastError) {
    throw lastError;
  }

  if (!lastResponse) {
    throw new Error("request failed before receiving a response");
  }

  return lastResponse;
}

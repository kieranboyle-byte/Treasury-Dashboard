/**
 * Retry wrapper with exponential backoff for BigQuery and other async operations.
 * Retries transient failures (network, 5xx) up to maxAttempts times.
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  maxAttempts = 3,
  initialDelayMs = 200
): Promise<T> {
  let lastError: Error | undefined;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      // Only retry transient errors; permanent failures fail immediately
      if (!isRetryable(lastError) || attempt >= maxAttempts) {
        break;
      }
      const jitter = 0.5 + Math.random();
      const delayMs = initialDelayMs * Math.pow(2, attempt - 1) * jitter;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

/** Classify errors as transient (worth retrying) or permanent. */
function isRetryable(error: Error): boolean {
  const msg = error.message.toLowerCase();
  return (
    msg.includes("econnreset") ||
    msg.includes("econnrefused") ||
    msg.includes("socket hang up") ||
    msg.includes("503") ||
    msg.includes("502") ||
    msg.includes("rate limit") ||
    msg.includes("deadline exceeded") ||
    msg.includes("timeout") ||
    msg.includes("network") ||
    msg.includes("temporarily unavailable")
  );
}

/** Format error for structured logging with request context */
export function formatApiError(
  message: string,
  params: Record<string, unknown>,
  error: unknown
): { message: string; params: Record<string, unknown>; error: string; stack?: string } {
  return {
    message,
    params,
    error: error instanceof Error ? error.message : String(error),
    stack: error instanceof Error ? error.stack : undefined,
  };
}

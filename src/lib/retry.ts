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
      if (attempt < maxAttempts) {
        const jitter = 0.5 + Math.random(); // 50–150% of base to avoid thundering herd
        const delayMs = initialDelayMs * Math.pow(2, attempt - 1) * jitter;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }
  throw lastError;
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

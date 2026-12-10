/**
 * Bounded, fail-closed execution for funds-custody operations.
 *
 * NOT a retry loop for signed transactions. Upon the first failed/unknown
 * transfer, schedule NO new transfers, drain only already-in-flight work,
 * and return every skipped recipient for recovery reconciliation.
 */
export type TaskOutcome<T> =
  | { index: number; status: 'fulfilled'; value: T }
  | { index: number; status: 'rejected'; error: unknown }
  | { index: number; status: 'skipped' };

export interface BoundedBatchOptions {
  concurrency: number;
  minStartSpacingMs?: number;
}
export const MAX_CUSTODY_CONCURRENCY = 4;

export function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export async function runBoundedFailClosed<T>(
  count: number,
  task: (index: number) => Promise<T>,
  options: BoundedBatchOptions,
): Promise<TaskOutcome<T>[]> {
  const { concurrency, minStartSpacingMs = 0 } = options;
  if (!Number.isInteger(count) || count < 0 || count > 500 ||
      !Number.isInteger(concurrency) || concurrency < 1 || concurrency > MAX_CUSTODY_CONCURRENCY ||
      !Number.isSafeInteger(minStartSpacingMs) || minStartSpacingMs < 0 || minStartSpacingMs > 30_000) {
    throw new Error('CUSTODY_BATCH_INVALID_OPTIONS');
  }
  const outcomes: Array<TaskOutcome<T> | undefined> = new Array(count);
  let cursor = 0;
  let failed = false;
  // Reservations are synchronous; no two async workers can start in the same
  // gap without an assigned start time.
  let nextStart = Date.now();
  await Promise.all(Array.from({ length: Math.min(concurrency, count) }, async () => {
    while (!failed) {
      const index = cursor++;
      if (index >= count) return;
      const start = Math.max(Date.now(), nextStart);
      nextStart = start + minStartSpacingMs;
      if (start > Date.now()) await sleep(start - Date.now());
      if (failed) {
        outcomes[index] = { index, status: 'skipped' };
        return;
      }
      try {
        const value = await task(index);
        outcomes[index] = { index, status: 'fulfilled', value };
      } catch (error) {
        outcomes[index] = { index, status: 'rejected', error };
        failed = true;
      }
    }
  }));
  // Array.map skips sparse holes. Those holes represent recipients we never
  // submitted: materialize them explicitly, or assertCompleteBatch would
  // falsely consider an interrupted distribution successful.
  return Array.from({ length: count }, (_, index): TaskOutcome<T> =>
    outcomes[index] ?? { index, status: 'skipped' },
  );
}

/** Only safe for idempotent public-chain reads. Never call for signed sends. */
export async function retryReadOnlyRpc<T>(
  read: () => Promise<T>,
  options: { attempts?: number; baseDelayMs?: number } = {},
): Promise<T> {
  const attempts = options.attempts ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 300;
  if (!Number.isInteger(attempts) || attempts < 1 || attempts > 5 ||
      !Number.isSafeInteger(baseDelayMs) || baseDelayMs < 0 || baseDelayMs > 10_000) {
    throw new Error('CUSTODY_READ_RETRY_INVALID_OPTIONS');
  }
  let lastError: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try { return await read(); }
    catch (error: any) {
      lastError = error;
      const message = String(error?.message ?? error);
      const status = error?.status ?? error?.code;
      const retryable = status === 429 || status === 503 ||
        /(?:\b429\b|rate.limit|too.many.requests|\b503\b|timeout|ETIMEDOUT|ECONNRESET)/i.test(message);
      if (!retryable || attempt + 1 >= attempts) throw error;
      await sleep(baseDelayMs * (2 ** attempt));
    }
  }
  throw lastError;
}

export function assertCompleteBatch<T>(results: TaskOutcome<T>[], label: string): T[] {
  if (results.some(item => item.status !== 'fulfilled')) {
    const successful = results.filter(item => item.status === 'fulfilled').length;
    const failed = results.filter(item => item.status === 'rejected').length;
    const skipped = results.filter(item => item.status === 'skipped').length;
    throw new Error(label + ': ' + successful + '/' + results.length +
      ' succeeded, ' + failed + ' rejected, ' + skipped +
      ' skipped; reconcile every signed receipt and recipient balance before retry');
  }
  return results.map(item => (item as Extract<TaskOutcome<T>, {status: 'fulfilled'}>).value);
}

/**
 * Parent/worker startup fence. A spawned worker may not open a connection
 * or submit any transaction until its parent has durably written the PID
 * sentinel and explicitly authorizes continuation over stdin.
 *
 * Any parent exit, bad message, or timeout fails closed.
 */
import { Readable } from 'stream';

export const CHILD_START_SIGNAL = 'START';

export function waitForDurableParentStart(
  input: Readable,
  enabled: boolean,
  timeoutMs = 30_000,
): Promise<void> {
  if (!enabled) return Promise.resolve();
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000) {
    return Promise.reject(new Error('BOT_START_GATE_INVALID_TIMEOUT'));
  }
  return new Promise<void>((resolve, reject) => {
    let buffer = '';
    let settled = false;
    const cleanup = () => {
      clearTimeout(timeout);
      input.removeListener('data', onData);
      input.removeListener('end', onEnd);
      input.removeListener('close', onEnd);
      input.removeListener('error', onError);
    };
    const fail = (reason: string) => {
      if (settled) return;
      settled = true;cleanup();
      reject(new Error(reason));
    };
    const onData = (piece: Buffer | string) => {
      if (settled) return;
      buffer += piece.toString();
      if (buffer.length > 64) {
        fail('BOT_START_GATE_INVALID_AUTHORIZATION');
        return;
      }
      const end = buffer.indexOf('\n');
      if (end < 0) return;
      if (buffer.slice(0,end) !== CHILD_START_SIGNAL || buffer.slice(end+1).length > 0) {
        fail('BOT_START_GATE_INVALID_AUTHORIZATION');
        return;
      }
      settled = true;cleanup();resolve();
    };
    const onEnd = () => fail('BOT_START_GATE_PARENT_DISCONNECTED');
    const onError = () => fail('BOT_START_GATE_INPUT_FAILURE');
    const timeout = setTimeout(() => fail('BOT_START_GATE_TIMEOUT'),timeoutMs);
    input.on('data',onData);
    input.once('end',onEnd);
    input.once('close',onEnd);
    input.once('error',onError);
    input.resume();
  });
}

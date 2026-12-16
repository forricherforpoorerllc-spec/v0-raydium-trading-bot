/**
 * Exclusive recovery fence, shared with the dashboard's <sessionId>.pid
 * creation path (which also uses open(..., 'wx')). This prevents another
 * dashboard worker OR recovery CLI from starting between a check and a send.
 *
 * On crash the file stays in place; never auto-steal a stale fence without
 * separately verifying the session's receipts, balances, and process state.
 */
import * as fs from 'fs';
import * as path from 'path';
import { randomBytes } from 'crypto';

export function acquireRecoveryPidFence(directory: string, sessionId: string): () => void {
  if (!/^[A-Za-z0-9_.-]{1,128}$/.test(sessionId) ||
      sessionId === '.' || sessionId === '..') {
    throw new Error('CUSTODY_RECOVERY_INVALID_FENCE_ID');
  }
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const fence = path.join(directory, sessionId + '.pid');
  const owner = `recovery:${process.pid}:${randomBytes(16).toString('hex')}\n`;
  let fd: number;
  try {
    fd = fs.openSync(fence, 'wx', 0o600);
  } catch (err: any) {
    if (err?.code === 'EEXIST') {
      throw new Error('CUSTODY_RECOVERY_PID_FENCE_PRESENT: verify the running or interrupted worker before recovery');
    }
    throw err;
  }
  try {
    fs.writeFileSync(fd, owner, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  const syncDirectory = () => {
    const dfd = fs.openSync(directory, 'r');
    try { fs.fsyncSync(dfd); } finally { fs.closeSync(dfd); }
  };
  syncDirectory();
  let released = false;
  return () => {
    if (released) return;
    // PID fences may never be removed by a non-owner or after replacement.
    // A mismatched/stolen marker remains fenced for operator review.
    if (fs.readFileSync(fence, 'utf8') !== owner) {
      throw new Error('CUSTODY_RECOVERY_FENCE_OWNERSHIP_CHANGED');
    }
    fs.unlinkSync(fence);
    syncDirectory();
    released = true;
  };
}

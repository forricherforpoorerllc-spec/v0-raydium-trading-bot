/**
 * Durable, key-free custody transfer receipt journal.
 *
 * A "prepared" record is fsync'd before any RPC broadcast. Unknown outcomes
 * remain unresolved across restarts; they cannot be treated as failed or safe
 * to retry without inspecting the original signature.
 *
 * NOTE: SESSION_DIR / CUSTODY_JOURNAL_DIR MUST be on persistent storage.
 */
import * as fs from 'fs';
import * as path from 'path';
import { createHash, randomBytes } from 'crypto';
import { Connection, Transaction } from '@solana/web3.js';
import bs58 from 'bs58';

export type CustodyJournalState = 'prepared' | 'submitted' | 'confirmed' | 'failed' | 'unknown';

export interface CustodyJournalEntry {
  version: 1;
  signature: string;
  sessionId: string;
  state: CustodyJournalState;
  payer: string;
  lastValidBlockHeight: number;
  transactionSha256: string;
  createdAt: string;
  updatedAt: string;
  note?: string;
  /** Operation identity persisted before any network send. */
  purpose?: string;
}

function journalDir(): string {
  const root = process.env.CUSTODY_JOURNAL_DIR ||
    path.join(process.env.SESSION_DIR || path.join(process.cwd(), 'sessions'), '.custody-journal');
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  return root;
}
function safeSessionId(value: string): string {
  if (!/^[a-zA-Z0-9_.-]{1,128}$/.test(value)) {
    throw new Error('Invalid custody session ID');
  }
  return value;
}
function pathFor(signature: string, sessionId: string): string {
  if (!/^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(signature)) {
    throw new Error('Invalid custody transaction signature');
  }
  return path.join(journalDir(), safeSessionId(sessionId) + '__' + signature + '.json');
}
function writeDurable(file: string, contents: string, flags: 'wx' | 'w'): void {
  const fd = fs.openSync(file, flags, 0o600);
  try {
    fs.writeFileSync(fd, contents, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}
function syncJournalDirectory(filename: string): void {
  // File fsync alone cannot guarantee the NEW directory entry survives a
  // sudden crash. Both initial create and atomic rename must sync the dir.
  const fd=fs.openSync(path.dirname(filename),'r');
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}
function readEntry(file: string): CustodyJournalEntry {
  const data = JSON.parse(fs.readFileSync(file, 'utf8')) as CustodyJournalEntry;
  if (data.version !== 1 || !data.signature || !data.sessionId ||
    !['prepared', 'submitted', 'confirmed', 'failed', 'unknown'].includes(data.state)) {
    throw new Error('Malformed custody journal: ' + file);
  }
  return data;
}
function replaceEntry(file: string, entry: CustodyJournalEntry): void {
  const temp = file + '.' + process.pid + '.' + randomBytes(4).toString('hex') + '.tmp';
  try {
    writeDurable(temp, JSON.stringify(entry), 'wx');
    fs.renameSync(temp, file);
    syncJournalDirectory(file);
  } finally {
    try { fs.unlinkSync(temp); } catch { /* expected on successful rename */ }
  }
}

export function prepareCustodyJournal(
  transaction: Transaction,
  signature: string,
  lastValidBlockHeight: number,
  sessionId = process.env.BOT_SESSION_ID || 'standalone',
  purpose?: string,
): CustodyJournalEntry {
  if (!Number.isSafeInteger(lastValidBlockHeight) || lastValidBlockHeight < 1) {
    throw new Error('Cannot journal transaction with invalid expiry height');
  }
  if(purpose!==undefined && !/^[A-Za-z0-9_.-]{1,64}$/.test(purpose))
    throw Error('CUSTODY_INVALID_PURPOSE')
  const file = pathFor(signature, sessionId);
  const now = new Date().toISOString();
  const entry: CustodyJournalEntry = {
    version: 1, signature, sessionId, state: 'prepared',
    payer: transaction.feePayer?.toBase58() || '',
    lastValidBlockHeight,
    ...(purpose?{purpose}:{}),
    transactionSha256: createHash('sha256').update(transaction.serialize()).digest('hex'),
    createdAt: now, updatedAt: now,
  };
  if (!entry.payer) throw new Error('Cannot journal custody transfer without fee payer');
  if (!transaction.signature || bs58.encode(transaction.signature) !== signature) {
    throw new Error('CUSTODY_JOURNAL_SIGNATURE_MISMATCH');
  }
  // O_EXCL is intentional: never overwrite a pending transfer with the same
  // transaction signature, and never submit if journal persistence fails.
  writeDurable(file, JSON.stringify(entry), 'wx');
  syncJournalDirectory(file);
  // Atomic two-recipient custody operations require a durable, UNIQUE
  // operation identity before network submission. The hard link is an
  // exclusive, same-filesystem claim of the ORIGINAL signed journal record;
  // concurrent processes cannot each claim the same operation purpose.
  // Standard custody transfers and other journal purposes are unchanged.
  if (purpose && /^atomic_[0-9a-f]{40}$/.test(purpose)) {
    const operationFile = path.join(journalDir(), safeSessionId(sessionId) +
      '__' + purpose + '.operation');
    try {
      fs.linkSync(file, operationFile);
      syncJournalDirectory(operationFile);
    } catch (error: any) {
      // The newly prepared signature was never sent. An existing operation
      // may already be on-chain, so NEVER submit a replacement transaction.
      // Keep the existing operation link untouched.
      if (error?.code === 'EEXIST') {
        try { fs.unlinkSync(file); syncJournalDirectory(file); } catch {}
        throw Error('CUSTODY_ATOMIC_OPERATION_ALREADY_PREPARED');
      }
      throw Error('CUSTODY_ATOMIC_OPERATION_RESERVATION_UNAVAILABLE');
    }
  }
  return entry;
}

export function markCustodyJournal(
  signature: string,
  state: CustodyJournalState,
  note = '',
  sessionId = process.env.BOT_SESSION_ID || 'standalone',
): CustodyJournalEntry {
  const file = pathFor(signature, sessionId);
  const old = readEntry(file);
  if (old.signature !== signature || old.sessionId !== sessionId) throw new Error('Custody journal identity mismatch');
  if ((old.state === 'confirmed' || old.state === 'failed') && state !== old.state) {
    throw new Error('Cannot overwrite terminal custody settlement state');
  }
  const entry = { ...old, state, updatedAt: new Date().toISOString(), note: note.slice(0, 300) };
  replaceEntry(file, entry);
  return entry;
}

/**
 * Read the immutable first-signer identity reserved for an atomic payout.
 * This remains valid after the signature journal state is atomically renamed.
 * No network request is made and no new custody transaction is signed.
 */
export function findCustodyAtomicOperation(
  sessionId:string,purpose:string,
):CustodyJournalEntry|null{
  if(!/^atomic_[0-9a-f]{40}$/.test(purpose))
    throw Error('CUSTODY_INVALID_ATOMIC_OPERATION');
  const file=path.join(journalDir(),safeSessionId(sessionId)+
    '__'+purpose+'.operation');
  if(!fs.existsSync(file))return null;
  const entry=readEntry(file);
  if(entry.sessionId!==sessionId||entry.purpose!==purpose)
    throw Error('CUSTODY_ATOMIC_OPERATION_IDENTITY_MISMATCH');
  return entry;
}
export function listCustodyJournal(
  sessionId = process.env.BOT_SESSION_ID || 'standalone',
): CustodyJournalEntry[] {
  const prefix = safeSessionId(sessionId) + '__';
  return fs.readdirSync(journalDir())
    .filter(f => f.startsWith(prefix) && f.endsWith('.json'))
    .map(f => readEntry(path.join(journalDir(), f)));
}
export function pendingCustodyJournal(
  sessionId = process.env.BOT_SESSION_ID || 'standalone',
): CustodyJournalEntry[] {
  return listCustodyJournal(sessionId).filter(e => e.state !== 'confirmed' && e.state !== 'failed');
}

export async function reconcileCustodyJournal(
  connection: Connection,
  sessionId = process.env.BOT_SESSION_ID || 'standalone',
): Promise<{ checked: number; confirmed: number; failed: number; unresolved: number }> {
  const pending = pendingCustodyJournal(sessionId);
  for (const entry of pending) {
    let response;
    try {
      response = await connection.getSignatureStatuses([entry.signature], {
        searchTransactionHistory: true,
      });
    } catch (error) {
      // Never turn an RPC outage into a failed transaction.
      throw new Error('Unable to reconcile custody journal; RPC unavailable: ' +
        (error instanceof Error ? error.message : String(error)));
    }
    const status = response.value[0];
    // Do not release the restart gate on a reversible confirmed receipt.
    if (status?.confirmationStatus === 'finalized' && status.err) {
      markCustodyJournal(entry.signature, 'failed', JSON.stringify(status.err), sessionId);
    } else if (status?.confirmationStatus === 'finalized' && !status.err) {
      markCustodyJournal(entry.signature, 'confirmed', 'Finalized on-chain signature status', sessionId);
    } else {
      markCustodyJournal(entry.signature, 'unknown', 'Signature not finalized; original transfer must be reconciled', sessionId);
    }
  }
  // Include ALREADY failed records, not merely failures discovered in this
  // invocation. Otherwise the first restart blocks and the next restart
  // silently forgets a terminal failure.
  const all = listCustodyJournal(sessionId);
  const confirmed = all.filter(e => e.state === 'confirmed').length;
  const failed = all.filter(e => e.state === 'failed').length;
  const unresolved = all.length - confirmed - failed;
  return { checked: pending.length, confirmed, failed, unresolved };
}

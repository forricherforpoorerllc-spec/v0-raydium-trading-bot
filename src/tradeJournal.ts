/**
 * Durable, key-free signature ledger for signed swaps and Jito bundles.
 * Must be fsync'd before ANY trade submission. Never infer a missing RPC
 * status means the trade failed; unknown results block resumed trading.
 */
import * as fs from 'fs';
import * as path from 'path';
import { createHash, randomBytes } from 'crypto';
import { Connection, VersionedTransaction, SendTransactionError, SystemProgram } from '@solana/web3.js';
import bs58 from 'bs58';

export type TradeJournalState = 'prepared' | 'submitted' | 'confirmed' | 'failed' | 'unknown';
export interface TradeJournalEntry {
  version: 1;
  sessionId: string;
  signature: string;
  payer: string;
  kind: 'swap' | 'jito-bundle' | 'pool-create';
  bundleKey?: string;
  /** Expected number of signed transactions including the tip. */
  bundleSize?: number;
  sha256: string;
  state: TradeJournalState;
  slot?: number;
  note?: string;
  /** Owner withdrawal evidence only; never authorizes resuming trades. */
  preflightRejection?: { blockhash: string; observedSlot: number; lastValidBlockHeight: number };
  createdAt: string;
  updatedAt: string;
}

function root(): string {
  const dir = process.env.TRADE_JOURNAL_DIR || path.join(
    process.env.SESSION_DIR || path.join(process.cwd(),'sessions'), '.trade-journal',
  );
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  return dir;
}
function safe(value: string): string {
  if (!/^[a-zA-Z0-9_.-]{1,128}$/.test(value)) throw new Error('Invalid trade journal session ID');
  return value;
}
function fileFor(signature: string, sessionId: string): string {
  if (!/^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(signature)) throw new Error('Invalid trade signature');
  return path.join(root(),safe(sessionId)+'__'+signature+'.json');
}
function durableWrite(filename: string,contents: string, exclusive: boolean): void {
  const fd = fs.openSync(filename,exclusive?'wx':'w',0o600);
  try {
    fs.writeFileSync(fd,contents,'utf8');
    fs.fsyncSync(fd);
  } finally {fs.closeSync(fd);}
}
function syncDir(filename: string): void {
  const fd=fs.openSync(path.dirname(filename),'r');
  try {fs.fsyncSync(fd);} finally {fs.closeSync(fd);}
}
function updateFile(filename: string, entry: TradeJournalEntry): void {
  const temp=filename+'.'+process.pid+'.'+randomBytes(4).toString('hex')+'.tmp';
  try {
    durableWrite(temp,JSON.stringify(entry),true);
    fs.renameSync(temp,filename);
    syncDir(filename);
  } finally {try{fs.unlinkSync(temp);}catch{}}
}
function readOne(filename: string): TradeJournalEntry {
  const data=JSON.parse(fs.readFileSync(filename,'utf8')) as TradeJournalEntry;
  if (data.version!==1 || !data.sessionId || !data.signature ||
      !['prepared','submitted','confirmed','failed','unknown'].includes(data.state)) {
    throw new Error('Malformed trade journal: '+filename);
  }
  return data;
}
export function prepareTradeJournal(
  tx: VersionedTransaction, signature: string, kind: TradeJournalEntry['kind'],
  sessionId = process.env.BOT_SESSION_ID || 'standalone', bundleKey?: string,
  bundleSize?: number,
): TradeJournalEntry {
  if (!tx.message.staticAccountKeys[0]) throw new Error('Unsigned trade payer');
  if (tx.signatures.length !== tx.message.header.numRequiredSignatures ||
      tx.signatures.some(sig=>sig.every(byte=>byte===0))) throw new Error('Unsigned trade receipt');
  // An incorrect indexing signature would make later RPC reconciliation query
  // the wrong transaction and could falsely authorize another transfer.
  if (bs58.encode(Buffer.from(tx.signatures[0])) !== signature) {
    throw new Error('TRADE_JOURNAL_SIGNATURE_MISMATCH');
  }
  if (kind === 'jito-bundle' && (
      !bundleKey || !Number.isSafeInteger(bundleSize) ||
      (bundleSize as number) < 2 || (bundleSize as number) > 5)) {
    throw new Error('JITO_BUNDLE_INVALID_RECEIPT_GROUP');
  }
  if (kind !== 'jito-bundle' && (bundleKey !== undefined || bundleSize !== undefined)) {
    throw new Error('TRADE_JOURNAL_UNEXPECTED_BUNDLE_METADATA');
  }
  const now = new Date().toISOString();
  const entry:TradeJournalEntry={
    version:1,sessionId:safe(sessionId),signature,kind,bundleKey,bundleSize,
    payer:tx.message.staticAccountKeys[0].toBase58(),
    sha256:createHash('sha256').update(tx.serialize()).digest('hex'),
    state:'prepared',createdAt:now,updatedAt:now,
  };
  const file=fileFor(signature,sessionId);
  // EEXIST is deliberately fatal: never rebroadcast a previously recorded
  // transaction with an unknown settlement outcome.
  durableWrite(file,JSON.stringify(entry),true);
  syncDir(file);
  return entry;
}
export function markTradeJournal(
  signature: string, state: TradeJournalState,
  sessionId = process.env.BOT_SESSION_ID || 'standalone',
  note = '', slot?: number,
): TradeJournalEntry {
  const filename=fileFor(signature,sessionId);
  const old=readOne(filename);
  if (old.sessionId!==sessionId || old.signature!==signature) throw new Error('Trade receipt identity mismatch');
  if ((old.state==='confirmed' || old.state==='failed') && state!==old.state) {
    throw new Error('Cannot overwrite terminal trade receipt');
  }
  // The durable journal represents a SINGLE already-signed transaction.
  // After the network request begins or acknowledgement becomes uncertain,
  // it must NEVER be downgraded to the pre-submission state. A crash or
  // duplicate API call must not erase the ambiguity that protects the wallet.
  const allowedNext:Record<TradeJournalState,readonly TradeJournalState[]>={
    prepared:['prepared','submitted','unknown','confirmed','failed'],
    submitted:['submitted','unknown','confirmed','failed'],
    unknown:['unknown','confirmed','failed'],
    confirmed:['confirmed'],
    failed:['failed'],
  };
  if(!allowedNext[old.state]?.includes(state))
    throw new Error('TRADE_JOURNAL_ILLEGAL_STATE_REGRESSION');
  if (slot!==undefined && (!Number.isSafeInteger(slot) || slot<1))
    throw new Error('Invalid trade receipt slot');
  if (state==='confirmed' && !Number.isSafeInteger(slot??old.slot))
    throw new Error('TRADE_JOURNAL_CONFIRMED_SLOT_REQUIRED');
  if (old.slot!==undefined && slot!==undefined && old.slot!==slot)
    throw new Error('TRADE_JOURNAL_SLOT_IMMUTABLE');
  const entry={...old,state,slot:slot??old.slot,note:note.slice(0,260),updatedAt:new Date().toISOString()};
  updateFile(filename,entry);
  return entry;
}
/**
 * Record evidence only for the direct submitter's single send with preflight
 * enabled, not for transport failures, bundle sends or accepted signatures.
 * The ordinary journal state remains unknown until normal reconciliation.
 */
export function recordDirectPreflightRejection(
  tx: VersionedTransaction, signature: string, error: unknown,
  observedSlot: number, lastValidBlockHeight: number,
  sessionId = process.env.BOT_SESSION_ID || 'standalone',
): void {
  if (!(error instanceof SendTransactionError) ||
      !error.message.startsWith('Simulation failed.') ||
      !error.transactionError.message.startsWith('Transaction simulation failed:') ||
      !error.transactionError.logs?.some(line => typeof line === 'string' && line.includes(' failed:'))) return;
  if (!Number.isSafeInteger(observedSlot) || observedSlot < 1 ||
      !Number.isSafeInteger(lastValidBlockHeight) || lastValidBlockHeight < 1) return;
  const first=tx.message.compiledInstructions[0];
  const program=first && tx.message.staticAccountKeys[first.programIdIndex];
  // Do not make any expiry inference about durable nonce transactions or
  // messages whose first instruction program cannot be identified.
  if (!program || (program.equals(SystemProgram.programId) &&
      (first.data.length < 4 || Buffer.from(first.data).readUInt32LE(0) === 4))) return;
  const filename=fileFor(signature,sessionId);
  const entry=readOne(filename);
  if (entry.sessionId!==sessionId || entry.signature!==signature ||
      entry.kind!=='swap' || entry.bundleKey!==undefined ||
      entry.bundleSize!==undefined || entry.state!=='unknown' ||
      entry.preflightRejection ||
      bs58.encode(Buffer.from(tx.signatures[0]))!==signature ||
      entry.sha256!==createHash('sha256').update(tx.serialize()).digest('hex')) return;
  updateFile(filename,{...entry,preflightRejection:{
    blockhash:tx.message.recentBlockhash,observedSlot,lastValidBlockHeight,
  },updatedAt:new Date().toISOString()});
}
export function listTradeJournal(sessionId=process.env.BOT_SESSION_ID || 'standalone'): TradeJournalEntry[] {
  const prefix=safe(sessionId)+'__';
  return fs.readdirSync(root()).filter(f=>f.startsWith(prefix)&&f.endsWith('.json'))
    .map(f=>readOne(path.join(root(),f)));
}
export async function reconcileTradeJournal(
  conn:Connection,sessionId=process.env.BOT_SESSION_ID || 'standalone',
): Promise<{checked:number;confirmed:number;failed:number;unresolved:number}> {
  const entries=listTradeJournal(sessionId);
  const pending=entries.filter(e=>e.state!=='confirmed'&&e.state!=='failed');
  for (let i=0;i<pending.length;i+=50) {
    const group=pending.slice(i,i+50);
    let reply;
    try {
      reply=await conn.getSignatureStatuses(group.map(e=>e.signature),{searchTransactionHistory:true});
    } catch(error:any) {
      throw new Error('TRADE_JOURNAL_RPC_UNAVAILABLE: '+(error?.message||String(error)));
    }
    if (!Array.isArray(reply?.value)||reply.value.length!==group.length) {
      throw new Error('TRADE_JOURNAL_INCOMPLETE_STATUS_RESPONSE');
    }
    for(let j=0;j<group.length;j++) {
      const entry=group[j],status=reply.value[j];
      // A confirmed (non-finalized) signature can still be rolled back. Resume
      // requires finalized settlement of this exact signature, including errors.
      if(status?.confirmationStatus==='finalized' && status.err) {
        markTradeJournal(entry.signature,'failed',sessionId,JSON.stringify(status.err));
      } else if(status?.confirmationStatus==='finalized' && !status.err) {
        markTradeJournal(entry.signature,'confirmed',sessionId,'Finalized chain receipt',status.slot);
      } else {
        markTradeJournal(entry.signature,'unknown',sessionId,'Not finalized; retain original signature and block new trades');
      }
    }
  }
  const final=listTradeJournal(sessionId);
  const byBundle=new Map<string,TradeJournalEntry[]>();
  for(const entry of final) {
    if (!entry.bundleKey) continue;
    const arr=byBundle.get(entry.bundleKey)||[];
    arr.push(entry);byBundle.set(entry.bundleKey,arr);
  }
  for(const [bundle,group] of byBundle) {
    // If a process crashed half way through fsync-ing the Jito bundle, the
    // surviving signatures cannot prove completeness or atomicity.
    const expectedSizes=new Set(group.map(e=>e.bundleSize));
    if (expectedSizes.size !== 1 || [...expectedSizes][0] === undefined) {
      throw new Error('JITO_BUNDLE_MISSING_MEMBER_COUNT: '+bundle);
    }
    const expected=[...expectedSizes][0]!;
    if (group.length !== expected || new Set(group.map(e=>e.signature)).size !== expected) {
      throw new Error('JITO_BUNDLE_INCOMPLETE_JOURNAL: '+bundle);
    }
    if(group.some(e=>e.kind !== 'jito-bundle')) {
      throw new Error('JITO_BUNDLE_INVALID_GROUP_KIND: '+bundle);
    }
    const confirmedCount=group.filter(e=>e.state==='confirmed').length;
    if (confirmedCount>0 && confirmedCount!==expected) {
      // Partial landing (including uncled transaction replay) may have
      // irreversible balance consequences. Stop ALL other operations.
      throw new Error('JITO_BUNDLE_PARTIAL_SETTLEMENT: '+bundle);
    }
    const settledSlots=new Set(group.filter(e=>e.state==='confirmed'&&e.slot!==undefined).map(e=>e.slot));
    if(settledSlots.size>1) throw new Error('JITO_BUNDLE_CROSS_SLOT_REPLAY: '+bundle);
    if(group.some(e=>e.state==='confirmed'&&!e.slot)) {
      // Missing slots cannot establish atomicity after process restart.
      throw new Error('JITO_BUNDLE_MISSING_RECEIPT_SLOT: '+bundle);
    }
  }
  const failed=final.filter(e=>e.state==='failed').length;
  const confirmed=final.filter(e=>e.state==='confirmed').length;
  return {checked:pending.length,confirmed,failed,unresolved:final.length-confirmed-failed};
}

/**
 * Durable, key-free signature ledger for signed swaps and Jito bundles.
 * Must be fsync'd before ANY trade submission. Never infer a missing RPC
 * status means the trade failed; unknown results block resumed trading.
 */
import * as fs from 'fs';
import * as path from 'path';
import { createHash, randomBytes } from 'crypto';
import { Connection, VersionedTransaction } from '@solana/web3.js';

export type TradeJournalState = 'prepared' | 'submitted' | 'confirmed' | 'failed' | 'unknown';
export interface TradeJournalEntry {
  version: 1;
  sessionId: string;
  signature: string;
  payer: string;
  kind: 'swap' | 'jito-bundle';
  bundleKey?: string;
  sha256: string;
  state: TradeJournalState;
  slot?: number;
  note?: string;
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
): TradeJournalEntry {
  if (!tx.message.staticAccountKeys[0]) throw new Error('Unsigned trade payer');
  if (tx.signatures.length !== tx.message.header.numRequiredSignatures ||
      tx.signatures.some(sig=>sig.every(byte=>byte===0))) throw new Error('Unsigned trade receipt');
  const now = new Date().toISOString();
  const entry:TradeJournalEntry={
    version:1,sessionId:safe(sessionId),signature,kind,bundleKey,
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
  if (slot!==undefined && (!Number.isSafeInteger(slot) || slot<1)) throw new Error('Invalid trade receipt slot');
  const entry={...old,state,slot:slot??old.slot,note:note.slice(0,260),updatedAt:new Date().toISOString()};
  updateFile(filename,entry);
  return entry;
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
      if(status?.err) {
        markTradeJournal(entry.signature,'failed',sessionId,JSON.stringify(status.err));
      } else if(status && (status.confirmationStatus==='confirmed'||status.confirmationStatus==='finalized')) {
        markTradeJournal(entry.signature,'confirmed',sessionId,'Verified chain receipt',status.slot);
      } else {
        markTradeJournal(entry.signature,'unknown',sessionId,'No verified receipt; never assume not broadcast');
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

/**
 * Fail-closed durable journal for independent Jupiter swaps.
 *
 * MUST use a persistent, shared, single-writer filesystem mount. Without it
 * execution is disabled. No transaction bytes, private keys or RPC secrets
 * are written. A wallet-wide exclusive lock prevents starting a second swap
 * while the first outcome remains unknown. A crash leaves the lock in place.
 *
 * No transparent retransmission. Explicit new user consent is required after
 * a genuinely finalized terminal outcome.
 */
import * as fs from 'fs';
import * as path from 'path';
import {createHash,randomBytes} from 'crypto';
import type {JupiterPreparedSpotOrder} from './jupiterOrder';
export type SpotJournalState='prepared'|'submitted'|'unknown'|'finalized-verified'|
  'finalized-failed'|'finalized-policy-violation';
export interface SpotJournalRecord{
  version:1;signature:string;taker:string;requestId:string;orderSha256:string;
  signedMessageSha256:string;state:SpotJournalState;createdAt:string;updatedAt:string;
  note:string;
}
function root():string{
  const folder=process.env.JUPITER_SPOT_PERSISTENT_JOURNAL_DIR;
  if(!folder||!path.isAbsolute(folder)||folder.startsWith('/tmp')||
     folder.startsWith('/var/tmp')||folder.includes('..'))
    throw Error('SPOT_JOURNAL_PERSISTENT_STORAGE_REQUIRED');
  fs.mkdirSync(folder,{recursive:true,mode:0o700});
  const stat=fs.lstatSync(folder);
  if(!stat.isDirectory()||stat.isSymbolicLink())throw Error('SPOT_JOURNAL_BAD_ROOT');
  return folder;
}
function safe(value:string,label:string):string{
  if(!/^[1-9A-HJ-NP-Za-km-z]{32,100}$/.test(value))
    throw Error('SPOT_JOURNAL_INVALID_'+label);
  return value;
}
function recordPath(dir:string,sig:string){
  return path.join(dir,'sig-'+safe(sig,'SIGNATURE')+'.json');
}
function lockPath(dir:string,wallet:string){
  return path.join(dir,'wallet-'+safe(wallet,'WALLET')+'.lock');
}
function syncDir(dir:string){
  const f=fs.openSync(dir,'r');try{fs.fsyncSync(f);}finally{fs.closeSync(f);}
}
function durableCreate(file:string,contents:string):void{
  const fd=fs.openSync(file,'wx',0o600);
  try{fs.writeFileSync(fd,contents);fs.fsyncSync(fd);}
  finally{fs.closeSync(fd);}
  syncDir(path.dirname(file));
}
function durableReplace(file:string,contents:string):void{
  const tmp=file+'.'+process.pid+'.'+randomBytes(6).toString('hex')+'.tmp';
  try {
    durableCreate(tmp,contents);
    fs.renameSync(tmp,file);
    syncDir(path.dirname(file));
  } finally {try{fs.unlinkSync(tmp);}catch{}}
}
export function readStandaloneSpotJournal(signature:string):SpotJournalRecord|null{
  const file=recordPath(root(),signature);
  if(!fs.existsSync(file))return null;
  const v=JSON.parse(fs.readFileSync(file,'utf8')) as SpotJournalRecord;
  if(v.version!==1||v.signature!==signature||
     !['prepared','submitted','unknown','finalized-verified','finalized-failed',
       'finalized-policy-violation'].includes(v.state)||
     !/^[a-f0-9]{64}$/.test(v.orderSha256)||
     !/^[a-f0-9]{64}$/.test(v.signedMessageSha256)||
     !/^[1-9A-HJ-NP-Za-km-z]{32,100}$/.test(v.taker))
    throw Error('SPOT_JOURNAL_CORRUPTED');
  return v;
}
export function prepareStandaloneSpotJournal(
  order:JupiterPreparedSpotOrder,signature:string,signedBase64:string,
):SpotJournalRecord{
  const dir=root();
  safe(signature,'SIGNATURE');safe(order.taker,'WALLET');
  const prior=readStandaloneSpotJournal(signature);
  if(prior)throw Error('SPOT_JOURNAL_SIGNATURE_ALREADY_REGISTERED');
  const lock=lockPath(dir,order.taker);
  // Never reclaim a stale lock automatically; reconcile before release.
  durableCreate(lock,signature);
  const now=new Date().toISOString();
  const record:SpotJournalRecord={
    version:1,signature,taker:order.taker,requestId:order.requestId,
    orderSha256:createHash('sha256').update(JSON.stringify(order)).digest('hex'),
    signedMessageSha256:createHash('sha256').update(signedBase64).digest('hex'),
    state:'prepared',createdAt:now,updatedAt:now,note:'',
  };
  // If this fails, the lock remains and safely blocks another submission.
  durableCreate(recordPath(dir,signature),JSON.stringify(record));
  return record;
}
export function markStandaloneSpotJournal(
  signature:string,state:SpotJournalState,note='',
):SpotJournalRecord {
  const dir=root(),file=recordPath(dir,signature);
  const previous=readStandaloneSpotJournal(signature);
  if(!previous)throw Error('SPOT_JOURNAL_SIGNATURE_NOT_FOUND');
  const terminal=(x:SpotJournalState)=>x.startsWith('finalized-');
  if(terminal(previous.state)&&previous.state!==state)
    throw Error('SPOT_JOURNAL_TERMINAL_STATE_IMMUTABLE');
  if((state==='prepared'&&previous.state!=='prepared')||
     (state==='submitted'&&previous.state!=='prepared'&&previous.state!=='submitted')||
     (state==='unknown'&&terminal(previous.state))) {
    throw Error('SPOT_JOURNAL_ILLEGAL_TRANSITION');
  }
  const updated={...previous,state,updatedAt:new Date().toISOString(),note:note.slice(0,120)};
  durableReplace(file,JSON.stringify(updated));
  if(terminal(state))releaseFinalizedStandaloneSpotLock(signature);
  return updated;
}

/**
 * Crash recovery: the durable finalized record may have been committed just
 * before process termination, leaving the old wallet lock on disk.
 *
 * Unlock ONLY if this exact signature has a recorded terminal result and the
 * lock still names that same signature. If another transaction owns the lock
 * we do not remove it. An unknown/prepared/submitted record never unlocks.
 */
export function releaseFinalizedStandaloneSpotLock(signature:string):boolean{
  const entry=readStandaloneSpotJournal(signature);
  if(!entry||!entry.state.startsWith('finalized-'))
    throw Error('SPOT_JOURNAL_NOT_FINALIZED');
  const dir=root(),file=lockPath(dir,entry.taker);
  if(!fs.existsSync(file))return false;
  if(fs.readFileSync(file,'utf8')!==signature)return false;
  fs.unlinkSync(file);
  syncDir(dir);
  return true;
}
export function requireSpotJournalOrderIdentity(
  entry:SpotJournalRecord,order:JupiterPreparedSpotOrder,signature:string,
):void{
  if(entry.signature!==signature||entry.taker!==order.taker||
     entry.requestId!==order.requestId||
     entry.orderSha256!==createHash('sha256').update(JSON.stringify(order)).digest('hex'))
    throw Error('SPOT_JOURNAL_ORDER_IDENTITY_MISMATCH');
}

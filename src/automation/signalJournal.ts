/** Exclusive source-signal claim, fsynced before any eligible trading action. */
import * as fs from 'fs';
import * as path from 'path';
import {createHash,randomBytes} from 'crypto';

export type SignalState='claimed'|'skipped-no-send'|'finalized'|'unknown';
export type SignalEntry={version:1;sourceSignature:string;strategy:'copy'|'sniper';
  owner:string;mint:string;state:SignalState;tradeSignature?:string;
  reason?:string;createdAt:string;updatedAt:string};
function directory():string{
  const dir=process.env.AUTOMATION_JOURNAL_DIR;
  if(!dir||!path.isAbsolute(dir))throw Error('AUTOMATION_PERSISTENT_JOURNAL_REQUIRED');
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  return dir;
}
function fileFor(entry:Pick<SignalEntry,'sourceSignature'|'strategy'|'owner'>):string{
  if(!/^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(entry.sourceSignature)||
     !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(entry.owner)||
     !['copy','sniper'].includes(entry.strategy))throw Error('AUTOMATION_JOURNAL_BAD_IDENTITY');
  return path.join(directory(),createHash('sha256').update(
    entry.strategy+'|'+entry.owner+'|'+entry.sourceSignature).digest('hex')+'.json');
}
function syncDir(dir:string){const fd=fs.openSync(dir,'r');try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}}
function write(file:string,value:SignalEntry,exclusive=false){
  if(exclusive){const fd=fs.openSync(file,'wx',0o600);
    try{fs.writeFileSync(fd,JSON.stringify(value));fs.fsyncSync(fd)}
    finally{fs.closeSync(fd)}
  }else{
    const tmp=file+'.'+process.pid+'.'+randomBytes(4).toString('hex')+'.tmp';
    try{const fd=fs.openSync(tmp,'wx',0o600);
      try{fs.writeFileSync(fd,JSON.stringify(value));fs.fsyncSync(fd)}
      finally{fs.closeSync(fd)}
      fs.renameSync(tmp,file);
    }finally{try{fs.unlinkSync(tmp)}catch{}}
  }
  syncDir(path.dirname(file));
}
export function claimSignal(input:Pick<SignalEntry,'sourceSignature'|'strategy'|'owner'|'mint'>):SignalEntry{
  const file=fileFor(input),now=new Date().toISOString();
  const entry:SignalEntry={...input,version:1,state:'claimed',createdAt:now,updatedAt:now};
  // EEXIST is intentionally fatal even when the prior result was unknown.
  write(file,entry,true);return entry;
}
export function readSignal(input:Pick<SignalEntry,'sourceSignature'|'strategy'|'owner'>):SignalEntry|null{
  const file=fileFor(input);
  if(!fs.existsSync(file))return null;
  const item=JSON.parse(fs.readFileSync(file,'utf8')) as SignalEntry;
  if(item.version!==1||item.owner!==input.owner||
     item.strategy!==input.strategy||item.sourceSignature!==input.sourceSignature||
     !['claimed','skipped-no-send','finalized','unknown'].includes(item.state))
    throw Error('AUTOMATION_JOURNAL_CORRUPT');
  return item;
}
export function markSignal(entry:SignalEntry,state:Exclude<SignalState,'claimed'>,
  details:{tradeSignature?:string;reason?:string}={}):SignalEntry{
  const old=readSignal(entry);
  if(!old||old.state!=='claimed')throw Error('AUTOMATION_JOURNAL_ALREADY_TERMINAL');
  if(state==='finalized'&&
     (!details.tradeSignature||!/^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(details.tradeSignature)))
    throw Error('AUTOMATION_JOURNAL_FINAL_RECEIPT_REQUIRED');
  const updated={...old,state,...details,reason:details.reason?.slice(0,160),
    updatedAt:new Date().toISOString()};
  write(fileFor(entry),updated);return updated;
}

/** One automated strategy per funded wallet; a crash or unknown result locks it. */
export async function withAutomationOwnerLock<T>(owner:string,
  action:()=>Promise<T>):Promise<T>{
  if(!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(owner))
    throw Error('AUTOMATION_INVALID_OWNER');
  const dir=directory();
  const file=path.join(dir,'owner-'+owner+'.lock');
  const fd=fs.openSync(file,'wx',0o600);
  try{fs.writeFileSync(fd,JSON.stringify({owner,pid:process.pid,at:Date.now()}));
    fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
  syncDir(dir);
  let resolved=false;
  try{const value=await action();resolved=true;return value}
  catch(error){
    if(error&&typeof error==='object'&&
       (error as {noBroadcastProven?:unknown}).noBroadcastProven===true)
      resolved=true;
    throw error;
  }
  finally{if(resolved){fs.unlinkSync(file);syncDir(dir)}}
}

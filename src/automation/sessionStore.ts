/** Encrypted, owner-scoped automation configuration on the existing durable disk. */
import * as fs from 'fs';
import * as path from 'path';
import {createCipheriv,createDecipheriv,randomBytes} from 'crypto';
import bs58 from 'bs58';
import {Keypair,PublicKey} from '@solana/web3.js';
import {assertRecoveryPersistentMount} from '../../lib/recovery-storage';

export type AutomationMode='copy'|'sniper';
export type AutomationStatus='active'|'executing'|'stopping'|'stopped'|'completed'|'blocked';
export type AutomationSession={version:1;id:string;userId:string;mode:AutomationMode;
  owner:string;source?:string;encryptedSigner:string;status:AutomationStatus;
  approvedFeeBps:50;maxBuyLamports:string;maxTotalPrincipalLamports:string;
  maxBuys:number;holdMs:number;expiresAt:number;createdAt:number;
  lastResult?:string};
type CreateInput={userId:string;mode:AutomationMode;secretKey:string;
  source?:string;maxBuyLamports:string;maxTotalPrincipalLamports:string;
  maxBuys:number;holdMs:number;expiresAt:number;
  ownerConsent:true;approvedFeeBps:50};
function dir(){
  assertRecoveryPersistentMount();
  if(!/^[0-9a-fA-F]{64}$/.test(process.env.SESSION_ENCRYPTION_KEY||''))
    throw Error('AUTOMATION_ENCRYPTION_REQUIRED');
  const parent=process.env.SESSION_DIR;
  if(!parent||!path.isAbsolute(parent))throw Error('AUTOMATION_PERSISTENT_SESSION_DIR_REQUIRED');
  const location=path.join(parent,'.automation-sessions');
  fs.mkdirSync(location,{recursive:true,mode:0o700});return location;
}
function location(id:string){
  if(!/^[0-9a-f]{24}$/.test(id))throw Error('AUTOMATION_SESSION_ID_INVALID');
  return path.join(dir(),id+'.json');
}
function syncParent(file:string){const fd=fs.openSync(path.dirname(file),'r');
  try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}}
function key():Buffer{
  const raw=process.env.SESSION_ENCRYPTION_KEY||'';
  if(!/^[0-9a-fA-F]{64}$/.test(raw))throw Error('AUTOMATION_ENCRYPTION_REQUIRED');
  return Buffer.from(raw,'hex');
}
function encrypt(raw:string):string{
  const iv=randomBytes(16),cipher=createCipheriv('aes-256-gcm',key(),iv);
  const data=Buffer.concat([cipher.update(raw,'utf8'),cipher.final()]);
  return iv.toString('hex')+':'+cipher.getAuthTag().toString('hex')+':'+data.toString('hex');
}
function decrypt(raw:string):string{
  if(!/^[0-9a-f]{32}:[0-9a-f]{32}:[0-9a-f]+$/.test(raw))
    throw Error('AUTOMATION_CIPHERTEXT_INVALID');
  const [iv,tag,data]=raw.split(':');
  const decipher=createDecipheriv('aes-256-gcm',key(),Buffer.from(iv,'hex'));
  decipher.setAuthTag(Buffer.from(tag,'hex'));
  return Buffer.concat([decipher.update(Buffer.from(data,'hex')),
    decipher.final()]).toString('utf8');
}
export function createAutomationSession(input:CreateInput):AutomationSession{
  if(!/^[0-9a-f]{32}$/.test(input.userId)||
     (input.mode!=='copy'&&input.mode!=='sniper')||
     input.ownerConsent!==true||input.approvedFeeBps!==50||
     !/^[1-9][0-9]*$/.test(input.maxBuyLamports)||
     !/^[1-9][0-9]*$/.test(input.maxTotalPrincipalLamports)||
     BigInt(input.maxBuyLamports)<10_000n||
     BigInt(input.maxBuyLamports)>(input.mode==='sniper'?5_000_000n:5_000_000_000n)||
     BigInt(input.maxTotalPrincipalLamports)<BigInt(input.maxBuyLamports)||
     BigInt(input.maxTotalPrincipalLamports)>5_000_000_000n||
     !Number.isInteger(input.maxBuys)||input.maxBuys<1||input.maxBuys>100||
     !Number.isInteger(input.holdMs)||input.holdMs<0||input.holdMs>180_000||
     !Number.isSafeInteger(input.expiresAt)||input.expiresAt<=Date.now()||
     input.expiresAt>Date.now()+24*60*60*1000||
     (input.mode==='sniper'&&(input.maxBuys!==1||
       input.maxTotalPrincipalLamports!==input.maxBuyLamports))||
     (input.mode==='copy'&&input.holdMs!==0))
    throw Error('AUTOMATION_LIMITS_INVALID');
  let signer:Keypair,source:string|undefined;
  try{
    signer=Keypair.fromSecretKey(bs58.decode(input.secretKey));
    if(input.mode==='copy'){
      source=new PublicKey(input.source||'').toBase58();
      if(source!==input.source||source===signer.publicKey.toBase58())throw Error();
    }
  }catch{throw Error('AUTOMATION_WALLET_INVALID')}
  const sessions=listAutomationSessions();
  const live=sessions.filter(s=>['active','executing','stopping','blocked'].includes(s.status));
  if(live.length>=10||live.filter(s=>s.userId===input.userId).length>=2)
    throw Error('AUTOMATION_SESSION_CAP_REACHED');
  if(live.some(s=>s.owner===signer.publicKey.toBase58()))
    throw Error('AUTOMATION_WALLET_ALREADY_ACTIVE');
  const id=randomBytes(12).toString('hex'),file=location(id);
  const encryptedSigner=encrypt(input.secretKey);
  if(!/^[0-9a-f]{32}:[0-9a-f]{32}:[0-9a-f]+$/.test(encryptedSigner))
    throw Error('AUTOMATION_WALLET_ENCRYPTION_FAILED');
  const session:AutomationSession={version:1,id,userId:input.userId,
    mode:input.mode,owner:signer.publicKey.toBase58(),source,encryptedSigner,
    status:'active',approvedFeeBps:50,maxBuyLamports:input.maxBuyLamports,
    maxTotalPrincipalLamports:input.maxTotalPrincipalLamports,
    maxBuys:input.maxBuys,holdMs:input.holdMs,
    expiresAt:input.expiresAt,createdAt:Date.now()};
  const fd=fs.openSync(file,'wx',0o600);
  try{fs.writeFileSync(fd,JSON.stringify(session));fs.fsyncSync(fd)}
  finally{fs.closeSync(fd)}
  syncParent(file);return session;
}
export function readAutomationSession(id:string):AutomationSession{
  const s=JSON.parse(fs.readFileSync(location(id),'utf8')) as AutomationSession;
  if(s.version!==1||s.id!==id||!/^[0-9a-f]{32}$/.test(s.userId)||
     !['copy','sniper'].includes(s.mode)||
     !['active','executing','stopping','stopped','completed','blocked'].includes(s.status))
    throw Error('AUTOMATION_SESSION_CORRUPT');
  return s;
}
export function listAutomationSessions():AutomationSession[]{
  const files=fs.readdirSync(dir()).filter(name=>/^[0-9a-f]{24}\.json$/.test(name));
  return files.map(name=>readAutomationSession(name.slice(0,-5)));
}
export function updateAutomationSession(id:string,status:AutomationStatus,
  lastResult?:string):AutomationSession{
  const old=readAutomationSession(id),file=location(id);
  if(old.status==='stopped'||old.status==='completed'||
     (old.status==='stopping'&&status!=='stopped'&&status!=='completed'))return old;
  const next={...old,status,
    encryptedSigner:['stopped','completed','blocked'].includes(status)?'':old.encryptedSigner,
    lastResult:lastResult?.slice(0,160)||old.lastResult};
  const tmp=file+'.'+process.pid+'.'+randomBytes(4).toString('hex')+'.tmp';
  try{const fd=fs.openSync(tmp,'wx',0o600);
    try{fs.writeFileSync(fd,JSON.stringify(next));fs.fsyncSync(fd)}
    finally{fs.closeSync(fd)}
    fs.renameSync(tmp,file);syncParent(file);
  }finally{try{fs.unlinkSync(tmp)}catch{}}
  return next;
}
export function automationSigner(s:AutomationSession):Keypair{
  const raw=decrypt(s.encryptedSigner);
  if(raw===s.encryptedSigner)throw Error('AUTOMATION_DECRYPT_FAILED');
  const signer=Keypair.fromSecretKey(bs58.decode(raw));
  if(signer.publicKey.toBase58()!==s.owner)throw Error('AUTOMATION_SIGNER_CHANGED');
  return signer;
}
export function publicAutomationSession(s:AutomationSession){
  const {encryptedSigner,...view}=s;return view;
}

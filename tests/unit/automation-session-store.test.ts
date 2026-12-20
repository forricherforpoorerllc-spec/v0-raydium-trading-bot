import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import bs58 from 'bs58';
import {Keypair} from '@solana/web3.js';
import {automationSigner,createAutomationSession,listAutomationSessions,
  publicAutomationSession,updateAutomationSession} from '../../src/automation/sessionStore';
const key=Keypair.generate(),secret=bs58.encode(key.secretKey);
const source=Keypair.generate().publicKey.toBase58();
let dir:string;
beforeEach(()=>{
  dir=fs.mkdtempSync(path.join(os.tmpdir(),'automation-session-'));
  process.env.SESSION_DIR=dir;
  process.env.SESSION_ENCRYPTION_KEY='a1'.repeat(32);
});
afterEach(()=>{
  fs.rmSync(dir,{recursive:true,force:true});
  delete process.env.SESSION_DIR;delete process.env.SESSION_ENCRYPTION_KEY;
});
const input=()=>({userId:'ab'.repeat(16),mode:'copy' as const,
  secretKey:secret,source,maxBuyLamports:'100000',
  maxTotalPrincipalLamports:'200000',maxBuys:2,holdMs:0,
  expiresAt:Date.now()+60000,ownerConsent:true as const,approvedFeeBps:50 as const});
test('saves a user-scoped encrypted signer and a bounded session on disk',()=>{
  const s=createAutomationSession(input());
  expect(s.owner).toBe(key.publicKey.toBase58());
  expect(s.encryptedSigner).not.toContain(secret);
  expect(fs.readFileSync(path.join(dir,'.automation-sessions',s.id+'.json'),'utf8'))
    .not.toContain(secret);
  expect(automationSigner(listAutomationSessions()[0]).publicKey.toBase58()).toBe(s.owner);
  expect(publicAutomationSession(s)).not.toHaveProperty('encryptedSigner');
  expect(()=>createAutomationSession(input())).toThrow('AUTOMATION_WALLET_ALREADY_ACTIVE');
  expect(updateAutomationSession(s.id,'stopping').status).toBe('stopping');
  expect(updateAutomationSession(s.id,'active').status).toBe('stopping');
  expect(updateAutomationSession(s.id,'executing').status).toBe('stopping');
  expect(updateAutomationSession(s.id,'stopped').encryptedSigner).toBe('');
});
test('rejects bad limits and absent encryption before persisting secrets',()=>{
  expect(()=>createAutomationSession({...input(),maxBuys:101}))
    .toThrow('AUTOMATION_LIMITS_INVALID');
  delete process.env.SESSION_ENCRYPTION_KEY;
  expect(()=>createAutomationSession(input())).toThrow('AUTOMATION_ENCRYPTION_REQUIRED');
});
test('limits concurrent sessions per owner and per user',()=>{
  const first=createAutomationSession(input());
  const second=Keypair.generate();
  createAutomationSession({...input(),secretKey:bs58.encode(second.secretKey)});
  const third=Keypair.generate();
  expect(()=>createAutomationSession({...input(),secretKey:bs58.encode(third.secretKey)}))
    .toThrow('AUTOMATION_SESSION_CAP_REACHED');
  updateAutomationSession(first.id,'stopped');
  expect(()=>createAutomationSession({...input(),secretKey:bs58.encode(third.secretKey)}))
    .not.toThrow();
});

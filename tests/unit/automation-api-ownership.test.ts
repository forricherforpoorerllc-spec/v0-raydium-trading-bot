import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import bs58 from 'bs58';
import {Keypair} from '@solana/web3.js';
import {NextRequest} from 'next/server';
import {signUserCookie} from '../../lib/user';
import {createAutomationSession,readAutomationSession} from '../../src/automation/sessionStore';
import {GET,POST,DELETE} from '../../app/api/automation/route';
const userA='ab'.repeat(16),userB='cd'.repeat(16);
let dir:string;
const request=(user:string,method='GET',body?:unknown)=>new NextRequest(
  'https://example.com/api/automation',{method,headers:{
    cookie:'uid='+signUserCookie(user),'content-type':'application/json'},
    ...(body?{body:JSON.stringify(body)}:{})});
beforeEach(()=>{dir=fs.mkdtempSync(path.join(os.tmpdir(),'automation-api-'));
  process.env.SESSION_DIR=dir;
  process.env.SESSION_ENCRYPTION_KEY='a1'.repeat(32);
  process.env.SESSION_AUTH_SECRET='b2'.repeat(32);
  delete process.env.AUTOMATION_LIVE_ENABLED});
afterEach(()=>{fs.rmSync(dir,{recursive:true,force:true});
  delete process.env.SESSION_DIR;delete process.env.SESSION_ENCRYPTION_KEY;
  delete process.env.SESSION_AUTH_SECRET;
  delete process.env.AUTOMATION_LIVE_ENABLED});
test('disabled deployment refuses funded session creation',async()=>{
  const response=await POST(request(userA,'POST',{secretKey:'never-used'}));
  expect(response.status).toBe(503);
});
test('owner cookie scopes read and stop; no response exposes a key',async()=>{
  const signer=Keypair.generate(),raw=bs58.encode(signer.secretKey);
  const session=createAutomationSession({userId:userA,mode:'sniper',secretKey:raw,
    maxBuyLamports:'100000',maxTotalPrincipalLamports:'100000',maxBuys:1,
    holdMs:1000,expiresAt:Date.now()+60000,
    ownerConsent:true,approvedFeeBps:50});
  const a=await GET(request(userA));
  const b=await GET(request(userB));
  expect((await a.json()).sessions).toHaveLength(1);
  expect((await b.json()).sessions).toHaveLength(0);
  expect(await GET(request(userA)).then(r=>r.text())).not.toContain(raw);
  expect((await DELETE(request(userB,'DELETE',{id:session.id}))).status).toBe(404);
  expect(readAutomationSession(session.id).status).toBe('active');
  expect((await DELETE(request(userA,'DELETE',{id:session.id}))).status).toBe(200);
  expect(readAutomationSession(session.id).status).toBe('stopping');
});

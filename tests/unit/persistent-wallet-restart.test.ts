/**
 * Persisted wallet keys survive process crashes. Storage and orphan PID
 * tests are purely local; no RPC or wallet transaction can be submitted.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {spawn, type ChildProcess} from 'child_process';
import bs58 from 'bs58';
import {Keypair} from '@solana/web3.js';
import {backupWalletsVerified,readRecoveryFile} from '../../lib/wallet-recovery';

describe('durable session generation and encrypted wallet key backups',()=>{
  let dir:string;
  const previous={
    SESSION_DIR:process.env.SESSION_DIR,RECOVERY_DIR:process.env.RECOVERY_DIR,
    SESSION_ENCRYPTION_KEY:process.env.SESSION_ENCRYPTION_KEY,NODE_ENV:process.env.NODE_ENV,
  };
  beforeEach(()=>{
    jest.restoreAllMocks();
    dir=fs.mkdtempSync(path.join(os.tmpdir(),'phase4-persisted-secrets-'));
    process.env.SESSION_DIR=path.join(dir,'sessions');
    process.env.RECOVERY_DIR=path.join(dir,'recovery');
    process.env.SESSION_ENCRYPTION_KEY='a'.repeat(64);
    process.env.NODE_ENV='production';
  });
  afterEach(()=>{
    jest.restoreAllMocks();
    for(const key of Object.keys(previous) as Array<keyof typeof previous>){
      if(previous[key]===undefined)delete process.env[key];
      else process.env[key]=previous[key];
    }
    fs.rmSync(dir,{force:true,recursive:true});
    // Jest test isolation is a new process, unlike a Next.js route re-import.
    delete (globalThis as any).__solanaBotSessionManager;
  });
  const record=()=>{
    const kp=Keypair.generate();
    return {
      sessionId:'phase4_encrypted_session',userId:'synthetic-test-user',
      lap:0,role:'trading' as const,publicKey:kp.publicKey.toBase58(),
      privateKey:bs58.encode(kp.secretKey),tokenAddress:Keypair.generate().publicKey.toBase58(),
      createdAt:new Date().toISOString(),
    };
  };
  test('verified backup flushes file AND directory and encrypted keys round-trip',()=>{
    const row=record();
    const original=fs.fsyncSync;
    let files=0,dirs=0;
    jest.spyOn(require('fs'),'fsyncSync').mockImplementation((fd:number)=>{
      if(fs.fstatSync(fd).isDirectory())dirs++;
      else files++;
      return original(fd);
    });
    backupWalletsVerified([row]);
    expect(readRecoveryFile('synthetic-test-user')).toMatchObject([row]);
    const backup=fs.readFileSync(path.join(dir,'recovery','synthetic-test-user.csv'),'utf8');
    expect(backup).not.toContain(row.privateKey);
    expect(files).toBeGreaterThanOrEqual(1);
    expect(dirs).toBeGreaterThanOrEqual(1);
  });
  test('missing disk durability prevents falsely claiming a verified wallet backup',()=>{
    const row=record(),original=fs.fsyncSync;
    jest.spyOn(require('fs'),'fsyncSync').mockImplementation((fd:number)=>{
      if(fs.fstatSync(fd).isDirectory())throw Error('INJECTED_RECOVERY_DIRECTORY_FSYNC_EIO');
      return original(fd);
    });
    expect(()=>backupWalletsVerified([row])).toThrow('INJECTED_RECOVERY_DIRECTORY_FSYNC_EIO');
  });
  test('initial session generation fsyncs keys before success response',async()=>{
    // Test the independent fsync and key-backup behavior without fabricating
    // a real OS-mounted production disk inside Jest. Runtime mount policy has
    // its own strict acceptance tests; no live process bypasses it.
    jest.spyOn(require('../../lib/recovery-storage'),'assertRecoveryPersistentMount')
      .mockImplementation(()=>{});
    const {getSessionManager}=require('../../lib/session-manager');
    const original=fs.fsyncSync;
    let syncCount=0;
    jest.spyOn(require('fs'),'fsyncSync').mockImplementation((fd:number)=>{
      syncCount++;
      return original(fd);
    });
    const mgr=getSessionManager();
    const created=await mgr.createSession({
      tokenAddress:Keypair.generate().publicKey.toBase58(),
      tokenName:'PhaseFourSafe',
      tokenSymbol:'P4S',strategy:'INCREASE_MAKERS_VOLUME',
      walletCount:3,adminKeyMode:'generate',solToDistribute:0,
      poolInfo:{id:Keypair.generate().publicKey.toBase58(),poolType:'AMM'},
      userId:'synthetic-test-user',
    } as any);
    expect(created.wallets).toHaveLength(3);
    const state=JSON.parse(fs.readFileSync(
      path.join(dir,'sessions',created.sessionId+'_session.json'),'utf8',
    ));
    expect(state.admin.privateKey).not.toMatch(/^[1-9A-HJ-NP-Za-km-z]{80,95}$/);
    expect(state.wallets).toHaveLength(3);
    expect(readRecoveryFile('synthetic-test-user')).toHaveLength(4);
    expect(syncCount).toBeGreaterThanOrEqual(4);
  },15000);
  test('refuses successful session creation if first encrypted file directory fsync fails',async()=>{
    // Test the independent fsync and key-backup behavior without fabricating
    // a real OS-mounted production disk inside Jest. Runtime mount policy has
    // its own strict acceptance tests; no live process bypasses it.
    jest.spyOn(require('../../lib/recovery-storage'),'assertRecoveryPersistentMount')
      .mockImplementation(()=>{});
    const {getSessionManager}=require('../../lib/session-manager');
    const original=fs.fsyncSync;
    jest.spyOn(require('fs'),'fsyncSync').mockImplementation((fd:number)=>{
      if(fs.fstatSync(fd).isDirectory())throw Error('INJECTED_SESSION_DIRECTORY_FSYNC_EIO');
      return original(fd);
    });
    const mgr=getSessionManager();
    await expect(mgr.createSession({
      tokenAddress:Keypair.generate().publicKey.toBase58(),
      tokenName:'PhaseFourDiskFail',tokenSymbol:'P4F',
      strategy:'INCREASE_MAKERS_VOLUME',walletCount:1,
      adminKeyMode:'generate',solToDistribute:0,
      poolInfo:{id:Keypair.generate().publicKey.toBase58(),poolType:'AMM'},
      userId:'synthetic-test-user',
    } as any)).rejects.toThrow('INJECTED_SESSION_DIRECTORY_FSYNC_EIO');
    expect(fs.existsSync(path.join(dir,'recovery','synthetic-test-user.csv'))).toBe(false);
  },15000);
});

describe('parent restart and stale PID safety',()=>{
  let dir:string,child:ChildProcess|undefined;
  const original=process.env.SESSION_DIR;
  beforeEach(()=>{
    delete (globalThis as any).__solanaBotSessionManager;
    dir=fs.mkdtempSync(path.join(os.tmpdir(),'phase4-pid-restart-'));
    process.env.SESSION_DIR=dir;
  });
  afterEach(()=>{
    child?.kill('SIGKILL');
    child=undefined;
    if(original===undefined)delete process.env.SESSION_DIR;
    else process.env.SESSION_DIR=original;
    fs.rmSync(dir,{recursive:true,force:true});
    delete (globalThis as any).__solanaBotSessionManager;
    jest.resetModules();
  });
  test('separate Next.js route-module imports share one manager in this process',()=>{
    const first=require('../../lib/session-manager').getSessionManager();
    jest.resetModules();
    const second=require('../../lib/session-manager').getSessionManager();
    expect(second).toBe(first);
  });
  test('never SIGTERMs an unrelated process whose PID was reused',async()=>{
    child=spawn(process.execPath,['-e','setInterval(()=>{},10000)'],{
      stdio:'ignore',
    });
    expect(child.pid).toBeTruthy();
    const sessionId='orphan_synthetic_funding';
    fs.writeFileSync(path.join(dir,sessionId+'.pid'),String(child.pid));
    fs.writeFileSync(path.join(dir,sessionId+'_session.json'),JSON.stringify({
      userId:'synthetic-user',admin:{address:Keypair.generate().publicKey.toBase58()},
      wallets:[],tokenAddress:Keypair.generate().publicKey.toBase58(),timestamp:'old',
    }));
    // Simulate a true parent PROCESS restart, not just a re-import. A real
    // restart starts with a new globalThis, unlike a Next.js route bundle.
    delete (globalThis as any).__solanaBotSessionManager;
    jest.resetModules();
    const {getSessionManager}=require('../../lib/session-manager');
    const mgr=getSessionManager(); // invokes real startup orphan inspection
    await new Promise(resolve=>setTimeout(resolve,100));
    expect(child.exitCode).toBeNull();
    expect(child.signalCode).toBeNull();
    expect(fs.existsSync(path.join(dir,sessionId+'.pid'))).toBe(true);
    expect(fs.existsSync(path.join(dir,sessionId+'.interrupted'))).toBe(true);
    await expect(mgr.startSession(sessionId)).rejects.toThrow(
      'SESSION_INTERRUPTED_REQUIRES_RECONCILIATION',
    );
    delete (globalThis as any).__solanaBotSessionManager;
    jest.resetModules(); // new process should still see durable interruption
    const another=require('../../lib/session-manager').getSessionManager();
    await expect(another.startSession(sessionId)).rejects.toThrow(
      'SESSION_INTERRUPTED_REQUIRES_RECONCILIATION',
    );
  },15000);
});

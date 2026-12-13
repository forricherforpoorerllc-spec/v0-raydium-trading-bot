/** Control-plane state must reflect a REAL child signal, not an optimistic dashboard guess. */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {Keypair} from '@solana/web3.js';

describe('session control plane acknowledges only real child processes',()=>{
  let dir:string;
  const prior={
    SESSION_DIR:process.env.SESSION_DIR,
    RECOVERY_DIR:process.env.RECOVERY_DIR,
    SESSION_ENCRYPTION_KEY:process.env.SESSION_ENCRYPTION_KEY,
    NODE_ENV:process.env.NODE_ENV,
  };
  beforeEach(()=>{
    dir=fs.mkdtempSync(path.join(os.tmpdir(),'session-control-'));
    process.env.SESSION_DIR=path.join(dir,'sessions');
    process.env.RECOVERY_DIR=path.join(dir,'recovery');
    process.env.SESSION_ENCRYPTION_KEY='a'.repeat(64);
    process.env.NODE_ENV='test';
    jest.resetModules();
  });
  afterEach(()=>{
    jest.restoreAllMocks();
    for(const [k,v] of Object.entries(prior)){
      if(v===undefined)delete process.env[k];
      else process.env[k]=v;
    }
    fs.rmSync(dir,{force:true,recursive:true});
    jest.resetModules();
  });
  async function synthetic(){
    const mgr=require('../../lib/session-manager').getSessionManager();
    const session=await mgr.createSession({
      tokenAddress:Keypair.generate().publicKey.toBase58(),
      tokenName:'ControlPlaneQA',
      tokenSymbol:'CPQA',
      strategy:'INCREASE_MAKERS_VOLUME',
      walletCount:1,
      adminKeyMode:'generate',
      solToDistribute:0,
      userId:'local-control-plane-qa',
      poolInfo:{id:Keypair.generate().publicKey.toBase58(),poolType:'AMM'},
    });
    const live=[...((mgr as any).sessions as Map<string,any>).values()]
      .find((x:any)=>x.id===session.sessionId);
    expect(live).toBeTruthy();
    return {mgr,live,id:session.sessionId};
  }
  test('pause from idle is rejected without falsely creating a paused session',async()=>{
    const {mgr,id}=await synthetic();
    await expect(mgr.pauseSession(id)).rejects.toThrow('SESSION_PAUSE_REQUIRES_LIVE_CHILD');
    expect(mgr.getStatus(id)).toBe('idle');
  });
  test('resume from idle cannot spawn a trading process',async()=>{
    const {mgr,id}=await synthetic();
    const spy=jest.spyOn(process,'kill').mockImplementation(()=>true);
    await expect(mgr.resumeSession(id)).rejects.toThrow('SESSION_RESUME_REQUIRES_PAUSED_CHILD');
    expect(mgr.getStatus(id)).toBe('idle');
    expect(spy).not.toHaveBeenCalled();
  });
  test('stop request with no child reports failure rather than success',async()=>{
    const {mgr,id}=await synthetic();
    await expect(mgr.stopSession(id)).rejects.toThrow('SESSION_STOP_CHILD_MISSING');
    expect(mgr.getStatus(id)).toBe('error');
  });
  test('live child can be paused and resumed with the exact expected OS signals',async()=>{
    const {mgr,live,id}=await synthetic();
    live.status='running';
    ((mgr as any).processes as Map<string,any>).set(live.fileName,{pid:12345});
    const spy=jest.spyOn(process,'kill').mockImplementation(()=>true);
    await expect(mgr.pauseSession(id)).resolves.toBe(true);
    expect(mgr.getStatus(id)).toBe('paused');
    expect(spy).toHaveBeenCalledWith(12345,'SIGUSR1');
    await expect(mgr.resumeSession(id)).resolves.toBe(true);
    expect(mgr.getStatus(id)).toBe('starting');
    expect(spy).toHaveBeenCalledWith(12345,'SIGUSR2');
  });
  test('failed pause signal cannot be reported as success',async()=>{
    const {mgr,live,id}=await synthetic();
    live.status='running';
    ((mgr as any).processes as Map<string,any>).set(live.fileName,{pid:54321});
    jest.spyOn(process,'kill').mockImplementation(()=>{throw Error('ESRCH')});
    await expect(mgr.pauseSession(id)).rejects.toThrow('SESSION_PAUSE_SIGNAL_FAILED');
    expect(mgr.getStatus(id)).toBe('error');
    expect(fs.existsSync(path.join(process.env.SESSION_DIR!,id+'.interrupted')))
      .toBe(true);
  });
});

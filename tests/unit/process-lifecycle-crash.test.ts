/**
 * True child-process SIGKILL / fresh-process recovery and retention tests.
 * Real modules fsync on disk; test never calls a Solana RPC endpoint.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {spawn,execFileSync} from 'child_process';
import {reconcileTradeJournal,listTradeJournal} from '../../src/tradeJournal';
import {reconcileCustodyJournal,listCustodyJournal} from '../../src/custodyJournal';

const root=process.cwd();
const worker=path.join(root,'tests','fixtures','process-kill-worker.cjs');
const register=require.resolve('ts-node/register/transpile-only',{
  paths:[path.join(root,'src')],
});

describe('SIGKILL at durable transaction preparation — genuine subprocess recovery',()=>{
  let temp:string;
  const session='phase4_process_restarted';
  const original={
    SESSION_DIR:process.env.SESSION_DIR,
    TRADE_JOURNAL_DIR:process.env.TRADE_JOURNAL_DIR,
    CUSTODY_JOURNAL_DIR:process.env.CUSTODY_JOURNAL_DIR,
  };
  beforeEach(()=>{
    temp=fs.mkdtempSync(path.join(os.tmpdir(),'phase4-hard-kill-'));
    process.env.SESSION_DIR=temp;
    process.env.TRADE_JOURNAL_DIR=path.join(temp,'.trade-journal');
    process.env.CUSTODY_JOURNAL_DIR=path.join(temp,'.custody-journal');
  });
  afterEach(()=>{
    for(const key of Object.keys(original) as Array<keyof typeof original>){
      if(original[key]===undefined)delete process.env[key];
      else process.env[key]=original[key];
    }
    fs.rmSync(temp,{recursive:true,force:true});
  });

  async function killAfterDurablePreparation(mode:string):Promise<string>{
    return new Promise((resolve,reject)=>{
      let output='',stderr='',complete=false;
      const child=spawn(process.execPath,['-r',register,worker,mode],{
        cwd:root,
        env:{
          ...process.env,
          TS_NODE_PROJECT:path.join(root,'src','tsconfig.json'),
          PHASE4_TEST_SESSION:session,
          SESSION_DIR:temp,
          TRADE_JOURNAL_DIR:path.join(temp,'.trade-journal'),
          CUSTODY_JOURNAL_DIR:path.join(temp,'.custody-journal'),
          DRY_RUN:'true',
        },
        stdio:['ignore','pipe','pipe'],
      });
      const timer=setTimeout(()=>{
        if(complete)return;
        complete=true;child.kill('SIGKILL');
        reject(new Error('Synthetic child did not durably prepare a journal: '+stderr.slice(0,500)));
      },9000);
      let signature:string|undefined;
      child.stdout!.on('data',(chunk:Buffer)=>{
        output+=chunk.toString();
        const match=output.match(/READY ([1-9A-HJ-NP-Za-km-z]{60,100})\n/);
        if(match && !signature){signature=match[1];child.kill('SIGKILL');}
      });
      child.stderr!.on('data',(chunk:Buffer)=>stderr+=chunk.toString().slice(0,400));
      child.on('error',(err)=>{
        if(complete)return;complete=true;clearTimeout(timer);reject(err);
      });
      child.on('exit',(_code,signal)=>{
        if(complete)return;complete=true;clearTimeout(timer);
        if(signal!=='SIGKILL'||!signature){
          reject(new Error('Child did not reach killed-after-fsync checkpoint: '+stderr.slice(0,450)));
        } else resolve(signature);
      });
    });
  }

  test('hard kill after custody prepare: fresh module observes unresolved signature',async()=>{
    const sig=await killAfterDurablePreparation('custody');
    expect(listCustodyJournal(session)).toMatchObject([{
      state:'prepared',signature:sig,sessionId:session,
    }]);
    const rpc:any={getSignatureStatuses:jest.fn(async()=>({value:[null]}))};
    const first=await reconcileCustodyJournal(rpc,session);
    expect(first.unresolved).toBe(1);
    expect(listCustodyJournal(session)[0].state).toBe('unknown');
    rpc.getSignatureStatuses.mockResolvedValue({value:[{
      slot:80001,confirmationStatus:'confirmed',err:null,
    }]});
    const recovered=await reconcileCustodyJournal(rpc,session);
    expect(recovered).toMatchObject({unresolved:0,confirmed:1});
    expect(rpc.getSignatureStatuses).toHaveBeenCalledTimes(2);
  },12000);

  test('hard kill after trade prepare: missing signature never means safe to retry',async()=>{
    const sig=await killAfterDurablePreparation('trade');
    expect(listTradeJournal(session)[0]).toMatchObject({signature:sig,state:'prepared'});
    const rpc:any={getSignatureStatuses:jest.fn(async()=>({value:[null]}))};
    const first=await reconcileTradeJournal(rpc,session);
    expect(first).toMatchObject({unresolved:1,confirmed:0,failed:0});
    const second=await reconcileTradeJournal(rpc,session);
    expect(second.unresolved).toBe(1);
    rpc.getSignatureStatuses.mockResolvedValue({value:[{
      slot:90001,confirmationStatus:'finalized',err:null,
    }]});
    const recovered=await reconcileTradeJournal(rpc,session);
    expect(recovered).toMatchObject({unresolved:0,confirmed:1});
  },12000);

  test('hard kill partway through Jito journal preparation blocks partial bundle',async()=>{
    const sig=await killAfterDurablePreparation('jito-partial');
    expect(listTradeJournal(session)[0]).toMatchObject({
      signature:sig,bundleSize:3,state:'prepared',
    });
    const rpc:any={getSignatureStatuses:jest.fn(async()=>({value:[null]}))};
    await expect(reconcileTradeJournal(rpc,session)).rejects.toThrow(
      'JITO_BUNDLE_INCOMPLETE_JOURNAL',
    );
    expect(listTradeJournal(session)[0].state).toBe('unknown');
    expect(rpc.getSignatureStatuses).toHaveBeenCalledTimes(1);
  },12000);

  test('30-day cleanup never deletes old fund-bearing sessions or recovery requests',()=>{
    const name='synthetic_2026_session.json',id=name.slice(0,-'_session.json'.length);
    const sessionFile=path.join(temp,name);
    const record={admin:{privateKey:'ENCRYPTED_SENSITIVE_KEY'},wallets:[
      {privateKey:'ENCRYPTED_WALLET_KEY',address:'PUBLIC_KEY'},
    ],rotation:{stage:'sol-funded'}};
    fs.writeFileSync(sessionFile,JSON.stringify(record));
    const old=new Date(Date.now()-95*86400_000);
    fs.utimesSync(sessionFile,old,old);
    const flag=path.join(temp,id+'_sellall.flag');
    fs.writeFileSync(flag,'');
    const pid=path.join(temp,id+'.pid');
    fs.writeFileSync(pid,'99999999');
    const output=execFileSync(process.execPath,[
      path.join(root,'scripts','cleanup-sessions.mjs'),
    ],{cwd:root,env:{...process.env,SESSION_DIR:temp,CLEANUP_DAYS:'30',DRY_RUN:'false'},encoding:'utf8'});
    expect(output).toContain('0 wallet/session records deleted');
    expect(fs.readFileSync(sessionFile,'utf8')).toBe(JSON.stringify(record));
    expect(fs.existsSync(flag)).toBe(true);
    expect(fs.existsSync(pid)).toBe(true);
  });
});

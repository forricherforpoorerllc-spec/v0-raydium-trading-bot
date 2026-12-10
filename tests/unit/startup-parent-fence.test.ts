/**
 * Parent/worker handshake and durable PID ownership acceptance.
 * Test process starts never load the trading engine or make RPC requests.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {PassThrough} from 'stream';
import {spawn} from 'child_process';
import {waitForDurableParentStart} from '../../src/parentStartGate';

const root=process.cwd();
const fixture=path.join(root,'tests','fixtures','start-gated-worker.cjs');
const register=require.resolve('ts-node/register/transpile-only',{
  paths:[path.join(root,'src')],
});

describe('start-gate authorization and process restart isolation',()=>{
  let temp:string;
  beforeEach(()=>{
    temp=fs.mkdtempSync(path.join(os.tmpdir(),'parent-start-gate-'));
  });
  afterEach(()=>fs.rmSync(temp,{recursive:true,force:true}));

  test('parent disconnect before authorize fails closed, without touching funds',async()=>{
    const input=new PassThrough();
    const pending=waitForDurableParentStart(input,true,2000);
    input.end();
    await expect(pending).rejects.toThrow('BOT_START_GATE_PARENT_DISCONNECTED');
  });
  test('invalid start token is rejected and never accepted later',async()=>{
    const input=new PassThrough();
    const pending=waitForDurableParentStart(input,true,2000);
    input.end('STARTED\n');
    await expect(pending).rejects.toThrow('BOT_START_GATE_INVALID_AUTHORIZATION');
  });
  test('startup gate accepts only the exact line, despite split packets',async()=>{
    const input=new PassThrough();
    const pending=waitForDurableParentStart(input,true,2000);
    input.write('STA');
    input.end('RT\n');
    await expect(pending).resolves.toBeUndefined();
  });
  test('gate times out if parent remains alive without authorization',async()=>{
    const input=new PassThrough();
    await expect(waitForDurableParentStart(input,true,10))
      .rejects.toThrow('BOT_START_GATE_TIMEOUT');
    input.destroy();
  });
  async function runWorker(authorization?:string):Promise<{code:number|null,signal:string|null,err:string}>{
    return await new Promise((resolve,reject)=>{
      const marker=path.join(temp,'worker_marker');
      const p=spawn(process.execPath,['-r',register,fixture],{
        cwd:root,env:{...process.env,GATE_TEST_MARKER:marker,
          TS_NODE_PROJECT:path.join(root,'src','tsconfig.json'),DRY_RUN:'true'},
        stdio:['pipe','pipe','pipe'],
      });
      let err='';
      const watchdog=setTimeout(()=>{p.kill('SIGKILL');reject(Error('Gated worker hung'))},7000);
      p.stderr!.on('data',(b:Buffer)=>err+=b.toString());
      if(authorization===undefined)p.stdin!.end(); // parent disappeared
      else p.stdin!.end(authorization);
      p.on('error',e=>{clearTimeout(watchdog);reject(e)});
      p.on('exit',(code,signal)=>{
        clearTimeout(watchdog);
        if(authorization===undefined)expect(fs.existsSync(marker)).toBe(false);
        resolve({code,signal,err});
      });
    });
  }
  test('real child process never runs when parent disappears before PID authorization',async()=>{
    const r=await runWorker();
    expect(r.code).not.toBe(0);
    expect(r.err).toContain('BOT_START_GATE_PARENT_DISCONNECTED');
  },10000);
  test('real child process runs only after exact START line is received',async()=>{
    const r=await runWorker('START\n');
    expect(r.code).toBe(0);
    expect(fs.readFileSync(path.join(temp,'worker_marker'),'utf8')).toBe('authorized');
  },10000);
  test('real SessionManager PID writer fsyncs file and dir, refuses stale marker overwrite',()=>{
    const previous=process.env.SESSION_DIR;
    process.env.SESSION_DIR=temp;
    jest.resetModules();
    try{
      const {getSessionManager}=require('../../lib/session-manager');
      const mgr=getSessionManager();
      const synced={file:0,dir:0},original=fs.fsyncSync;
      const spy=jest.spyOn(require('fs'),'fsyncSync').mockImplementation((fd:number)=>{
        if(fs.fstatSync(fd).isDirectory())synced.dir++;
        else synced.file++;
        return original(fd);
      });
      (mgr as any).writePidFile('sample_session.json',12345);
      expect(fs.readFileSync(path.join(temp,'sample.pid'),'utf8')).toBe('12345');
      expect(synced.file).toBeGreaterThanOrEqual(1);
      expect(synced.dir).toBeGreaterThanOrEqual(1);
      expect(()=>(mgr as any).writePidFile('sample_session.json',23456)).toThrow();
      expect(fs.readFileSync(path.join(temp,'sample.pid'),'utf8')).toBe('12345');
      // A child that failed to create this PID file must NEVER erase the
      // marker owned by the older process.
      (mgr as any).removePidFile('sample_session.json',23456);
      expect(fs.readFileSync(path.join(temp,'sample.pid'),'utf8')).toBe('12345');
      (mgr as any).removePidFile('sample_session.json',12345);
      expect(fs.existsSync(path.join(temp,'sample.pid'))).toBe(false);
      spy.mockRestore();
    }finally{
      if(previous===undefined)delete process.env.SESSION_DIR;
      else process.env.SESSION_DIR=previous;
      jest.resetModules();
    }
  });
});

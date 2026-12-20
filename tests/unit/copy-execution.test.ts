import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {Connection,Keypair} from '@solana/web3.js';
import {executeCopySignal,CopyAuthorization} from '../../src/automation/copyExecution';
import {CopySignal} from '../../src/automation/copySignal';
import {readSignal,readCopyInventory,recordCopyInventory} from '../../src/automation/signalJournal';

const signer=Keypair.generate();
const source='DQeSuTR5MnvYNXEdoU5vtnY6x6BoA1mxJFyKuxvN7ibs';
const signature='3CPFXffHTo7WTotSK2uRZbQroAmVWCbPd4fTPmVDJpFXoqkfPxTTGYPDx8PXdJTQGoUM6rHgcTrLjcPxiEm2Wkr8';
const trade='4RYXxpKaQJCve18boyw4YiiDdwDPmPSQHzSMUnPiQkuBwYwoQjHtEAwBti582qqqpT8QUzFnxCwTzKFURoSBoidh';
const fee='5T41zZifps3d5WTAvoUGY4MnmUkcYic3j6L4ZQEaAyGessvfnpkoyh7XgSjsCoBMUGqrMgnFv6awER9gDeeAv4nm';
const mint='BSpYeRzoxEnVXSAeVsHaRpKTqP7XdcWB6xnoNXtBf1ow';
const now=100000;
const signal:CopySignal={signature,source,slot:500,mint,decimals:6,
  direction:'buy',sourceTokenDelta:'1000000',sourceSolDeltaLamports:'-1000000',
  sourceTokenBefore:'0',observedAt:now,blockTimeMs:now};
const auth:CopyAuthorization={owner:signer.publicKey.toBase58(),source,
  sessionId:'copy-test',approvedFeeBps:50,maxBuyLamports:'100000',
  maxTotalPrincipalLamports:'200000',maxBuys:2,
  expiresAt:now+60000,ownerConsent:true};
let dir:string;
beforeEach(()=>{dir=fs.mkdtempSync(path.join(os.tmpdir(),'copy-execution-'));
  process.env.AUTOMATION_JOURNAL_DIR=dir;process.env.AUTOMATION_LIVE_ENABLED='true';
  process.env.DRY_RUN='false'});
afterEach(()=>{delete process.env.AUTOMATION_JOURNAL_DIR;
  delete process.env.AUTOMATION_LIVE_ENABLED;delete process.env.DRY_RUN;
  fs.rmSync(dir,{recursive:true,force:true})});
test('one authorized source event settles through the existing fee boundary',async()=>{
  const execute=jest.fn(async(req)=>({receipt:{direction:req.direction,signature:trade,
    tokenDeltaBaseUnits:req.direction==='buy'?'250000':'-250000'},
    platformFee:{rateBps:50,signature:fee}})) as any;
  const result=await executeCopySignal(signal,auth,signer,{} as Connection,{execute,now:()=>now});
  expect(result).toMatchObject({signature:trade,feeSignature:fee,sourceSignature:signature});
  expect(execute).toHaveBeenCalledWith(expect.objectContaining({
    direction:'buy',inputAmountBaseUnits:'100000',tokenMint:mint}),
    signer,expect.anything(),{approvedFeeBps:50,sessionId:'copy-test'});
  expect(readSignal({sourceSignature:signature,strategy:'copy',owner:auth.owner})?.state)
    .toBe('finalized');
  expect(readCopyInventory(auth.owner,auth.sessionId,mint)).toBe(250000n);
  await expect(executeCopySignal(signal,auth,signer,{} as Connection,{execute,now:()=>now}))
    .rejects.toThrow('COPY_SIGNAL_ALREADY_HANDLED_NO_SEND');
  expect(execute).toHaveBeenCalledTimes(1);
});
test('disabled feature and wrong source cannot reach execution',async()=>{
  const execute=jest.fn() as any;
  process.env.AUTOMATION_LIVE_ENABLED='false';
  await expect(executeCopySignal(signal,auth,signer,{} as Connection,{execute,now:()=>now}))
    .rejects.toThrow('COPY_LIVE_EXECUTION_DISABLED_NO_SEND');
  process.env.AUTOMATION_LIVE_ENABLED='true';
  await expect(executeCopySignal({...signal,source:mint},auth,signer,{} as Connection,
    {execute,now:()=>now})).rejects.toThrow('COPY_AUTHORIZATION_INVALID_NO_SEND');
  expect(execute).not.toHaveBeenCalled();
});
test('unknown outcome blocks duplicate trade and further use of the wallet',async()=>{
  const execute=jest.fn(async()=>{throw Error('RPC outcome unknown')}) as any;
  await expect(executeCopySignal(signal,auth,signer,{} as Connection,{execute,now:()=>now}))
    .rejects.toThrow('RPC outcome unknown');
  expect(readSignal({sourceSignature:signature,strategy:'copy',owner:auth.owner})?.state)
    .toBe('unknown');
  await expect(executeCopySignal({...signal,signature:fee},auth,signer,{} as Connection,
    {execute,now:()=>now})).rejects.toMatchObject({code:'EEXIST'});
  expect(execute).toHaveBeenCalledTimes(1);
});
test('durable principal and buy count stop further spend before dispatch',async()=>{
  const execute=jest.fn(async(req)=>({receipt:{direction:req.direction,signature:trade,
    tokenDeltaBaseUnits:'250000'},
    platformFee:{rateBps:50,signature:fee}})) as any;
  const capped={...auth,maxTotalPrincipalLamports:'100000',maxBuys:1};
  await executeCopySignal(signal,capped,signer,{} as Connection,{execute,now:()=>now});
  await expect(executeCopySignal({...signal,signature:fee},capped,signer,
    {} as Connection,{execute,now:()=>now}))
    .rejects.toThrow('COPY_BUDGET_EXHAUSTED_NO_SEND');
  expect(execute).toHaveBeenCalledTimes(1);
  expect(readSignal({sourceSignature:fee,strategy:'copy',owner:auth.owner})?.state)
    .toBe('skipped-no-send');
});
test('an old source trade cannot be made fresh by late observation',async()=>{
  const execute=jest.fn() as any;
  await expect(executeCopySignal({...signal,blockTimeMs:now-20000},auth,
    signer,{} as Connection,{execute,now:()=>now}))
    .rejects.toThrow('COPY_SOURCE_TRADE_STALE_OR_UNTIMED_NO_SEND');
  expect(execute).not.toHaveBeenCalled();
});
test('copy sell cannot spend pre-existing tokens outside this session',async()=>{
  recordCopyInventory(auth.owner,auth.sessionId,mint,100n);
  const sell:CopySignal={...signal,direction:'sell',sourceTokenBefore:'1000',
    sourceTokenDelta:'-500',sourceSolDeltaLamports:'10000'};
  const inventory=jest.fn(async()=>[{mint:{toBase58:()=>mint},amount:1000000n,
    isFrozen:false}]) as any;
  const execute=jest.fn(async(req)=>({receipt:{direction:req.direction,
    signature:trade,tokenDeltaBaseUnits:'-50'},
    platformFee:{rateBps:50,signature:fee}})) as any;
  await executeCopySignal(sell,auth,signer,{} as Connection,
    {inventory,execute,now:()=>now});
  expect(execute).toHaveBeenCalledWith(expect.objectContaining({
    direction:'sell',inputAmountBaseUnits:'50'}),
    signer,expect.anything(),expect.anything());
  expect(readCopyInventory(auth.owner,auth.sessionId,mint)).toBe(50n);
});

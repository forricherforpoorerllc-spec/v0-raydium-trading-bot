import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {Connection,Keypair} from '@solana/web3.js';
import {executeSniperCycle,SniperAuthorization} from '../../src/automation/sniperExecution';
import {FreshCpmmSignal} from '../../src/automation/cpmmSignal';
import {readSignal} from '../../src/automation/signalJournal';

const signer=Keypair.generate(),owner=signer.publicKey.toBase58();
const pool='EAqrN4FAYuK7GK8n69uwx3d8mLzRmsLN9GMm2sMDyrPo';
const mint='8GTcgY7pN7Wm9tk8rMobsk6AX2GLWbdUgWkL4NtWPkDC';
const buySig='3CPFXffHTo7WTotSK2uRZbQroAmVWCbPd4fTPmVDJpFXoqkfPxTTGYPDx8PXdJTQGoUM6rHgcTrLjcPxiEm2Wkr8';
const sellSig='5T41zZifps3d5WTAvoUGY4MnmUkcYic3j6L4ZQEaAyGessvfnpkoyh7XgSjsCoBMUGqrMgnFv6awER9gDeeAv4nm';
const signal:FreshCpmmSignal={pool,mint,creationSignature:buySig,
  creationSlot:500,observedSlot:500,vaultA:owner,vaultB:owner,decimals:6,
  verifiedAt:1000,noTransactionSubmitted:true};
const auth:SniperAuthorization={owner,sessionId:'sniper-test',ownerConsent:true,
  approvedFeeBps:50,buyLamports:'1000000',holdMs:50,expiresAt:2000};
let dir:string;
beforeEach(()=>{dir=fs.mkdtempSync(path.join(os.tmpdir(),'sniper-cycle-'));
  process.env.AUTOMATION_JOURNAL_DIR=dir;
  process.env.AUTOMATION_LIVE_ENABLED='true';process.env.DRY_RUN='false'});
afterEach(()=>{fs.rmSync(dir,{recursive:true,force:true});
  delete process.env.AUTOMATION_JOURNAL_DIR;
  delete process.env.AUTOMATION_LIVE_ENABLED;delete process.env.DRY_RUN});
const receipt=(direction:'buy'|'sell',signature:string,delta:string)=>({
  receipt:{direction,signature,tokenDeltaBaseUnits:delta},
  platformFee:{rateBps:50,signature:buySig}});
test('one pool buy, bounded wait, and inventory-only exit settles once',async()=>{
  const execute=jest.fn().mockResolvedValueOnce(receipt('buy',buySig,'250000'))
    .mockResolvedValueOnce(receipt('sell',sellSig,'-250000'));
  const prepareBuy=jest.fn(async()=>({request:{owner,tokenMint:mint,direction:'buy',
    inputAmountBaseUnits:'1000000'}}));
  const prepareExit=jest.fn(async()=>({request:{owner,tokenMint:mint,direction:'sell',
    inputAmountBaseUnits:'250000'}}));
  const wait=jest.fn(async()=>{});
  const deps={execute:execute as any,prepareBuy:prepareBuy as any,
    prepareExit:prepareExit as any,wait,now:()=>1001};
  const result=await executeSniperCycle(signal,auth,signer,{} as Connection,deps);
  expect(result).toEqual({buySignature:buySig,exitSignature:sellSig,mint});
  expect(wait).toHaveBeenCalledWith(50);
  expect(prepareExit).toHaveBeenCalledWith(expect.anything(),pool,mint,owner,'250000');
  expect(readSignal({sourceSignature:buySig,strategy:'sniper',owner})).toMatchObject({
    state:'finalized',buySignature:buySig,buyAmountUnits:'250000',tradeSignature:sellSig});
  await expect(executeSniperCycle(signal,auth,signer,{} as Connection,deps))
    .rejects.toThrow('SNIPER_POOL_ALREADY_HANDLED_NO_SEND');
  expect(execute).toHaveBeenCalledTimes(2);
});
test('uncertain exit preserves bought position and freezes the wallet',async()=>{
  const execute=jest.fn().mockResolvedValueOnce(receipt('buy',buySig,'250000'))
    .mockRejectedValueOnce(Error('RPC uncertain'));
  const deps={execute:execute as any,
    prepareBuy:jest.fn(async()=>({request:{owner,tokenMint:mint,direction:'buy',
      inputAmountBaseUnits:'1000000'}})) as any,
    prepareExit:jest.fn(async()=>({request:{owner,tokenMint:mint,direction:'sell',
      inputAmountBaseUnits:'250000'}})) as any,wait:async()=>{},now:()=>1001};
  await expect(executeSniperCycle(signal,auth,signer,{} as Connection,deps))
    .rejects.toThrow('RPC uncertain');
  expect(readSignal({sourceSignature:buySig,strategy:'sniper',owner})).toMatchObject({
    state:'unknown',buySignature:buySig,buyAmountUnits:'250000'});
  await expect(executeSniperCycle({...signal,creationSignature:sellSig},
    auth,signer,{} as Connection,deps)).rejects.toMatchObject({code:'EEXIST'});
});

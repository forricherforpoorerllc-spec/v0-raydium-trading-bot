/**
 * Read-only, synthetic custody/RPC stress. Real utility.distributeSol is
 * exercised with mocked send receipts and on-chain balance reads. This suite
 * MUST NOT broadcast to any Solana cluster.
 */
import bs58 from 'bs58';
import {Keypair,SystemProgram,Transaction} from '@solana/web3.js';

jest.mock('../../src/custodySettlement',()=>({
  submitCustodyTransfer:jest.fn(),
}));
import {submitCustodyTransfer} from '../../src/custodySettlement';
import WalletWithNumber from '../../src/wallet';
import {swapConfig} from '../../src/swapConfig';
import {distributeSol} from '../../src/utility';
import {
  runBoundedFailClosed,retryReadOnlyRpc,assertCompleteBatch,
} from '../../src/boundedCustodyBatch';

type BalanceLedger = Map<string,number>;
const submit = submitCustodyTransfer as jest.Mock;
const wallet=(number:number)=>WalletWithNumber.fromPrivateKey(
  bs58.encode(Keypair.generate().secretKey),number,
);
const delay=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));

describe('bounded custody scheduler fault behavior',()=>{
  test('caps concurrency and drains only in-flight tasks on failure',async()=>{
    let active=0,peak=0,started=0;
    const results=await runBoundedFailClosed(100,async index=>{
      started++;active++;peak=Math.max(peak,active);
      try{
        if(index===0)throw Error('SYNTHETIC_CUSTODY_OUTCOME_UNKNOWN');
        await delay(2);
        return index;
      }finally{active--;}
    },{concurrency:3,minStartSpacingMs:0});
    expect(peak).toBeLessThanOrEqual(3);
    expect(started).toBeLessThanOrEqual(3);
    expect(results).toHaveLength(100);
    expect(results.filter(x=>x.status==='rejected')).toHaveLength(1);
    expect(results.filter(x=>x.status==='skipped').length).toBeGreaterThan(90);
    expect(()=>assertCompleteBatch(results,'FUNDS_CUSTODY_BATCH_INCOMPLETE')).toThrow('FUNDS_CUSTODY_BATCH_INCOMPLETE');
  });

  test('read-only transient 429 and timeout may retry, never a signed send',async()=>{
    let attempts=0;
    const ok=await retryReadOnlyRpc(async()=>{
      attempts++;
      if(attempts<=2){const error:any=new Error('429 Too Many Requests');error.status=429;throw error;}
      return 42;
    },{attempts:3,baseDelayMs:0});
    expect(ok).toBe(42);
    expect(attempts).toBe(3);
  });
  test('permanent/unauthorized RPC errors are not retried',async()=>{
    const read=jest.fn(async()=>{throw Error('Invalid owner/mint');});
    await expect(retryReadOnlyRpc(read,{attempts:4,baseDelayMs:0})).rejects.toThrow('Invalid owner/mint');
    expect(read).toHaveBeenCalledTimes(1);
  });
  test('rejects unsafe concurrency parameters without running a task',async()=>{
    const task=jest.fn(async()=>42);
    await expect(runBoundedFailClosed(100,task,{concurrency:25})).rejects.toThrow('CUSTODY_BATCH_INVALID_OPTIONS');
    expect(task).not.toHaveBeenCalled();
  });
  test('100-wallet recovery attempts every wallet under bounded load even when two fail',async()=>{
    // Recovery is best-effort: preserve unrelated wallet funds, but return
    // a failure count so the next trading lap cannot be started.
    let active=0,peak=0;
    const attempted:number[]=[];
    const results=await runBoundedFailClosed(100,async index=>{
      attempted.push(index);
      active++;peak=Math.max(peak,active);
      try{
        await delay(1);
        if(index===0 || index===37)throw Error('SYNTHETIC_RECOVERY_RECEIPT_UNKNOWN');
        return true;
      }catch{
        return false; // caller records incomplete recovery; do not retry send
      }finally{active--;}
    },{concurrency:3,minStartSpacingMs:0});
    expect(peak).toBeLessThanOrEqual(3);
    expect(new Set(attempted).size).toBe(100);
    expect(results.every(result=>result.status==='fulfilled')).toBe(true);
    expect(results.filter(result=>result.status==='fulfilled' && !result.value)).toHaveLength(2);
  });
});

describe('real wallet distribution logic with mocked RPC and signed receipts',()=>{
  let prior:{
    dry:boolean;feeWallet:string;feeBps:number;jitter:number;
  };
  let admin:WalletWithNumber,recipients:WalletWithNumber[],feeAddress:string;
  let ledger:BalanceLedger,connection:any;
  let inFlightReads=0,maxReads=0,inFlightSends=0,maxSends=0;
  let attempted:string[],sent:string[];
  let logSpy:jest.SpyInstance;
  beforeEach(()=>{
    jest.clearAllMocks();
    prior={
      dry:swapConfig.DRY_RUN,feeWallet:swapConfig.PLATFORM_FEE_WALLET,
      feeBps:swapConfig.PLATFORM_FEE_BPS,jitter:swapConfig.DIST_JITTER_PERCENT,
    };
    swapConfig.DRY_RUN=false;swapConfig.PLATFORM_FEE_BPS=0;
    swapConfig.DIST_JITTER_PERCENT=20;
    admin=wallet(0);
    feeAddress=Keypair.generate().publicKey.toBase58();
    swapConfig.PLATFORM_FEE_WALLET=feeAddress;
    recipients=[];
    ledger=new Map([[admin.publicKey,3_000_000_000],[feeAddress,0]]);
    attempted=[];sent=[];
    inFlightReads=0;maxReads=0;inFlightSends=0;maxSends=0;
    connection={
      getBalance:jest.fn(async(key:any)=>{
        inFlightReads++;maxReads=Math.max(maxReads,inFlightReads);
        try{await delay(1);return ledger.get(key.toBase58())??0;}
        finally{inFlightReads--;}
      }),
    };
    submit.mockImplementation(async (_connection:any,transaction:Transaction)=>{
      const ix=transaction.instructions[0];
      expect(ix.programId.toBase58()).toBe(SystemProgram.programId.toBase58());
      const target=ix.keys[1].pubkey.toBase58();
      const payer=ix.keys[0].pubkey.toBase58();
      const amount=Number(ix.data.readBigUInt64LE(4));
      attempted.push(target);
      inFlightSends++;maxSends=Math.max(maxSends,inFlightSends);
      try{
        await delay(2);
        ledger.set(payer,(ledger.get(payer)??0)-amount);
        ledger.set(target,(ledger.get(target)??0)+amount);
        sent.push(target);
        return 'SYNTHETIC_RECEIPT_NOT_BROADCAST';
      }finally{inFlightSends--;}
    });
    logSpy=jest.spyOn(console,'log').mockImplementation(()=>{});
  });
  afterEach(()=>{
    logSpy.mockRestore();
    swapConfig.DRY_RUN=prior.dry;swapConfig.PLATFORM_FEE_WALLET=prior.feeWallet;
    swapConfig.PLATFORM_FEE_BPS=prior.feeBps;swapConfig.DIST_JITTER_PERCENT=prior.jitter;
  });
  const populate=(count:number)=>{
    recipients=Array.from({length:count},(_,i)=>wallet(i+1));
    for(const recipient of recipients)ledger.set(recipient.publicKey,0);
  };
  const options=()=>({
    requireUnfunded:true,maxConcurrency:3,minStartSpacingMs:0,
    readMaxAttempts:3,readBackoffMs:0,verifyBalanceAttempts:3,
    exactTotalLamports:1_000_000_000,
  });

  test.each([20,50,100])('%i-wallet simulated funding: bounded sends, receipts, fees and balance conservation',async count=>{
    populate(count);
    const result=await distributeSol(admin,recipients,1,connection,options());
    expect(result.successWallets).toHaveLength(count);
    expect(maxReads).toBeLessThanOrEqual(3);
    expect(maxSends).toBeLessThanOrEqual(3);
    expect(submit).toHaveBeenCalledTimes(count); // no funding fee; swap fees accrued separately
    expect(new Set(attempted).size).toBe(count);
    const paid=recipients.reduce((n,w)=>n+(ledger.get(w.publicKey)??0),0);
    const fee=ledger.get(feeAddress)??0;
    expect(paid+fee).toBe(1_000_000_000);
    expect(fee).toBe(0);
    expect(ledger.get(admin.publicKey)).toBe(2_000_000_000);
    expect(recipients.every(w=>(ledger.get(w.publicKey)??0)>=2_000_000)).toBe(true);
  },20000);

  test('synthetic HTTP 429 on a recipient preflight read is safely retried before any transfer',async()=>{
    populate(20);
    const victim=recipients[3].publicKey;
    const base=connection.getBalance;
    let failures=0;
    connection.getBalance=jest.fn(async(key:any)=>{
      if(key.toBase58()===victim && failures<2) {
        failures++;
        const error:any=new Error('HTTP 429 Too Many Requests');error.status=429;
        throw error;
      }
      return base(key);
    });
    await distributeSol(admin,recipients,1,connection,options());
    expect(failures).toBe(2);
    expect(submit).toHaveBeenCalledTimes(20);
  },10000);

  test('persistent RPC 429 preflight blocks ALL submissions and fees',async()=>{
    populate(50);
    const victim=recipients[0].publicKey;
    connection.getBalance=jest.fn(async(key:any)=>{
      if(key.toBase58()===victim){const error:any=new Error('HTTP 429');error.status=429;throw error;}
      return ledger.get(key.toBase58())??0;
    });
    await expect(distributeSol(admin,recipients,1,connection,options()))
      .rejects.toThrow('SOL_DISTRIBUTION_PREFLIGHT_RPC_FAILED');
    expect(submit).not.toHaveBeenCalled();
    expect(ledger.get(feeAddress)).toBe(0);
  },10000);

  test('signed transfer outcome unknown: no blind retry, later wallets skipped, no fee',async()=>{
    populate(100);
    const first=recipients[0].publicKey;
    const original=submit.getMockImplementation()!;
    submit.mockImplementation(async (...args:any[])=>{
      const to=(args[1] as Transaction).instructions[0].keys[1].pubkey.toBase58();
      if(to===first){
        attempted.push(to);
        throw Error('CUSTODY_OUTCOME_UNKNOWN: submit timeout may have landed');
      }
      return original(...args);
    });
    await expect(distributeSol(admin,recipients,1,connection,options()))
      .rejects.toThrow('SOL_DISTRIBUTION_INCOMPLETE');
    expect(attempted.length).toBeLessThanOrEqual(3);
    expect(attempted.filter(a=>a===first)).toHaveLength(1);
    expect(attempted).not.toContain(feeAddress);
    expect(ledger.get(feeAddress)).toBe(0);
  },10000);

  test('stale RPC balance after a confirmed transfer is polled, never resubmitted',async()=>{
    populate(20);
    const victim=recipients[0].publicKey;
    const base=connection.getBalance;
    let stale=0;
    connection.getBalance=jest.fn(async(key:any)=>{
      if(key.toBase58()===victim && (ledger.get(victim)??0)>0 && stale++<1) return 0;
      return base(key);
    });
    await distributeSol(admin,recipients,1,connection,options());
    expect(stale).toBeGreaterThan(0);
    expect(attempted.filter(a=>a===victim)).toHaveLength(1);
    expect(submit).toHaveBeenCalledTimes(20);
  },10000);

  test('confirmed signed receipt without credited balance blocks platform fee',async()=>{
    populate(20);
    const victim=recipients[1].publicKey;
    const original=submit.getMockImplementation()!;
    submit.mockImplementation(async (...args:any[])=>{
      const to=(args[1] as Transaction).instructions[0].keys[1].pubkey.toBase58();
      if(to===victim){
        attempted.push(to);
        return 'SYNTHETIC_CONFIRMED_BUT_BALANCE_UNCHANGED';
      }
      return original(...args);
    });
    await expect(distributeSol(admin,recipients,1,connection,options()))
      .rejects.toThrow('SOL_DISTRIBUTION_BALANCE_VERIFICATION_FAILED');
    expect(attempted.filter(a=>a===victim)).toHaveLength(1);
    expect(attempted).not.toContain(feeAddress);
    expect(ledger.get(feeAddress)).toBe(0);
  },10000);

  test('previously funded wallet is rejected for all recipients before any signed submission',async()=>{
    populate(50);
    ledger.set(recipients[49].publicKey,12_000_000);
    await expect(distributeSol(admin,recipients,1,connection,options()))
      .rejects.toThrow('SOL_DISTRIBUTION_RECIPIENT_NOT_EMPTY');
    expect(submit).not.toHaveBeenCalled();
  },10000);
});

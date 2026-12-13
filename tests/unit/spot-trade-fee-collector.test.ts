/** No-network SOL platform-fee receipt and replay tests. */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import bs58 from 'bs58';
import {Connection,Keypair} from '@solana/web3.js';
import {collectSpotTradeFee,reconcileSpotTradeFee,assertNoPendingSpotFees,reconcilePendingSpotFeesForOwner} from '../../src/spotTradeFeeCollector';
import {swapConfig} from '../../src/swapConfig';
import {listCustodyJournal} from '../../src/custodyJournal';

jest.mock('../../src/custodyJournal',()=>({
  ...jest.requireActual('../../src/custodyJournal'),
  listCustodyJournal:jest.fn(()=>[]),
}));
const owner=Keypair.generate();
const receiver=swapConfig.PLATFORM_FEE_WALLET;
const sig=(n:number)=>bs58.encode(Buffer.alloc(64,n));
const swapSignature=sig(1),feeSignature=sig(2);
const rpc={} as Connection;
const signed={owner:owner.publicKey.toBase58(),direction:'buy' as const,
  swapSignature,swapSlot:100,inputAmountBaseUnits:'1000000000',
  netSolDeltaLamports:'-1005000000',networkFeeLamports:5000};
let folder:string;
let beforeDry:string|undefined;
let originalDry:boolean;
function parsed(amount:number,source=owner.publicKey.toBase58(),feeSig=feeSignature){
  return {slot:101,meta:{err:null},transaction:{signatures:[feeSig],
    message:{
      accountKeys:[{pubkey:owner.publicKey,signer:true,writable:true}],
      instructions:[{program:'system',parsed:{type:'transfer',info:{
        source,destination:receiver,lamports:amount,
      }}}],
    }}};

}
function deps(amount=5000000){
  return {
    getSolBalance:jest.fn(async()=>100000000),
    getSwapStatus:jest.fn(async()=>({value:[{
      slot:100,confirmationStatus:'finalized',err:null,
    }]})),
    submit:jest.fn(async()=>feeSignature),
    readFeeTx:jest.fn(async()=>parsed(amount)),
  };
}
describe('one platform fee receipt for one independently approved swap',()=>{
  beforeAll(()=>{
    originalDry=swapConfig.DRY_RUN;
    beforeDry=process.env.DRY_RUN;
    swapConfig.DRY_RUN=false;
    process.env.DRY_RUN='false';
  });
  beforeEach(()=>{
    folder=fs.mkdtempSync(path.join(os.tmpdir(),'solbot-fee-test-'));
    process.env.SPOT_TRADE_FEE_JOURNAL_DIR=folder;
    (listCustodyJournal as jest.Mock).mockReset().mockReturnValue([]);
  });
  afterEach(()=>{
    fs.rmSync(folder,{recursive:true,force:true});
    delete process.env.SPOT_TRADE_FEE_JOURNAL_DIR;
  });
  afterAll(()=>{
    swapConfig.DRY_RUN=originalDry;
    if(beforeDry===undefined)delete process.env.DRY_RUN;
    else process.env.DRY_RUN=beforeDry;
  });
  test('buy fee finalized, correctly transferred, and charged once only',async()=>{
    const d=deps();
    const paid=await collectSpotTradeFee(signed,owner,rpc,'authorized',50,d as any);
    expect(paid).toMatchObject({
      state:'verified',direction:'buy',
      feeLamports:'5000000',feeSignature,swapSignature,
    });
    expect(d.submit).toHaveBeenCalledTimes(1);
    expect(d.submit).toHaveBeenCalledWith(rpc,expect.anything(),owner,[],expect.anything());
    const again=await collectSpotTradeFee(signed,owner,rpc,'authorized',50,d as any);
    expect(again.feeSignature).toBe(feeSignature);
    expect(d.submit).toHaveBeenCalledTimes(1);
  });
  test('sell fee uses finalized gross SOL output, not token amount',async()=>{
    const sale={...signed,direction:'sell' as const,
      netSolDeltaLamports:'100000000'};
    const d=deps(500025);
    const paid=await collectSpotTradeFee(sale,owner,rpc,'authorized',50,d as any);
    expect(paid.feeLamports).toBe('500025');
    expect(paid.state).toBe('verified');
  });
  test('failed or uncertain submission never repeats a fee transfer',async()=>{
    const d=deps();
    d.submit.mockImplementation(async()=>{throw Error('HTTP_TIMEOUT_OUTCOME_UNKNOWN');});
    await expect(collectSpotTradeFee(signed,owner,rpc,'authorized',50,d as any))
      .rejects.toThrow('SPOT_FEE_UNRESOLVED_NO_RESUBMISSION_SWAP_');
    await expect(collectSpotTradeFee(signed,owner,rpc,'authorized',50,d as any))
      .rejects.toThrow('SPOT_FEE_ORIGINAL_SIGNATURE_NOT_FOUND_NO_RETRY');
    expect(d.submit).toHaveBeenCalledTimes(1);
    expect(()=>assertNoPendingSpotFees(owner.publicKey.toBase58()))
      .toThrow('SPOT_FEE_PREVIOUS_SWAP_UNRECONCILED');
  });
  test('recovery only reads original custody signature and never re-signs',async()=>{
    const d=deps();
    d.readFeeTx.mockImplementation(async()=>null);
    await expect(collectSpotTradeFee(signed,owner,rpc,'authorized',50,d as any))
      .rejects.toThrow('SPOT_FEE_UNRESOLVED_NO_RESUBMISSION_SWAP_');
    (listCustodyJournal as jest.Mock).mockReturnValue([{
      signature:feeSignature,purpose:'spotfee_'+require('crypto').createHash('sha256')
        .update(swapSignature).digest('hex').slice(0,32),
      payer:owner.publicKey.toBase58(),
    }]);
    d.readFeeTx.mockImplementation(async()=>parsed(5000000));
    const result=await reconcileSpotTradeFee(swapSignature,rpc,d as any);
    expect(result.state).toBe('verified');
    expect(result.feeSignature).toBe(feeSignature);
    expect(()=>assertNoPendingSpotFees(owner.publicKey.toBase58())).not.toThrow();
    expect(d.submit).toHaveBeenCalledTimes(1);
  });
  test('pending preflight automatically recovers only the original fee signature',async()=>{
    const d=deps();
    d.readFeeTx.mockImplementation(async()=>null);
    await expect(collectSpotTradeFee(signed,owner,rpc,'authorized',50,d as any))
      .rejects.toThrow('SPOT_FEE_UNRESOLVED_NO_RESUBMISSION');
    const crypto=require('crypto');
    (listCustodyJournal as jest.Mock).mockReturnValue([{
      signature:feeSignature,purpose:'spotfee_'+crypto.createHash('sha256')
        .update(swapSignature).digest('hex').slice(0,32),
      payer:owner.publicKey.toBase58(),
    }]);
    d.readFeeTx.mockImplementation(async()=>parsed(5000000));
    await expect(reconcilePendingSpotFeesForOwner(
      owner.publicKey.toBase58(),rpc,d as any)).resolves.toBeUndefined();
    expect(()=>assertNoPendingSpotFees(owner.publicKey.toBase58())).not.toThrow();
    expect(d.submit).toHaveBeenCalledTimes(1);
  });
  test.each(['confirmed','wrong-slot','onchain-failure'] as const)(
    '%s swap status cannot trigger platform fee payment',async status=>{
      const d=deps();
      const record={slot:status==='wrong-slot'?99:100,
        confirmationStatus:status==='confirmed'?'confirmed':'finalized',
        err:status==='onchain-failure'?{InstructionError:[0,'Custom']}:null};
      d.getSwapStatus.mockImplementation(async()=>({value:[record]}));
      await expect(collectSpotTradeFee(signed,owner,rpc,'authorized',50,d as any))
        .rejects.toThrow('SPOT_FEE_SWAP_FINALITY_NOT_VERIFIED');
      expect(d.submit).not.toHaveBeenCalled();
      expect(()=>assertNoPendingSpotFees(owner.publicKey.toBase58()))
        .toThrow('SPOT_FEE_PREVIOUS_SWAP_UNRECONCILED');
    },
  );
  test('wrong destination amount cannot be marked collected',async()=>{
    const d=deps(50);
    await expect(collectSpotTradeFee(signed,owner,rpc,'authorized',50,d as any))
      .rejects.toThrow('SPOT_FEE_FINALIZED_TRANSFER_DETAILS_UNVERIFIED');
    expect(d.submit).toHaveBeenCalledTimes(1);
  });
  test('extra instructions cannot masquerade as the platform fee transfer',async()=>{
    const d=deps();
    d.readFeeTx.mockImplementation(async()=>{
      const tx=parsed(5000000);
      tx.transaction.message.instructions.push({
        program:'system',parsed:{type:'transfer',info:{
          source:owner.publicKey.toBase58(),
          destination:Keypair.generate().publicKey.toBase58(),lamports:1,
        }},
      });
      return tx;
    });
    await expect(collectSpotTradeFee(signed,owner,rpc,'authorized',50,d as any))
      .rejects.toThrow('SPOT_FEE_FINALIZED_TRANSFER_DETAILS_UNVERIFIED');
    expect(d.submit).toHaveBeenCalledTimes(1);
  });
  test('fee transfer must have the expected wallet as signed fee payer',async()=>{
    const d=deps();
    d.readFeeTx.mockImplementation(async()=>{
      const tx=parsed(5000000);
      tx.transaction.message.accountKeys[0].pubkey=Keypair.generate().publicKey;
      return tx;
    });
    await expect(collectSpotTradeFee(signed,owner,rpc,'authorized',50,d as any))
      .rejects.toThrow('SPOT_FEE_FINALIZED_TRANSFER_DETAILS_UNVERIFIED');
    expect(d.submit).toHaveBeenCalledTimes(1);
  });
  test('fee amount identity cannot be changed on re-entry',async()=>{
    const d=deps();
    await collectSpotTradeFee(signed,owner,rpc,'authorized',50,d as any);
    await expect(collectSpotTradeFee({...signed,inputAmountBaseUnits:'2000000000'},
      owner,rpc,'authorized',50,d as any))
      .rejects.toThrow('SPOT_FEE_LEDGER_TRADE_IDENTITY_CONFLICT');
    expect(d.submit).toHaveBeenCalledTimes(1);
  });
  test('low SOL balance leaves unresolved reservation, never charges',async()=>{
    const d=deps();
    d.getSolBalance.mockImplementation(async()=>0);
    await expect(collectSpotTradeFee(signed,owner,rpc,'authorized',50,d as any))
      .rejects.toThrow('SPOT_FEE_UNRESOLVED_NO_RESUBMISSION_SWAP_');
    expect(d.submit).not.toHaveBeenCalled();
  });
  test('rejects missing approval and wrong owner before journal creation',async()=>{
    const d=deps();
    await expect(collectSpotTradeFee(signed,owner,rpc,'authorized',100 as any,d as any))
      .rejects.toThrow('SPOT_FEE_EXPLICIT_50_BPS_APPROVAL_REQUIRED');
    await expect(collectSpotTradeFee(signed,Keypair.generate(),rpc,'authorized',50,d as any))
      .rejects.toThrow('SPOT_FEE_INVALID_SETTLED_SWAP');
    expect(fs.readdirSync(folder)).toEqual([]);
  });
});

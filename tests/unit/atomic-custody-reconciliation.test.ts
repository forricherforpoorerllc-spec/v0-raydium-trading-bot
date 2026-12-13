/** Actual durable custody journal with mocked chain reads; no broadcasts. */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import bs58 from 'bs58';
import {Connection,Keypair,SystemInstruction,Transaction} from '@solana/web3.js';
import {planAtomicCustodySplit} from '../../src/atomicCustodySplit';
import {atomicCustodyPurpose,reconcileAtomicCustodyOperation}
  from '../../src/atomicCustodyReconciliation';
import {listCustodyJournal,prepareCustodyJournal,markCustodyJournal}
  from '../../src/custodyJournal';

describe('original-signature atomic payment recovery after restart',()=>{
  const session='atomic_recovery_qa';
  const admin=Keypair.generate();
  const owner=Keypair.generate();
  const platform=Keypair.generate();
  let root:string;
  const prior=process.env.CUSTODY_JOURNAL_DIR;
  const plan=()=>planAtomicCustodySplit({
    source:owner.publicKey,administrator:admin.publicKey,
    platform:platform.publicKey,
    recoverableLamports:'500000000',accruedFeeLamports:'2000000',
  });
  function seed(
    operationId:string, state:'prepared'|'unknown'|'confirmed'|'failed'='unknown',
    overrideFeePayer:Keypair=admin,
  ){
    const p=plan();
    const tx=new Transaction();
    for(const i of p.transaction.instructions)tx.add(i);
    tx.feePayer=overrideFeePayer.publicKey;
    tx.recentBlockhash=Keypair.generate().publicKey.toBase58();
    tx.sign(overrideFeePayer,owner);
    const signature=bs58.encode(tx.signature!);
    prepareCustodyJournal(tx,signature,1_000_000,session,
      atomicCustodyPurpose(session,operationId));
    if(state!=='prepared')markCustodyJournal(signature,state,'seed',session);
    return {p,signature,tx};
  }
  function parsed(signature:string,p=plan()){
    const decoded=p.transaction.instructions.map(i=>SystemInstruction.decodeTransfer(i));
    return {
      slot:1234,meta:{err:null},
      transaction:{
        signatures:[signature],
        message:{
          accountKeys:[
            {pubkey:admin.publicKey,signer:true,writable:true},
            {pubkey:owner.publicKey,signer:true,writable:true},
            {pubkey:platform.publicKey,signer:false,writable:true},
          ],
          instructions:decoded.map(d=>({
            program:'system',
            parsed:{type:'transfer',info:{
              source:d.fromPubkey.toBase58(),destination:d.toPubkey.toBase58(),
              lamports:Number(d.lamports),
            }},
          })),
        },
      },
    };
  }
  beforeEach(()=>{
    root=fs.mkdtempSync(path.join(os.tmpdir(),'atomic-recovery-'));
    process.env.CUSTODY_JOURNAL_DIR=root;
  });
  afterEach(()=>{
    fs.rmSync(root,{recursive:true,force:true});
    if(prior===undefined)delete process.env.CUSTODY_JOURNAL_DIR;
    else process.env.CUSTODY_JOURNAL_DIR=prior;
  });
  test('purpose stable across restarts and distinct for each approved operation',()=>{
    expect(atomicCustodyPurpose(session,'payout-0001'))
      .toBe(atomicCustodyPurpose(session,'payout-0001'));
    expect(atomicCustodyPurpose(session,'payout-0001'))
      .not.toBe(atomicCustodyPurpose(session,'payout-0002'));
    expect(atomicCustodyPurpose('other_session','payout-0001'))
      .not.toBe(atomicCustodyPurpose(session,'payout-0001'));
    expect(()=>atomicCustodyPurpose('bad/session','ok'))
      .toThrow('ATOMIC_SPLIT_BAD_OPERATION_ID');
    expect(()=>atomicCustodyPurpose(session,''))
      .toThrow('ATOMIC_SPLIT_BAD_OPERATION_ID');
  });
  test('unknown originally signed transfer is verified and confirmed without any resend',async()=>{
    const {p,signature}=seed('payout-1001');
    const rpc={
      getParsedTransaction:jest.fn(async()=>parsed(signature,p)),
      sendRawTransaction:jest.fn(),
    } as unknown as Connection;
    const result=await reconcileAtomicCustodyOperation(
      rpc,p,session,'payout-1001');
    expect(result).toMatchObject({
      signature,administratorLamports:'498000000',platformLamports:'2000000',
    });
    expect(listCustodyJournal(session)[0].state).toBe('confirmed');
    expect(rpc.sendRawTransaction).not.toHaveBeenCalled();
    await reconcileAtomicCustodyOperation(rpc,p,session,'payout-1001');
    expect(listCustodyJournal(session)).toHaveLength(1);
  });
  test('prepared but signed payment can recover after process died before RPC response',async()=>{
    const {p,signature}=seed('payout-1002','prepared');
    const rpc={getParsedTransaction:jest.fn(async()=>parsed(signature,p)),
      sendRawTransaction:jest.fn()} as unknown as Connection;
    await reconcileAtomicCustodyOperation(rpc,p,session,'payout-1002');
    expect(listCustodyJournal(session)[0].state).toBe('confirmed');
    expect(rpc.sendRawTransaction).not.toHaveBeenCalled();
  });
  test('no journal and wrong operation ID never cause a fresh transaction',async()=>{
    seed('payout-1003');
    const p=plan(),rpc={getParsedTransaction:jest.fn(),
      sendRawTransaction:jest.fn()} as unknown as Connection;
    await expect(reconcileAtomicCustodyOperation(rpc,p,session,'payout-9999'))
      .rejects.toThrow('ATOMIC_SPLIT_ORIGINAL_SIGNATURE_NOT_FOUND');
    expect(rpc.sendRawTransaction).not.toHaveBeenCalled();
    expect(rpc.getParsedTransaction).not.toHaveBeenCalled();
  });
  test('missing finality proof leaves original entry unknown',async()=>{
    const {p}=seed('payout-1004');
    const rpc={getParsedTransaction:jest.fn(async()=>null),
      sendRawTransaction:jest.fn()} as unknown as Connection;
    await expect(reconcileAtomicCustodyOperation(rpc,p,session,'payout-1004'))
      .rejects.toThrow('ATOMIC_SPLIT_ORIGINAL_RECEIPT_NOT_INDEXED');
    expect(listCustodyJournal(session)[0].state).toBe('unknown');
    expect(rpc.sendRawTransaction).not.toHaveBeenCalled();
  });
  test('transient RPC outage and delayed index resolve the same original signature',async()=>{
    const {p,signature}=seed('payout-recovery-reads');
    const rpc={
      getParsedTransaction:jest.fn()
        .mockRejectedValueOnce(Error('temporary RPC error'))
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(parsed(signature,p)),
      sendRawTransaction:jest.fn(),
    } as unknown as Connection;
    const result=await reconcileAtomicCustodyOperation(
      rpc,p,session,'payout-recovery-reads');
    expect(result.signature).toBe(signature);
    expect(rpc.getParsedTransaction).toHaveBeenCalledTimes(3);
    expect(rpc.sendRawTransaction).not.toHaveBeenCalled();
    expect(listCustodyJournal(session)[0].state).toBe('confirmed');
  });
  test('wrong platform destination is NEVER recorded paid',async()=>{
    const {p,signature}=seed('payout-1005');
    const receipt:any=parsed(signature,p);
    receipt.transaction.message.instructions[1].parsed.info.destination=
      Keypair.generate().publicKey.toBase58();
    const rpc={getParsedTransaction:jest.fn(async()=>receipt)} as unknown as Connection;
    await expect(reconcileAtomicCustodyOperation(rpc,p,session,'payout-1005'))
      .rejects.toThrow('ATOMIC_SPLIT_WRONG_TRANSFER_DETAILS');
    expect(listCustodyJournal(session)[0].state).toBe('unknown');
  });
  test('a second signed transfer with the same operation ID is blocked BEFORE send',async()=>{
    const first=seed('payout-1006');
    expect(()=>seed('payout-1006'))
      .toThrow('CUSTODY_ATOMIC_OPERATION_ALREADY_PREPARED');
    // The first signature remains independently recoverable.
    const rpc={getParsedTransaction:jest.fn(async()=>parsed(first.signature,first.p)),
      sendRawTransaction:jest.fn()} as unknown as Connection;
    const proof=await reconcileAtomicCustodyOperation(
      rpc,first.p,session,'payout-1006');
    expect(proof.signature).toBe(first.signature);
    expect(listCustodyJournal(session)).toHaveLength(1);
    expect(rpc.sendRawTransaction).not.toHaveBeenCalled();
  });
  test('terminal failure cannot be reinterpreted as a successful payment',async()=>{
    seed('payout-1007','failed');
    const p=plan(),rpc={getParsedTransaction:jest.fn()} as unknown as Connection;
    await expect(reconcileAtomicCustodyOperation(rpc,p,session,'payout-1007'))
      .rejects.toThrow('ATOMIC_SPLIT_ORIGINAL_TRANSFER_FAILED');
    expect(rpc.getParsedTransaction).not.toHaveBeenCalled();
  });
  test('different fee payer fails before chain verification',async()=>{
    seed('payout-1008','unknown',Keypair.generate());
    const p=plan(),rpc={getParsedTransaction:jest.fn()} as unknown as Connection;
    await expect(reconcileAtomicCustodyOperation(rpc,p,session,'payout-1008'))
      .rejects.toThrow('ATOMIC_SPLIT_JOURNALED_FEE_PAYER_MISMATCH');
    expect(rpc.getParsedTransaction).not.toHaveBeenCalled();
  });
  test('confirmed journal state alone is not proof of payment details',async()=>{
    const {p,signature}=seed('payout-1009','confirmed');
    const receipt:any=parsed(signature,p);
    receipt.transaction.message.instructions[1].parsed.info.lamports=1;
    const rpc={getParsedTransaction:jest.fn(async()=>receipt)} as unknown as Connection;
    await expect(reconcileAtomicCustodyOperation(rpc,p,session,'payout-1009'))
      .rejects.toThrow('ATOMIC_SPLIT_WRONG_TRANSFER_DETAILS');
  });
});

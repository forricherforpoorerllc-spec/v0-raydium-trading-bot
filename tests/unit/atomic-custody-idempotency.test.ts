/** No-broadcast idempotent atomic payout acceptance tests with real journal writes. */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import bs58 from 'bs58';
import {Connection,Keypair,SystemInstruction,Transaction} from '@solana/web3.js';
import {planAtomicCustodySplit} from '../../src/atomicCustodySplit';
import {
  atomicCustodyPurpose,submitOrReconcileAtomicCustodyOperation,
} from '../../src/atomicCustodyReconciliation';
import {findCustodyAtomicOperation,listCustodyJournal}
  from '../../src/custodyJournal';

describe('idempotent custody operation (no network broadcast)',()=>{
  const admin=Keypair.generate(),owner=Keypair.generate(),platform=Keypair.generate();
  const sessionId='idempotent_custody_test',operationId='user-authorized-payout-1';
  const previousDir=process.env.CUSTODY_JOURNAL_DIR;
  const previousDryRun=process.env.DRY_RUN;
  let dir:string;
  const make=()=>planAtomicCustodySplit({
    source:owner.publicKey,administrator:admin.publicKey,platform:platform.publicKey,
    recoverableLamports:'500000000',accruedFeeLamports:'2000000',
  });
  const receipt=(sig:string,plan=make())=>({
    slot:123456,
    meta:{err:null},
    transaction:{
      signatures:[sig],
      message:{
        accountKeys:[
          {pubkey:admin.publicKey,signer:true,writable:true},
          {pubkey:owner.publicKey,signer:true,writable:true},
          {pubkey:platform.publicKey,signer:false,writable:true},
        ],
        instructions:plan.transaction.instructions.map(i=>{
          const d=SystemInstruction.decodeTransfer(i);
          return {program:'system',parsed:{type:'transfer',info:{
            source:d.fromPubkey.toBase58(),
            destination:d.toPubkey.toBase58(),
            lamports:Number(d.lamports),
          }}};
        }),
      },
    },
  });
  function rpc(){
    const signed:string[]=[];
    const conn={
      getLatestBlockhashAndContext:jest.fn(async()=>({
        context:{slot:400000},
        value:{blockhash:Keypair.generate().publicKey.toBase58(),
          lastValidBlockHeight:1000000},
      })),
      getBlockHeight:jest.fn(async()=>999850),
      sendRawTransaction:jest.fn(async(raw:Buffer)=>{
        const tx=Transaction.from(Buffer.from(raw));
        const sig=bs58.encode(tx.signature!);
        signed.push(sig);
        return sig;
      }),
      getSignatureStatuses:jest.fn(async()=>({
        value:[{slot:123456,confirmationStatus:'finalized',err:null}],
      })),
      getParsedTransaction:jest.fn(async(sig:string)=>receipt(sig)),
    };
    return {conn:conn as unknown as Connection,signed,raw:conn};
  }
  beforeEach(()=>{
    dir=fs.mkdtempSync(path.join(os.tmpdir(),'atomic-payout-once-'));
    process.env.CUSTODY_JOURNAL_DIR=dir;
    // All signed sends are intercepted by this test's mock Connection.
    process.env.DRY_RUN='false';
  });
  afterEach(()=>{
    fs.rmSync(dir,{force:true,recursive:true});
    if(previousDir===undefined)delete process.env.CUSTODY_JOURNAL_DIR;
    else process.env.CUSTODY_JOURNAL_DIR=previousDir;
    if(previousDryRun===undefined)delete process.env.DRY_RUN;
    else process.env.DRY_RUN=previousDryRun;
  });
  test('same approved operation returns same verified signature after restart, only one send',async()=>{
    const {conn,raw}=rpc();
    const first=await submitOrReconcileAtomicCustodyOperation(
      conn,make(),admin,owner,sessionId,operationId);
    expect(first.platformLamports).toBe('2000000');
    const original=findCustodyAtomicOperation(
      sessionId,atomicCustodyPurpose(sessionId,operationId));
    expect(original?.signature).toBe(first.signature);
    expect(raw.sendRawTransaction).toHaveBeenCalledTimes(1);
    const second=await submitOrReconcileAtomicCustodyOperation(
      conn,make(),admin,owner,sessionId,operationId);
    expect(second.signature).toBe(first.signature);
    expect(listCustodyJournal(sessionId)).toHaveLength(1);
    expect(raw.sendRawTransaction).toHaveBeenCalledTimes(1);
  });
  test('same operation ID with altered amount never charges a second time',async()=>{
    const {conn,raw}=rpc();
    await submitOrReconcileAtomicCustodyOperation(
      conn,make(),admin,owner,sessionId,operationId);
    const changed=planAtomicCustodySplit({
      source:owner.publicKey,administrator:admin.publicKey,platform:platform.publicKey,
      recoverableLamports:'500000000',accruedFeeLamports:'3000000',
    });
    await expect(submitOrReconcileAtomicCustodyOperation(
      conn,changed,admin,owner,sessionId,operationId))
      .rejects.toThrow('ATOMIC_SPLIT_WRONG_TRANSFER_DETAILS');
    expect(raw.sendRawTransaction).toHaveBeenCalledTimes(1);
  });
  test('simultaneous requests for the same operation cannot both broadcast',async()=>{
    const {conn,raw}=rpc();
    const [a,b]=await Promise.all([
      submitOrReconcileAtomicCustodyOperation(conn,make(),admin,owner,
        sessionId,operationId),
      submitOrReconcileAtomicCustodyOperation(conn,make(),admin,owner,
        sessionId,operationId),
    ]);
    expect(a.signature).toBe(b.signature);
    expect(raw.sendRawTransaction).toHaveBeenCalledTimes(1);
    expect(listCustodyJournal(sessionId)).toHaveLength(1);
  });
  test('original signature is preserved even when its receipt is not indexed',async()=>{
    const {conn,raw}=rpc();
    raw.getParsedTransaction.mockResolvedValue(null as never);
    await expect(submitOrReconcileAtomicCustodyOperation(
      conn,make(),admin,owner,sessionId,operationId))
      .rejects.toThrow();
    expect(raw.sendRawTransaction).toHaveBeenCalledTimes(1);
    const original=findCustodyAtomicOperation(
      sessionId,atomicCustodyPurpose(sessionId,operationId));
    expect(original?.signature).toBeTruthy();
    await expect(submitOrReconcileAtomicCustodyOperation(
      conn,make(),admin,owner,sessionId,operationId))
      .rejects.toThrow('ATOMIC_SPLIT_ORIGINAL_RECEIPT_NOT_INDEXED');
    expect(raw.sendRawTransaction).toHaveBeenCalledTimes(1);
  });
});

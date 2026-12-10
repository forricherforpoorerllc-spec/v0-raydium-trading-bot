import fs from 'fs';
import path from 'path';
import {
  ComputeBudgetProgram,Keypair,PublicKey,SystemProgram,TransactionInstruction,
  TransactionMessage,VersionedTransaction,
} from '@solana/web3.js';
import {ASSOCIATED_TOKEN_PROGRAM_ID,TOKEN_2022_PROGRAM_ID,TOKEN_PROGRAM_ID,getAssociatedTokenAddressSync} from '@solana/spl-token';
import type {JupiterPreparedSpotOrder} from '../../src/jupiterOrder';
import {reviewStandaloneJupiterInstructions} from '../../src/jupiterInstructionPolicy';
import {issueStandaloneSpotPermit,verifyStandaloneSpotPermit} from '../../src/jupiterSpotPermit';
import {
  prepareStandaloneSpotJournal,readStandaloneSpotJournal,markStandaloneSpotJournal,
  requireSpotJournalOrderIdentity,releaseFinalizedStandaloneSpotLock,
} from '../../src/jupiterSpotJournal';
import bs58 from 'bs58';

const taker=Keypair.generate();
const mint='J8xJDFv4WL4JaFqWqiEwmE5NY44mYcCH7ZxjxmeJJXbU';
const SOL='So11111111111111111111111111111111111111112';
const JUP='JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4';
function fixture(instructions?:TransactionInstruction[]):JupiterPreparedSpotOrder {
  const ix=instructions??[
    ComputeBudgetProgram.setComputeUnitLimit({units:300000}),
    new TransactionInstruction({
      programId:new PublicKey(JUP),keys:[{pubkey:taker.publicKey,isSigner:true,isWritable:true}],
      data:Buffer.from([1,2,3]),
    }),
  ];
  const tx=new VersionedTransaction(new TransactionMessage({
    payerKey:taker.publicKey,recentBlockhash:Keypair.generate().publicKey.toBase58(),
    instructions:ix,
  }).compileToV0Message());
  const data=Buffer.from(tx.serialize());
  return {
    source:'jupiter-v2-unexecuted-order',
    inputMint:SOL,outputMint:mint,taker:taker.publicKey.toBase58(),
    inputAmountBaseUnits:'1000000',expectedOutputAmountBaseUnits:'2000000',
    quotedFeeBps:10,router:'metis',requestId:'order-test',
    transactionBase64:data.toString('base64'),transactionBytes:data.length,
    messageVersion:'v0',feePayer:taker.publicKey.toBase58(),
    requiredSigners:[taker.publicKey.toBase58()],
    lastValidBlockHeight:1000000,expiresAt:null,
    fetchedAt:new Date().toISOString(),
    readyForAutomaticExecution:false,signed:false,broadcast:false,
  };
}
const rpc={getAddressLookupTable:jest.fn(async()=>({value:null}))};
const key='secret-for-jupiter-standalone-permits-ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const originalEnv={...process.env};
const dirname=path.join(process.cwd(),'.jupiter-swap-test-'+process.pid);
beforeAll(()=>{
  fs.mkdirSync(dirname,{recursive:true});
  process.env.JUPITER_SPOT_PERMIT_SECRET=key;
  process.env.JUPITER_SPOT_PERSISTENT_JOURNAL_DIR=dirname;
});
afterAll(()=>{process.env=originalEnv;fs.rmSync(dirname,{recursive:true,force:true});});
describe('mandatory instruction audit: top-level transaction safety',()=>{
  test('only recognizes a single allowed Jupiter Metis invocation and bounded compute',async()=>{
    const result=await reviewStandaloneJupiterInstructions(fixture(),rpc as any);
    expect(result).toMatchObject({
      passed:true,instructionCount:2,maxComputeUnits:300000,
      approvalGranted:false,signed:false,broadcast:false,
    });
    expect(result.programIds).toContain(JUP);
  });
  test('accepts bounded Metis multi-hop intermediary ATAs owned by the actual wallet',async()=>{
    const intermediate=[Keypair.generate().publicKey,Keypair.generate().publicKey,
      Keypair.generate().publicKey];
    const ataSteps=intermediate.map((mintKey,index)=>{
      const tokenProgram=index===0?TOKEN_2022_PROGRAM_ID:TOKEN_PROGRAM_ID;
      const ata=getAssociatedTokenAddressSync(mintKey,taker.publicKey,false,tokenProgram);
      return new TransactionInstruction({
        programId:ASSOCIATED_TOKEN_PROGRAM_ID,
        keys:[
          {pubkey:taker.publicKey,isSigner:true,isWritable:true},
          {pubkey:ata,isSigner:false,isWritable:true},
          {pubkey:taker.publicKey,isSigner:false,isWritable:false},
          {pubkey:mintKey,isSigner:false,isWritable:false},
          {pubkey:SystemProgram.programId,isSigner:false,isWritable:false},
          {pubkey:tokenProgram,isSigner:false,isWritable:false},
        ],
        data:Buffer.from([1]),
      });
    });
    const swap=new TransactionInstruction({programId:new PublicKey(JUP),
      keys:[{pubkey:taker.publicKey,isSigner:true,isWritable:true}],data:Buffer.from([1])});
    const result=await reviewStandaloneJupiterInstructions(
      fixture([...ataSteps,swap]),rpc as any);
    expect(result).toMatchObject({passed:true,instructionCount:4});
  });
  test('rejects four extra mint ATAs to cap rent exposure',async()=>{
    const ataSteps=Array.from({length:4},()=>Keypair.generate().publicKey).map(mintKey=>{
      const ata=getAssociatedTokenAddressSync(mintKey,taker.publicKey);
      return new TransactionInstruction({
        programId:ASSOCIATED_TOKEN_PROGRAM_ID,
        keys:[
          {pubkey:taker.publicKey,isSigner:true,isWritable:true},
          {pubkey:ata,isSigner:false,isWritable:true},
          {pubkey:taker.publicKey,isSigner:false,isWritable:false},
          {pubkey:mintKey,isSigner:false,isWritable:false},
          {pubkey:SystemProgram.programId,isSigner:false,isWritable:false},
          {pubkey:TOKEN_PROGRAM_ID,isSigner:false,isWritable:false},
        ],
        data:Buffer.from([1]),
      });
    });
    const swap=new TransactionInstruction({programId:new PublicKey(JUP),
      keys:[{pubkey:taker.publicKey,isSigner:true,isWritable:true}],data:Buffer.from([1])});
    await expect(reviewStandaloneJupiterInstructions(fixture([...ataSteps,swap]),rpc as any))
      .rejects.toThrow('JUPITER_INSTRUCTION_TOO_MANY_INTERMEDIATE_ATAS');
  });
  test('rejects intermediate ATA created for anyone except original taker',async()=>{
    const otherOwner=Keypair.generate().publicKey,mintKey=Keypair.generate().publicKey;
    const ata=getAssociatedTokenAddressSync(mintKey,otherOwner);
    const invalid=new TransactionInstruction({
      programId:ASSOCIATED_TOKEN_PROGRAM_ID,
      keys:[
        {pubkey:taker.publicKey,isSigner:true,isWritable:true},
        {pubkey:ata,isSigner:false,isWritable:true},
        {pubkey:otherOwner,isSigner:false,isWritable:false},
        {pubkey:mintKey,isSigner:false,isWritable:false},
        {pubkey:SystemProgram.programId,isSigner:false,isWritable:false},
        {pubkey:TOKEN_PROGRAM_ID,isSigner:false,isWritable:false},
      ],data:Buffer.from([1]),
    });
    const swap=new TransactionInstruction({programId:new PublicKey(JUP),
      keys:[{pubkey:taker.publicKey,isSigner:true,isWritable:true}],data:Buffer.from([1])});
    await expect(reviewStandaloneJupiterInstructions(fixture([invalid,swap]),rpc as any))
      .rejects.toThrow('JUPITER_INSTRUCTION_UNSAFE_ATA_SETUP');
  });
  test('rejects non-idempotent or mismatched ATA for intermediary token',async()=>{
    const mintKey=Keypair.generate().publicKey;
    const ata=getAssociatedTokenAddressSync(mintKey,taker.publicKey);
    const keys=[
      {pubkey:taker.publicKey,isSigner:true,isWritable:true},
      {pubkey:ata,isSigner:false,isWritable:true},
      {pubkey:taker.publicKey,isSigner:false,isWritable:false},
      {pubkey:mintKey,isSigner:false,isWritable:false},
      {pubkey:SystemProgram.programId,isSigner:false,isWritable:false},
      {pubkey:TOKEN_PROGRAM_ID,isSigner:false,isWritable:false},
    ];
    const swap=new TransactionInstruction({programId:new PublicKey(JUP),
      keys:[{pubkey:taker.publicKey,isSigner:true,isWritable:true}],data:Buffer.from([1])});
    await expect(reviewStandaloneJupiterInstructions(fixture([
      new TransactionInstruction({programId:ASSOCIATED_TOKEN_PROGRAM_ID,
        keys,data:Buffer.from([0])}),swap]),rpc as any))
      .rejects.toThrow('JUPITER_INSTRUCTION_UNSAFE_ATA_SETUP');
    await expect(reviewStandaloneJupiterInstructions(fixture([
      new TransactionInstruction({programId:ASSOCIATED_TOKEN_PROGRAM_ID,
        keys:[...keys.slice(0,1),{...keys[1],pubkey:Keypair.generate().publicKey},...keys.slice(2)],
        data:Buffer.from([1])}),swap]),rpc as any))
      .rejects.toThrow('JUPITER_INSTRUCTION_ATA_IDENTITY');
  });
  test('rejects a System transfer to any unrelated beneficiary',async()=>{
    const order=fixture([SystemProgram.transfer({
      fromPubkey:taker.publicKey,toPubkey:Keypair.generate().publicKey,lamports:1000000,
    }),new TransactionInstruction({programId:new PublicKey(JUP),
      keys:[{pubkey:taker.publicKey,isSigner:true,isWritable:true}],data:Buffer.from([1])})]);
    await expect(reviewStandaloneJupiterInstructions(order,rpc as any))
      .rejects.toThrow('JUPITER_INSTRUCTION_UNSAFE_SYSTEM_INSTRUCTION');
  });
  test('rejects token authority manipulation or delegate approval',async()=>{
    const bad=new TransactionInstruction({programId:TOKEN_PROGRAM_ID,
      keys:[{pubkey:taker.publicKey,isSigner:true,isWritable:true}],data:Buffer.from([4,1,2])});
    const order=fixture([bad,new TransactionInstruction({programId:new PublicKey(JUP),
      keys:[{pubkey:taker.publicKey,isSigner:true,isWritable:true}],data:Buffer.from([1])})]);
    await expect(reviewStandaloneJupiterInstructions(order,rpc as any))
      .rejects.toThrow('JUPITER_INSTRUCTION_UNSAFE_TOKEN_INSTRUCTION');
  });
  test('rejects unknown programs including other arbitrary DEX code',async()=>{
    const order=fixture([new TransactionInstruction({programId:Keypair.generate().publicKey,
      keys:[],data:Buffer.from([1])})]);
    await expect(reviewStandaloneJupiterInstructions(order,rpc as any))
      .rejects.toThrow('JUPITER_INSTRUCTION_UNAPPROVED_PROGRAM');
  });
  test('cannot include multiple swap instructions',async()=>{
    const ix=new TransactionInstruction({programId:new PublicKey(JUP),
      keys:[{pubkey:taker.publicKey,isSigner:true,isWritable:true}],data:Buffer.from([1])});
    await expect(reviewStandaloneJupiterInstructions(fixture([ix,ix]),rpc as any))
      .rejects.toThrow('JUPITER_INSTRUCTION_REQUIRES_EXACTLY_ONE_JUPITER_SWAP');
  });
  test('compute priority price over cap is rejected',async()=>{
    const ix=ComputeBudgetProgram.setComputeUnitPrice({microLamports:2000001});
    const swap=new TransactionInstruction({programId:new PublicKey(JUP),
      keys:[{pubkey:taker.publicKey,isSigner:true,isWritable:true}],data:Buffer.from([1])});
    await expect(reviewStandaloneJupiterInstructions(fixture([ix,swap]),rpc as any))
      .rejects.toThrow('JUPITER_INSTRUCTION_COMPUTE_PRICE');
  });
  test('total priority fee bound rejects an expensive quote even when micro-price is individually permitted',async()=>{
    const price=ComputeBudgetProgram.setComputeUnitPrice({microLamports:200000});
    const limit=ComputeBudgetProgram.setComputeUnitLimit({units:300000});
    const swap=new TransactionInstruction({programId:new PublicKey(JUP),
      keys:[{pubkey:taker.publicKey,isSigner:true,isWritable:true}],data:Buffer.from([1])});
    await expect(reviewStandaloneJupiterInstructions(fixture([price,limit,swap]),rpc as any))
      .rejects.toThrow('JUPITER_INSTRUCTION_COMPUTE_PRIORITY_TOTAL_CAP');
  });
  test('a variable per-unit quote inside 50k total lamport cap is accepted',async()=>{
    const price=ComputeBudgetProgram.setComputeUnitPrice({microLamports:140000});
    const limit=ComputeBudgetProgram.setComputeUnitLimit({units:300000});
    const swap=new TransactionInstruction({programId:new PublicKey(JUP),
      keys:[{pubkey:taker.publicKey,isSigner:true,isWritable:true}],data:Buffer.from([1])});
    const result=await reviewStandaloneJupiterInstructions(fixture([price,limit,swap]),rpc as any);
    expect(result).toMatchObject({passed:true,maxComputeUnits:300000,
      maxComputePriceMicroLamports:'140000',maxPriorityFeeLamports:'42000'});
  });
  test('default compute budget counts every non-budget instruction and rounds priority fees up',async()=>{
    const wsolATA=getAssociatedTokenAddressSync(new PublicKey(SOL),taker.publicKey);
    const native=new TransactionInstruction({
      programId:TOKEN_PROGRAM_ID,
      keys:[{pubkey:wsolATA,isSigner:false,isWritable:true}],
      data:Buffer.from([17]),
    });
    const swap=new TransactionInstruction({programId:new PublicKey(JUP),
      keys:[{pubkey:taker.publicKey,isSigner:true,isWritable:true}],data:Buffer.from([1])});
    const price=ComputeBudgetProgram.setComputeUnitPrice({microLamports:125000});
    const accepted=await reviewStandaloneJupiterInstructions(
      fixture([price,swap,native]),rpc as any);
    expect(accepted).toMatchObject({
      maxComputeUnits:400000,maxPriorityFeeLamports:'50000',passed:true,
    });
    const tooHigh=ComputeBudgetProgram.setComputeUnitPrice({microLamports:125001});
    await expect(reviewStandaloneJupiterInstructions(
      fixture([tooHigh,swap,native]),rpc as any))
      .rejects.toThrow('JUPITER_INSTRUCTION_COMPUTE_PRIORITY_TOTAL_CAP');
  });
  test('RFQ/other router cannot masquerade as approved Metis',async()=>{
    await expect(reviewStandaloneJupiterInstructions(
      {...fixture(),router:'jupiterz'},rpc as any))
      .rejects.toThrow('JUPITER_INSTRUCTION_ROUTER_NOT_APPROVED');
  });
  test('no actual swap instruction is not approved',async()=>{
    await expect(reviewStandaloneJupiterInstructions(
      fixture([ComputeBudgetProgram.setComputeUnitLimit({units:100000})]),rpc as any))
      .rejects.toThrow('JUPITER_INSTRUCTION_REQUIRES_EXACTLY_ONE_JUPITER_SWAP');
  });
});
describe('HMAC envelope, expiry and consent limits',()=>{
  test('accepts exact originally issued order and limits only',()=>{
    const order=fixture(),now=Date.now();
    const permit=issueStandaloneSpotPermit(order,{
      direction:'buy',inputCap:'1000000',minOutput:'1800000',
      maxNetSolDebit:'15000000',
    },now);
    expect(verifyStandaloneSpotPermit(order,permit,now)).toMatchObject({
      orderHash:expect.any(String),inputCap:'1000000',minOutput:'1800000',
      maxNetSolDebit:'15000000',direction:'buy',
    });
    expect(permit).not.toContain(key);
  });
  test('modifying even one field of the prepared order invalidates authorization',()=>{
    const order=fixture(),now=Date.now(),permit=issueStandaloneSpotPermit(order,{
      direction:'buy',inputCap:'1000000',minOutput:'1800000',maxNetSolDebit:'15000000',
    },now);
    expect(()=>verifyStandaloneSpotPermit({...order,router:'jupiterz'},permit,now))
      .toThrow('SPOT_PERMIT_EXPIRED_OR_MISMATCH');
    expect(()=>verifyStandaloneSpotPermit({...order,transactionBase64:'aa'},permit,now))
      .toThrow('SPOT_PERMIT_EXPIRED_OR_MISMATCH');
    expect(()=>verifyStandaloneSpotPermit({...order,taker:Keypair.generate().publicKey.toBase58()},
      permit,now)).toThrow('SPOT_PERMIT_EXPIRED_OR_MISMATCH');
  });
  test('HMAC forgery, wrong key and expired trading permit fail closed',()=>{
    const order=fixture(),now=Date.now(),permit=issueStandaloneSpotPermit(order,{
      direction:'buy',inputCap:'1000000',minOutput:'1800000',maxNetSolDebit:'15000000',
    },now);
    expect(()=>verifyStandaloneSpotPermit(order,permit.slice(0,-2)+'zz',now))
      .toThrow('SPOT_PERMIT_INVALID_HMAC');
    expect(()=>verifyStandaloneSpotPermit(order,permit,now+30000))
      .toThrow('SPOT_PERMIT_EXPIRED_OR_MISMATCH');
    expect(verifyStandaloneSpotPermit(order,permit,now+45000,true).minOutput).toBe('1800000');
    process.env.JUPITER_SPOT_PERMIT_SECRET=key+'other';
    expect(()=>verifyStandaloneSpotPermit(order,permit,now)).toThrow('SPOT_PERMIT_INVALID_HMAC');
    process.env.JUPITER_SPOT_PERMIT_SECRET=key;
  });
  test('cannot approve an output minimum above quote or debit cap below requested SOL',()=>{
    const order=fixture();
    expect(()=>issueStandaloneSpotPermit(order,{direction:'buy',inputCap:'1000000',
      minOutput:'2000001',maxNetSolDebit:'15000000'}))
      .toThrow('SPOT_PERMIT_MIN_EXCEEDS_QUOTE');
    expect(()=>issueStandaloneSpotPermit(order,{direction:'buy',inputCap:'1000000',
      minOutput:'1900000',maxNetSolDebit:'999999'}))
      .toThrow('SPOT_PERMIT_INSUFFICIENT_DEBIT_CAP');
  });
});
describe('durable one-way submission journal',()=>{
  const order=fixture();
  const wallet=order.taker;
  const signature=bs58.encode(Buffer.alloc(64,71));
  test('initial receipt is created and prevents duplicate or parallel trades',()=>{
    const a=prepareStandaloneSpotJournal(order,signature,'signed-base64-placeholder');
    expect(a).toMatchObject({state:'prepared',signature,taker:wallet});
    expect(readStandaloneSpotJournal(signature)?.state).toBe('prepared');
    expect(()=>prepareStandaloneSpotJournal(order,signature,'x'))
      .toThrow('SPOT_JOURNAL_SIGNATURE_ALREADY_REGISTERED');
    expect(()=>prepareStandaloneSpotJournal({...order,requestId:'different'},
      bs58.encode(Buffer.alloc(64,72)),'x')).toThrow();
  });
  test('unknown outcome remains locked across reads and cannot be treated as failure',()=>{
    const a=markStandaloneSpotJournal(signature,'unknown','PROVIDER_TIMEOUT');
    expect(a.state).toBe('unknown');
    expect(readStandaloneSpotJournal(signature)?.state).toBe('unknown');
    expect(()=>prepareStandaloneSpotJournal(order,bs58.encode(Buffer.alloc(64,73)),'x'))
      .toThrow();
    expect(()=>requireSpotJournalOrderIdentity(a,{...order,requestId:'bad'},signature))
      .toThrow('SPOT_JOURNAL_ORDER_IDENTITY_MISMATCH');
    expect(()=>markStandaloneSpotJournal(signature,'prepared')).toThrow('SPOT_JOURNAL_ILLEGAL_TRANSITION');
    expect(()=>releaseFinalizedStandaloneSpotLock(signature))
      .toThrow('SPOT_JOURNAL_NOT_FINALIZED');
  });
  test('only finalized outcomes release the wallet lock for a new authorized trade',()=>{
    expect(markStandaloneSpotJournal(signature,'finalized-verified').state).toBe('finalized-verified');
    expect(()=>markStandaloneSpotJournal(signature,'submitted')).toThrow('SPOT_JOURNAL_TERMINAL_STATE_IMMUTABLE');
    const sig2=bs58.encode(Buffer.alloc(64,74));
    expect(prepareStandaloneSpotJournal({...order,requestId:'new'},sig2,'x').state).toBe('prepared');
    expect(markStandaloneSpotJournal(sig2,'finalized-failed').state).toBe('finalized-failed');
  });
  test('releases a stranded lock only after its exact transaction has finalized',()=>{
    const lock=path.join(dirname,'wallet-'+wallet+'.lock');
    // Emulate a crash between fsynced terminal journal record and unlink.
    fs.writeFileSync(lock,signature,{mode:0o600,flag:'wx'});
    expect(readStandaloneSpotJournal(signature)?.state).toBe('finalized-verified');
    expect(releaseFinalizedStandaloneSpotLock(signature)).toBe(true);
    expect(fs.existsSync(lock)).toBe(false);
    expect(releaseFinalizedStandaloneSpotLock(signature)).toBe(false);
  });
  test('never removes an unrelated in-flight wallet lock when healing a prior finalization',()=>{
    const lock=path.join(dirname,'wallet-'+wallet+'.lock');
    const otherSignature=bs58.encode(Buffer.alloc(64,103));
    fs.writeFileSync(lock,otherSignature,{mode:0o600,flag:'wx'});
    expect(releaseFinalizedStandaloneSpotLock(signature)).toBe(false);
    expect(fs.readFileSync(lock,'utf8')).toBe(otherSignature);
    fs.unlinkSync(lock);
  });
});

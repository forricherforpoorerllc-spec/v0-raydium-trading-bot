/** Pure/no-network atomic native-SOL split and receipt integrity checks. */
import {Connection,Keypair,SystemInstruction} from '@solana/web3.js';
import bs58 from 'bs58';
import {
  planAtomicCustodySplit,submitAtomicCustodySplit,verifyAtomicCustodySplit,
} from '../../src/atomicCustodySplit';

describe('atomic two-recipient custody payout',()=>{
  const owner=Keypair.generate(),admin=Keypair.generate(),platform=Keypair.generate();
  const signature=bs58.encode(Buffer.alloc(64,23));
  const make=()=>planAtomicCustodySplit({
    source:owner.publicKey,administrator:admin.publicKey,
    platform:platform.publicKey,
    recoverableLamports:'500000000',accruedFeeLamports:'2000000',
  });
  const result=(plan=make())=>({
    slot:345,meta:{err:null},transaction:{
      signatures:[signature],
      message:{
        accountKeys:[
          {pubkey:admin.publicKey,signer:true,writable:true},
          {pubkey:owner.publicKey,signer:true,writable:true},
          {pubkey:platform.publicKey,signer:false,writable:true},
        ],
        instructions:[
          {program:'system',parsed:{type:'transfer',info:{
            source:owner.publicKey.toBase58(),
            destination:admin.publicKey.toBase58(),
            lamports:Number(plan.administratorLamports),
          }}},
          {program:'system',parsed:{type:'transfer',info:{
            source:owner.publicKey.toBase58(),
            destination:platform.publicKey.toBase58(),
            lamports:Number(plan.platformLamports),
          }}},
        ],
      },
    },
  });
  test('one transaction contains EXACTLY both payments in fixed order',()=>{
    const p=make();
    expect(p.administratorLamports).toBe('498000000');
    expect(p.platformLamports).toBe('2000000');
    expect(p.transaction.instructions).toHaveLength(2);
    const [administrator,fee]=p.transaction.instructions.map(
      i=>SystemInstruction.decodeTransfer(i),
    );
    expect(administrator.fromPubkey.toBase58()).toBe(owner.publicKey.toBase58());
    expect(administrator.toPubkey.toBase58()).toBe(admin.publicKey.toBase58());
    expect(String(administrator.lamports)).toBe('498000000');
    expect(fee.toPubkey.toBase58()).toBe(platform.publicKey.toBase58());
    expect(String(fee.lamports)).toBe('2000000');
  });
  test('never silently waive, round, or redirect an accrued fee',()=>{
    const p=make();
    const base={source:p.source,administrator:p.administrator,platform:p.platform};
    for(const pair of [
      {recoverableLamports:'0',accruedFeeLamports:'1'},
      {recoverableLamports:'100',accruedFeeLamports:'0'},
      {recoverableLamports:'100',accruedFeeLamports:'100'},
      {recoverableLamports:'100',accruedFeeLamports:'101'},
      {recoverableLamports:'10.3',accruedFeeLamports:'1'},
      {recoverableLamports:'9007199254740992',accruedFeeLamports:'1'},
    ])expect(()=>planAtomicCustodySplit({...base,...pair})).toThrow();
    expect(()=>planAtomicCustodySplit({...base,platform:p.source,
      recoverableLamports:'100',accruedFeeLamports:'1',
    })).toThrow('ATOMIC_SPLIT_DESTINATIONS_MUST_DIFFER');
  });
  test('custody remainder and 0.5 percent fee can target the SAME payee without merging ledger amounts',()=>{
    const plan=planAtomicCustodySplit({
      source:owner.publicKey,administrator:platform.publicKey,
      platform:platform.publicKey,
      recoverableLamports:'500000000',accruedFeeLamports:'2000000',
    });
    expect(plan.transaction.instructions).toHaveLength(2);
    const transfers=plan.transaction.instructions.map(i=>SystemInstruction.decodeTransfer(i));
    expect(transfers.map(x=>x.toPubkey.toBase58()))
      .toEqual([platform.publicKey.toBase58(),platform.publicKey.toBase58()]);
    expect(transfers.map(x=>String(x.lamports)))
      .toEqual(['498000000','2000000']);
  });
  test('verified signature must contain both exact transfers at finality',async()=>{
    const p=make();
    const rpc={getParsedTransaction:jest.fn(async()=>result(p))} as unknown as Connection;
    await expect(verifyAtomicCustodySplit(rpc,p,signature)).resolves.toEqual({
      signature,slot:345,administratorLamports:'498000000',
      platformLamports:'2000000',
    });
    expect((rpc.getParsedTransaction as jest.Mock).mock.calls[0][1]).toEqual({
      commitment:'finalized',maxSupportedTransactionVersion:0,
    });
  });
  test.each(['missing-fee','wrong-fee','wrong-destination','third-instruction',
    'wrong-signature','failed-chain','missing-owner-signature','no-receipt'] as const)(
      '%s never counts as paid',async defect=>{
        const p=make();
        const receipt:any=result(p);
        const body=receipt.transaction.message;
        if(defect==='missing-fee')body.instructions.pop();
        if(defect==='wrong-fee')
          body.instructions[1].parsed.info.lamports=1;
        if(defect==='wrong-destination')
          body.instructions[1].parsed.info.destination=Keypair.generate().publicKey.toBase58();
        if(defect==='third-instruction')
          body.instructions.push({...body.instructions[1]});
        if(defect==='wrong-signature')
          receipt.transaction.signatures[0]=bs58.encode(Buffer.alloc(64,3));
        if(defect==='failed-chain')receipt.meta.err={InstructionError:[1,'Custom']};
        if(defect==='missing-owner-signature')body.accountKeys[1].signer=false;
        const rpc={getParsedTransaction:jest.fn(async()=>
          defect==='no-receipt'?null:receipt)} as unknown as Connection;
        await expect(verifyAtomicCustodySplit(rpc,p,signature))
          .rejects.toThrow('ATOMIC_SPLIT_');
      },
    );
  test('wrong source or admin signer never invokes custody send',async()=>{
    const p=make(),send=jest.fn(async()=>signature);
    const rpc={getParsedTransaction:jest.fn(async()=>result(p))} as unknown as Connection;
    await expect(submitAtomicCustodySplit(rpc,p,admin,Keypair.generate(),{},
      {submit:send as any})).rejects.toThrow('ATOMIC_SPLIT_SIGNER_MISMATCH');
    expect(send).not.toHaveBeenCalled();
  });
  test('single custody submission, both receipts verified, no second payment',async()=>{
    const p=make(),send=jest.fn(async()=>signature);
    const rpc={getParsedTransaction:jest.fn(async()=>result(p))} as unknown as Connection;
    const proof=await submitAtomicCustodySplit(rpc,p,admin,owner,
      {sessionId:'authorized',purpose:'atomic_wallet_payout'},
      {submit:send as any});
    expect(proof.platformLamports).toBe('2000000');
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(
      rpc,p.transaction,admin,[owner],
      {sessionId:'authorized',purpose:'atomic_wallet_payout'},
    );
  });
  test('rejects mutated recipient or amount before submitting funds',async()=>{
    const p=make();
    p.transaction.instructions[1]=p.transaction.instructions[0];
    const send=jest.fn(async()=>signature);
    const rpc={getParsedTransaction:jest.fn()} as unknown as Connection;
    await expect(submitAtomicCustodySplit(rpc,p,admin,owner,{},
      {submit:send as any})).rejects.toThrow('ATOMIC_SPLIT_TRANSACTION_MUTATED');
    expect(send).not.toHaveBeenCalled();
  });
  test('a different transaction fee payer cannot impersonate the approved admin',async()=>{
    const p=make(),r:any=result(p);
    r.transaction.message.accountKeys[0].pubkey=Keypair.generate().publicKey;
    const rpc={getParsedTransaction:jest.fn(async()=>r)} as unknown as Connection;
    await expect(verifyAtomicCustodySplit(rpc,p,signature))
      .rejects.toThrow('ATOMIC_SPLIT_FEE_PAYER_MISMATCH');
  });
  test('uncertain original custody submission is NOT resent',async()=>{
    const p=make(),send=jest.fn(async()=>{
      throw Error('CUSTODY_OUTCOME_UNKNOWN: original signature');
    });
    const rpc={getParsedTransaction:jest.fn()} as unknown as Connection;
    await expect(submitAtomicCustodySplit(rpc,p,admin,owner,{},
      {submit:send as any})).rejects.toThrow('CUSTODY_OUTCOME_UNKNOWN');
    expect(send).toHaveBeenCalledTimes(1);
    expect(rpc.getParsedTransaction).not.toHaveBeenCalled();
  });
});

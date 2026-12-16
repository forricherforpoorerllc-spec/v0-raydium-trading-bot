import {
  Keypair, SystemProgram, TransactionMessage, VersionedTransaction,
} from '@solana/web3.js';
import bs58 from 'bs58';
import { reconcileFinalizedStandaloneJupiterOrder } from '../../src/jupiterReceipt';
import { JupiterPreparedSpotOrder } from '../../src/jupiterOrder';
import { JUPITER_SOL_MINT } from '../../src/jupiterQuote';

const taker=Keypair.generate();
const other=Keypair.generate();
const mint='J8xJDFv4WL4JaFqWqiEwmE5NY44mYcCH7ZxjxmeJJXbU';
const signature=bs58.encode(Buffer.alloc(64,25));
const tx=new VersionedTransaction(new TransactionMessage({
  payerKey:taker.publicKey,
  recentBlockhash:Keypair.generate().publicKey.toBase58(),
  instructions:[SystemProgram.transfer({
    fromPubkey:taker.publicKey,toPubkey:other.publicKey,lamports:1000000,
  })],
}).compileToV0Message());

const order:JupiterPreparedSpotOrder={
  source:'jupiter-v2-unexecuted-order',inputMint:JUPITER_SOL_MINT,
  outputMint:mint,taker:taker.publicKey.toBase58(),
  inputAmountBaseUnits:'1000000',expectedOutputAmountBaseUnits:'200000000',
  quotedFeeBps:10,router:'metis',requestId:'order-ref',
  transactionBase64:Buffer.from(tx.serialize()).toString('base64'),
  transactionBytes:tx.serialize().length,messageVersion:'v0',
  feePayer:taker.publicKey.toBase58(),requiredSigners:[taker.publicKey.toBase58()],
  lastValidBlockHeight:457927879,expiresAt:null,
  fetchedAt:'2026-12-10T19:00:00.000Z',
  readyForAutomaticExecution:false,signed:false,broadcast:false,
};
const policy={
  signature,minOutputBaseUnits:'180000000',maxNetSolDebitLamports:'4000000',
};
const token=(owner:string,amount:string,index=5)=>({
  accountIndex:index,mint,owner,
  uiTokenAmount:{amount,decimals:6,uiAmount:null,uiAmountString:'not-trusted'},
});
const pre=token(taker.publicKey.toBase58(),'10000000');
const post=token(taker.publicKey.toBase58(),'205000000');

const finalized={value:[{slot:220,confirmationStatus:'finalized',err:null}]};
const receipt={
  version:0,slot:220,
  transaction:{signatures:[signature],message:tx.message},
  meta:{
    err:null,fee:5000,
    preBalances:[20000000],postBalances:[16995000],
    preTokenBalances:[pre],postTokenBalances:[post],
  },
};
function rpc(status:any=finalized,transaction:any=receipt){
  return {
    getSignatureStatuses:jest.fn(async()=>status),
    getTransaction:jest.fn(async()=>transaction),
  };
}
describe('standalone Jupiter finalized receipt reconciliation — read-only',()=>{
  test('finalized exact prepared transaction reconciles received tokens and payer debit',async()=>{
    const c=rpc();
    const result=await reconcileFinalizedStandaloneJupiterOrder(c as any,order,policy);
    expect(result).toMatchObject({
      kind:'finalized-verified',reason:'EXACT_MESSAGE_AND_BALANCES_RECONCILED',
      signature,finalizedSlot:220,tokenIncreaseBaseUnits:'195000000',
      netSolDebitLamports:'3005000',networkFeeLamports:'5000',
      safeToResubmit:false,verifiedExactPreparedMessage:true,
    });
    expect(c.getSignatureStatuses).toHaveBeenCalledWith(
      [signature],{searchTransactionHistory:true}
    );
    expect(c.getTransaction).toHaveBeenCalledWith(signature,{
      commitment:'finalized',maxSupportedTransactionVersion:0,
    });
    // No signing, no broadcasting, no retries.
    expect(Object.keys(c)).toEqual(['getSignatureStatuses','getTransaction']);
  });
  test('unknown transaction remains unresolved; does not read receipt or permit retry',async()=>{
    const c=rpc({value:[null]});
    const result=await reconcileFinalizedStandaloneJupiterOrder(c as any,order,policy);
    expect(result).toMatchObject({
      kind:'pending-or-unknown',reason:'SIGNATURE_NOT_FOUND',safeToResubmit:false,
    });
    expect(c.getTransaction).not.toHaveBeenCalled();
  });
  test('processed or confirmed but not finalized remains unresolved',async()=>{
    const c=rpc({value:[{slot:220,confirmationStatus:'confirmed',err:null}]});
    const result=await reconcileFinalizedStandaloneJupiterOrder(c as any,order,policy);
    expect(result.reason).toBe('SIGNATURE_NOT_FINALIZED');
    expect(c.getTransaction).not.toHaveBeenCalled();
  });
  test('RPC status query failure cannot be interpreted as failed or retryable transaction',async()=>{
    const c=rpc();
    c.getSignatureStatuses.mockRejectedValue(new Error('secret-bearing RPC URL'));
    await expect(reconcileFinalizedStandaloneJupiterOrder(c as any,order,policy))
      .rejects.toThrow('JUPITER_RECEIPT_STATUS_RPC_UNAVAILABLE');
    expect(c.getTransaction).not.toHaveBeenCalled();
  });
  test('receipt endpoint error remains explicit without exposing RPC provider URLs',async()=>{
    const c=rpc();
    c.getTransaction.mockRejectedValue(new Error('https://api-key-rpc'));
    await expect(reconcileFinalizedStandaloneJupiterOrder(c as any,order,policy))
      .rejects.toThrow('JUPITER_RECEIPT_TRANSACTION_RPC_UNAVAILABLE');
  });
  test('status final but transaction metadata not indexed remains unresolved',async()=>{
    const result=await reconcileFinalizedStandaloneJupiterOrder(rpc(finalized,null) as any,order,policy);
    expect(result).toMatchObject({
      kind:'pending-or-unknown',reason:'FINALIZED_TRANSACTION_META_UNAVAILABLE',
      safeToResubmit:false,
    });
  });
  test('will never mistake an unrelated transaction by same signer for this order',async()=>{
    const different=new VersionedTransaction(new TransactionMessage({
      payerKey:taker.publicKey,
      recentBlockhash:Keypair.generate().publicKey.toBase58(),
      instructions:[SystemProgram.transfer({
        fromPubkey:taker.publicKey,toPubkey:other.publicKey,lamports:2000000,
      })],
    }).compileToV0Message());
    const tampered={...receipt,transaction:{signatures:[signature],message:different.message}};
    const result=await reconcileFinalizedStandaloneJupiterOrder(rpc(finalized,tampered) as any,order,policy);
    expect(result).toMatchObject({
      kind:'pending-or-unknown',
      reason:'FINALIZED_MESSAGE_DOES_NOT_MATCH_PREPARED_ORDER',
      safeToResubmit:false,
    });
  });
  test('rejects same signature paired with a different payer',async()=>{
    const altered=new VersionedTransaction(new TransactionMessage({
      payerKey:other.publicKey,
      recentBlockhash:Keypair.generate().publicKey.toBase58(),
      instructions:[],
    }).compileToV0Message());
    const result=await reconcileFinalizedStandaloneJupiterOrder(rpc(finalized,{
      ...receipt,transaction:{signatures:[signature],message:altered.message},
    }) as any,order,policy);
    expect(result.reason).toBe('FINALIZED_TRANSACTION_IDENTITY_MISMATCH');
  });
  test('wrong signature in RPC receipt remains unresolved, not settled',async()=>{
    const result=await reconcileFinalizedStandaloneJupiterOrder(rpc(finalized,{
      ...receipt,transaction:{signatures:[bs58.encode(Buffer.alloc(64,26))],message:tx.message},
    }) as any,order,policy);
    expect(result.reason).toBe('FINALIZED_TRANSACTION_IDENTITY_MISMATCH');
  });
  test('on-chain execution failure is not reported as successful settlement',async()=>{
    const bad={...receipt,meta:{...receipt.meta,err:{InstructionError:[1,{Custom:6001}]}}};
    const result=await reconcileFinalizedStandaloneJupiterOrder(rpc(finalized,bad) as any,order,policy);
    expect(result).toMatchObject({
      kind:'finalized-execution-failed',reason:'CHAIN_EXECUTION_FAILED',
      safeToResubmit:false,verifiedExactPreparedMessage:true,
    });
  });
  test('actual received tokens below minimum is a finalized policy violation, not a retry signal',async()=>{
    const low={...receipt,meta:{...receipt.meta,postTokenBalances:[token(taker.publicKey.toBase58(),'150000000')]}};
    const result=await reconcileFinalizedStandaloneJupiterOrder(rpc(finalized,low) as any,order,policy);
    expect(result).toMatchObject({
      kind:'finalized-policy-violation',reason:'MIN_OUTPUT_NOT_MET',
      tokenIncreaseBaseUnits:'140000000',safeToResubmit:false,
    });
  });
  test('actual SOL debit exceeding cap is a finalized policy violation',async()=>{
    const over={...receipt,meta:{...receipt.meta,postBalances:[15000000]}};
    const result=await reconcileFinalizedStandaloneJupiterOrder(rpc(finalized,over) as any,order,policy);
    expect(result).toMatchObject({
      kind:'finalized-policy-violation',reason:'NET_SOL_DEBIT_OUTSIDE_CAP',
      netSolDebitLamports:'5000000',safeToResubmit:false,
    });
  });
  test('no verified wallet-owned output token entries cannot count as successful swap',async()=>{
    const otherToken={...receipt,meta:{...receipt.meta,
      preTokenBalances:[token(other.publicKey.toBase58(),'10000000')],
      postTokenBalances:[token(other.publicKey.toBase58(),'205000000')],
    }};
    const result=await reconcileFinalizedStandaloneJupiterOrder(rpc(finalized,otherToken) as any,order,policy);
    expect(result.reason).toBe('OUTPUT_TOKEN_OWNER_NOT_PROVEN');
  });
  test('preexisting token balance is subtracted even across multiple owned accounts',async()=>{
    const preMany=[pre,token(taker.publicKey.toBase58(),'7000000',6)];
    const postMany=[post,token(taker.publicKey.toBase58(),'9000000',6)];
    const many={...receipt,meta:{...receipt.meta,preTokenBalances:preMany,postTokenBalances:postMany}};
    const result=await reconcileFinalizedStandaloneJupiterOrder(rpc(finalized,many) as any,order,policy);
    expect(result.tokenIncreaseBaseUnits).toBe('197000000');
    expect(result.kind).toBe('finalized-verified');
  });
  test('missing owner information cannot be counted as verified holdings',async()=>{
    const noOwner={...receipt,meta:{...receipt.meta,
      postTokenBalances:[{...post,owner:undefined}],
    }};
    const result=await reconcileFinalizedStandaloneJupiterOrder(rpc(finalized,noOwner) as any,order,policy);
    expect(result.reason).toBe('FINALIZED_TOKEN_METADATA_UNVERIFIABLE');
  });
  test('duplicate output account index fails closed',async()=>{
    const duplicate={...receipt,meta:{...receipt.meta,
      postTokenBalances:[post,post],
    }};
    const result=await reconcileFinalizedStandaloneJupiterOrder(rpc(finalized,duplicate) as any,order,policy);
    expect(result.reason).toBe('FINALIZED_TOKEN_METADATA_UNVERIFIABLE');
  });
  test('missing pre/post token sheets fails closed',async()=>{
    const noBalances={...receipt,meta:{...receipt.meta,postTokenBalances:undefined}};
    const result=await reconcileFinalizedStandaloneJupiterOrder(rpc(finalized,noBalances) as any,order,policy);
    expect(result.reason).toBe('FINALIZED_BALANCE_METADATA_MISSING');
  });
  test('rejects invalid signature, amount caps and unsupported alternate signer before RPC',async()=>{
    const c=rpc();
    await expect(reconcileFinalizedStandaloneJupiterOrder(c as any,order,{
      ...policy,signature:taker.publicKey.toBase58(),
    })).rejects.toThrow('JUPITER_RECEIPT_INVALID_SIGNATURE');
    await expect(reconcileFinalizedStandaloneJupiterOrder(c as any,order,{
      ...policy,maxNetSolDebitLamports:'10',
    })).rejects.toThrow('JUPITER_RECEIPT_MAX_DEBIT_BELOW_INPUT');
    await expect(reconcileFinalizedStandaloneJupiterOrder(c as any,{
      ...order,requiredSigners:[taker.publicKey.toBase58(),other.publicKey.toBase58()],
    },policy)).rejects.toThrow('JUPITER_RECEIPT_UNSUPPORTED_ORDER');
    expect(c.getSignatureStatuses).not.toHaveBeenCalled();
    expect(c.getTransaction).not.toHaveBeenCalled();
  });
});

import {
  Keypair,SystemProgram,TransactionMessage,VersionedTransaction,
} from '@solana/web3.js';
import bs58 from 'bs58';
import type {JupiterPreparedSpotOrder} from '../../src/jupiterOrder';
import {reconcileFinalizedJupiterSell} from '../../src/jupiterSpotSellReceipt';
const trader=Keypair.generate(),recipient=Keypair.generate();
const mint='J8xJDFv4WL4JaFqWqiEwmE5NY44mYcCH7ZxjxmeJJXbU';
const SOL='So11111111111111111111111111111111111111112';
const signature=bs58.encode(Buffer.alloc(64,77));
const transaction=new VersionedTransaction(new TransactionMessage({
  payerKey:trader.publicKey,recentBlockhash:Keypair.generate().publicKey.toBase58(),
  instructions:[SystemProgram.transfer({fromPubkey:trader.publicKey,
    toPubkey:recipient.publicKey,lamports:1})],
}).compileToV0Message());
const order:JupiterPreparedSpotOrder={
  source:'jupiter-v2-unexecuted-order',inputMint:mint,outputMint:SOL,
  taker:trader.publicKey.toBase58(),inputAmountBaseUnits:'1000000',
  expectedOutputAmountBaseUnits:'2000000',quotedFeeBps:10,router:'metis',
  requestId:'sell-order',
  transactionBase64:Buffer.from(transaction.serialize()).toString('base64'),
  transactionBytes:transaction.serialize().length,messageVersion:'v0',
  feePayer:trader.publicKey.toBase58(),requiredSigners:[trader.publicKey.toBase58()],
  lastValidBlockHeight:1000000,expiresAt:null,
  fetchedAt:new Date().toISOString(),
  readyForAutomaticExecution:false,signed:false,broadcast:false,
};
const input=(amount:string,owner=trader.publicKey.toBase58())=>({
  mint,accountIndex:4,owner,uiTokenAmount:{amount,decimals:6,uiAmount:null},
});
const status={value:[{slot:500,confirmationStatus:'finalized',err:null}]};
const receipt={
  version:0,slot:500,
  transaction:{message:transaction.message,signatures:[signature]},
  meta:{err:null,fee:5000,preBalances:[3000000],postBalances:[5000000],
    preTokenBalances:[input('3000000')],postTokenBalances:[input('2000000')]},
};
function mock(s:any=status,t:any=receipt){
  return {getSignatureStatuses:jest.fn(async()=>s),getTransaction:jest.fn(async()=>t)};
}
const policy={signature,maxInputTokenBaseUnits:'1000000',minNetSolCreditLamports:'1900000'};
describe('finalized independent Jupiter sell receipt',()=>{
  test('verifies exact signed message and original token debit with net SOL credit',async()=>{
    expect(await reconcileFinalizedJupiterSell(mock() as any,order,policy)).toMatchObject({
      kind:'finalized-verified',reason:'EXACT_MESSAGE_AND_SELL_BALANCES_RECONCILED',
      signature,finalizedSlot:500,tokenIncreaseBaseUnits:'-1000000',
      netSolDebitLamports:'-2000000',networkFeeLamports:'5000',
      safeToResubmit:false,verifiedExactPreparedMessage:true,
    });
  });
  test('unknown/confirmed is not finalized, and never permits retry',async()=>{
    const unknown=await reconcileFinalizedJupiterSell(
      mock({value:[null]}) as any,order,policy);
    expect(unknown).toMatchObject({kind:'pending-or-unknown',safeToResubmit:false});
    const confirmed=await reconcileFinalizedJupiterSell(
      mock({value:[{slot:500,confirmationStatus:'confirmed',err:null}]}) as any,order,policy);
    expect(confirmed.reason).toBe('SIGNATURE_NOT_FINALIZED');
  });
  test('rejects another instruction message with same wallet and tokens',async()=>{
    const altered=new VersionedTransaction(new TransactionMessage({
      payerKey:trader.publicKey,recentBlockhash:Keypair.generate().publicKey.toBase58(),
      instructions:[],
    }).compileToV0Message());
    const r=await reconcileFinalizedJupiterSell(mock(status,{
      ...receipt,transaction:{message:altered.message,signatures:[signature]},
    }) as any,order,policy);
    expect(r.reason).toBe('FINALIZED_ORIGINAL_MESSAGE_MISMATCH');
  });
  test('detects input token excess debit independent of output quote',async()=>{
    const r=await reconcileFinalizedJupiterSell(mock(status,{
      ...receipt,meta:{...receipt.meta,postTokenBalances:[input('1500000')]},
    }) as any,order,policy);
    expect(r).toMatchObject({
      kind:'finalized-policy-violation',reason:'TOKEN_DEBIT_OUTSIDE_LIMIT',safeToResubmit:false,
    });
  });
  test('detects deficient actual net SOL received',async()=>{
    const r=await reconcileFinalizedJupiterSell(mock(status,{
      ...receipt,meta:{...receipt.meta,postBalances:[4500000]},
    }) as any,order,policy);
    expect(r).toMatchObject({
      kind:'finalized-policy-violation',reason:'NET_SOL_CREDIT_BELOW_MINIMUM',
    });
  });
  test('rejects missing token owner and mismatched wallet identity',async()=>{
    const unknown=await reconcileFinalizedJupiterSell(mock(status,{
      ...receipt,meta:{...receipt.meta,preTokenBalances:[{...input('3000000'),owner:undefined}]},
    }) as any,order,policy);
    expect(unknown.reason).toBe('FINALIZED_TOKEN_METADATA_UNVERIFIABLE');
    const wrong=await reconcileFinalizedJupiterSell(mock(status,{
      ...receipt,meta:{...receipt.meta,postTokenBalances:[input('2000000',recipient.publicKey.toBase58())]},
    }) as any,order,policy);
    expect(wrong.kind).not.toBe('finalized-verified');
  });
  test('finalized failure cannot masquerade as success',async()=>{
    const failed=await reconcileFinalizedJupiterSell(mock(status,{
      ...receipt,meta:{...receipt.meta,err:{InstructionError:[0,{Custom:100}]}},
    }) as any,order,policy);
    expect(failed).toMatchObject({kind:'finalized-execution-failed',safeToResubmit:false});
  });
  test('RPC outages cannot be treated as failed or resubmittable',async()=>{
    const c=mock();c.getSignatureStatuses.mockRejectedValue(Error('provider secret'));
    await expect(reconcileFinalizedJupiterSell(c as any,order,policy))
      .rejects.toThrow('JUPITER_SELL_STATUS_RPC_UNAVAILABLE');
  });
});

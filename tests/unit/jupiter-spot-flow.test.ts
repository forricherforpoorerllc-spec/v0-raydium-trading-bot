import fs from 'fs';
import path from 'path';
import {
  ComputeBudgetProgram,Keypair,PublicKey,SystemProgram,TransactionInstruction,
  TransactionMessage,VersionedTransaction,
} from '@solana/web3.js';
import bs58 from 'bs58';
import {ASSOCIATED_TOKEN_PROGRAM_ID,TOKEN_PROGRAM_ID} from '@solana/spl-token';
import type {JupiterPreparedSpotOrder} from '../../src/jupiterOrder';
import {issueStandaloneSpotPermit} from '../../src/jupiterSpotPermit';
import {
  executeAuthorizedStandaloneJupiterSpot,statusAuthorizedStandaloneJupiterSpot,
  prepareAuthorizedStandaloneJupiterSpot,spotEffectiveMinOutput,
} from '../../src/jupiterSpotFlow';
import {readStandaloneSpotJournal} from '../../src/jupiterSpotJournal';

const taker=Keypair.generate(),mint='J8xJDFv4WL4JaFqWqiEwmE5NY44mYcCH7ZxjxmeJJXbU';
const SOL='So11111111111111111111111111111111111111112';
const JUP='JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4';
const original={...process.env};
const directory=path.join(process.cwd(),'.jupiter-flow-test-'+process.pid);
beforeAll(()=>{
  fs.mkdirSync(directory,{recursive:true});
  process.env.JUPITER_SPOT_PERMIT_SECRET='secure-test-secret-ABCDEFGHIJKLMNOPQRSTUVWXYZ-0123456789';
  process.env.JUPITER_SPOT_PERSISTENT_JOURNAL_DIR=directory;
  process.env.JUPITER_SPOT_EXECUTION_ENABLED='true';
  // Preserve explicit pilot regression coverage after changing customer default.
  process.env.JUPITER_SPOT_LIVE_PILOT_MODE='true';
  process.env.JUPITER_API_KEY='fake-jupiter-api-key-no-live-calls';
});
afterAll(()=>{process.env=original;fs.rmSync(directory,{recursive:true,force:true});});
let serial=0;
function order(direction:'buy'|'sell'='buy'){
  serial++;
  const tx=new VersionedTransaction(new TransactionMessage({
    payerKey:taker.publicKey,recentBlockhash:Keypair.generate().publicKey.toBase58(),
    instructions:[
      ComputeBudgetProgram.setComputeUnitLimit({units:250000}),
      new TransactionInstruction({programId:new PublicKey(JUP),
        keys:[{pubkey:taker.publicKey,isSigner:true,isWritable:true}],
        data:Buffer.from([1,0,0,0])}),
    ],
  }).compileToV0Message());
  const prepared:JupiterPreparedSpotOrder={
    source:'jupiter-v2-unexecuted-order',
    inputMint:direction==='buy'?SOL:mint,
    outputMint:direction==='buy'?mint:SOL,
    taker:taker.publicKey.toBase58(),
    inputAmountBaseUnits:'1000000',expectedOutputAmountBaseUnits:'2000000',
    quotedFeeBps:10,router:'metis',requestId:'order-'+serial,
    transactionBase64:Buffer.from(tx.serialize()).toString('base64'),
    transactionBytes:tx.serialize().length,messageVersion:'v0',
    feePayer:taker.publicKey.toBase58(),requiredSigners:[taker.publicKey.toBase58()],
    lastValidBlockHeight:9999999,expiresAt:null,
    fetchedAt:new Date().toISOString(),
    readyForAutomaticExecution:false,signed:false,broadcast:false,
  };
  tx.sign([taker]);
  const signedTransactionBase64=Buffer.from(tx.serialize()).toString('base64');
  const signature=bs58.encode(tx.signatures[0]);
  const permit=issueStandaloneSpotPermit(prepared,{direction,
    inputCap:'1000000',minOutput:'1800000',
    maxNetSolDebit:direction==='buy'?'20000000':'0'});
  return {prepared,tx,signedTransactionBase64,signature,permit};
}
function rpc(fixture:ReturnType<typeof order>,state:'finalized'|'unknown'='finalized',
             simulateError:unknown=null){
  const {prepared,tx,signature}=fixture;
  const token=(amount:string)=>({accountIndex:4,
    mint:state==='finalized'&&prepared.inputMint!==SOL?prepared.inputMint:prepared.outputMint,
    owner:prepared.taker,uiTokenAmount:{amount,decimals:6,uiAmount:null}});
  const buy=prepared.inputMint===SOL;
  const receipt={version:0,slot:101,
    transaction:{signatures:[signature],message:tx.message},
    meta:{err:null,fee:5000,
      preBalances:[buy?20000000:3000000],
      postBalances:[buy?18995000:5000000],
      preTokenBalances:[token(buy?'0':'3000000')],
      postTokenBalances:[token(buy?'2000000':'2000000')]},
  };
  return {
    getBlockHeight:jest.fn(async()=>1000),
    getAddressLookupTable:jest.fn(async()=>({value:null})),
    simulateTransaction:jest.fn(async()=>({context:{slot:100},
      value:{err:simulateError,unitsConsumed:100000}})),
    getSignatureStatuses:jest.fn(async()=>state==='unknown'?{value:[null]}:
      {value:[{slot:101,confirmationStatus:'finalized',err:null}]}),
    getTransaction:jest.fn(async()=>receipt),
  };
}
function provider(fixture:ReturnType<typeof order>){
  return jest.fn(async (_url:string,init:any)=>({
    ok:true,status:200,
    json:async()=>({status:'Success',signature:fixture.signature,code:0,
      totalInputAmount:'1000000',totalOutputAmount:'2000000'}),
  })) as any;
}
describe('Phase 1 end-to-end mocked external wallet + signed transaction pipeline',()=>{
  test('buy: verified signature -> signed simulation -> durable journal -> single HTTP execute -> finalized balance proof',async()=>{
    const f=order('buy'),network=provider(f),chain=rpc(f);
    const result=await executeAuthorizedStandaloneJupiterSpot({
      order:f.prepared,permit:f.permit,signedTransactionBase64:f.signedTransactionBase64,
    },{rpc:chain as any,fetchImpl:network});
    expect(result).toMatchObject({state:'finalized-verified',signature:f.signature,
      safeToResubmit:false,reason:'EXACT_MESSAGE_AND_BALANCES_RECONCILED',
      verifiedExactPreparedMessage:true,tokenDeltaBaseUnits:'2000000',
      netSolDebitLamports:'1005000',networkFeeLamports:'5000'});
    expect(network).toHaveBeenCalledTimes(1);
    expect(network.mock.calls[0][1].body).toContain(f.prepared.requestId);
    // Jupiter Swap V2's /execute OpenAPI expects signedTransaction and
    // requestId. It defines optional lastValidBlockHeight as a string, not a
    // number; omit it entirely in the managed-execution happy path.
    const executeBody=JSON.parse(network.mock.calls[0][1].body);
    expect(Object.keys(executeBody).sort()).toEqual(['requestId','signedTransaction']);
    expect(executeBody.requestId).toBe(f.prepared.requestId);
    expect(executeBody.signedTransaction).toBe(f.signedTransactionBase64);
    expect(chain.simulateTransaction).toHaveBeenCalledWith(expect.anything(),
      {commitment:'confirmed',sigVerify:true,replaceRecentBlockhash:false});
    expect(readStandaloneSpotJournal(f.signature)?.state).toBe('finalized-verified');
    await expect(executeAuthorizedStandaloneJupiterSpot({
      order:f.prepared,permit:f.permit,signedTransactionBase64:f.signedTransactionBase64,
    },{rpc:chain as any,fetchImpl:network})).rejects.toThrow(
      'SPOT_JOURNAL_SIGNATURE_ALREADY_REGISTERED');
    expect(network).toHaveBeenCalledTimes(1);
  });
  test('read-only status releases a crash-stranded terminal lock without invoking /execute again',async()=>{
    const f=order('buy'),network=provider(f),chain=rpc(f);
    const first=await executeAuthorizedStandaloneJupiterSpot({
      order:f.prepared,permit:f.permit,signedTransactionBase64:f.signedTransactionBase64,
    },{rpc:chain as any,fetchImpl:network});
    expect(first.state).toBe('finalized-verified');
    const lock=path.join(directory,'wallet-'+f.prepared.taker+'.lock');
    fs.writeFileSync(lock,f.signature,{mode:0o600,flag:'wx'});
    const recovered=await statusAuthorizedStandaloneJupiterSpot({
      order:f.prepared,permit:f.permit,signature:f.signature,
    },{rpc:chain as any});
    expect(recovered.state).toBe('finalized-verified');
    expect(fs.existsSync(lock)).toBe(false);
    expect(network).toHaveBeenCalledTimes(1);
    // One chain read after the actual submission and a second independent
    // receipt read after status recovery, to prove the displayed deltas.
    expect(chain.getTransaction).toHaveBeenCalledTimes(2);
  });
  test('sell: token spent and native SOL received are independently reconciled',async()=>{
    const f=order('sell'),network=provider(f),chain=rpc(f);
    const result=await executeAuthorizedStandaloneJupiterSpot({
      order:f.prepared,permit:f.permit,signedTransactionBase64:f.signedTransactionBase64,
    },{rpc:chain as any,fetchImpl:network});
    expect(result).toMatchObject({state:'finalized-verified',
      reason:'EXACT_MESSAGE_AND_SELL_BALANCES_RECONCILED',
      safeToResubmit:false});
    expect(network).toHaveBeenCalledTimes(1);
    expect(readStandaloneSpotJournal(f.signature)?.state).toBe('finalized-verified');
  });
  test('network lost after submit: no automatic retry; locks wallet until original signature finalized',async()=>{
    const f=order('buy'),chain=rpc(f,'unknown');
    const fetchImpl=jest.fn(async()=>{throw Error('network result unknown');}) as any;
    const result=await executeAuthorizedStandaloneJupiterSpot({
      order:f.prepared,permit:f.permit,signedTransactionBase64:f.signedTransactionBase64,
    },{rpc:chain as any,fetchImpl});
    expect(result).toMatchObject({state:'pending-or-unknown',safeToResubmit:false});
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(readStandaloneSpotJournal(f.signature)?.state).toBe('unknown');
    const f2=order('buy'),network2=provider(f2),chain2=rpc(f2);
    await expect(executeAuthorizedStandaloneJupiterSpot({
      order:f2.prepared,permit:f2.permit,signedTransactionBase64:f2.signedTransactionBase64,
    },{rpc:chain2 as any,fetchImpl:network2})).rejects.toThrow();
    expect(network2).not.toHaveBeenCalled();
    // On restart / later polling, use the ORIGINAL signature only.
    const recovered=await statusAuthorizedStandaloneJupiterSpot({
      order:f.prepared,permit:f.permit,signature:f.signature,
    },{rpc:rpc(f,'finalized') as any});
    expect(recovered.state).toBe('finalized-verified');
    expect(readStandaloneSpotJournal(f.signature)?.state).toBe('finalized-verified');
  });
  test('tampered signed message and invalid HMAC never reach RPC simulation or network submission',async()=>{
    const f=order('buy'),chain=rpc(f),network=provider(f);
    const invalid=VersionedTransaction.deserialize(Buffer.from(f.signedTransactionBase64,'base64'));
    invalid.message.recentBlockhash=Keypair.generate().publicKey.toBase58();
    await expect(executeAuthorizedStandaloneJupiterSpot({
      order:f.prepared,permit:f.permit,
      signedTransactionBase64:Buffer.from(invalid.serialize()).toString('base64'),
    },{rpc:chain as any,fetchImpl:network})).rejects.toThrow('JUPITER_SIGNED_MESSAGE_CHANGED');
    await expect(executeAuthorizedStandaloneJupiterSpot({
      order:f.prepared,permit:f.permit.slice(0,-2)+'zz',
      signedTransactionBase64:f.signedTransactionBase64,
    },{rpc:chain as any,fetchImpl:network})).rejects.toThrow('SPOT_PERMIT_INVALID_HMAC');
    expect(chain.simulateTransaction).not.toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
  });
  test('failed signed simulation blocks journaling and external HTTP execution',async()=>{
    const f=order('buy'),chain=rpc(f,'finalized',{InstructionError:[1,{Custom:6001}]}),
      network=provider(f);
    await expect(executeAuthorizedStandaloneJupiterSpot({
      order:f.prepared,permit:f.permit,signedTransactionBase64:f.signedTransactionBase64,
    },{rpc:chain as any,fetchImpl:network})).rejects.toThrow('SPOT_SIGNED_SIMULATION_FAILED');
    expect(readStandaloneSpotJournal(f.signature)).toBeNull();
    expect(network).not.toHaveBeenCalled();
  });
  test('readonly status requires the exact HMAC order identity',async()=>{
    const f=order('buy'),chain=rpc(f);
    const result=await statusAuthorizedStandaloneJupiterSpot({
      order:f.prepared,permit:f.permit,signature:f.signature,
    },{rpc:chain as any});
    expect(result).toMatchObject({state:'not-submitted',safeToResubmit:false});
    await expect(statusAuthorizedStandaloneJupiterSpot({
      order:{...f.prepared,outputMint:SOL},permit:f.permit,signature:f.signature,
    },{rpc:chain as any})).rejects.toThrow('SPOT_PERMIT_EXPIRED_OR_MISMATCH');
  });
  test('execution gate blocks all network activity when feature not enabled',async()=>{
    const f=order('buy'),chain=rpc(f),network=provider(f);
    process.env.JUPITER_SPOT_EXECUTION_ENABLED='false';
    await expect(executeAuthorizedStandaloneJupiterSpot({
      order:f.prepared,permit:f.permit,signedTransactionBase64:f.signedTransactionBase64,
    },{rpc:chain as any,fetchImpl:network})).rejects.toThrow('SPOT_EXECUTION_NOT_ENABLED');
    process.env.JUPITER_SPOT_EXECUTION_ENABLED='true';
    expect(chain.getBlockHeight).not.toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
  });
});


describe('gross-to-net live trading economics and real on-screen price limits',()=>{
  test('buy never compounds 1% price refresh deterioration with a second 1% execution slippage',()=>{
    // Displayed 2,000,000, refreshed executable 1,985,000.
    // Minimum MUST be >= 1,980,000, not 1,965,150.
    expect(spotEffectiveMinOutput('1985000','2000000','buy',100)).toBe('1980000');
  });
  test('sell allows actual bounded transaction fees while holding the on-screen 1% gross slippage ceiling',()=>{
    // 0.001 SOL quoted; worst-case 0.000055 SOL of ordinary network fees.
    expect(spotEffectiveMinOutput('995000','1000000','sell',100)).toBe('935000');
    expect(spotEffectiveMinOutput('1000000',undefined,'sell',100)).toBe('935000');
    expect(spotEffectiveMinOutput('1000000',undefined,'buy',100)).toBe('990000');
  });
  test('uneconomical micro-sells fail before wallet signing or network submission',()=>{
    expect(()=>spotEffectiveMinOutput('55000',undefined,'sell',100))
      .toThrow('SPOT_OUTPUT_BELOW_NET_FEE_FLOOR');
    expect(()=>spotEffectiveMinOutput('1','2','sell',100))
      .toThrow('SPOT_OUTPUT_BELOW_NET_FEE_FLOOR');
  });
  test('rejects bad numeric output or slippage instead of accepting unbounded tolerances',()=>{
    expect(()=>spotEffectiveMinOutput('100000','100000','buy',1001))
      .toThrow('SPOT_INVALID_SLIPPAGE');
    expect(()=>spotEffectiveMinOutput('-100000','100000','buy',100))
      .toThrow('SPOT_INVALID_OUTPUT_QUOTE');
  });
});

function unsafeNonUserAtaOrder(prepared:JupiterPreparedSpotOrder):JupiterPreparedSpotOrder {
  const otherOwner=Keypair.generate().publicKey;
  const ata=Keypair.generate().publicKey;
  const mintKey=new PublicKey(mint);
  const badAccountSetup=new TransactionInstruction({
    programId:ASSOCIATED_TOKEN_PROGRAM_ID,
    keys:[
      {pubkey:taker.publicKey,isSigner:true,isWritable:true},
      {pubkey:ata,isSigner:false,isWritable:true},
      {pubkey:otherOwner,isSigner:false,isWritable:false},
      {pubkey:mintKey,isSigner:false,isWritable:false},
      {pubkey:SystemProgram.programId,isSigner:false,isWritable:false},
      {pubkey:TOKEN_PROGRAM_ID,isSigner:false,isWritable:false},
    ],
    data:Buffer.from([1]),
  });
  const swap=new TransactionInstruction({programId:new PublicKey(JUP),
    keys:[{pubkey:taker.publicKey,isSigner:true,isWritable:true}],
    data:Buffer.from([1])});
  const tx=new VersionedTransaction(new TransactionMessage({
    payerKey:taker.publicKey,recentBlockhash:Keypair.generate().publicKey.toBase58(),
    instructions:[badAccountSetup,swap],
  }).compileToV0Message());
  return {...prepared,transactionBase64:Buffer.from(tx.serialize()).toString('base64'),
    transactionBytes:tx.serialize().length};
}

describe('visible preview and signed order price consistency',()=>{
  const previewFor=(direction:'buy'|'sell',estimated:string)=>({
    tokenMint:mint,direction,amount:direction==='buy'?'0.001':'1',
    inputMint:direction==='buy'?SOL:mint,
    outputMint:direction==='buy'?mint:SOL,
    inputAmountBaseUnits:'1000000',estimatedOutputAmountBaseUnits:estimated,
    estimatedOutput:'2',estimatedSymbol:direction==='buy'?'tokens':'SOL',
    tokenDecimals:6,tokenProgram:'SPL Token',
    route:{label:'Automatic',engine:'metis',venues:['Raydium']},
    feeBps:10,priceImpactPct:'0',
    fetchedAt:new Date().toISOString(),
    expiresAt:new Date(Date.now()+15000).toISOString(),
    executionEnabled:false,estimateOnly:true,
  });
  test('rejects executable quote deteriorating more than the displayed 1% tolerance',async()=>{
    const f=order('buy');
    const chain=rpc(f);
    await expect(prepareAuthorizedStandaloneJupiterSpot({
      tokenMint:mint,direction:'buy',amount:'0.001',taker:f.prepared.taker,
    },{
      rpc:chain as any,preview:jest.fn(async()=>previewFor('buy','3000000')) as any,
      order:jest.fn(async()=>f.prepared) as any,
    })).rejects.toThrow('SPOT_JUPITER_ORDER_PRICE_DRIFT_EXCEEDS_LIMIT');
    expect(chain.getAddressLookupTable).not.toHaveBeenCalled();
  });
  test('one safe fresh Metis route is requested after non-user-owned ATA setup',async()=>{
    const valid=order('buy'),chain=rpc(valid);
    const invalid=unsafeNonUserAtaOrder(valid.prepared);
    const orderFn=jest.fn().mockResolvedValueOnce(invalid)
      .mockResolvedValueOnce(valid.prepared);
    const result=await prepareAuthorizedStandaloneJupiterSpot({
      tokenMint:mint,direction:'buy',amount:'0.001',taker:valid.prepared.taker,
      displayedOutputBaseUnits:'2000000',
      displayedQuoteExpiresAt:new Date(Date.now()+14000).toISOString(),
    },{
      rpc:chain as any,
      preview:jest.fn(async()=>previewFor('buy','2000000')) as any,
      order:orderFn as any,
    });
    expect(orderFn).toHaveBeenCalledTimes(2);
    expect(result.order.requestId).toBe(valid.prepared.requestId);
    expect(result.minOutputBaseUnits).toBe('1980000');
    expect(result.signingRequired).toBe(true);
  });
  test('never weakens ATA policy if the fresh second Jupiter route is also unsafe',async()=>{
    const valid=order('buy'),chain=rpc(valid),invalid=unsafeNonUserAtaOrder(valid.prepared);
    const orderFn=jest.fn(async()=>invalid);
    await expect(prepareAuthorizedStandaloneJupiterSpot({
      tokenMint:mint,direction:'buy',amount:'0.001',taker:valid.prepared.taker,
    },{
      rpc:chain as any,
      preview:jest.fn(async()=>previewFor('buy','2000000')) as any,
      order:orderFn as any,
    })).rejects.toThrow('JUPITER_INSTRUCTION_UNSAFE_ATA_SETUP');
    expect(orderFn).toHaveBeenCalledTimes(2);
  });
  test('unapproved system-transfer route fails without even a second order fetch',async()=>{
    const valid=order('buy'),chain=rpc(valid);
    const transfer=SystemProgram.transfer({fromPubkey:taker.publicKey,
      toPubkey:Keypair.generate().publicKey,lamports:5000});
    const swap=new TransactionInstruction({programId:new PublicKey(JUP),
      keys:[{pubkey:taker.publicKey,isSigner:true,isWritable:true}],
      data:Buffer.from([1])});
    const tx=new VersionedTransaction(new TransactionMessage({
      payerKey:taker.publicKey,recentBlockhash:Keypair.generate().publicKey.toBase58(),
      instructions:[transfer,swap],
    }).compileToV0Message());
    const malformed={...valid.prepared,
      transactionBase64:Buffer.from(tx.serialize()).toString('base64'),
      transactionBytes:tx.serialize().length};
    const orderFn=jest.fn(async()=>malformed);
    await expect(prepareAuthorizedStandaloneJupiterSpot({
      tokenMint:mint,direction:'buy',amount:'0.001',taker:valid.prepared.taker,
    },{
      rpc:chain as any,
      preview:jest.fn(async()=>previewFor('buy','2000000')) as any,
      order:orderFn as any,
    })).rejects.toThrow('JUPITER_INSTRUCTION_UNSAFE_SYSTEM_INSTRUCTION');
    expect(orderFn).toHaveBeenCalledTimes(1);
  });
  test('accepts a fresh order matching displayed quoted output exactly',async()=>{
    const f=order('buy'),chain=rpc(f),orderFn=jest.fn(async()=>f.prepared);
    const result=await prepareAuthorizedStandaloneJupiterSpot({
      tokenMint:mint,direction:'buy',amount:'0.001',taker:f.prepared.taker,
    },{
      rpc:chain as any,preview:jest.fn(async()=>previewFor('buy','2000000')) as any,
      order:orderFn as any,
    });
    expect(orderFn).toHaveBeenCalledWith(expect.objectContaining({
      priorityFeeLamports:50000,broadcastFeeType:'maxCap',
      excludeRouters:'jupiterz,dflow,okx',slippageBps:50,
    }));
    expect(result).toMatchObject({
      router:'metis',signingRequired:true,broadcast:false,
      minOutputBaseUnits:'1980000',
    });
  });
  test('accepts a recently displayed price within 1% without losing the user-visible quote',async()=>{
    const f=order('buy'),chain=rpc(f);
    const result=await prepareAuthorizedStandaloneJupiterSpot({
      tokenMint:mint,direction:'buy',amount:'0.001',taker:f.prepared.taker,
      displayedOutputBaseUnits:'2000000',
      displayedQuoteExpiresAt:new Date(Date.now()+14000).toISOString(),
    },{
      rpc:chain as any,preview:jest.fn(async()=>previewFor('buy','1999000')) as any,
      order:jest.fn(async()=>f.prepared) as any,
    });
    expect(result.signingRequired).toBe(true);
  });
  test('refuses an executable order worse than the browser-visible price',async()=>{
    const f=order('buy'),chain=rpc(f);
    await expect(prepareAuthorizedStandaloneJupiterSpot({
      tokenMint:mint,direction:'buy',amount:'0.001',taker:f.prepared.taker,
      displayedOutputBaseUnits:'2500000',
      displayedQuoteExpiresAt:new Date(Date.now()+14000).toISOString(),
    },{
      rpc:chain as any,preview:jest.fn(async()=>previewFor('buy','2000000')) as any,
      order:jest.fn(async()=>f.prepared) as any,
    })).rejects.toThrow('SPOT_DISPLAYED_QUOTE_PRICE_DRIFT_EXCEEDS_LIMIT');
  });
  test('server permit honors the browser quote 1% total cap after a smaller executable refresh',async()=>{
    const f=order('buy'),chain=rpc(f);
    const adjustedOrder={...f.prepared,expectedOutputAmountBaseUnits:'1990000'};
    const out=await prepareAuthorizedStandaloneJupiterSpot({
      tokenMint:mint,direction:'buy',amount:'0.001',taker:f.prepared.taker,
      displayedOutputBaseUnits:'2000000',
      displayedQuoteExpiresAt:new Date(Date.now()+14000).toISOString(),
    },{
      rpc:chain as any,
      preview:jest.fn(async()=>previewFor('buy','1990000')) as any,
      order:jest.fn(async()=>adjustedOrder) as any,
    });
    expect(out.minOutputBaseUnits).toBe('1980000');
  });
  test('rejects refreshed order price beyond the 0.5% on-screen drift allowance',async()=>{
    const f=order('buy'),chain=rpc(f);
    const worse={...f.prepared,expectedOutputAmountBaseUnits:'1988000'};
    await expect(prepareAuthorizedStandaloneJupiterSpot({
      tokenMint:mint,direction:'buy',amount:'0.001',taker:f.prepared.taker,
      displayedOutputBaseUnits:'2000000',
      displayedQuoteExpiresAt:new Date(Date.now()+14000).toISOString(),
    },{
      rpc:chain as any,
      preview:jest.fn(async()=>previewFor('buy','1990000')) as any,
      order:jest.fn(async()=>worse) as any,
    })).rejects.toThrow('SPOT_DISPLAYED_QUOTE_PRICE_DRIFT_EXCEEDS_LIMIT');
  });
  test('server issues net sell minimum rather than gross quote minimum',async()=>{
    const f=order('sell'),chain=rpc(f);
    const out=await prepareAuthorizedStandaloneJupiterSpot({
      tokenMint:mint,direction:'sell',amount:'1',taker:f.prepared.taker,
      displayedOutputBaseUnits:'2000000',
      displayedQuoteExpiresAt:new Date(Date.now()+14000).toISOString(),
    },{
      rpc:chain as any,
      preview:jest.fn(async()=>previewFor('sell','2000000')) as any,
      order:jest.fn(async()=>f.prepared) as any,
    });
    expect(out.minOutputBaseUnits).toBe('1925000');
  });
  test('expired browser-visible quote cannot authorize a fresh server order',async()=>{
    const f=order('buy'),chain=rpc(f);
    await expect(prepareAuthorizedStandaloneJupiterSpot({
      tokenMint:mint,direction:'buy',amount:'0.001',taker:f.prepared.taker,
      displayedOutputBaseUnits:'2000000',
      displayedQuoteExpiresAt:new Date(Date.now()-1000).toISOString(),
    },{
      rpc:chain as any,preview:jest.fn(async()=>previewFor('buy','2000000')) as any,
      order:jest.fn(async()=>f.prepared) as any,
    })).rejects.toThrow('SPOT_DISPLAYED_QUOTE_EXPIRED_OR_INVALID');
  });
  test('pilot budget limits prevent larger buys and sells even before wallet signing',async()=>{
    const buy=order('buy'),sell=order('sell');
    const buyOrder=jest.fn(async()=>buy.prepared),sellOrder=jest.fn(async()=>sell.prepared);
    await expect(prepareAuthorizedStandaloneJupiterSpot({
      tokenMint:mint,direction:'buy',amount:'0.01',taker:buy.prepared.taker,
    },{
      rpc:rpc(buy) as any,
      preview:jest.fn(async()=>({
        ...previewFor('buy','2000000'),inputAmountBaseUnits:'10000000',
      })) as any,order:buyOrder as any,
    })).rejects.toThrow('SPOT_PILOT_BUY_LIMIT_0_005_SOL');
    await expect(prepareAuthorizedStandaloneJupiterSpot({
      tokenMint:mint,direction:'sell',amount:'1',taker:sell.prepared.taker,
    },{
      rpc:rpc(sell) as any,
      preview:jest.fn(async()=>previewFor('sell','15000000')) as any,
      order:sellOrder as any,
    })).rejects.toThrow('SPOT_PILOT_SELL_LIMIT_0_01_SOL');
    expect(buyOrder).not.toHaveBeenCalled();
    expect(sellOrder).not.toHaveBeenCalled();
  });
  test('an old signed order cannot bypass live pilot limits during execution',async()=>{
    const f=order('buy'),network=provider(f),chain=rpc(f);
    const oversized={...f.prepared,inputAmountBaseUnits:'6000000'};
    const permit=issueStandaloneSpotPermit(oversized,{direction:'buy',
      inputCap:'6000000',minOutput:'1800000',maxNetSolDebit:'20000000'});
    await expect(executeAuthorizedStandaloneJupiterSpot({
      order:oversized,permit,signedTransactionBase64:f.signedTransactionBase64,
    },{rpc:chain as any,fetchImpl:network})).rejects.toThrow('SPOT_PILOT_BUY_LIMIT_0_005_SOL');
    expect(network).not.toHaveBeenCalled();
  });
  test('blocks an expired visual preview even if Jupiter supplies an order',async()=>{
    const f=order('buy'),chain=rpc(f);
    await expect(prepareAuthorizedStandaloneJupiterSpot({
      tokenMint:mint,direction:'buy',amount:'0.001',taker:f.prepared.taker,
    },{
      rpc:chain as any,
      preview:jest.fn(async()=>({...previewFor('buy','2000000'),
        expiresAt:new Date(Date.now()-1000).toISOString()})) as any,
      order:jest.fn(async()=>f.prepared) as any,
    })).rejects.toThrow('SPOT_QUOTE_EXPIRED_BEFORE_ORDER');
  });
});

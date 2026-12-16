/** Source router + grouped Jito integration for REAL LaunchLab sessions.
 * External network sender and signed bytes are explicitly simulated in this
 * unit suite. Local BPF acceptance exercises real SDK-signed launch swaps.
 */
import {Connection,Keypair,SystemProgram,TransactionMessage,VersionedTransaction} from '@solana/web3.js';
import bs58 from 'bs58';
import {swapConfig} from '../../src/swapConfig';
import {prepareUnifiedSpotPlan,executeApprovedUnifiedSpotOrder,
  executeApprovedUnifiedJitoBuyBundle,executeApprovedUnifiedJitoSellBundle,
  ApprovedJitoBuyGroupDeps} from '../../src/unifiedSpotRouter';
import {accrueFinalizedLapTradeFee} from '../../src/lapTradeFeeLedger';

jest.mock('../../src/authorizedSpotForward',()=>({
  ...jest.requireActual('../../src/authorizedSpotForward'),
  executeUnderForwardWalletLock:jest.fn(async(_o:string,run:()=>Promise<any>)=>run()),
  executeUnderForwardWalletGroupLocks:jest.fn(async(_o:string[],run:()=>Promise<any>)=>run()),
}));
jest.mock('../../src/lapTradeFeeLedger',()=>({
  sumOutstandingLapFees:jest.fn(()=>0n),
  accrueFinalizedLapTradeFee:jest.fn(async(t:{swapSignature:string})=>({
    swapSignature:t.swapSignature,feeLamports:'5000',
    payee:swapConfig.PLATFORM_FEE_WALLET,
  })),
}));

const admin=Keypair.generate(),keys=Array.from({length:4},()=>Keypair.generate());
const mint=Keypair.generate().publicKey.toBase58(),pool=Keypair.generate().publicKey.toBase58();
const oldEnv=new Map<string,string|undefined>();
const conn={getBalance:jest.fn(async()=>100000000)} as unknown as Connection;
const approval={approvedFeeBps:50 as const,sessionId:'launchlab-jito-group',settlementMode:'lap' as const};
function input(direction:'buy'|'sell'='buy'){
  return keys.map(signer=>({signer,request:{
    owner:signer.publicKey.toBase58(),tokenMint:mint,direction,
    inputAmountBaseUnits:direction==='buy'?'1000000':'1000',
    tokenDecimals:direction==='buy'?9:6,
  }}));
}
function signed(signer:Keypair){
  const t=new VersionedTransaction(new TransactionMessage({
    payerKey:signer.publicKey,recentBlockhash:Keypair.generate().publicKey.toBase58(),
    instructions:[SystemProgram.transfer({
      fromPubkey:signer.publicKey,toPubkey:Keypair.generate().publicKey,lamports:1,
    })],
  }).compileToV0Message());
  t.sign([signer]);return t;
}
function harness(direction:'buy'|'sell'='buy'){
  const prepareDirect=jest.fn(async(request:any)=>({
    owner:request.owner,tokenMint:request.tokenMint,
    direction:request.direction,inputAmountBaseUnits:request.inputAmountBaseUnits,
    tokenDecimals:request.tokenDecimals,checkedAt:Date.now(),
    venue:'launchlab-curve' as const,slippageFraction:0.05,
    pool:{poolType:'LaunchLab' as const,poolId:pool,
      poolInfo:{id:pool,mint:request.tokenMint}},
  }));
  const prepareJitoBuild=jest.fn(async()=>{throw Error('NO_JUPITER_FOR_FRESH_LAUNCHLAB')});
  const signGroupDirect=jest.fn(async(plan:any,key:Keypair)=>{
    const transaction=signed(key);
    return {directPlan:plan,transaction,
      signature:bs58.encode(Buffer.from(transaction.signatures[0])),
      signedMessage:Buffer.from(transaction.message.serialize())};
  });
  const submitGroupBundle=jest.fn(async(transactions:VersionedTransaction[])=>({
    status:'landed' as const,bundleId:'one-direct-launchlab-bundle',
    signatures:transactions.map(t=>bs58.encode(Buffer.from(t.signatures[0]))),
  }));
  const finalizeGroupDirect=jest.fn(async(item:any)=>({
    venue:'launchlab-curve',direction,
    signature:item.signature,slot:777,
    tokenDeltaBaseUnits:direction==='buy'?'1200':'-1000',
    netSolDeltaLamports:direction==='buy'?'-1005000':'1230000',
    feeLamports:5000,explorerUrl:'https://solscan.io/tx/'+item.signature,
  }));
  const deps={prepareDirect,prepareJitoBuild,signGroupDirect,
    finalizeGroupDirect,submitGroupBundle,
    signJitoDirect:signGroupDirect,finalizeJitoDirect:finalizeGroupDirect,
    submitJitoDirectBundle:submitGroupBundle,
    reconcilePendingFee:jest.fn(async()=>undefined),
    assertNoPendingFee:jest.fn(),
  } as unknown as ApprovedJitoBuyGroupDeps;
  return {deps,prepareDirect,prepareJitoBuild,signGroupDirect,
    submitGroupBundle,finalizeGroupDirect};
}
describe('LaunchLab curve + Jito: exactly one grouped transport and per-leg fees',()=>{
  const prevDry=swapConfig.DRY_RUN,prevTip=swapConfig.JITO_TIP_LAMPORTS;
  beforeEach(()=>{
    jest.clearAllMocks();
    for(const k of ['BOT_SESSION_POOL_TYPE','TOKEN_ADDRESS','DRY_RUN'])
      oldEnv.set(k,process.env[k]);
    process.env.BOT_SESSION_POOL_TYPE='LaunchLab';
    process.env.TOKEN_ADDRESS=mint;
    process.env.DRY_RUN='false';
    swapConfig.DRY_RUN=false;swapConfig.JITO_TIP_LAMPORTS=10000;
  });
  afterEach(()=>{
    swapConfig.DRY_RUN=prevDry;swapConfig.JITO_TIP_LAMPORTS=prevTip;
    for(const[k,v]of oldEnv){
      if(v===undefined)delete process.env[k];else process.env[k]=v;
    }
    oldEnv.clear();
  });
  test('approved Jito route uses onchain-verified direct curve, never Jupiter',async()=>{
    const h=harness();
    const req=input()[0].request;
    const result=await prepareUnifiedSpotPlan(req,conn,h.deps,'jito',admin.publicKey);
    expect(result.kind).toBe('jito-direct');
    expect(result.selectedVenue).toBe('launchlab-curve');
    expect(h.prepareDirect).toHaveBeenCalledTimes(1);
    expect(h.prepareJitoBuild).not.toHaveBeenCalled();
  });
  test('four Jito buys use one admin tip and four fee accruals',async()=>{
    const h=harness('buy');
    const result=await executeApprovedUnifiedJitoBuyBundle(input('buy'),conn,admin,approval,h.deps);
    expect(result.trades).toHaveLength(4);
    expect(result.trades.every(t=>t.receipt.venue==='launchlab-curve'&&
      t.platformFee.rateBps===50&&t.platformFee.state==='accrued')).toBe(true);
    expect(h.signGroupDirect).toHaveBeenCalledTimes(4);
    expect(h.submitGroupBundle).toHaveBeenCalledTimes(1);
    expect(h.submitGroupBundle.mock.calls[0][0]).toHaveLength(4);
    expect(h.submitGroupBundle.mock.calls[0][2]).toBe(admin);
    expect(h.finalizeGroupDirect).toHaveBeenCalledTimes(4);
    expect(accrueFinalizedLapTradeFee).toHaveBeenCalledTimes(4);
    expect(h.prepareJitoBuild).not.toHaveBeenCalled();
  });
  test('four Jito sells use same direct signer, one admin tip, four fee accruals',async()=>{
    const h=harness('sell');
    const result=await executeApprovedUnifiedJitoSellBundle(input('sell'),conn,admin,approval,h.deps);
    expect(result.trades).toHaveLength(4);
    expect(result.trades.every(t=>t.receipt.direction==='sell'&&
      t.platformFee.rateBps===50)).toBe(true);
    expect(h.submitGroupBundle).toHaveBeenCalledTimes(1);
    expect(h.submitGroupBundle.mock.calls[0][2]).toBe(admin);
    expect(accrueFinalizedLapTradeFee).toHaveBeenCalledTimes(4);
    expect(h.prepareJitoBuild).not.toHaveBeenCalled();
  });
  test('a single wallet receives same Jito direct receipt and fee settlement',async()=>{
    const h=harness('buy'),one=input('buy')[0];
    const res=await executeApprovedUnifiedSpotOrder(one.request,one.signer,conn,
      approval,h.deps,'jito');
    expect(res.plan.kind).toBe('jito-direct');
    expect(res.receipt.signature.length).toBeGreaterThan(70);
    expect(res.platformFee.state).toBe('accrued');
    expect(h.submitGroupBundle).toHaveBeenCalledTimes(1);
    expect(h.submitGroupBundle.mock.calls[0][2]).toBe(one.signer);
  });
  test('uncertain group submission never falls back to another signed order',async()=>{
    const h=harness('buy');
    h.submitGroupBundle.mockRejectedValue(Error('JITO_SUBMISSION_OUTCOME_UNKNOWN'));
    let failure:any;
    try{await executeApprovedUnifiedJitoBuyBundle(input('buy'),conn,admin,approval,h.deps)}
    catch(error){failure=error}
    expect(failure.message).toContain('JITO_SUBMISSION_OUTCOME_UNKNOWN');
    expect(failure.jitoGroupSwapSignatures).toHaveLength(4);
    expect(h.submitGroupBundle).toHaveBeenCalledTimes(1);
    expect(h.finalizeGroupDirect).not.toHaveBeenCalled();
    expect(accrueFinalizedLapTradeFee).not.toHaveBeenCalled();
  });
  test('pre-sign changed curve status does not attempt any bundle',async()=>{
    const h=harness('buy');
    h.signGroupDirect.mockRejectedValue(Error(
      'LAUNCHLAB_CURVE_NOT_ACTIVE_NEEDS_MIGRATION_VERIFICATION'));
    let failure:any;
    try{await executeApprovedUnifiedJitoBuyBundle(input('buy'),conn,admin,approval,h.deps)}
    catch(e){failure=e}
    expect(failure.message).toBe('LAUNCHLAB_CURVE_NOT_ACTIVE_NEEDS_MIGRATION_VERIFICATION');
    expect(failure.noBroadcastProven).toBe(true);
    expect(h.submitGroupBundle).not.toHaveBeenCalled();
  });
  test('Jito routing for unrelated token never borrows the LaunchLab direct route',async()=>{
    const h=harness('buy');
    const req={...input()[0].request,
      tokenMint:Keypair.generate().publicKey.toBase58()};
    await expect(prepareUnifiedSpotPlan(req,conn,h.deps,'jito',admin.publicKey))
      .rejects.toThrow('NO_JUPITER_FOR_FRESH_LAUNCHLAB');
    expect(h.prepareDirect).not.toHaveBeenCalled();
    expect(h.prepareJitoBuild).toHaveBeenCalledTimes(1);
  });
});

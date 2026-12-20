/**
 * Single backend coordinator for independently authorized SOL/token spot buys
 * and sells. Existing Jupiter Order/Build and direct DEX adapters stay in
 * their own modules; this is the ONE preparation/dispatch boundary.
 *
 * A directly executable fallback is considered only when no executable
 * Jupiter/CPMM quote exists BEFORE signing. Pool discovery is not a quote.
 * Never reroute or rebroadcast after a signed/unknown transaction.
 */
import {Connection,Keypair,PublicKey} from '@solana/web3.js';
import {
  prepareForwardSpotPlan,executeForwardSpotPlan,executeUnderForwardWalletLock,
  executeUnderForwardWalletGroupLocks,noBroadcastProven,
  ForwardSpotPlan,ForwardSpotResult,
} from './authorizedSpotForward';
import {
  prepareAuthorizedDirectFallback,executeAuthorizedDirectFallback,
  DirectFallbackPlan,DirectFallbackReceipt,
} from './authorizedDirectFallback';
import type {AuthorizedSpotRequest} from './authorizedAutoSpot';
import {
  prepareForwardBuild,executeForwardJupiter,
  signForwardJitoBuild,reserveForwardJitoBuild,markForwardJitoBuildUnknown,
  finalizeForwardJitoBuild,PreparedForwardJitoBuild,
  ForwardJupiterCandidate,ForwardSpotIntent,ForwardJupiterReceipt,
} from './spotForwardAdapters';
import {swapConfig} from './swapConfig';
import {sendJitoBundle} from './jito';
import {
  signLaunchLabJitoTrade,finalizeLaunchLabJitoTrade,
  SignedLaunchLabJitoTrade,
} from './launch/launchLabJitoTrade';
import {quoteSpotTradeFee,grossSpotSellProceedsFromReceipt} from './spotTradeFeePolicy';
import {collectSpotTradeFee,assertNoPendingSpotFees,reconcilePendingSpotFeesForOwner,SpotFeeRecord} from './spotTradeFeeCollector';
import {accrueFinalizedLapTradeFee,sumOutstandingLapFees} from './lapTradeFeeLedger';
export type ApprovedFeeContext={approvedFeeBps:50;sessionId:string;settlementMode?:'immediate'|'lap'};

export type UnifiedSpotRequest=AuthorizedSpotRequest & {tokenDecimals:number};
export type UnifiedSpotDelivery='standard'|'jito';
export type UnifiedSpotPlan=
  |{kind:'jito-build';request:UnifiedSpotRequest;
     candidate:ForwardJupiterCandidate;selectedVenue:'jupiter-build';
     comparedVenues:1;estimatedOutputBaseUnits:string;
     estimatedNetworkFeeLamports:string;estimatedPlatformFeeLamports:string;
     checkedAt:number;tipLamports:number}
  |{kind:'jito-direct';request:UnifiedSpotRequest;
     direct:DirectFallbackPlan;selectedVenue:DirectFallbackPlan['venue'];
     comparedVenues:0;estimatedOutputBaseUnits:null;
     estimatedNetworkFeeLamports:string;
     estimatedPlatformFeeLamports:string|null;
     checkedAt:number;tipLamports:number}
  |{kind:'executable-quote';request:UnifiedSpotRequest;
     forward:ForwardSpotPlan;selectedVenue:ForwardSpotPlan['selection']['venue'];
     comparedVenues:number;estimatedOutputBaseUnits:string;
     estimatedNetworkFeeLamports:string;estimatedPlatformFeeLamports:string;
     checkedAt:number}
  |{kind:'direct-fallback';request:UnifiedSpotRequest;
     direct:DirectFallbackPlan;selectedVenue:DirectFallbackPlan['venue'];
     comparedVenues:0;estimatedOutputBaseUnits:null;
     estimatedNetworkFeeLamports:null;estimatedPlatformFeeLamports:string|null;
     checkedAt:number};

export type UnifiedSpotResult=ForwardSpotResult['receipt']|DirectFallbackReceipt|ForwardJupiterReceipt;
export interface UnifiedSpotRouterDeps{
  prepareForward?:typeof prepareForwardSpotPlan;
  executeForward?:typeof executeForwardSpotPlan;
  prepareDirect?:typeof prepareAuthorizedDirectFallback;
  executeDirect?:typeof executeAuthorizedDirectFallback;
  prepareJitoBuild?:typeof prepareForwardBuild;
  executeJitoBuild?:typeof executeForwardJupiter;
  signJitoDirect?:typeof signLaunchLabJitoTrade;
  finalizeJitoDirect?:typeof finalizeLaunchLabJitoTrade;
  submitJitoDirectBundle?:typeof sendJitoBundle;
  collectFee?:typeof collectSpotTradeFee;
  assertNoPendingFee?:typeof assertNoPendingSpotFees;
  reconcilePendingFee?:typeof reconcilePendingSpotFeesForOwner;
}

const SOL_MINT='So11111111111111111111111111111111111111112';
const NO_EXECUTABLE_ROUTE='FORWARD_SPOT_NO_ELIGIBLE_EXECUTABLE_ROUTE';
// Held from preflight until fee settlement. The venue adapters use their own
// separate signing locks; this prevents overlapping approved trades/fees from
// one wallet within the same process, including across Jito and RPC modes.
const approvedSettlementOwners=new Set<string>();
function checkedForwardQuote(plan:ForwardSpotPlan,request:UnifiedSpotRequest):void{
  const q=plan.selectedQuote;
  const inputMint=request.direction==='buy'?SOL_MINT:request.tokenMint;
  const outputMint=request.direction==='buy'?request.tokenMint:SOL_MINT;
  if(!q||plan.selection.venue!==q.venue||
     plan.selection.router!==q.router||
     plan.candidate.venue!==q.venue||
     q.inputMint!==inputMint||q.outputMint!==outputMint||
     q.inputAmountBaseUnits!==request.inputAmountBaseUnits||
     plan.request.owner!==request.owner||
     plan.request.tokenMint!==request.tokenMint||
     plan.request.direction!==request.direction||
     plan.request.inputAmountBaseUnits!==request.inputAmountBaseUnits||
     !/^[1-9][0-9]*$/.test(q.expectedOutputBaseUnits)||
     !/^(0|[1-9][0-9]*)$/.test(q.estimatedNativeFeeLamports)||
     !Number.isSafeInteger(q.observedAtMs)||
     !Number.isSafeInteger(plan.checkedAt)||
     q.observedAtMs>plan.checkedAt+500||
     plan.checkedAt-q.observedAtMs>12000)
    throw Error('UNIFIED_SPOT_FORWARD_QUOTE_IDENTITY_MISMATCH');
}
function validateFinalizedUnifiedReceipt(
  receipt:UnifiedSpotResult,plan:UnifiedSpotPlan,
):void{
  if(!receipt||receipt.direction!==plan.request.direction||
     receipt.venue!==plan.selectedVenue||
     typeof receipt.signature!=='string'||!receipt.signature.trim()||
     !Number.isSafeInteger(receipt.slot)||receipt.slot<=0||
     !Number.isSafeInteger(receipt.feeLamports)||receipt.feeLamports<0||
     !/^-?[0-9]+$/.test(receipt.tokenDeltaBaseUnits)||
     !/^-?[0-9]+$/.test(receipt.netSolDeltaLamports))
    throw Error('UNIFIED_SPOT_RECEIPT_IDENTITY_MISMATCH');
  const token=BigInt(receipt.tokenDeltaBaseUnits);
  const sol=BigInt(receipt.netSolDeltaLamports);
  const wrappedBuyCredit=plan.request.direction==='buy'&&sol>0n&&
    (receipt.venue==='jupiter-build'||receipt.venue==='jupiter-order')&&
    'effectiveNativeDeltaLamports' in receipt&&
    typeof receipt.effectiveNativeDeltaLamports==='string'&&
    /^-[1-9][0-9]*$/.test(receipt.effectiveNativeDeltaLamports)&&
    BigInt(receipt.effectiveNativeDeltaLamports)<=
      -BigInt(plan.request.inputAmountBaseUnits);
  if(plan.request.direction==='buy'&&(token<=0n||sol>=0n&&!wrappedBuyCredit)||
     plan.request.direction==='sell'&&(token>=0n||sol<=0n))
    throw Error('UNIFIED_SPOT_RECEIPT_DIRECTION_OR_BALANCES_MISMATCH');
}
function noRoute(error:unknown):boolean{
  return error instanceof Error &&
    error.message.startsWith(NO_EXECUTABLE_ROUTE);
}

/** Read-only. Both buy and sell request exactly the caller's input units. */
export async function prepareUnifiedSpotPlan(
  raw:UnifiedSpotRequest,conn:Connection,deps:UnifiedSpotRouterDeps={},
  delivery:UnifiedSpotDelivery='standard',
  separateJitoTipPayer?:PublicKey,
):Promise<UnifiedSpotPlan>{
  if(!raw || (raw.direction!=='buy'&&raw.direction!=='sell') ||
     !Number.isSafeInteger(raw.tokenDecimals) ||
     raw.tokenDecimals<0 || raw.tokenDecimals>18)
    throw Error('UNIFIED_SPOT_INVALID_INTENT');
  const request={...raw};
  if(delivery!=='standard'&&delivery!=='jito')
    throw Error('UNIFIED_SPOT_INVALID_DELIVERY');
  // Fresh LaunchLab curves often have no Jupiter market yet. Keep Jito ON:
  // route the existing verified direct curve/CPMM signer through Jito's same
  // signed-bundle transport. Only an explicitly bound LaunchLab session may
  // take this path; all other tokens keep the existing Jupiter Build rule.
  if(delivery==='jito'&&
     process.env.BOT_SESSION_POOL_TYPE==='LaunchLab'&&
     process.env.TOKEN_ADDRESS===request.tokenMint){
    const direct=await (deps.prepareDirect??prepareAuthorizedDirectFallback)(
      request,conn);
    if(direct.owner!==request.owner||direct.tokenMint!==request.tokenMint||
       direct.direction!==request.direction||
       direct.inputAmountBaseUnits!==request.inputAmountBaseUnits||
       direct.tokenDecimals!==request.tokenDecimals||
       !['launchlab-curve','raydium-cpmm'].includes(direct.venue))
      throw Error('LAUNCHLAB_JITO_APPROVED_DIRECT_ROUTE_MISMATCH');
    const tip=swapConfig.JITO_TIP_LAMPORTS;
    if(!Number.isSafeInteger(tip)||tip<1000||tip>5000000)
      throw Error('UNIFIED_SPOT_JITO_TIP_OUT_OF_RANGE');
    const paysTip=!separateJitoTipPayer||
      separateJitoTipPayer.toBase58()===request.owner;
    const platformFee=request.direction==='buy'
      ?quoteSpotTradeFee('buy',request.inputAmountBaseUnits).feeLamports:null;
    // The signed direct path has no synthetic output price/fee quote. The
    // existing group/single owner checks independently reserve network SOL.
    return {kind:'jito-direct',request,direct,
      selectedVenue:direct.venue,comparedVenues:0,
      estimatedOutputBaseUnits:null,
      estimatedNetworkFeeLamports:(paysTip?BigInt(tip)+5000n:0n).toString(),
      estimatedPlatformFeeLamports:platformFee,
      checkedAt:direct.checkedAt,tipLamports:tip};
  }
  if(delivery==='jito'){
    // An explicit Jito request uses the funded-tested Jupiter Build signer.
    // No exchange-specific order can silently substitute another market.
    const SOL='So11111111111111111111111111111111111111112';
    const intent:ForwardSpotIntent={
      owner:request.owner,
      inputMint:request.direction==='buy'?SOL:request.tokenMint,
      outputMint:request.direction==='buy'?request.tokenMint:SOL,
      inputAmountBaseUnits:request.inputAmountBaseUnits,
      direction:request.direction,
    };
    const candidate=await (deps.prepareJitoBuild??prepareForwardBuild)(intent,conn,
      {forJitoBundle:true});
    if(candidate.venue!=='jupiter-build'||candidate.router!=='metis'||
       candidate.intent.owner!==intent.owner||
       candidate.intent.direction!==intent.direction||
       candidate.intent.inputMint!==intent.inputMint||
       candidate.intent.outputMint!==intent.outputMint||
       candidate.intent.inputAmountBaseUnits!==intent.inputAmountBaseUnits||
       candidate.quote.venue!=='jupiter-build'||
       candidate.quote.router!=='metis'||
       candidate.quote.inputMint!==intent.inputMint||
       candidate.quote.outputMint!==intent.outputMint||
       candidate.quote.inputAmountBaseUnits!==intent.inputAmountBaseUnits||
       !/^[1-9][0-9]*$/.test(candidate.quote.expectedOutputBaseUnits)||
       !/^(0|[1-9][0-9]*)$/.test(candidate.quote.estimatedNativeFeeLamports)||
       !Number.isSafeInteger(candidate.checkedAt)||
       !Number.isSafeInteger(candidate.quote.observedAtMs)||
       Math.abs(candidate.checkedAt-candidate.quote.observedAtMs)>12000||
       Date.now()-candidate.checkedAt>9500||
       candidate.checkedAt>Date.now()+500)
      throw Error('UNIFIED_SPOT_JITO_CANDIDATE_IDENTITY_MISMATCH');
    const tip=swapConfig.JITO_TIP_LAMPORTS;
    if(!Number.isSafeInteger(tip)||tip<1000||tip>5000000)
      throw Error('UNIFIED_SPOT_JITO_TIP_OUT_OF_RANGE');
    // The Jito tip is funded before execution: a sell must not count on
    // SOL proceeds from a transaction that has not yet finalized.
    const tipWithTxFee=BigInt(tip)+5000n;
    const platformFee=BigInt(quoteSpotTradeFee(request.direction,
      request.direction==='buy'?request.inputAmountBaseUnits:
        candidate.quote.expectedOutputBaseUnits).feeLamports);
    // Buy execution can also create associated token accounts; match the
    // existing Jupiter native-buy overhead ceiling (9M lamports).
    const ownerPaysTip=!separateJitoTipPayer ||
      separateJitoTipPayer.toBase58()===request.owner;
    const preflightReserve=(ownerPaysTip?tipWithTxFee:0n)+30000n+(
      request.direction==='buy'?
        BigInt(request.inputAmountBaseUnits)+platformFee+9000000n:0n);
    const ownerBalance=await conn.getBalance(new PublicKey(request.owner),'confirmed');
    if(!Number.isSafeInteger(ownerBalance)||ownerBalance<0||
       BigInt(ownerBalance)<preflightReserve)
      throw Error('UNIFIED_SPOT_JITO_TIP_AND_TRADE_SOL_UNFUNDED');
    return {kind:'jito-build',request,candidate,
      selectedVenue:'jupiter-build',comparedVenues:1,
      estimatedOutputBaseUnits:candidate.quote.expectedOutputBaseUnits,
      estimatedNetworkFeeLamports:(
        BigInt(candidate.quote.estimatedNativeFeeLamports)+tipWithTxFee
      ).toString(),
      estimatedPlatformFeeLamports:quoteSpotTradeFee(request.direction,
        request.direction==='buy'?request.inputAmountBaseUnits:
          candidate.quote.expectedOutputBaseUnits).feeLamports,
      checkedAt:candidate.checkedAt,tipLamports:tip};
  }
  try{
    const forward=await (deps.prepareForward??prepareForwardSpotPlan)(
      request,conn);
    checkedForwardQuote(forward,request);
    return {
      kind:'executable-quote',request,forward,
      selectedVenue:forward.selection.venue,
      comparedVenues:forward.selection.comparedCount,
      estimatedOutputBaseUnits:forward.selectedQuote.expectedOutputBaseUnits,
      estimatedNetworkFeeLamports:forward.selectedQuote.estimatedNativeFeeLamports,
      estimatedPlatformFeeLamports:quoteSpotTradeFee(request.direction,
        request.direction==='buy'?request.inputAmountBaseUnits:
          forward.selectedQuote.expectedOutputBaseUnits).feeLamports,
      checkedAt:forward.checkedAt,
    };
  }catch(error){
    // Signed/swapped/unsafe or provider/policy failures are NEVER fallback
    // conditions; only a true absence of eligible executable routes qualifies.
    if(!noRoute(error))throw error;
  }
  const direct=await (deps.prepareDirect??prepareAuthorizedDirectFallback)(
    request,conn);
  if(direct.owner!==request.owner||
     direct.tokenMint!==request.tokenMint||
     direct.direction!==request.direction||
     direct.inputAmountBaseUnits!==request.inputAmountBaseUnits||
     direct.tokenDecimals!==request.tokenDecimals)
    throw Error('UNIFIED_SPOT_DIRECT_IDENTITY_MISMATCH');
  return {
    kind:'direct-fallback',request,direct,
    selectedVenue:direct.venue,comparedVenues:0,
    estimatedOutputBaseUnits:null,estimatedNetworkFeeLamports:null,
    // Sell fallback has no executable output quote: never claim its fee is paid.
    estimatedPlatformFeeLamports:request.direction==='buy'?
      quoteSpotTradeFee('buy',request.inputAmountBaseUnits).feeLamports:null,
    checkedAt:direct.checkedAt,
  };
}

/**
 * Dispatch exactly the approved candidate. The venue-specific executors own
 * signature journaling, wallet locking, finality and receipt verification.
 */
export async function executeUnifiedSpotPlan(
  plan:UnifiedSpotPlan,signer:Keypair,conn:Connection,
  deps:UnifiedSpotRouterDeps={},sessionJournalId?:string,
):Promise<UnifiedSpotResult>{
  if(!plan||signer.publicKey.toBase58()!==plan.request.owner)
    throw Error('UNIFIED_SPOT_SIGNER_MISMATCH');
  if(plan.kind==='jito-build'){
    const c=plan.candidate;
    const SOL='So11111111111111111111111111111111111111112';
    if(plan.selectedVenue!=='jupiter-build'||c.venue!=='jupiter-build'||
       c.router!=='metis'||c.intent.owner!==plan.request.owner||
       c.intent.direction!==plan.request.direction||
       c.intent.inputAmountBaseUnits!==plan.request.inputAmountBaseUnits||
       c.intent.inputMint!==(plan.request.direction==='buy'?SOL:plan.request.tokenMint)||
       c.intent.outputMint!==(plan.request.direction==='buy'?plan.request.tokenMint:SOL)||
       c.quote.inputMint!==c.intent.inputMint||
       c.quote.outputMint!==c.intent.outputMint||
       c.quote.inputAmountBaseUnits!==c.intent.inputAmountBaseUnits||
       c.quote.venue!==c.venue||c.quote.router!==c.router||
       plan.estimatedOutputBaseUnits!==c.quote.expectedOutputBaseUnits||
       plan.estimatedPlatformFeeLamports!==quoteSpotTradeFee(
         plan.request.direction,plan.request.direction==='buy'?
           plan.request.inputAmountBaseUnits:c.quote.expectedOutputBaseUnits,
       ).feeLamports||
       plan.estimatedNetworkFeeLamports!==(
         BigInt(c.quote.estimatedNativeFeeLamports)+BigInt(plan.tipLamports)+5000n
       ).toString())
      throw Error('UNIFIED_SPOT_JITO_DISPATCH_IDENTITY_MISMATCH');
    if(Date.now()-plan.checkedAt>9500||Date.now()-c.checkedAt>9500)
      throw Error('UNIFIED_SPOT_JITO_QUOTE_EXPIRED_REAUTHORIZE');
    if(swapConfig.JITO_TIP_LAMPORTS!==plan.tipLamports)
      throw Error('UNIFIED_SPOT_JITO_TIP_CHANGED_REAUTHORIZE');
    if(process.env.DRY_RUN==='true')
      throw Error('UNIFIED_SPOT_JITO_DISABLED_IN_DRY_RUN');
    const receipt=await executeUnderForwardWalletLock(plan.request.owner,async()=>
      (deps.executeJitoBuild??executeForwardJupiter)(
        c,signer,conn,sessionJournalId,'jito'));
    validateFinalizedUnifiedReceipt(receipt,plan);
    return receipt;
  }
  if(plan.kind==='jito-direct'){
    if(process.env.DRY_RUN==='true'||swapConfig.DRY_RUN)
      throw Error('LAUNCHLAB_JITO_LIVE_EXECUTION_DISABLED');
    if(swapConfig.JITO_TIP_LAMPORTS!==plan.tipLamports||
       Date.now()-plan.checkedAt>12000||
       plan.selectedVenue!==plan.direct.venue||
       plan.direct.owner!==plan.request.owner||
       plan.direct.direction!==plan.request.direction||
       plan.direct.inputAmountBaseUnits!==plan.request.inputAmountBaseUnits||
       plan.direct.tokenMint!==plan.request.tokenMint)
      throw Error('LAUNCHLAB_JITO_DISPATCH_IDENTITY_CHANGED');
    const receipt=await executeUnderForwardWalletLock(plan.request.owner,async()=>{
      let signed:SignedLaunchLabJitoTrade;
      try{
        signed=await (deps.signJitoDirect??signLaunchLabJitoTrade)(
          plan.direct,signer,conn);
      }catch(error){throw noBroadcastProven(error);}
      const landed=await (deps.submitJitoDirectBundle??sendJitoBundle)(
        [signed.transaction],conn,signer,undefined,sessionJournalId);
      if(landed.status!=='landed'||landed.signatures?.length!==1||
         landed.signatures[0]!==signed.signature)
        throw Error('LAUNCHLAB_JITO_SINGLE_BUNDLE_UNRESOLVED');
      return (deps.finalizeJitoDirect??finalizeLaunchLabJitoTrade)(signed,conn);
    });
    validateFinalizedUnifiedReceipt(receipt,plan);
    return receipt;
  }
  if(plan.kind==='executable-quote'){
    checkedForwardQuote(plan.forward,plan.request);
    if(plan.estimatedPlatformFeeLamports!==quoteSpotTradeFee(
         plan.request.direction,plan.request.direction==='buy'?
           plan.request.inputAmountBaseUnits:plan.forward.selectedQuote.expectedOutputBaseUnits,
       ).feeLamports)
      throw Error('UNIFIED_SPOT_PLATFORM_FEE_QUOTE_CHANGED');
    if(plan.estimatedOutputBaseUnits!==plan.forward.selectedQuote.expectedOutputBaseUnits||
       plan.estimatedNetworkFeeLamports!==plan.forward.selectedQuote.estimatedNativeFeeLamports||
       plan.comparedVenues!==plan.forward.selection.comparedCount||
       plan.checkedAt!==plan.forward.checkedAt)
      throw Error('UNIFIED_SPOT_FORWARD_APPROVED_QUOTE_CHANGED');
    if(plan.selectedVenue!==plan.forward.selection.venue||
       plan.request.direction!==plan.forward.request.direction||
       plan.request.owner!==plan.forward.request.owner||
       plan.request.tokenMint!==plan.forward.request.tokenMint||
       plan.request.inputAmountBaseUnits!==plan.forward.request.inputAmountBaseUnits)
      throw Error('UNIFIED_SPOT_FORWARD_IDENTITY_MISMATCH');
    const result=await (deps.executeForward??executeForwardSpotPlan)(
      plan.forward,signer,conn,sessionJournalId);
    validateFinalizedUnifiedReceipt(result.receipt,plan);
    return result.receipt;
  }
  if(plan.kind==='direct-fallback'){
    if(plan.estimatedPlatformFeeLamports!==(
         plan.request.direction==='buy'?
           quoteSpotTradeFee('buy',plan.request.inputAmountBaseUnits).feeLamports:null))
      throw Error('UNIFIED_SPOT_PLATFORM_FEE_QUOTE_CHANGED');
    if(plan.selectedVenue!==plan.direct.venue||
       plan.request.direction!==plan.direct.direction||
       plan.request.owner!==plan.direct.owner||
       plan.request.tokenMint!==plan.direct.tokenMint||
       plan.request.inputAmountBaseUnits!==plan.direct.inputAmountBaseUnits||
       plan.request.tokenDecimals!==plan.direct.tokenDecimals)
      throw Error('UNIFIED_SPOT_DIRECT_IDENTITY_MISMATCH');
    const receipt=await (deps.executeDirect??executeAuthorizedDirectFallback)(
      plan.direct,signer,conn);
    validateFinalizedUnifiedReceipt(receipt,plan);
    return receipt;
  }
  throw Error('UNIFIED_SPOT_UNKNOWN_PLAN');
}

/**
 * The single live, backend-side execution entry for an authorized swap.
 * Quote selection, direct fallback, signer identity and receipt verification
 * must happen together. Callers cannot independently choose a DEX adapter.
 *
 * This method intentionally never retries signed or unknown submissions.
 * The existing individual venue adapters reconcile their own signature.
 */
export async function executeUnifiedSpotOrder(
  request:UnifiedSpotRequest,signer:Keypair,conn:Connection,
  sessionJournalId?:string,deps:UnifiedSpotRouterDeps={},
  delivery:UnifiedSpotDelivery='standard',
):Promise<{plan:UnifiedSpotPlan;receipt:UnifiedSpotResult}>{
  if(signer.publicKey.toBase58()!==request.owner)
    throw Error('UNIFIED_SPOT_SIGNER_MISMATCH');
  const plan=await prepareUnifiedSpotPlan(request,conn,deps,delivery);
  const receipt=await executeUnifiedSpotPlan(
    plan,signer,conn,deps,sessionJournalId);
  return {plan,receipt};
}

export type AuthorizedUnifiedFeeReceipt={
  rateBps:50;feeLamports:string;recipient:string;signature:string;
  /** An accrued fee has NO on-chain fee signature until atomic lap return. */
  state?:'accrued';swapSignature?:string;
};

/**
 * The swap and its platform fee are separate finalized transactions.
 * A bought token cannot fund a later SOL fee: reject BUY orders whose
 * pre-swap SOL balance cannot pay input + the full approved 50bps fee +
 * a conservative 16M-lamport token-account/network reserve. Jito mode
 * also reserves the bundle tip and its network fee. No signing or
 * broadcasting occurs in this preflight.
 */
async function assertApprovedBuyHasFeeReserve(
  plan:UnifiedSpotPlan,signer:Keypair,conn:Connection,
  separateJitoTipPayer=false, feeApproval?:ApprovedFeeContext,
):Promise<void>{
  if(plan.request.direction!=='buy')return;
  const input=BigInt(plan.request.inputAmountBaseUnits);
  const fee=plan.estimatedPlatformFeeLamports===null?0n:
    BigInt(plan.estimatedPlatformFeeLamports);
  if(input<=0n||fee<=0n||fee!==BigInt(
    quoteSpotTradeFee('buy',plan.request.inputAmountBaseUnits).feeLamports))
    throw Error('UNIFIED_SPOT_APPROVED_BUY_FEE_INVALID');
  const separateFeeTransferAndSwapReserve=16000000n;
  const jitoTipAndNetwork=(plan.kind==='jito-build'||plan.kind==='jito-direct')&&
    !separateJitoTipPayer?
    BigInt(plan.tipLamports)+5000n:0n;
  // Lap fees from preceding finalized buys/sells remain in the wallet until
  // its atomic collection. Reserve the FULL outstanding amount, not just the
  // latest fee, so trading cannot accidentally spend the platform's accrual.
  const existingDue=feeApproval?.settlementMode==='lap'
    ? sumOutstandingLapFees(feeApproval.sessionId,plan.request.owner):0n;
  const required=input+fee+existingDue+separateFeeTransferAndSwapReserve+jitoTipAndNetwork;
  const balance=await conn.getBalance(signer.publicKey,'finalized');
  if(!Number.isSafeInteger(balance)||balance<0)
    throw Error('UNIFIED_SPOT_APPROVED_BUY_BALANCE_UNVERIFIED');
  if(BigInt(balance)<required)
    throw Error('UNIFIED_SPOT_APPROVED_BUY_FEE_RESERVE_INSUFFICIENT');
}

/**
 * Sells are still permitted after BUYs pause, because selling can realize SOL
 * required for fee settlement. But do not spend previously accrued platform
 * fees on the SELL's own network costs. Any infeasible sale remains available
 * for explicit recovery rather than silently exhausting its fee balance.
 */
async function assertApprovedLapSellHasNetworkSol(
  plan:UnifiedSpotPlan,signer:Keypair,conn:Connection,
  approval:ApprovedFeeContext,
):Promise<void>{
  if(plan.request.direction!=='sell')return;
  // Explicit Sell All operates on the SAME live session wallets but keeps the
  // existing immediate fee receipt for its own sales. Do not let its network
  // costs consume fees previously accrued by the running trading lap.
  const isLiveSession=!!process.env.BOT_SESSION_ID &&
    process.env.BOT_SESSION_ID===approval.sessionId;
  if(approval.settlementMode!=='lap'&&!isLiveSession)return;
  const existingDue=sumOutstandingLapFees(approval.sessionId,plan.request.owner);
  const estimate=plan.estimatedNetworkFeeLamports===null?
    100000n:BigInt(plan.estimatedNetworkFeeLamports);
  // The 100k allowance is ordinary network uncertainty, NOT a platform charge.
  const required=existingDue+(estimate>100000n?estimate:100000n);
  const balance=await conn.getBalance(signer.publicKey,'finalized');
  if(!Number.isSafeInteger(balance)||balance<0)
    throw Error('UNIFIED_SPOT_LAP_SELL_BALANCE_UNVERIFIED');
  if(BigInt(balance)<required)
    throw Error('UNIFIED_SPOT_LAP_SELL_NETWORK_SOL_INSUFFICIENT');
}

/**
 * One owner-authorized settlement boundary for both directions and every
 * verified supported venue. A swap receipt is NEVER reported as fee-paid
 * until a separate finalized fee transfer has been verified.
 */
/**
 * Reused by single-leg and grouped Jito execution. Every swap has exactly
 * one original signature and a separately verified 50-bps custody receipt.
 */
async function settleApprovedUnifiedReceipt(
  plan:UnifiedSpotPlan,signer:Keypair,conn:Connection,
  feeApproval:ApprovedFeeContext,
  deps:UnifiedSpotRouterDeps,receipt:UnifiedSpotResult,
):Promise<{receipt:UnifiedSpotResult;platformFee:AuthorizedUnifiedFeeReceipt}>{
  const owner=plan.request.owner;
  // Lap mode records one durable obligation for each finalized swap.
  // Actual 0.5% payment joins the lap's wallet→admin SOL return atomically;
  // no extra per-swap transfer or trade interruption is introduced.
  if(feeApproval.settlementMode==='lap'){
    try{
      const accrued=await accrueFinalizedLapTradeFee({
        owner,direction:plan.request.direction,
        swapSignature:receipt.signature,swapSlot:receipt.slot,
        inputAmountBaseUnits:plan.request.inputAmountBaseUnits,
        netSolDeltaLamports:receipt.netSolDeltaLamports,
        networkFeeLamports:receipt.feeLamports,
      },conn,feeApproval.sessionId);
      return {receipt,platformFee:{
        rateBps:50,feeLamports:accrued.feeLamports,
        recipient:accrued.payee,state:'accrued' as const,signature:'',
        swapSignature:accrued.swapSignature,
      }};
    }catch(error){
      const failure=error instanceof Error?error:new Error(String(error));
      const recorded=failure as Error & {
        swapReceipt:UnifiedSpotResult;feeSettlementStatus:'unresolved';
      };
      // Original successful trade must never disappear from recovery logs if
      // its independent accounting write fails; never rerun that swap.
      recorded.swapReceipt=receipt;
      recorded.feeSettlementStatus='unresolved';
      throw recorded;
    }
  }
    // A finalized trade must remain identifiable even if fee settlement
    // fails. Preserve its original signature/receipt on the raised error.
    try {
      const paid:SpotFeeRecord=await (deps.collectFee??collectSpotTradeFee)({
        owner,direction:plan.request.direction,
        swapSignature:receipt.signature,swapSlot:receipt.slot,
        inputAmountBaseUnits:plan.request.inputAmountBaseUnits,
        netSolDeltaLamports:receipt.netSolDeltaLamports,
        networkFeeLamports:receipt.feeLamports,
      },signer,conn,feeApproval.sessionId,50);
      // A settlement is complete only if the finalized custody proof belongs
      // to THIS exact trade, owner, fee destination and 50bps notional. Do not
      // accept an unrelated or underpaid fee record as proof of collection.
      const grossSol=plan.request.direction==='buy'?
        plan.request.inputAmountBaseUnits:
        grossSpotSellProceedsFromReceipt(
          receipt.netSolDeltaLamports,String(receipt.feeLamports));
      const exactFee=quoteSpotTradeFee(plan.request.direction,grossSol).feeLamports;
      const feeRecipient=new PublicKey(swapConfig.PLATFORM_FEE_WALLET).toBase58();
      if(paid.state!=='verified'||
         typeof paid.feeSignature!=='string'||!paid.feeSignature.trim()||
         paid.swapSignature!==receipt.signature||
         paid.owner!==owner||
         paid.direction!==plan.request.direction||
         paid.swapSlot!==receipt.slot||
         paid.sessionId!==feeApproval.sessionId||
         paid.feeLamports!==exactFee||
         paid.recipient!==feeRecipient)
        throw Error('UNIFIED_SPOT_PLATFORM_FEE_PROOF_MISMATCH_FOR_'+receipt.signature);
      return {receipt,platformFee:{
        rateBps:50,feeLamports:paid.feeLamports,
        signature:paid.feeSignature,recipient:paid.recipient,
      }};
    } catch (error) {
      const unsettled=error instanceof Error?error:new Error(String(error));
      const detailed=unsettled as Error & {
        swapReceipt:UnifiedSpotResult;feeSettlementStatus:'unresolved';
      };
      detailed.swapReceipt=receipt;
      detailed.feeSettlementStatus='unresolved';
      throw detailed;
    }
}

export async function executeApprovedUnifiedSpotPlan(
  plan:UnifiedSpotPlan,signer:Keypair,conn:Connection,
  feeApproval:ApprovedFeeContext,
  deps:UnifiedSpotRouterDeps={},sessionJournalId?:string,
):Promise<{receipt:UnifiedSpotResult;platformFee:AuthorizedUnifiedFeeReceipt}>{
  if(feeApproval?.approvedFeeBps!==50)
    throw Error('UNIFIED_SPOT_EXPLICIT_PLATFORM_FEE_APPROVAL_REQUIRED');
  if(!plan||signer.publicKey.toBase58()!==plan.request.owner)
    throw Error('UNIFIED_SPOT_SIGNER_MISMATCH');
  const owner=plan.request.owner;
  if(approvedSettlementOwners.has(owner))
    throw Error('UNIFIED_SPOT_WALLET_SETTLEMENT_ALREADY_IN_PROGRESS');
  approvedSettlementOwners.add(owner);
  try{
    // These reconciliation and reserve reads cannot sign or broadcast.
    // If the RPC rate-limits a read, tell the caller that a fresh quote is
    // safe; do not strand an existing wallet as a potentially sent trade.
    try {
      await (deps.reconcilePendingFee??reconcilePendingSpotFeesForOwner)(
        owner,conn);
      (deps.assertNoPendingFee??assertNoPendingSpotFees)(owner);
      await assertApprovedBuyHasFeeReserve(plan,signer,conn,false,feeApproval);
      await assertApprovedLapSellHasNetworkSol(plan,signer,conn,feeApproval);
    } catch(error) {
      throw noBroadcastProven(error);
    }
    const receipt=await executeUnifiedSpotPlan(
      plan,signer,conn,deps,sessionJournalId);
    return await settleApprovedUnifiedReceipt(plan,signer,conn,feeApproval,deps,receipt);
  }finally{
    // No successful double settlement in this process. A crash or unknown
    // outcome remains guarded by durable fee/custody journals on restart.
    approvedSettlementOwners.delete(owner);
  }
}

/**
 * Single public backend facade for a user-initiated buy or sell.
 * Plan selection, standard/Jito transport, verified swap receipt, and the
 * approved 50-bps fee transfer all use the SAME execution boundary.
 *
 * For interactive approvals, callers may still prepare a plan, show its
 * exact quote to the owner, and use executeApprovedUnifiedSpotPlan directly.
 */
export async function executeApprovedUnifiedSpotOrder(
  request:UnifiedSpotRequest,signer:Keypair,conn:Connection,
  feeApproval:ApprovedFeeContext,
  deps:UnifiedSpotRouterDeps={},
  delivery:UnifiedSpotDelivery='standard',
):Promise<{
  plan:UnifiedSpotPlan;receipt:UnifiedSpotResult;
  platformFee:AuthorizedUnifiedFeeReceipt;
}>{
  if(!request||signer.publicKey.toBase58()!==request.owner)
    throw Error('UNIFIED_SPOT_SIGNER_MISMATCH');
  if(feeApproval?.approvedFeeBps!==50)
    throw Error('UNIFIED_SPOT_EXPLICIT_PLATFORM_FEE_APPROVAL_REQUIRED');
  const plan=await prepareUnifiedSpotPlan(request,conn,deps,delivery);
  const settled=await executeApprovedUnifiedSpotPlan(
    plan,signer,conn,feeApproval,deps,feeApproval.sessionId);
  return {plan,...settled};
}

/**
 * Atomically submit up to four independently authorized Jupiter Build buys
 * in ONE Jito bundle with ONE admin-funded tip. This is the only group
 * dispatch entrypoint used by the existing volume/maker/holder Jito buy phase.
 *
 * Exactly the same unified quote, fee preflight, wallet guard, custody
 * receipt verification and fee collector are used by ordinary buys/sells.
 * The Jito bundle proof establishes finality for the original signatures;
 * each fee still requires its own finalized independent custody receipt.
 *
 * Unknown or partial outcomes stop the whole group and block future trades:
 * there is NEVER a direct-DEX resend/fallback or re-signed replacement.
 */
export interface ApprovedJitoBuyLeg {
  request:UnifiedSpotRequest
  signer:Keypair
}
/** Independent signed sell legs share one admin-funded Jito tip. */
export type ApprovedJitoSellLeg=ApprovedJitoBuyLeg

export interface ApprovedJitoBuyGroupDeps extends UnifiedSpotRouterDeps {
  signGroupBuild?: typeof signForwardJitoBuild
  reserveGroupBuild?: typeof reserveForwardJitoBuild
  markGroupUnknown?: typeof markForwardJitoBuildUnknown
  finalizeGroupBuild?: typeof finalizeForwardJitoBuild
  submitGroupBundle?: typeof sendJitoBundle
  signGroupDirect?:typeof signLaunchLabJitoTrade
  finalizeGroupDirect?:typeof finalizeLaunchLabJitoTrade
  withGroupWalletLocks?: typeof executeUnderForwardWalletGroupLocks
}

export interface ApprovedJitoBuyGroupResult {
  bundleId:string
  trades:Array<{owner:string;receipt:UnifiedSpotResult;
    platformFee:AuthorizedUnifiedFeeReceipt}>
}

async function executeApprovedUnifiedJitoTradeBundle(
  direction:'buy'|'sell',
  legs:ApprovedJitoBuyLeg[],conn:Connection,adminTipPayer:Keypair,
  feeApproval:ApprovedFeeContext,
  deps:ApprovedJitoBuyGroupDeps={},
):Promise<ApprovedJitoBuyGroupResult>{
  const code='UNIFIED_JITO_'+direction.toUpperCase()+'_GROUP_'
  if(!Array.isArray(legs)||legs.length<1||legs.length>4)
    throw Error(code+'SIZE_INVALID');
  if(feeApproval?.approvedFeeBps!==50||!feeApproval.sessionId)
    throw Error('UNIFIED_JITO_'+direction.toUpperCase()+'_EXPLICIT_50BPS_APPROVAL_REQUIRED');
  if(swapConfig.DRY_RUN||process.env.DRY_RUN==='true')
    throw Error(code+'LIVE_EXECUTION_DISABLED');
  if(!adminTipPayer?.publicKey||typeof adminTipPayer.publicKey.toBase58!=='function')
    throw Error('UNIFIED_JITO_'+direction.toUpperCase()+'_ADMIN_TIP_SIGNER_REQUIRED');

  const owners=legs.map(({request,signer})=>{
    if(!request||request.direction!==direction||
       request.owner!==signer.publicKey.toBase58())
      throw Error(code+'SIGNER_OR_DIRECTION_MISMATCH');
    return request.owner;
  });
  if(new Set(owners).size!==owners.length)
    throw Error(code+'DUPLICATE_WALLET');
  for(const owner of owners)
    if(approvedSettlementOwners.has(owner))
      throw Error('UNIFIED_SPOT_WALLET_SETTLEMENT_ALREADY_IN_PROGRESS');
  for(const owner of owners)approvedSettlementOwners.add(owner);

  let reserved:PreparedForwardJitoBuild[]=[];
  try{
    // All route decisions, router/METIS identity checks, tip reserve and
    // spend commitments are made through the established unified router.
    const plans=await Promise.all(legs.map(({request})=>
      prepareUnifiedSpotPlan(request,conn,deps,'jito',adminTipPayer.publicKey)));
    for(let i=0;i<plans.length;i++){
      const plan=plans[i],leg=legs[i];
      if(!['jito-build','jito-direct'].includes(plan.kind)||
         plan.request.owner!==leg.request.owner||
         plan.request.direction!==direction)
        throw Error(code+'PLAN_IDENTITY_MISMATCH');
      await (deps.reconcilePendingFee??reconcilePendingSpotFeesForOwner)(
        leg.request.owner,conn);
      (deps.assertNoPendingFee??assertNoPendingSpotFees)(leg.request.owner);
      if(direction==='buy')
        await assertApprovedBuyHasFeeReserve(plan,leg.signer,conn,true,feeApproval);
      else
        await assertApprovedLapSellHasNetworkSol(plan,leg.signer,conn,feeApproval);
    }

    // The grouped Jito tip is paid ONCE by the original admin wallet,
    // never implicitly charged to each child. Verify before signing.
    const tipReserve=BigInt(swapConfig.JITO_TIP_LAMPORTS)+5000n;
    const adminBalance=await conn.getBalance(adminTipPayer.publicKey,'confirmed');
    if(!Number.isSafeInteger(adminBalance)||adminBalance<0||
       BigInt(adminBalance)<tipReserve)
      throw Error(code+'ADMIN_TIP_UNFUNDED');

    // Same persistent cross-process wallet locks as single-venue swaps.
    // An unresolved result leaves every member of the atomic group locked.
    return await (deps.withGroupWalletLocks??executeUnderForwardWalletGroupLocks)(
      owners,async()=>{
    // Prepare the exact signed transaction bytes and simulate each leg,
    // without contacting the Jito block engine or any alternative sender.
    let signed:Array<PreparedForwardJitoBuild|SignedLaunchLabJitoTrade>;
    try{
      signed=await Promise.all(legs.map(async (leg,i)=>{
        const plan=plans[i];
        if(plan.kind==='jito-build')return (
          deps.signGroupBuild??signForwardJitoBuild)(plan.candidate,leg.signer,conn);
        if(plan.kind==='jito-direct')return (
          deps.signGroupDirect??signLaunchLabJitoTrade)(plan.direct,leg.signer,conn);
        throw Error(code+'PLAN_KIND');
      }));
    }catch(error){
      // All signer preflight happens BEFORE journaling or contacting Jito.
      // No signatures were submitted. Release transient wallet locks and
      // allow a fresh migration-state probe, never after an attempted send.
      throw noBroadcastProven(error);
    }

    // Each wallet acquires a persistent signature replay lock before ANY
    // bundle submission. If any reservation/fsync fails, no submission occurs.
    for(const item of signed){
      if('directPlan' in item)continue; // group lock + Jito transport fsync
      (deps.reserveGroupBuild??reserveForwardJitoBuild)(item);
      reserved.push(item);
    }

    let result:Awaited<ReturnType<typeof sendJitoBundle>>;
    try{
      result=await (deps.submitGroupBundle??sendJitoBundle)(
        signed.map(item=>item.transaction),conn,adminTipPayer,
        undefined,feeApproval.sessionId);
      if(result.status!=='landed'||result.signatures?.length!==signed.length||
         signed.some((item,i)=>result.signatures[i]!==item.signature))
        throw Error(code+'FINALITY_OR_SIGNATURE_MISMATCH');
    }catch(error){
      for(const item of reserved){
        try{(deps.markGroupUnknown??markForwardJitoBuildUnknown)(
          item,'JITO_GROUP_OUTCOME_UNRESOLVED');}catch{}
      }
      // Do not reinterpret an ambiguous Jito outcome as failed-and-retryable.
      const failure=error instanceof Error?error:new Error(String(error));
      Object.defineProperty(failure,'jitoGroupSwapSignatures',{
        value:signed.map(item=>item.signature),enumerable:false,
      });
      throw failure;
    }

    // Jito verifies same-slot landing. Each owner ALSO needs its independent
    // exact-message/balance proof and independent 0.5% custody receipt.
    // Attempt fee settlement for every verified leg even if another wallet
    // fails; never quietly abandon fees on successfully finalized swaps.
    const settled=await Promise.allSettled(signed.map(async (item,i)=>{
      const plan=plans[i],leg=legs[i];
      const receipt='directPlan' in item
        ?await (deps.finalizeGroupDirect??finalizeLaunchLabJitoTrade)(item,conn)
        :await (deps.finalizeGroupBuild??finalizeForwardJitoBuild)(item,conn);
      if(receipt.signature!==item.signature)
        throw Error(code+'RECEIPT_SIGNATURE_MISMATCH');
      validateFinalizedUnifiedReceipt(receipt,plan);
      const verified=await settleApprovedUnifiedReceipt(
        plan,leg.signer,conn,feeApproval,deps,receipt);
      return {owner:leg.request.owner,...verified};
    }));

    const rejected=settled.filter(
      (r):r is PromiseRejectedResult=>r.status==='rejected');
    if(rejected.length){
      const firstFeeFailure=rejected.find(r=>
        r.reason&&typeof r.reason==='object'&&
        (r.reason as {feeSettlementStatus?:unknown}).feeSettlementStatus==='unresolved');
      const cause=(firstFeeFailure??rejected[0]).reason;
      const failure=cause instanceof Error?cause:new Error(String(cause));
      Object.defineProperty(failure,'jitoGroupSwapSignatures',{
        value:signed.map(item=>item.signature),enumerable:false,
      });
      Object.defineProperty(failure,'jitoGroupFailureCount',{
        value:rejected.length,enumerable:false,
      });
      // Preserve ONLY fully verified swap+fee pairs for telemetry. A child
      // with an unresolved fee must not appear as a successful order.
      Object.defineProperty(failure,'jitoVerifiedTrades',{
        value:settled.filter((r):r is PromiseFulfilledResult<{
          owner:string;receipt:UnifiedSpotResult;
          platformFee:AuthorizedUnifiedFeeReceipt
        }>=>r.status==='fulfilled').map(r=>r.value),enumerable:false,
      });
      throw failure;
    }
    const trades=settled.map(r=>{
      if(r.status!=='fulfilled')throw Error('UNIFIED_JITO_GROUP_SETTLEMENT_MISSING');
      return r.value;
    });
    return {bundleId:result.bundleId,trades};
      });
  }finally{
    // The persistent wallet/fee journals remain authoritative after restart.
    for(const owner of owners)approvedSettlementOwners.delete(owner);
  }
}


/** Preserve the public grouped buy entrypoint and its established fee rules. */
export async function executeApprovedUnifiedJitoBuyBundle(
  legs:ApprovedJitoBuyLeg[],conn:Connection,adminTipPayer:Keypair,
  feeApproval:ApprovedFeeContext,deps:ApprovedJitoBuyGroupDeps={},
):Promise<ApprovedJitoBuyGroupResult>{
  return executeApprovedUnifiedJitoTradeBundle('buy',legs,conn,adminTipPayer,feeApproval,deps);
}

/** Bundle 1-4 independently signed SELL transactions, one admin-funded Jito
 * tip, and an individual finalized swap + approved 50bps fee accrual per leg.
 * No fallback or new signature after an unresolved bundle.
 */
export async function executeApprovedUnifiedJitoSellBundle(
  legs:ApprovedJitoSellLeg[],conn:Connection,adminTipPayer:Keypair,
  feeApproval:ApprovedFeeContext,deps:ApprovedJitoBuyGroupDeps={},
):Promise<ApprovedJitoBuyGroupResult>{
  return executeApprovedUnifiedJitoTradeBundle('sell',legs,conn,adminTipPayer,feeApproval,deps);
}

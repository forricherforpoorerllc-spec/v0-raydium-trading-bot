/**
 * Explicitly user-authorized, independent Jupiter spot trade pipeline.
 * No multiwallet bot or scheduled trading code imports this module.
 *
 * prepare -> inspect -> wallet signs EXTERNALLY -> exact signer verify ->
 * fresh signed RPC simulation -> fsynced exclusive journal -> Jupiter /execute
 * (at most once) -> finalized exact-message chain balance reconciliation.
 *
 * No hidden retries. Unknown/timeout means reconcile original signature.
 */
import {Connection,PublicKey,VersionedTransaction} from '@solana/web3.js';
import {previewStandaloneSpotSwap} from './standaloneSpotPreview';
import {prepareStandaloneJupiterOrder,JupiterPreparedSpotOrder} from './jupiterOrder';
import {reviewStandaloneJupiterInstructions} from './jupiterInstructionPolicy';
import {issueStandaloneSpotPermit,verifyStandaloneSpotPermit} from './jupiterSpotPermit';
import {validateWalletSignedStandaloneJupiterOrder} from './jupiterSignedOrder';
import {classifyStandaloneJupiterExecuteResponse} from './jupiterExecutionOutcome';
import {reconcileFinalizedStandaloneJupiterOrder,JupiterReceiptResult} from './jupiterReceipt';
import {reconcileFinalizedJupiterSell} from './jupiterSpotSellReceipt';
import {
  prepareStandaloneSpotJournal,markStandaloneSpotJournal,readStandaloneSpotJournal,
  requireSpotJournalOrderIdentity,releaseFinalizedStandaloneSpotLock,
} from './jupiterSpotJournal';
const SOL='So11111111111111111111111111111111111111112';
const ENDPOINT='https://api.jup.ag/swap/v2/execute';
const MAX_SOL_BUY=5000000000n;
// Bounded pilot transactions remain opt-in for acceptance testing. Production
// customer transactions use explicit external-wallet authorization and signed
// permits; do not silently impose a pilot-only 0.005 SOL commercial limit.
const PILOT_MAX_BUY_LAMPORTS=5000000n; // 0.005 SOL
const PILOT_MAX_SELL_SOL_OUTPUT_LAMPORTS=10000000n; // 0.01 SOL quote
function enforcePilotLimit(inputMint:string,outputMint:string,input:string,output:string):void{
  if(process.env.JUPITER_SPOT_LIVE_PILOT_MODE!=='true')return;
  if(inputMint===SOL&&BigInt(input)>PILOT_MAX_BUY_LAMPORTS)
    throw Error('SPOT_PILOT_BUY_LIMIT_0_005_SOL');
  if(outputMint===SOL&&BigInt(output)>PILOT_MAX_SELL_SOL_OUTPUT_LAMPORTS)
    throw Error('SPOT_PILOT_SELL_LIMIT_0_01_SOL');
}

type Direction='buy'|'sell';
export interface SpotTradeRequest {
  tokenMint:string;direction:Direction;amount:string;taker:string;
  // The precise quote shown in the browser before pressing Buy/Sell.
  displayedOutputBaseUnits?:string;
  displayedQuoteExpiresAt?:string;
}
export interface SpotAuthorizedOrder {
  order:JupiterPreparedSpotOrder;permit:string;
  inputAmountBaseUnits:string;minOutputBaseUnits:string;
  estimatedOutputBaseUnits:string;
  router:string;direction:Direction;signingRequired:true;
  broadcast:false;
}
export interface SpotTradeProgress{
  signature:string;
  state:'pending-or-unknown'|'finalized-verified'|'finalized-failed'|
    'finalized-policy-violation'|'not-submitted';
  reason:string;
  finalizedSlot:number|null;
  safeToResubmit:false;
  explorerUrl:string|null;
  providerOutcome?:string;
  // These values come exclusively from independently finalized chain metadata.
  tokenDeltaBaseUnits?:string|null;
  netSolDebitLamports?:string|null;
  networkFeeLamports?:string|null;
  verifiedExactPreparedMessage?:boolean;
}
function enabled():void{
  if(process.env.JUPITER_SPOT_EXECUTION_ENABLED!=='true')
    throw Error('SPOT_EXECUTION_NOT_ENABLED');
  if(!process.env.JUPITER_API_KEY||process.env.JUPITER_API_KEY.length<8)
    throw Error('SPOT_JUPITER_API_KEY_REQUIRED');
  if(!process.env.JUPITER_SPOT_PERSISTENT_JOURNAL_DIR||
     !process.env.JUPITER_SPOT_PERMIT_SECRET)
    throw Error('SPOT_SECURE_STORAGE_NOT_CONFIGURED');
}
function connection():Connection{
  const url=process.env.RPC_URL;
  if(!url||!url.startsWith('https://'))throw Error('SPOT_RPC_NOT_CONFIGURED');
  return new Connection(url,{commitment:'confirmed',disableRetryOnRateLimit:true});
}
function safeSignature(signature:string):string{
  try{
    const s=new PublicKey(signature); // A 64-byte signature is NOT a PublicKey.
    void s;
  }catch{} 
  if(typeof signature!=='string'||signature.length<60||signature.length>100||
     !/^[1-9A-HJ-NP-Za-km-z]+$/.test(signature))
    throw Error('SPOT_INVALID_SIGNATURE');
  return signature;
}
function summary(signature:string,receipt:JupiterReceiptResult,
                 providerOutcome?:string):SpotTradeProgress {
  return {
    signature,state:receipt.kind==='finalized-execution-failed'?'finalized-failed':
      receipt.kind==='finalized-policy-violation'?'finalized-policy-violation':
      receipt.kind==='finalized-verified'?'finalized-verified':'pending-or-unknown',
    reason:receipt.reason,finalizedSlot:receipt.finalizedSlot,
    safeToResubmit:false,explorerUrl:'https://solscan.io/tx/'+signature,
    tokenDeltaBaseUnits:receipt.tokenIncreaseBaseUnits,
    netSolDebitLamports:receipt.netSolDebitLamports,
    networkFeeLamports:receipt.networkFeeLamports,
    verifiedExactPreparedMessage:receipt.verifiedExactPreparedMessage,
    ...(providerOutcome?{providerOutcome}:{}),
  };
}
const MAX_NETWORK_FEE_LAMPORTS=55000n; // 5k base + 50k priority, 1 wallet signature
/**
 * Limit the *aggregate* deterioration from the price shown on screen:
 * order-refresh drift and on-chain swap slippage together cannot exceed 1%.
 * For sells, account for bounded signature/priority network fees when
 * comparing final net wallet SOL credit against Jupiter's gross quote.
 * The on-chain transaction and actual balance deltas still must pass.
 */
export function spotEffectiveMinOutput(
  executableQuote:string,displayedQuote:string|undefined,
  direction:Direction,slippageBps:number,
):string {
  if(!Number.isSafeInteger(slippageBps)||slippageBps<0||slippageBps>1000)
    throw Error('SPOT_INVALID_SLIPPAGE');
  if(!/^[1-9][0-9]*$/.test(executableQuote)||
     (displayedQuote!==undefined&&!/^[1-9][0-9]*$/.test(displayedQuote)))
    throw Error('SPOT_INVALID_OUTPUT_QUOTE');
  const expected=BigInt(executableQuote);
  const shown=displayedQuote===undefined?expected:BigInt(displayedQuote);
  const grossMinFromOrder=expected*BigInt(10000-slippageBps)/10000n;
  const grossMinFromScreen=shown*BigInt(10000-slippageBps)/10000n;
  const grossMinimum=grossMinFromOrder>grossMinFromScreen?
    grossMinFromOrder:grossMinFromScreen;
  const minNet=direction==='sell'?
    grossMinimum-MAX_NETWORK_FEE_LAMPORTS:grossMinimum;
  if(minNet<1n)throw Error('SPOT_OUTPUT_BELOW_NET_FEE_FLOOR');
  return minNet.toString();
}
export async function prepareAuthorizedStandaloneJupiterSpot(
  request:SpotTradeRequest,
  dependencies:{
    rpc?:Connection;
    preview?:typeof previewStandaloneSpotSwap;
    order?:typeof prepareStandaloneJupiterOrder;
  }={},
):Promise<SpotAuthorizedOrder>{
  enabled();
  const taker=new PublicKey(request.taker).toBase58();
  if(taker!==request.taker)throw Error('SPOT_INVALID_TAKER');
  const preview=await (dependencies.preview??previewStandaloneSpotSwap)({
    tokenMint:request.tokenMint,direction:request.direction,amount:request.amount,
  });
  if(preview.direction!==request.direction||
     preview.tokenMint!==request.tokenMint||
     preview.inputMint!==(request.direction==='buy'?SOL:request.tokenMint)||
     preview.outputMint!==(request.direction==='buy'?request.tokenMint:SOL)||
     preview.executionEnabled!==false||
     preview.estimateOnly!==true)throw Error('SPOT_PREVIEW_IDENTITY_MISMATCH');
  if(request.direction==='buy' &&
      BigInt(preview.inputAmountBaseUnits)>MAX_SOL_BUY)
    throw Error('SPOT_INPUT_ABOVE_CAP');
  enforcePilotLimit(preview.inputMint,preview.outputMint,
    preview.inputAmountBaseUnits,preview.estimatedOutputAmountBaseUnits);
  // Protect the quote actually displayed to the user, not just the quote
  // this server fetches after the user clicks. No extra API call needed.
  if(request.displayedOutputBaseUnits!==undefined||request.displayedQuoteExpiresAt!==undefined){
    if(typeof request.displayedOutputBaseUnits!=='string'||
       !/^[1-9][0-9]{0,19}$/.test(request.displayedOutputBaseUnits)||
       typeof request.displayedQuoteExpiresAt!=='string'||
       request.displayedQuoteExpiresAt.length>40||
       !Number.isFinite(Date.parse(request.displayedQuoteExpiresAt))||
       Date.parse(request.displayedQuoteExpiresAt)<=Date.now())
      throw Error('SPOT_DISPLAYED_QUOTE_EXPIRED_OR_INVALID');
    const shown=BigInt(request.displayedOutputBaseUnits);
    if(shown>(1n<<64n)-1n ||
       BigInt(preview.estimatedOutputAmountBaseUnits)*10000n<shown*9900n)
      throw Error('SPOT_DISPLAYED_QUOTE_PRICE_DRIFT_EXCEEDS_LIMIT');
  }
  // This v0 single-signer execution path safely supports Metis only. Metis
  // automatically routes over supported Solana DEX pools.
  // A small minority of dynamically assembled Metis routes set up an ATA
  // for an account other than the user. Do not approve that transaction.
  // One new /order request before signing can choose a different route.
  // Never retry a submitted or uncertain signed transaction.
  const rpc=dependencies.rpc??connection();
  const orderRequest={
    inputMint:preview.inputMint,outputMint:preview.outputMint,
    inputAmountBaseUnits:preview.inputAmountBaseUnits,
    maxInputAmountBaseUnits:preview.inputAmountBaseUnits,taker,
    // 0.5% signed slippage plus no more than 0.5% pre-signing price drift.
    slippageBps:50,maxFeeBps:200,
    excludeRouters:'jupiterz,dflow,okx' as const,
    priorityFeeLamports:50000,broadcastFeeType:'maxCap' as const,
  };
  const getOrder=dependencies.order??prepareStandaloneJupiterOrder;
  const previewOutput=BigInt(preview.estimatedOutputAmountBaseUnits);
  if(previewOutput<=0n)throw Error('SPOT_INVALID_OUTPUT_QUOTE');
  const shownOutput=request.displayedOutputBaseUnits===undefined?
    undefined:BigInt(request.displayedOutputBaseUnits);
  let order:JupiterPreparedSpotOrder|undefined;
  for(let attempt=0;attempt<2;attempt++){
    if(!Number.isFinite(Date.parse(preview.expiresAt))||
       Date.parse(preview.expiresAt)<=Date.now()||
       (request.displayedQuoteExpiresAt!==undefined&&
        Date.parse(request.displayedQuoteExpiresAt)<=Date.now())){
      throw Error('SPOT_QUOTE_EXPIRED_BEFORE_ORDER');
    }
    const candidate=await getOrder(orderRequest);
    if(candidate.taker!==taker||candidate.inputMint!==preview.inputMint||
       candidate.outputMint!==preview.outputMint||
       candidate.inputAmountBaseUnits!==preview.inputAmountBaseUnits||
       candidate.readyForAutomaticExecution!==false||candidate.broadcast!==false)
      throw Error('SPOT_JUPITER_ORDER_IDENTITY_MISMATCH');
    enforcePilotLimit(candidate.inputMint,candidate.outputMint,
      candidate.inputAmountBaseUnits,candidate.expectedOutputAmountBaseUnits);
    const output=BigInt(candidate.expectedOutputAmountBaseUnits);
    if(output<=0n||output*10000n<previewOutput*9900n)
      throw Error('SPOT_JUPITER_ORDER_PRICE_DRIFT_EXCEEDS_LIMIT');
    if(shownOutput!==undefined&&output*10000n<shownOutput*9950n)
      throw Error('SPOT_DISPLAYED_QUOTE_PRICE_DRIFT_EXCEEDS_LIMIT');
    try{
      await reviewStandaloneJupiterInstructions(candidate,rpc);
      order=candidate;
      break;
    }catch(error){
      const code=error instanceof Error?error.message:'';
      // Never soften the instruction allowlist or retry any other error.
      // A second rejected route propagates the safety failure as-is.
      if(attempt===0 &&
        (code==='JUPITER_INSTRUCTION_UNSAFE_ATA_SETUP'||
         code==='JUPITER_INSTRUCTION_ATA_IDENTITY'))continue;
      throw error;
    }
  }
  if(!order)throw Error('SPOT_SAFE_ROUTE_UNAVAILABLE');
  const floor=spotEffectiveMinOutput(order.expectedOutputAmountBaseUnits,
    request.displayedOutputBaseUnits,request.direction,100);
  const cap=request.direction==='buy'?
    (BigInt(order.inputAmountBaseUnits)+15000000n).toString():'0';
  const permit=issueStandaloneSpotPermit(order,{
    direction:request.direction,inputCap:order.inputAmountBaseUnits,
    minOutput:floor,maxNetSolDebit:cap,
  });
  return {order,permit,direction:request.direction,router:order.router,
    inputAmountBaseUnits:order.inputAmountBaseUnits,
    minOutputBaseUnits:floor,estimatedOutputBaseUnits:order.expectedOutputAmountBaseUnits,
    signingRequired:true,broadcast:false};
}
async function settled(
  rpc:Connection,order:JupiterPreparedSpotOrder,
  signature:string,minOutputUnits:string,
  maxInput:string,maxNetDebit:string,
):Promise<JupiterReceiptResult>{
  if(order.inputMint===SOL) {
    return reconcileFinalizedStandaloneJupiterOrder(rpc,order,{
      signature,minOutputBaseUnits:minOutputUnits,
      maxNetSolDebitLamports:maxNetDebit,
    });
  }
  if(order.outputMint===SOL){
    return reconcileFinalizedJupiterSell(rpc,order,{
      signature,maxInputTokenBaseUnits:maxInput,
      minNetSolCreditLamports:minOutputUnits,
    });
  }
  throw Error('SPOT_UNSUPPORTED_SETTLEMENT_PAIR');
}
function applyReceipt(signature:string,receipt:JupiterReceiptResult,providerOutcome?:string){
  if(receipt.kind!=='pending-or-unknown'){
    markStandaloneSpotJournal(signature,
      receipt.kind==='finalized-verified'?'finalized-verified':
      receipt.kind==='finalized-execution-failed'?'finalized-failed':
      'finalized-policy-violation',receipt.reason);
  }
  return summary(signature,receipt,providerOutcome);
}
export async function executeAuthorizedStandaloneJupiterSpot(
  args:{order:JupiterPreparedSpotOrder;permit:string;signedTransactionBase64:string},
  deps:{rpc?:Connection;fetchImpl?:typeof fetch}={},
):Promise<SpotTradeProgress>{
  enabled();
  const {order,permit,signedTransactionBase64}=args;
  const policy=verifyStandaloneSpotPermit(order,permit);
  enforcePilotLimit(order.inputMint,order.outputMint,
    order.inputAmountBaseUnits,order.expectedOutputAmountBaseUnits);
  const rpc=deps.rpc??connection();
  // Validate signature and expiry against current on-chain block height.
  let height:number;
  try{height=await rpc.getBlockHeight('confirmed');}
  catch{throw Error('SPOT_BLOCKHEIGHT_UNAVAILABLE');}
  const signed=validateWalletSignedStandaloneJupiterOrder(
    order,signedTransactionBase64,{
      currentBlockHeight:height,maxInputAmountBaseUnits:policy.inputCap,
      minOutputAmountBaseUnits:policy.minOutput,maxFeeBps:200,
      maxOrderAgeMs:30000,
    });
  await reviewStandaloneJupiterInstructions(order,rpc);
  const tx=VersionedTransaction.deserialize(Buffer.from(signedTransactionBase64,'base64'));
  // Signature verification ON and exact blockhash preserved. A readonly
  // simulation is not a broadcast or a finalized settlement.
  let simulation:Awaited<ReturnType<Connection['simulateTransaction']>>;
  try{simulation=await rpc.simulateTransaction(tx,{
    commitment:'confirmed',sigVerify:true,replaceRecentBlockhash:false,
  });}catch{throw Error('SPOT_SIGNED_SIMULATION_RPC_UNAVAILABLE');}
  if(!simulation?.value||simulation.value.err!==null)
    throw Error('SPOT_SIGNED_SIMULATION_FAILED');
  const signature=signed.signature;
  // This sync fsynced exclusive create MUST complete before network submission.
  prepareStandaloneSpotJournal(order,signature,signedTransactionBase64);
  let statusCode:number|null=null,body:unknown=null;
  const abort=new AbortController();
  const timer=setTimeout(()=>abort.abort(),20000);
  try{
    const r=await (deps.fetchImpl??fetch)(ENDPOINT,{
      method:'POST',signal:abort.signal,
      headers:{Accept:'application/json','Content-Type':'application/json',
        ...(process.env.JUPITER_API_KEY?{'x-api-key':process.env.JUPITER_API_KEY}:{})},
      // Match Jupiter's documented /execute happy path: only the two
      // required fields. No numeric optional block height.
      body:JSON.stringify({signedTransaction:signedTransactionBase64,
        requestId:order.requestId}),
    });
    statusCode=r.status;
    if(r.ok){try{body=await r.json();}catch{body=null;}}
  }catch{
    // The network may have accepted the POST even if we cannot read its response.
    // We MUST NOT resend this transaction from this endpoint.
  }finally{clearTimeout(timer);}
  const classified=classifyStandaloneJupiterExecuteResponse(
    signed,{httpStatus:statusCode,body},policy.minOutput);
  markStandaloneSpotJournal(signature,
    classified.kind==='provider-reported-success-unfinalized'?'submitted':'unknown',
    classified.reason);
  try {
    const receipt=await settled(rpc,order,signature,policy.minOutput,
      policy.inputCap,policy.maxNetSolDebit);
    return applyReceipt(signature,receipt,classified.kind);
  }catch{
    return {signature,state:'pending-or-unknown',reason:'CHAIN_RECONCILIATION_UNAVAILABLE',
      finalizedSlot:null,safeToResubmit:false,
      explorerUrl:'https://solscan.io/tx/'+signature,providerOutcome:classified.kind};
  }
}
export async function statusAuthorizedStandaloneJupiterSpot(
  args:{order:JupiterPreparedSpotOrder;permit:string;signature:string},
  deps:{rpc?:Connection}={},
):Promise<SpotTradeProgress>{
  const {order,permit,signature}=args;
  safeSignature(signature);
  const policy=verifyStandaloneSpotPermit(order,permit,Date.now(),true);
  const entry=readStandaloneSpotJournal(signature);
  if(!entry)return {signature,state:'not-submitted',reason:'NO_JOURNALED_SUBMISSION',
    finalizedSlot:null,safeToResubmit:false,explorerUrl:null};
  requireSpotJournalOrderIdentity(entry,order,signature);
  if(entry.state.startsWith('finalized-')){
    // Return fresh, independently verifiable on-chain amounts on a reopened
    // browser, even if the journal already records a terminal result.
    try{
      const receipt=await settled(deps.rpc??connection(),order,signature,
        policy.minOutput,policy.inputCap,policy.maxNetSolDebit);
      if(receipt.kind!=='pending-or-unknown'){
        releaseFinalizedStandaloneSpotLock(signature);
        return summary(signature,receipt);
      }
    }catch{} // Journal stays authoritative for a previously finalized state.
    // The disk may have a stale wallet lock from a crash between finalized
    // journal fsync and lock unlink. Remove only if the lock still belongs to
    // this already-finalized signature; never touch an unresolved/new trade.
    releaseFinalizedStandaloneSpotLock(signature);
    return {signature,state:entry.state as SpotTradeProgress['state'],
      reason:entry.note,finalizedSlot:null,safeToResubmit:false,
      explorerUrl:'https://solscan.io/tx/'+signature};
  }
  try{
    const receipt=await settled(deps.rpc??connection(),order,signature,
      policy.minOutput,policy.inputCap,policy.maxNetSolDebit);
    return applyReceipt(signature,receipt);
  }catch{
    return {signature,state:'pending-or-unknown',reason:'CHAIN_RECONCILIATION_UNAVAILABLE',
      finalizedSlot:null,safeToResubmit:false,
      explorerUrl:'https://solscan.io/tx/'+signature};
  }
}

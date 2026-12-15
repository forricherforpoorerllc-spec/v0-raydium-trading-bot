/**
 * Independently requested, ONE-ORDER spot router for a single owner wallet.
 *
 * This is the execution bridge missing from the bot: the existing pure
 * route-selector and venue-intent guards now choose between the real Raydium
 * CPMM signer adapter and the audited Jupiter Metis signer/receipt pipeline.
 *
 * No imports from startTrading, dynamicTrade or multiwallet sessionRunner.
 * No scheduled trades, maker/holder/volume strategy or automatic resubmission.
 */
import {Connection, Keypair, PublicKey, VersionedTransaction} from '@solana/web3.js';
import {jupiterSlippageBps} from './smartSlippage';
import {Raydium} from '@raydium-io/raydium-sdk-v2';
import BN from 'bn.js';
import bs58 from 'bs58';
import {findSolQuotedRaydiumCpmmPool} from './pool-keys';
import RaydiumSwap,{quoteCpmmExactInput,toSwapBaseUnits} from './RaydiumSwap';
import {prepareStandaloneJupiterOrder, JupiterPreparedSpotOrder} from './jupiterOrder';
import {reviewStandaloneJupiterInstructions} from './jupiterInstructionPolicy';
import {validateWalletSignedStandaloneJupiterOrder} from './jupiterSignedOrder';
import {classifyStandaloneJupiterExecuteResponse} from './jupiterExecutionOutcome';
import {prepareStandaloneSpotJournal,markStandaloneSpotJournal} from './jupiterSpotJournal';
import {reconcileFinalizedStandaloneJupiterOrder} from './jupiterReceipt';
import {reconcileFinalizedJupiterSell} from './jupiterSpotSellReceipt';
import {chooseAuthorizedSpotRoute,AutoSpotDecision,AutoSpotQuote} from './autoSpotRoute';
import {assertSpotVenueDispatch,DirectCpmmMarket} from './spotVenueIntent';

const SOL='So11111111111111111111111111111111111111112';
const CPMM_PROGRAM='CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C';
const ONE_SOL=1000000000n;
const DIRECT_FEE=35000n; // Current SDK builder: 600k CU * 50k microLamports + 5k signature.
const MAX_ROUTE_FEE=200000n;
const U64=(1n<<64n)-1n;
const sleep=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms));
function mint(value:string):string {
  const normalized=new PublicKey(value).toBase58();
  if(normalized!==value)throw Error('AUTO_SPOT_NONCANONICAL_MINT');
  return normalized;
}
function units(value:string):bigint {
  if(typeof value!=='string'||!/^[1-9][0-9]*$/.test(value))throw Error('AUTO_SPOT_INVALID_INPUT_UNITS');
  const n=BigInt(value);
  if(n>U64)throw Error('AUTO_SPOT_INPUT_TOO_LARGE');
  return n;
}
function safeError(e:unknown):string {
  return (e instanceof Error?e.message:String(e))
    .replace(/https?:\/\/\S+/g,'[RPC hidden]').slice(0,128);
}
export interface AuthorizedSpotRequest {
  owner:string;tokenMint:string;direction:'buy'|'sell';inputAmountBaseUnits:string;
}
type DirectCandidate={kind:'raydium-direct';pool:DirectCpmmMarket;poolId:string;poolType:'CPMM'};
type JupiterCandidate={kind:'jupiter';order:JupiterPreparedSpotOrder};
export interface AuthorizedSpotPlan {
  readonly request: AuthorizedSpotRequest;
  readonly selection: AutoSpotDecision;
  readonly candidate: DirectCandidate|JupiterCandidate;
  readonly quotes: readonly AutoSpotQuote[];
  readonly checkedAt:number;
  readonly quoteAndDecisionMs:number;
  readonly unavailable: readonly string[];
}
export interface AuthorizedSpotReceipt {
  venue:'raydium-direct'|'jupiter';direction:'buy'|'sell';
  signature:string;slot:number;
  tokenDeltaBaseUnits:string;netSolDeltaLamports:string;
  feeLamports:number;
  explorerUrl:string;
}
export interface PreparedAutoSpotDeps {
  directQuote?:(
    req:AuthorizedSpotRequest,connection:Connection
  )=>Promise<{market:DirectCandidate;expectedOutputBaseUnits:string;feeLamports:string}>;
  jupiterQuote?:(
    req:AuthorizedSpotRequest,connection:Connection
  )=>Promise<{order:JupiterPreparedSpotOrder;expectedOutputBaseUnits:string;feeLamports:string}>;
  now?:()=>number;
}
function checkRequest(request:AuthorizedSpotRequest):AuthorizedSpotRequest {
  if(request.direction!=='buy'&&request.direction!=='sell')throw Error('AUTO_SPOT_INVALID_DIRECTION');
  const owner=mint(request.owner),tokenMint=mint(request.tokenMint);
  if(tokenMint===SOL)throw Error('AUTO_SPOT_SOL_TO_SOL_UNSUPPORTED');
  units(request.inputAmountBaseUnits);
  return {owner,tokenMint,direction:request.direction,inputAmountBaseUnits:request.inputAmountBaseUnits};
}
function pair(req:AuthorizedSpotRequest):{inputMint:string;outputMint:string} {
  return {inputMint:req.direction==='buy'?SOL:req.tokenMint,
    outputMint:req.direction==='buy'?req.tokenMint:SOL};
}
async function realDirectQuote(
  request:AuthorizedSpotRequest,conn:Connection
):Promise<{market:DirectCandidate;expectedOutputBaseUnits:string;feeLamports:string}> {
  const identified=await findSolQuotedRaydiumCpmmPool(request.tokenMint);
  // The existing SDK also supports AMM/CLMM, but those have different quote
  // equations. NEVER pretend an AMM/CLMM/Pump pool is an executable CPMM.
  if(!identified||identified.poolType!=='CPMM')
    throw Error('AUTO_SPOT_DIRECT_CPMM_UNAVAILABLE');
  const sdk=await Raydium.load({
    owner:Keypair.generate(),connection:conn,cluster:'mainnet',
    disableFeatureCheck:true,disableLoadToken:true,blockhashCommitment:'confirmed',
  });
  const {poolInfo,rpcData}=await sdk.cpmm.getPoolInfoFromRpc(identified.poolId);
  const a=poolInfo.mintA?.address,b=poolInfo.mintB?.address;
  if(poolInfo.programId!==CPMM_PROGRAM||poolInfo.id!==identified.poolId||
     !((a===SOL&&b===request.tokenMint)||(b===SOL&&a===request.tokenMint)))
    throw Error('AUTO_SPOT_CPMM_IDENTITY_MISMATCH');
  const {inputMint}=pair(request);
  const quoted=quoteCpmmExactInput(rpcData,new BN(request.inputAmountBaseUnits),inputMint===a);
  const expected=quoted?.outputAmount?.toString();
  if(!expected||!/^[1-9][0-9]*$/.test(expected))
    throw Error('AUTO_SPOT_DIRECT_OUTPUT_UNAVAILABLE');
  return {market:{kind:'raydium-direct',pool:poolInfo,poolId:identified.poolId,poolType:'CPMM'},
    expectedOutputBaseUnits:expected,feeLamports:DIRECT_FEE.toString()};
}
async function realJupiterQuote(
  request:AuthorizedSpotRequest,conn:Connection
):Promise<{order:JupiterPreparedSpotOrder;expectedOutputBaseUnits:string;feeLamports:string}> {
  const p=pair(request);
  const order=await prepareStandaloneJupiterOrder({
    inputMint:p.inputMint,outputMint:p.outputMint,
    inputAmountBaseUnits:request.inputAmountBaseUnits,
    maxInputAmountBaseUnits:request.inputAmountBaseUnits,
    taker:request.owner,slippageBps:jupiterSlippageBps()==='rtse'?undefined:jupiterSlippageBps() as number,maxFeeBps:200,
    excludeRouters:'jupiterz,dflow,okx',priorityFeeLamports:50000,
    broadcastFeeType:'maxCap',timeoutMs:15000,
  });
  const review=await reviewStandaloneJupiterInstructions(order,conn);
  const fee=BigInt(review.maxPriorityFeeLamports)+5000n;
  if(fee>MAX_ROUTE_FEE)throw Error('AUTO_SPOT_JUPITER_FEE_TOO_LARGE');
  return {order,expectedOutputBaseUnits:order.expectedOutputAmountBaseUnits,
    feeLamports:fee.toString()};
}
/** Read-only; fetches fresh executable transaction candidates. */
async function prepareAuthorizedAutoSpotOnce(
  raw:AuthorizedSpotRequest,conn:Connection,deps:PreparedAutoSpotDeps={},
):Promise<AuthorizedSpotPlan>{
  const request=checkRequest(raw);
  const p=pair(request),started=performance.now();
  const [direct,jupiter]=await Promise.allSettled([
    (deps.directQuote??realDirectQuote)(request,conn),
    (deps.jupiterQuote??realJupiterQuote)(request,conn),
  ]);
  const now=deps.now?.()??Date.now();
  const quotes:AutoSpotQuote[]=[];
  const unavailable:string[]=[];
  let directMarket:DirectCandidate|null=null,jupiterOrder:JupiterPreparedSpotOrder|null=null;
  if(direct.status==='fulfilled'){
    try{
      assertSpotVenueDispatch('raydium-direct',{
        ...p,inputAmountBaseUnits:request.inputAmountBaseUnits,owner:request.owner,
      },direct.value.market);
      directMarket=direct.value.market;
      quotes.push({venue:'raydium-direct',...p,inputAmountBaseUnits:request.inputAmountBaseUnits,
        expectedOutputBaseUnits:direct.value.expectedOutputBaseUnits,
        estimatedNativeFeeLamports:direct.value.feeLamports,observedAtMs:now});
    }catch(error){
      directMarket=null;unavailable.push('direct: '+safeError(error));
    }
  }else unavailable.push('direct: '+safeError(direct.reason));
  if(jupiter.status==='fulfilled'){
    try{
      assertSpotVenueDispatch('jupiter',{
        ...p,inputAmountBaseUnits:request.inputAmountBaseUnits,owner:request.owner,
      },{kind:'jupiter',order:jupiter.value.order});
      jupiterOrder=jupiter.value.order;
      quotes.push({venue:'jupiter',...p,inputAmountBaseUnits:request.inputAmountBaseUnits,
        expectedOutputBaseUnits:jupiter.value.expectedOutputBaseUnits,
        estimatedNativeFeeLamports:jupiter.value.feeLamports,observedAtMs:now});
    }catch(error){
      jupiterOrder=null;unavailable.push('jupiter: '+safeError(error));
    }
  }else unavailable.push('jupiter: '+safeError(jupiter.reason));
  if(!quotes.length)throw Error('AUTO_SPOT_NO_EXECUTABLE_ROUTE: '+unavailable.join(' | '));
  const selection=chooseAuthorizedSpotRoute({
    ...p,inputAmountBaseUnits:request.inputAmountBaseUnits,
  },quotes,{nowMs:now});
  const candidate:DirectCandidate|JupiterCandidate=
    selection.chosen==='raydium-direct' ? directMarket! : {kind:'jupiter',order:jupiterOrder!};
  // One final typed boundary before any signed operation.
  assertSpotVenueDispatch(selection.chosen,{
    ...p,inputAmountBaseUnits:request.inputAmountBaseUnits,owner:request.owner,
  },candidate);
  return {request,selection,candidate,quotes,checkedAt:now,
    quoteAndDecisionMs:Math.round((performance.now()-started)*100)/100,unavailable};
}
/**
 * Refresh read-only candidates after transient API/RPC throttling before
 * signing. NEVER retries an executed or unknown-outcome transaction.
 */
export async function prepareAuthorizedAutoSpot(
  raw:AuthorizedSpotRequest,conn:Connection,deps:PreparedAutoSpotDeps={},
):Promise<AuthorizedSpotPlan>{
  for(let attempt=0;attempt<3;attempt++){
    try{return await prepareAuthorizedAutoSpotOnce(raw,conn,deps);}
    catch(error){
      const message=error instanceof Error?error.message:String(error);
      const allUnavailable=message.startsWith('AUTO_SPOT_NO_EXECUTABLE_ROUTE');
      const transient=/\\b429\\b|rate limit|too many requests|LOOKUP_RPC_FAILED|RPC_ERROR/i.test(message);
      if(!allUnavailable||!transient||attempt===2)throw error;
      await sleep(attempt===0?650:1250);
    }
  }
  throw Error('AUTO_SPOT_QUOTE_RETRY_EXHAUSTED');
}

function tokenAmount(rows:readonly any[]|null|undefined,owner:string,token:string):bigint {
  let sum=0n;
  for(const row of rows||[]){
    if(row.mint===token&&row.owner===owner){
      const value=row.uiTokenAmount?.amount;
      if(typeof value!=='string'||!/^(0|[1-9][0-9]*)$/.test(value))
        throw Error('AUTO_SPOT_RECEIPT_TOKEN_DELTA_INVALID');
      sum+=BigInt(value);
    }
  }
  return sum;
}
async function finalizedReceipt(
  conn:Connection,signature:string,req:AuthorizedSpotRequest,venue:AuthorizedSpotReceipt['venue']
):Promise<AuthorizedSpotReceipt>{
  for(let attempt=0;attempt<35;attempt++){
    let receipt:Awaited<ReturnType<Connection['getTransaction']>>|null=null;
    try{receipt=await conn.getTransaction(signature,{
      commitment:'finalized',maxSupportedTransactionVersion:0});}catch{}
    if(receipt){
      if(!receipt.meta||receipt.meta.err||
        receipt.transaction.signatures[0]!==signature||
        receipt.transaction.message.staticAccountKeys[0]?.toBase58()!==req.owner)
        throw Error('AUTO_SPOT_FINALIZED_RECEIPT_INVALID_'+signature);
      const difference=tokenAmount(receipt.meta.postTokenBalances,req.owner,req.tokenMint)-
        tokenAmount(receipt.meta.preTokenBalances,req.owner,req.tokenMint);
      const solDelta=BigInt(receipt.meta.postBalances[0])-BigInt(receipt.meta.preBalances[0]);
      if(req.direction==='buy' && (difference<=0n||solDelta>=0n)||
         req.direction==='sell' && (difference>=0n||solDelta<=0n))
        throw Error('AUTO_SPOT_FINALIZED_BALANCE_DELTA_INVALID_'+signature);
      return {venue,direction:req.direction,signature,slot:receipt.slot,
        tokenDeltaBaseUnits:difference.toString(),
        netSolDeltaLamports:solDelta.toString(),feeLamports:receipt.meta.fee,
        explorerUrl:'https://solscan.io/tx/'+signature};
    }
    await sleep(1600);
  }
  throw Error('AUTO_SPOT_FINALIZATION_UNKNOWN_NO_RETRY_'+signature);
}
async function submitOneJupiter(
  conn:Connection,signer:Keypair,request:AuthorizedSpotRequest,
  order:JupiterPreparedSpotOrder,
):Promise<string>{
  // Recheck live transaction instructions; the request was selected only after
  // the same exact order passed signer-side policy.
  const review=await reviewStandaloneJupiterInstructions(order,conn);
  if(BigInt(review.maxPriorityFeeLamports)>MAX_ROUTE_FEE)
    throw Error('AUTO_SPOT_JUPITER_FEE_CAP_CHANGED');
  const height=await conn.getBlockHeight('confirmed');
  const expected=BigInt(order.expectedOutputAmountBaseUnits);
  const minOutput=(expected*98n)/100n;
  if(minOutput<=0n)throw Error('AUTO_SPOT_MIN_OUTPUT_ZERO');
  const tx=VersionedTransaction.deserialize(Buffer.from(order.transactionBase64,'base64'));
  tx.sign([signer]);
  const encoded=Buffer.from(tx.serialize()).toString('base64');
  const signed=validateWalletSignedStandaloneJupiterOrder(order,encoded,{
    currentBlockHeight:height,maxInputAmountBaseUnits:request.inputAmountBaseUnits,
    minOutputAmountBaseUnits:minOutput.toString(),maxFeeBps:200,maxOrderAgeMs:30000,
  });
  const sim=await conn.simulateTransaction(tx,{
    commitment:'confirmed',sigVerify:true,replaceRecentBlockhash:false});
  if(!sim?.value||sim.value.err!==null)throw Error('AUTO_SPOT_SIGNED_SIMULATION_FAILED');
  // Durable journal BEFORE the ONLY POST. Unknown outcome blocks a new trade.
  prepareStandaloneSpotJournal(order,signed.signature,encoded);
  let status:number|null=null,body:unknown=null;
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),20000);
  try{
    const resp=await fetch('https://api.jup.ag/swap/v2/execute',{
      method:'POST',signal:abort.signal,
      headers:{'Content-Type':'application/json',
        ...(process.env.JUPITER_API_KEY?{'x-api-key':process.env.JUPITER_API_KEY}:{})},
      body:JSON.stringify({signedTransaction:encoded,requestId:order.requestId}),
    });
    status=resp.status;
    try{body=await resp.json();}catch{}
  }catch{}finally{clearTimeout(timer);}
  const provider=classifyStandaloneJupiterExecuteResponse(signed,{httpStatus:status,body},
    minOutput.toString());
  markStandaloneSpotJournal(signed.signature,
    provider.kind==='provider-reported-success-unfinalized'?'submitted':'unknown',provider.reason);
  for(let i=0;i<35;i++){
    let chain:Awaited<ReturnType<typeof reconcileFinalizedStandaloneJupiterOrder>>|null=null;
    try{
      chain=request.direction==='buy'
        ?await reconcileFinalizedStandaloneJupiterOrder(conn,order,{
          signature:signed.signature,minOutputBaseUnits:minOutput.toString(),
          maxNetSolDebitLamports:(BigInt(request.inputAmountBaseUnits)+15000000n).toString()})
        :await reconcileFinalizedJupiterSell(conn,order,{
          signature:signed.signature,maxInputTokenBaseUnits:request.inputAmountBaseUnits,
          minNetSolCreditLamports:(minOutput>75000n?minOutput-75000n:1n).toString()});
    }catch{}
    if(chain?.kind==='finalized-verified'){
      markStandaloneSpotJournal(signed.signature,'finalized-verified',chain.reason);
      return signed.signature;
    }
    if(chain?.kind==='finalized-execution-failed'||
       chain?.kind==='finalized-policy-violation'){
      markStandaloneSpotJournal(signed.signature,
        chain.kind==='finalized-execution-failed'?'finalized-failed':'finalized-policy-violation',
        chain.reason);
      throw Error('AUTO_SPOT_JUPITER_FINALIZED_FAILURE_NO_RETRY_'+signed.signature);
    }
    await sleep(1600);
  }
  throw Error('AUTO_SPOT_JUPITER_UNKNOWN_NO_RETRY_'+signed.signature);
}
/**
 * One independent, explicitly authorized order. NEVER invoked by the
 * volume/holder/maker workers. Quotes are renewed immediately before signing.
 */
export async function executeAuthorizedAutoSpot(
  raw:AuthorizedSpotRequest,signer:Keypair,conn:Connection,
  deps:PreparedAutoSpotDeps={},
):Promise<{plan:AuthorizedSpotPlan;receipt:AuthorizedSpotReceipt}>{
  const request=checkRequest(raw);
  if(process.env.DRY_RUN==='true')throw Error('AUTO_SPOT_BROADCAST_UNAVAILABLE_IN_DRY_RUN');
  if(signer.publicKey.toBase58()!==request.owner)throw Error('AUTO_SPOT_SIGNER_OWNER_MISMATCH');
  const plan=await prepareAuthorizedAutoSpot(request,conn,deps);
  if(Date.now()-plan.checkedAt>20000)throw Error('AUTO_SPOT_ORDER_STALE_BEFORE_EXECUTION');
  let signature:string;
  if(plan.candidate.kind==='raydium-direct'){
    // RaydiumSwap already journals the locally signed transaction and checks
    // its receipt. Never hand an aggregator transaction to this adapter.
    let decimals:number=9;
    if(request.direction==='sell'){
      const tokenData=(await conn.getParsedAccountInfo(new PublicKey(request.tokenMint))).value?.data;
      if(!tokenData||!('parsed' in tokenData)||
        !Number.isInteger(tokenData.parsed?.info?.decimals))
        throw Error('AUTO_SPOT_TOKEN_DECIMALS_NOT_VERIFIED');
      decimals=tokenData.parsed.info.decimals as number;
      if(decimals<0||decimals>18)throw Error('AUTO_SPOT_TOKEN_DECIMALS_UNSUPPORTED');
    }
    const scale=10n**BigInt(decimals);
    const amount=units(request.inputAmountBaseUnits);
    if(amount>BigInt(Number.MAX_SAFE_INTEGER))
      throw Error('AUTO_SPOT_DIRECT_FLOAT_AMOUNT_UNREPRESENTABLE');
    const decimal=Number(amount/scale)+Number(amount%scale)/Number(scale);
    if(!Number.isFinite(decimal)||decimal<=0)throw Error('AUTO_SPOT_BAD_DIRECT_DECIMAL');
    if(toSwapBaseUnits(decimal,decimals).toString()!==amount.toString())
      throw Error('AUTO_SPOT_DIRECT_DECIMAL_PRECISION_LOSS');
    const swap=new RaydiumSwap(conn.rpcEndpoint,bs58.encode(signer.secretKey));
    signature=await swap.swap(request.direction,decimal,request.tokenMint,
      plan.candidate.pool,'CPMM',0.02);
  }else{
    signature=await submitOneJupiter(conn,signer,request,plan.candidate.order);
  }
  const receipt=await finalizedReceipt(conn,signature,request,plan.selection.chosen);
  return {plan,receipt};
}

/**
 * One-off, explicitly owner-authorized funded QA trade from the EXISTING wallet.
 * This is not a multiwallet, volume, or scheduled trading strategy.
 *
 * The private key remains in the operator's secure execution environment:
 * it must never be committed to git, printed to logs, posted to an API,
 * or stored as a workflow artifact. GitHub Actions may read it via an
 * owner-configured protected ENV secret during an owner-triggered run.
 *
 * For a live trade:
 *   QA_WALLET_BACKUP_PATH=/absolute/path/to/solana_test_wallet_PRIVATE_BACKUP.json \
 *   RPC_URL=https://solana-rpc.publicnode.com \
 *   node -r ts-node/register/transpile-only jupiterOwnerFundedQaBuy.ts --broadcast
 *
 * NOTE: Run from the repo's src/ directory with npm ci already installed.
 * No Jupiter API subscription or Render upgrade is required. An optional
 * JUPITER_API_KEY environment variable can increase throughput.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {Keypair,Connection,VersionedTransaction} from '@solana/web3.js';
import {prepareStandaloneJupiterOrder,JupiterPreparedSpotOrder} from './jupiterOrder';
import {reviewStandaloneJupiterInstructions} from './jupiterInstructionPolicy';
import {simulateStandaloneJupiterOrder} from './jupiterOrderSimulation';
import {validateWalletSignedStandaloneJupiterOrder} from './jupiterSignedOrder';
import {classifyStandaloneJupiterExecuteResponse} from './jupiterExecutionOutcome';
import {reconcileFinalizedStandaloneJupiterOrder} from './jupiterReceipt';
import {prepareStandaloneSpotJournal,markStandaloneSpotJournal} from './jupiterSpotJournal';

const WALLET='J2jT394dEdrNyM4HWdctzwv9UMcFk1ziNqsZVteEmRdb';
const BASELINE_LAST_WALLET_SIGNATURE='4DrUY7sjPAmFnxu1xpyrp5pzU4rmUFFs19Wq43BLVNVZGP32sTMtDAHZhG7WStz5yXRtBhVc83NxQ6iQDxJnKTVB';
const TOKEN='J8xJDFv4WL4JaFqWqiEwmE5NY44mYcCH7ZxjxmeJJXbU';
const SOL='So11111111111111111111111111111111111111112';
const SPEND=5000000n; // EXACTLY 0.005 SOL, never a configurable larger amount.
const MAX_NET_DEBIT=20000000n; // fee and potential token-account rent included
const RPC=process.env.RPC_URL||'https://solana-rpc.publicnode.com';
const EXECUTE='https://api.jup.ag/swap/v2/execute';
const sleep=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
const safeError=(e:unknown)=>String(e instanceof Error?e.message:e)
  .replace(/https?:\/\/\S+/g,'[provider URL hidden]')
  .slice(0,200);
function localKey():Keypair{
  const location=process.env.QA_WALLET_BACKUP_PATH;
  if(!location||!path.isAbsolute(location))
    throw Error('QA_WALLET_BACKUP_PATH_MUST_BE_AN_ABSOLUTE_LOCAL_FILE');
  const st=fs.lstatSync(location);
  if(!st.isFile()||st.isSymbolicLink()||st.size>2000)
    throw Error('QA_WALLET_BACKUP_UNEXPECTED_FILE');
  let contents:unknown;
  try{contents=JSON.parse(fs.readFileSync(location,'utf8'));}
  catch{throw Error('QA_WALLET_BACKUP_NOT_VALID_JSON');}
  if(!Array.isArray(contents)||contents.length!==64||
     !contents.every(v=>Number.isInteger(v)&&v>=0&&v<256))
    throw Error('QA_WALLET_BACKUP_FORMAT_INVALID');
  const key=Keypair.fromSecretKey(Uint8Array.from(contents));
  if(key.publicKey.toBase58()!==WALLET)throw Error('QA_WALLET_BACKUP_DOES_NOT_MATCH_FUNDED_WALLET');
  return key;
}
async function execute():Promise<void>{
  if(process.argv.slice(2).join(' ')!=='--broadcast'||
     process.env.DRY_RUN==='true')throw Error('LIVE_TRADE_REQUIRES_EXPLICIT_--broadcast_AND_NO_DRY_RUN');
  process.env.JUPITER_SPOT_PERSISTENT_JOURNAL_DIR||=
    path.join(os.homedir(),'.jupiter-spot-pilot-journal');
  const key=localKey();
  if(!/^https:\/\//.test(RPC))throw Error('HTTPS_RPC_REQUIRED');
  const conn=new Connection(RPC,{commitment:'confirmed',disableRetryOnRateLimit:true});
  const funded=await conn.getBalance(key.publicKey,'finalized');
  console.log('QA_WALLET_VERIFIED '+JSON.stringify({
    wallet:WALLET,lamports:funded,sol:funded/1e9,
    testBuy:'0.005 SOL',tokenMint:TOKEN,signerMatched:true
  }));
  if(BigInt(funded)<MAX_NET_DEBIT+10000000n)
    throw Error('QA_WALLET_BALANCE_TOO_LOW_FOR_SAFE_BUY');
  // GitHub hosted runners have new disks on each run, so a local journal
  // alone cannot prevent a second click from producing a second funded buy.
  // Fail closed if ANY wallet transaction followed the verified baseline.
  // This includes confirmed swaps, fees, funding transfers and unrelated
  // wallet activity. Rebaseline only after reviewing prior chain receipts.
  const history=await conn.getSignaturesForAddress(key.publicKey,{limit:1},'finalized');
  if(history.length!==1||history[0].signature!==BASELINE_LAST_WALLET_SIGNATURE)
    throw Error('QA_WALLET_ACTIVITY_SINCE_BASELINE_RECONCILIATION_REQUIRED');

  // New /order is always fetched shortly before signing. A stale transaction
  // from an older GitHub Actions simulation is NEVER reused.
  const request={
    inputMint:SOL,outputMint:TOKEN,inputAmountBaseUnits:SPEND.toString(),
    maxInputAmountBaseUnits:SPEND.toString(),taker:WALLET,
    slippageBps:50,maxFeeBps:200,
    excludeRouters:'jupiterz,dflow,okx' as const,
    priorityFeeLamports:50000,broadcastFeeType:'maxCap' as const,
    timeoutMs:15000,
  };
  let approved:JupiterPreparedSpotOrder|undefined;
  for(let attempt=1;attempt<=2;attempt++){
    const order=await prepareStandaloneJupiterOrder(request);
    if(order.inputMint!==SOL||order.outputMint!==TOKEN||
       order.inputAmountBaseUnits!==SPEND.toString()||
       order.feePayer!==WALLET||order.router!=='metis')
      throw Error('QA_ORDER_IDENTITY_MISMATCH');
    try{
      const reviewed=await reviewStandaloneJupiterInstructions(order,conn);
      const unsigned=await simulateStandaloneJupiterOrder(order,conn);
      if(unsigned.status!=='simulated-success')
        throw Error('QA_UNSIGNED_MAINNET_SIMULATION_FAILED');
      console.log('QA_SAFE_ORDER '+JSON.stringify({
        attempt,router:order.router,tokenOutputExpected:order.expectedOutputAmountBaseUnits,
        maxPriorityFeeLamports:reviewed.maxPriorityFeeLamports,
        txBytes:order.transactionBytes,simulatedSlot:unsigned.slot
      }));
      approved=order;break;
    }catch(e){
      const reason=e instanceof Error?e.message:'unknown';
      if(attempt===1&&(reason==='JUPITER_INSTRUCTION_UNSAFE_ATA_SETUP'||
        reason==='JUPITER_INSTRUCTION_ATA_IDENTITY')){
        // This repeats only the unsigned order construction. No replay of a signed trade.
        console.log('QA_UNSAFE_PRE_SIGN_ROUTE_REJECTED; requesting one alternate quote');
        // Jupiter keyless allows half a request per second; respect that tier too.
        await sleep(process.env.JUPITER_API_KEY?1150:2200);
        continue;
      }
      throw e;
    }
  }
  if(!approved)throw Error('QA_SAFE_ORDER_UNAVAILABLE');
  const order=approved;
  const minimum=(BigInt(order.expectedOutputAmountBaseUnits)*99n/100n);
  if(minimum<=0n)throw Error('QA_MINIMUM_OUTPUT_INVALID');
  const height=await conn.getBlockHeight('confirmed');
  if(!order.lastValidBlockHeight||height>order.lastValidBlockHeight)
    throw Error('QA_BLOCKHASH_EXPIRED_BEFORE_SIGNING');
  const tx=VersionedTransaction.deserialize(Buffer.from(order.transactionBase64,'base64'));
  // LOCAL ONLY: the secretKey is never serialized, transmitted or logged.
  tx.sign([key]);
  const signedTransactionBase64=Buffer.from(tx.serialize()).toString('base64');
  const validated=validateWalletSignedStandaloneJupiterOrder(order,signedTransactionBase64,{
    currentBlockHeight:height,maxInputAmountBaseUnits:SPEND.toString(),
    minOutputAmountBaseUnits:minimum.toString(),maxFeeBps:200,maxOrderAgeMs:30000,
  });
  const simulation=await conn.simulateTransaction(tx,{
    commitment:'confirmed',sigVerify:true,replaceRecentBlockhash:false,
  });
  if(!simulation?.value||simulation.value.err!==null)
    throw Error('QA_SIGNED_MAINNET_SIMULATION_FAILED');
  const signature=validated.signature;
  // Journal is committed to local fsynced storage BEFORE the only /execute POST.
  prepareStandaloneSpotJournal(order,signature,signedTransactionBase64);
  console.log('QA_SIGNED_TRANSACTION_RECOVERY_SIGNATURE '+signature);
  let httpStatus:number|null=null;
  let responseBody:unknown=null;
  let executeTransport:'http-response'|'network-error'|'timeout'='http-response';
  const controller=new AbortController();
  const timeout=setTimeout(()=>controller.abort(),20000);
  try{
    const response=await fetch(EXECUTE,{
      method:'POST',signal:controller.signal,
      headers:{'Content-Type':'application/json',Accept:'application/json',
        ...(process.env.JUPITER_API_KEY?{'x-api-key':process.env.JUPITER_API_KEY}:{})},
      // Jupiter's official example sends only these two required fields.
      // The optional lastValidBlockHeight is a STRING in the API schema;
      // sending a numeric height can cause HTTP 400 validation failures.
      body:JSON.stringify({signedTransaction:signedTransactionBase64,
        requestId:order.requestId}),
    });
    httpStatus=response.status;
    // Consume JSON even on non-2xx for a *numeric* provider error code.
    // Never print the body: it is untrusted and could contain credentials.
    try{responseBody=await response.json();}catch{}
  }catch {
    // Unknown outcome: do not create another transaction or submit again.
    executeTransport=controller.signal.aborted?'timeout':'network-error';
  }finally{clearTimeout(timeout);}
  const classified=classifyStandaloneJupiterExecuteResponse(validated,{
    httpStatus,body:responseBody,
  },minimum.toString());
  markStandaloneSpotJournal(signature,
    classified.kind==='provider-reported-success-unfinalized'?'submitted':'unknown',
    classified.reason);
  const rawCode=(responseBody && typeof responseBody==='object' &&
    !Array.isArray(responseBody)) ? (responseBody as Record<string,unknown>).code : null;
  const safeCode=typeof rawCode==='number' && Number.isSafeInteger(rawCode) &&
    rawCode>=-100000 && rawCode<=100000 ? rawCode : null;
  console.log('QA_JUPITER_RESPONSE '+JSON.stringify({
    signature,providerOutcome:classified.kind,
    reason:classified.reason,httpStatus,transport:executeTransport,
    providerCode:safeCode,noAutomaticRetry:true,
  }));
  for(let i=0;i<24;i++){
    try{
      const receipt=await reconcileFinalizedStandaloneJupiterOrder(conn,order,{
        signature,minOutputBaseUnits:minimum.toString(),
        maxNetSolDebitLamports:MAX_NET_DEBIT.toString(),
      });
      if(receipt.kind==='finalized-verified'){
        markStandaloneSpotJournal(signature,'finalized-verified',receipt.reason);
        console.log('QA_LIVE_BUY_FINALIZED '+JSON.stringify({
          signature,slot:receipt.finalizedSlot,
          tokenDeltaBaseUnits:receipt.tokenIncreaseBaseUnits,
          netSolDebitLamports:receipt.netSolDebitLamports,
          networkFeeLamports:receipt.networkFeeLamports,
          verifiedExactPreparedMessage:receipt.verifiedExactPreparedMessage,
          explorerUrl:'https://solscan.io/tx/'+signature,
        }));
        return;
      }
      if(receipt.kind!=='pending-or-unknown'){
        markStandaloneSpotJournal(signature,
          receipt.kind==='finalized-execution-failed'?'finalized-failed':
          'finalized-policy-violation',receipt.reason);
        throw Error('QA_FINALIZED_WITHOUT_VERIFIED_POLICY_'+receipt.reason+
          '_ORIGINAL_SIGNATURE_'+signature);
      }
    }catch(e){
      // After broadcasting, uncertain RPC outcomes still require read-only
      // reconciliation; NEVER attempt another /execute POST.
      if(String(e).includes('QA_FINALIZED_WITHOUT_VERIFIED_POLICY'))throw e;
    }
    await sleep(4000);
  }
  console.log('QA_LIVE_BUY_STATUS_UNCONFIRMED '+JSON.stringify({
    signature,explorerUrl:'https://solscan.io/tx/'+signature,
    requiresReadOnlyChainVerification:true,neverResubmit:true,
  }));
  process.exitCode=2;
}
execute().catch(e=>{
  // Never log API key, RPC credentials, private key or signed tx bytes.
  console.error('QA_LIVE_BUY_ABORTED '+safeError(e));
  process.exitCode=1;
});

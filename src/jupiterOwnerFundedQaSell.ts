/**
 * Single explicitly owner-approved QA sell of tokens from the finalized
 * 0.005 SOL Jupiter buy. Run with --broadcast only through a protected
 * signer environment. No private key bytes, signed bytes or Jupiter
 * response bodies are printed, saved to git or uploaded as artifacts.
 *
 * This intentionally does not enter the existing multi-wallet strategies.
 * No sell is attempted if wallet history or the exact acquired holdings
 * changed since the verified buy.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {Keypair,Connection,PublicKey,VersionedTransaction} from '@solana/web3.js';
import {getAssociatedTokenAddressSync,TOKEN_2022_PROGRAM_ID,unpackAccount} from '@solana/spl-token';
import {prepareStandaloneJupiterOrder} from './jupiterOrder';
import {reviewStandaloneJupiterInstructions} from './jupiterInstructionPolicy';
import {simulateStandaloneJupiterOrder} from './jupiterOrderSimulation';
import {validateWalletSignedStandaloneJupiterOrder} from './jupiterSignedOrder';
import {classifyStandaloneJupiterExecuteResponse} from './jupiterExecutionOutcome';
import {reconcileFinalizedJupiterSell} from './jupiterSpotSellReceipt';
import {prepareStandaloneSpotJournal,markStandaloneSpotJournal} from './jupiterSpotJournal';

const OWNER='J2jT394dEdrNyM4HWdctzwv9UMcFk1ziNqsZVteEmRdb';
const TOKEN='J8xJDFv4WL4JaFqWqiEwmE5NY44mYcCH7ZxjxmeJJXbU';
const SOL='So11111111111111111111111111111111111111112';
const BUY_SIGNATURE='RbXzbZkJUSVbcHxLi7xCffvY4UYwqyhRyxGAihXNHyVgAyJjXRnYdGNbmVpxKbGU59QA72rnRGNz6paobVr2YLd';
const SELL_UNITS=991880119n; // 991.880119 units at the 6-decimal mint.
const MAX_QUOTED_SOL=10000000n; // 0.01 SOL, pilot policy.
const MIN_FEE_RESERVE=1000000n;
const EXECUTE_URL='https://api.jup.ag/swap/v2/execute';
const RPC_URL=process.env.RPC_URL||'https://solana-rpc.publicnode.com';
const wait=(ms:number)=>new Promise<void>(done=>setTimeout(done,ms));
const safeError=(e:unknown)=>String(e instanceof Error?e.message:e)
  .replace(/https?:\/\/\S+/g,'[URL redacted]').slice(0,150);

function readOriginalOwnerKey():Keypair{
  const filename=process.env.QA_WALLET_BACKUP_PATH;
  if(!filename||!path.isAbsolute(filename))throw Error('SELL_LOCAL_BACKUP_PATH_REQUIRED');
  const stat=fs.lstatSync(filename);
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size>2000)
    throw Error('SELL_INVALID_BACKUP_FILE');
  let raw:unknown;
  try{raw=JSON.parse(fs.readFileSync(filename,'utf8'));}
  catch{throw Error('SELL_INVALID_BACKUP_JSON');}
  if(!Array.isArray(raw)||raw.length!==64||
     !raw.every(x=>Number.isInteger(x)&&x>=0&&x<256))
    throw Error('SELL_INVALID_BACKUP_FORMAT');
  const signer=Keypair.fromSecretKey(Uint8Array.from(raw));
  if(signer.publicKey.toBase58()!==OWNER)
    throw Error('SELL_BACKUP_MUST_MATCH_EXISTING_FUNDED_OWNER');
  return signer;
}
function sumOwnerToken(rows:any[],owner:string,mint:string):bigint{
  let amount=0n;
  for(const row of rows){
    if(row.mint===mint&&row.owner===owner){
      const a=row.uiTokenAmount?.amount;
      if(typeof a!=='string'||!/^\d+$/.test(a))
        throw Error('SELL_BUY_RECEIPT_TOKEN_AMOUNT_INVALID');
      amount+=BigInt(a);
    }
  }
  return amount;
}
async function preflight(conn:Connection,signer:Keypair):Promise<void>{
  const [balance,history,buy]=await Promise.all([
    conn.getBalance(signer.publicKey,'finalized'),
    conn.getSignaturesForAddress(signer.publicKey,{limit:1},'finalized'),
    conn.getTransaction(BUY_SIGNATURE,{commitment:'finalized',maxSupportedTransactionVersion:0}),
  ]);
  if(BigInt(balance)<MIN_FEE_RESERVE)
    throw Error('SELL_NO_FEE_RESERVE');
  if(history.length!==1||history[0].signature!==BUY_SIGNATURE||history[0].err)
    throw Error('SELL_WALLET_ACTIVITY_CHANGED_AFTER_VERIFIED_BUY');
  if(!buy?.meta||buy.meta.err||buy.version!==0||
     buy.transaction.signatures[0]!==BUY_SIGNATURE||
     buy.transaction.message.staticAccountKeys[0]?.toBase58()!==OWNER||
     !Array.isArray(buy.meta.preTokenBalances)||
     !Array.isArray(buy.meta.postTokenBalances))
    throw Error('SELL_BUY_RECEIPT_NOT_FINALIZED_OR_WRONG_WALLET');
  const bought=sumOwnerToken(buy.meta.postTokenBalances,OWNER,TOKEN)-
    sumOwnerToken(buy.meta.preTokenBalances,OWNER,TOKEN);
  if(bought!==SELL_UNITS)
    throw Error('SELL_BUY_RECEIPT_TOKEN_DELTA_MISMATCH');
  const ata=getAssociatedTokenAddressSync(
    new PublicKey(TOKEN),signer.publicKey,false,TOKEN_2022_PROGRAM_ID);
  const info=await conn.getAccountInfo(ata,'finalized');
  if(!info||!info.owner.equals(TOKEN_2022_PROGRAM_ID))
    throw Error('SELL_TOKEN_ACCOUNT_NOT_OWNED_BY_TOKEN_2022');
  const tokenAccount=unpackAccount(ata,info,TOKEN_2022_PROGRAM_ID);
  if(!tokenAccount.owner.equals(signer.publicKey)||
     tokenAccount.mint.toBase58()!==TOKEN||
     tokenAccount.amount!==SELL_UNITS)
    throw Error('SELL_TOKEN_ACCOUNT_BALANCE_OR_OWNER_CHANGED');
  console.log('QA_SELL_PREFLIGHT '+JSON.stringify({
    wallet:OWNER,solBalance:balance/1e9,
    verifiedBuySignature:BUY_SIGNATURE,exactTokenUnits:SELL_UNITS.toString(),
    tokenAccount:ata.toBase58(),tokenOwnedByOriginalWallet:true}));
}

async function main():Promise<void>{
  if(process.argv.slice(2).join(' ')!=='--broadcast'||process.env.DRY_RUN==='true')
    throw Error('SELL_REQUIRES_EXPLICIT_OWNER_BROADCAST');
  if(!RPC_URL.startsWith('https://'))throw Error('SELL_HTTPS_RPC_REQUIRED');
  process.env.JUPITER_SPOT_PERSISTENT_JOURNAL_DIR||=
    path.join(os.homedir(),'.jupiter-owner-sell-qa-journal');
  const signer=readOriginalOwnerKey();
  const conn=new Connection(RPC_URL,{commitment:'confirmed',disableRetryOnRateLimit:true});
  await preflight(conn,signer);
  const request={
    inputMint:TOKEN,outputMint:SOL,
    inputAmountBaseUnits:SELL_UNITS.toString(),
    maxInputAmountBaseUnits:SELL_UNITS.toString(),
    taker:OWNER,slippageBps:50,maxFeeBps:200,
    excludeRouters:'jupiterz,dflow,okx' as const,
    priorityFeeLamports:50000,broadcastFeeType:'maxCap' as const,
    timeoutMs:15000,
  };
  const order=await prepareStandaloneJupiterOrder(request);
  if(order.inputMint!==TOKEN||order.outputMint!==SOL||
    order.inputAmountBaseUnits!==SELL_UNITS.toString()||
    order.feePayer!==OWNER||order.router!=='metis')
    throw Error('SELL_ORDER_IDENTITY_MISMATCH');
  const expected=BigInt(order.expectedOutputAmountBaseUnits);
  if(expected<=150000n||expected>MAX_QUOTED_SOL)
    throw Error('SELL_QUOTE_OUTSIDE_PILOT_SOL_LIMIT');
  const reviewed=await reviewStandaloneJupiterInstructions(order,conn);
  if(reviewed.systemTransferLamports!=='0')
    throw Error('SELL_UNEXPECTED_NATIVE_SOL_TRANSFER');
  const simulation=await simulateStandaloneJupiterOrder(order,conn);
  if(simulation.status!=='simulated-success')
    throw Error('SELL_UNSIGNED_SIMULATION_FAILED');
  // Total actual net native SOL profit must exceed quote less 1% and up to
  // 75k lamports of bounded priority/signature/other execution costs.
  const minimum=expected*99n/100n-75000n;
  if(minimum<=0n)throw Error('SELL_NET_SOL_MINIMUM_INVALID');
  console.log('QA_SELL_SAFE_ORDER '+JSON.stringify({
    router:order.router,tokenUnits:SELL_UNITS.toString(),
    quotedGrossSolLamports:expected.toString(),
    minNetSolLamports:minimum.toString(),
    cappedPriorityLamports:reviewed.maxPriorityFeeLamports,
    instructionCount:reviewed.instructionCount,
    simulatedSlot:simulation.slot,
  }));
  const height=await conn.getBlockHeight('confirmed');
  if(!order.lastValidBlockHeight||height>order.lastValidBlockHeight)
    throw Error('SELL_QUOTED_BLOCKHASH_EXPIRED');
  const tx=VersionedTransaction.deserialize(Buffer.from(order.transactionBase64,'base64'));
  tx.sign([signer]);
  const signedBase64=Buffer.from(tx.serialize()).toString('base64');
  const signed=validateWalletSignedStandaloneJupiterOrder(order,signedBase64,{
    currentBlockHeight:height,maxInputAmountBaseUnits:SELL_UNITS.toString(),
    minOutputAmountBaseUnits:minimum.toString(),maxFeeBps:200,maxOrderAgeMs:30000,
  });
  const signedSimulation=await conn.simulateTransaction(tx,{
    commitment:'confirmed',sigVerify:true,replaceRecentBlockhash:false,
  });
  if(!signedSimulation?.value||signedSimulation.value.err!==null)
    throw Error('SELL_SIGNED_SIMULATION_FAILED');
  const signature=signed.signature;
  // Exactly one POST. If outcome is unknown, never transparently resubmit.
  prepareStandaloneSpotJournal(order,signature,signedBase64);
  console.log('QA_SELL_SIGNED_RECOVERY_SIGNATURE '+signature);
  let status:number|null=null,body:unknown=null;
  let transport='http';
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),20000);
  try{
    const resp=await fetch(EXECUTE_URL,{
      method:'POST',signal:controller.signal,
      headers:{Accept:'application/json','Content-Type':'application/json',
        ...(process.env.JUPITER_API_KEY?{'x-api-key':process.env.JUPITER_API_KEY}:{})},
      body:JSON.stringify({signedTransaction:signedBase64,requestId:order.requestId}),
    });
    status=resp.status;
    try{body=await resp.json();}catch{}
  }catch{transport=controller.signal.aborted?'timeout':'network-error';}
  finally{clearTimeout(timer);}
  const classified=classifyStandaloneJupiterExecuteResponse(signed,{
    httpStatus:status,body,
  },minimum.toString());
  markStandaloneSpotJournal(signature,
    classified.kind==='provider-reported-success-unfinalized'?'submitted':'unknown',
    classified.reason);
  const rawCode=(body&&typeof body==='object'&&!Array.isArray(body))?
    (body as Record<string,unknown>).code:null;
  const code=typeof rawCode==='number'&&Number.isSafeInteger(rawCode)&&
    rawCode>=-100000&&rawCode<=100000?rawCode:null;
  console.log('QA_SELL_JUPITER_RESPONSE '+JSON.stringify({
    signature,httpStatus:status,transport,providerOutcome:classified.kind,
    providerCode:code,noRetry:true,
  }));
  for(let i=0;i<24;i++){
    try{
      const result=await reconcileFinalizedJupiterSell(conn,order,{
        signature,maxInputTokenBaseUnits:SELL_UNITS.toString(),
        minNetSolCreditLamports:minimum.toString(),
      });
      if(result.kind==='finalized-verified'){
        const spent=-BigInt(result.tokenIncreaseBaseUnits!);
        const gained=-BigInt(result.netSolDebitLamports!);
        if(spent!==SELL_UNITS){
          markStandaloneSpotJournal(signature,'finalized-policy-violation',
            'PARTIAL_TOKEN_DEBIT_NOT_ACCEPTED');
          throw Error('SELL_FINALIZED_TOKEN_SPENT_NOT_EXACT');
        }
        markStandaloneSpotJournal(signature,'finalized-verified',result.reason);
        console.log('QA_SELL_LIVE_FINALIZED '+JSON.stringify({
          signature,slot:result.finalizedSlot,
          tokenSpentBaseUnits:spent.toString(),
          netSolCreditLamports:gained.toString(),
          networkFeeLamports:result.networkFeeLamports,
          verifiedExactPreparedMessage:result.verifiedExactPreparedMessage,
          explorerUrl:'https://solscan.io/tx/'+signature,
        }));
        return;
      }
      if(result.kind!=='pending-or-unknown'){
        markStandaloneSpotJournal(signature,
          result.kind==='finalized-execution-failed'?'finalized-failed':'finalized-policy-violation',
          result.reason);
        throw Error('SELL_FINALIZED_NON_SUCCESS_'+result.reason);
      }
    }catch(e){
      // Read errors after POST are uncertain. Keep the journal locked.
      if(String(e).includes('SELL_FINALIZED_NON_SUCCESS')||
         String(e).includes('SELL_FINALIZED_TOKEN_SPENT_NOT_EXACT'))throw e;
    }
    await wait(4000);
  }
  console.log('QA_SELL_STATUS_UNCONFIRMED '+JSON.stringify({
    signature,verifyOnly:true,neverResubmit:true,
    explorerUrl:'https://solscan.io/tx/'+signature,
  }));
  process.exitCode=2;
}
main().catch(e=>{
  console.error('QA_SELL_ABORTED '+safeError(e));
  process.exitCode=1;
});

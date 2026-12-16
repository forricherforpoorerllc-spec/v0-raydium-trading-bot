/**
 * The bot's authorized one-shot spot coordinator.
 *
 * This is the FORWARD INTEGRATION: direct Raydium CPMM, Jupiter Order
 * (one-signer Metis/DFlow), and Jupiter Build (Metis via own RPC) are all
 * eligible for each independently requested spot order. A fresh comparison
 * selects the best *eligible net* route; no venue is sticky.
 *
 * The legacy volume/holder/maker sessions remain intentionally untouched.
 * No merge or deployment is performed by importing this module.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { isFinalizedAmmV4SlippageError } from './finalizedAmmV4Slippage';
import { isFinalizedCpmmSlippageError } from './finalizedCpmmSlippage';
import { isFinalizedPumpSwapSlippageError } from './finalizedPumpSwapSlippage';
import {Connection,Keypair,PublicKey} from '@solana/web3.js';
import {
  prepareAuthorizedAutoSpot,executeAuthorizedAutoSpot,AuthorizedSpotRequest,
  AuthorizedSpotReceipt,
} from './authorizedAutoSpot';
import {
  prepareForwardOrder,prepareForwardBuild,executeForwardJupiter,
  ForwardJupiterCandidate,ForwardSpotIntent,ForwardJupiterReceipt,
} from './spotForwardAdapters';
import {
  chooseForwardSpotRoute,ForwardQuote,ForwardSelection,
} from './spotForwardRoutes';

const SOL='So11111111111111111111111111111111111111112';
const JUPITER_DISABLED=async():Promise<never>=>{
  throw Error('FORWARD_SUPERSEDED_JUPITER_V1');
};
export interface ForwardSpotPlan {
  request:AuthorizedSpotRequest;selection:ForwardSelection;selectedQuote:ForwardQuote;
  checkedAt:number;quotes:readonly ForwardQuote[];unavailable:readonly string[];
  candidate:ForwardJupiterCandidate|{venue:'raydium-direct';plan:Awaited<ReturnType<typeof prepareAuthorizedAutoSpot>>};
}
export interface ForwardSpotResult{
  plan:ForwardSpotPlan;receipt:AuthorizedSpotReceipt|ForwardJupiterReceipt;
}
function key(s:string):string{
  const k=new PublicKey(s).toBase58();
  if(k!==s)throw Error('FORWARD_NONCANONICAL_MINT');
  return k;
}
function checkedRequest(i:AuthorizedSpotRequest):AuthorizedSpotRequest{
  if(i.direction!=='buy'&&i.direction!=='sell')throw Error('FORWARD_BAD_DIRECTION');
  key(i.owner);key(i.tokenMint);
  if(i.tokenMint===SOL)throw Error('FORWARD_SOL_TO_SOL_UNSUPPORTED');
  if(typeof i.inputAmountBaseUnits!=='string'||
    !/^[1-9][0-9]*$/.test(i.inputAmountBaseUnits)||
    BigInt(i.inputAmountBaseUnits)>(1n<<64n)-1n)
    throw Error('FORWARD_BAD_INPUT');
  return {...i};
}
function toIntent(i:AuthorizedSpotRequest):ForwardSpotIntent{
  return {owner:i.owner,direction:i.direction,
    inputMint:i.direction==='buy'?SOL:i.tokenMint,
    outputMint:i.direction==='buy'?i.tokenMint:SOL,
    inputAmountBaseUnits:i.inputAmountBaseUnits};
}
function shortError(e:unknown):string{
  return String(e instanceof Error?e.message:e)
    .replace(/https?:\/\/\S+/g,'[endpoint]').slice(0,110);
}
export interface ForwardPreparationDeps{
  direct?:typeof prepareAuthorizedAutoSpot;
  order?:typeof prepareForwardOrder;
  build?:typeof prepareForwardBuild;
  now?:()=>number;
}
export async function prepareForwardSpotPlan(
  raw:AuthorizedSpotRequest,conn:Connection,deps:ForwardPreparationDeps={},
):Promise<ForwardSpotPlan>{
  const request=checkedRequest(raw),intent=toIntent(request);
  const [direct,order,build]=await Promise.allSettled([
    (deps.direct??prepareAuthorizedAutoSpot)(request,conn,{
      jupiterQuote:JUPITER_DISABLED,
    }),
    (deps.order??prepareForwardOrder)(intent,conn),
    (deps.build??prepareForwardBuild)(intent,conn),
  ]);
  const candidates=new Map<string,ForwardSpotPlan['candidate']>();
  const quotes:ForwardQuote[]=[],unavailable:string[]=[];
  if(direct.status==='fulfilled'&&direct.value.candidate.kind==='raydium-direct'){
    const chosen=direct.value.quotes.find(q=>q.venue==='raydium-direct')!;
    const q:ForwardQuote={
      venue:'raydium-direct',router:'cpmm',
      inputMint:intent.inputMint,outputMint:intent.outputMint,
      inputAmountBaseUnits:intent.inputAmountBaseUnits,
      expectedOutputBaseUnits:chosen.expectedOutputBaseUnits,
      estimatedNativeFeeLamports:chosen.estimatedNativeFeeLamports,
      observedAtMs:direct.value.checkedAt,
    };
    quotes.push(q);
    candidates.set(q.venue,{venue:'raydium-direct',plan:direct.value});
  }else unavailable.push('direct: '+shortError(direct.status==='rejected'?direct.reason:
    Error('CPMM_NOT_ELIGIBLE')));
  for(const [venue,result] of [
    ['jupiter-order',order],['jupiter-build',build],
  ] as const){
    if(result.status==='fulfilled'){
      const c=result.value;
      if(c.venue!==venue||c.intent.owner!==request.owner||
        c.intent.inputAmountBaseUnits!==request.inputAmountBaseUnits||
        c.intent.inputMint!==intent.inputMint||c.intent.outputMint!==intent.outputMint)
        throw Error('FORWARD_QUOTE_WRONG_EXECUTION_ADAPTER');
      quotes.push(c.quote);candidates.set(venue,c);
    }else unavailable.push(venue+': '+shortError(result.reason));
  }
  const now=deps.now?.()??Date.now();
  const eligible=quotes.filter(q=>{
    if(q.observedAtMs>now+500||now-q.observedAtMs>12000){
      unavailable.push(q.venue+': QUOTE_EXPIRED_BEFORE_SELECTION');return false;
    }
    return true;
  });
  const selection=chooseForwardSpotRoute(intent,eligible,{nowMs:now});
  const candidate=candidates.get(selection.venue);
  const selectedQuote=eligible.find(x=>x.venue===selection.venue);
  if(!candidate||!selectedQuote)throw Error('FORWARD_MISSING_SELECTED_ADAPTER');
  return {request,selection,selectedQuote,checkedAt:now,
    quotes:eligible,unavailable,candidate};
}
/**
 * The session runner must not resume ordinary trades using a wallet with
 * an unresolved forwarded spot signature. The session journal alone can
 * verify chain finality, but not the Jupiter-specific balance and instruction
 * policy. These durable wallet locks remain authoritative until resolved.
 */
export function requireResolvedForwardWallets(
  owners:readonly string[],persistentSessionDir:string,
):void{
  const configured=process.env.JUPITER_SPOT_PERSISTENT_JOURNAL_DIR;
  const validDir=(value:string)=>path.isAbsolute(value) &&
    !value.startsWith('/tmp') && !value.startsWith('/var/tmp') &&
    !value.includes('..');
  if(configured&&!validDir(configured))
    throw Error('FORWARD_PERSISTENT_JOURNAL_REQUIRED');
  // Dashboard sessions, independently authorized CLI orders, and explicitly
  // configured journals can use DIFFERENT persistent mounts. A wallet may
  // have an in-flight transaction in any of them. Inspect all known roots.
  const implicitSession=validDir(persistentSessionDir)?
    path.join(persistentSessionDir,'.authorized-spot-journal'):null;
  const implicitCli=path.join(os.homedir(),'.solbot-authorized-spot-journal');
  const roots=[...new Set([configured,implicitSession,
    validDir(implicitCli)?implicitCli:null]
    .filter((value):value is string=>typeof value==='string'&&value.length>0))];
  // existsSync can silently report false on a permission/I/O failure.
  // Treat ONLY ENOENT as absent; every other filesystem error stops trading.
  const statOrMissing=(file:string):fs.Stats|null=>{
    try{return fs.lstatSync(file);}
    catch(error){
      if((error as NodeJS.ErrnoException)?.code==='ENOENT')return null;
      throw Error('FORWARD_JOURNAL_UNREADABLE: '+file);
    }
  };
  const addresses=[...new Set(owners)].map(key);
  for(const root of roots){
    const stat=statOrMissing(root);
    if(!stat)continue;
    if(!stat.isDirectory()||stat.isSymbolicLink())
      throw Error('FORWARD_PERSISTENT_JOURNAL_UNSAFE');
    for(const address of addresses){
      for(const filename of ['forward-wallet-'+address+'.lock',
        'wallet-'+address+'.lock']){
        if(statOrMissing(path.join(root,filename)))
          throw Error('FORWARD_WALLET_SETTLEMENT_UNRESOLVED: '+address);
      }
    }
  }
}

/**
 * Shared wallet-wide exclusive lock while either Jupiter route or Raydium
 * executes. Unknown settlement leaves the lock in place; no automatic unlock.
 * Use the existing persistent journal mount, never /tmp.
 */
function acquireWalletLock(owner:string):()=>void{
  const root=process.env.JUPITER_SPOT_PERSISTENT_JOURNAL_DIR;
  if(!root||!path.isAbsolute(root)||root.startsWith('/tmp')||
     root.startsWith('/var/tmp')||root.includes('..'))
    throw Error('FORWARD_PERSISTENT_JOURNAL_REQUIRED');
  fs.mkdirSync(root,{recursive:true,mode:0o700});
  const stat=fs.lstatSync(root);
  if(!stat.isDirectory()||stat.isSymbolicLink())
    throw Error('FORWARD_PERSISTENT_JOURNAL_UNSAFE');
  // Respect unresolved transactions from the existing Jupiter wallet
  // interface; it uses the same shared persistent directory and a distinct
  // wallet lock that must NOT be bypassed by the forward spot CLI.
  const existingJupiterLock=path.join(root,'wallet-'+key(owner)+'.lock');
  if(fs.existsSync(existingJupiterLock))
    throw Error('FORWARD_EXISTING_JUPITER_OUTCOME_UNRESOLVED');
  const lock=path.join(root,'forward-wallet-'+key(owner)+'.lock');
  const handle=fs.openSync(lock,'wx',0o600);
  try{
    fs.writeSync(handle,JSON.stringify({owner,createdAt:new Date().toISOString(),
      resolution:'No automatic retry; reconcile original signature if interrupted'}));
    fs.fsyncSync(handle);
  }finally{fs.closeSync(handle);}
  const dir=fs.openSync(root,'r');try{fs.fsyncSync(dir);}finally{fs.closeSync(dir);}
  return ()=>{
    fs.unlinkSync(lock);
    const d=fs.openSync(root,'r');try{fs.fsyncSync(d);}finally{fs.closeSync(d);}
  };
}
/** An internal guarantee set ONLY when a signer threw before ANY network
 * submission. Unlike an unknown signature, it is safe to release wallet
 * locks so a verified migration can be re-quoted after graduation.
 */
export function noBroadcastProven(error:unknown):Error{
  const out=error instanceof Error?error:new Error(String(error));
  Object.defineProperty(out,'noBroadcastProven',{value:true,enumerable:false});
  return out;
}
function isNoBroadcastProven(error:unknown):boolean{
  return Boolean(error&&typeof error==='object'&&
    (error as {noBroadcastProven?:unknown}).noBroadcastProven===true);
}

/**
 * One owner-approved direct-venue order through the SAME shared wallet
 * lock as Jupiter/Raydium CPMM auto-routing. A failed or uncertain signed
 * operation retains the lock; only a verified finalized receipt releases it.
 */
export async function executeUnderForwardWalletLock<T>(
  owner:string,perform:()=>Promise<T>,
):Promise<T>{
  requireResolvedForwardWallets([owner],process.env.SESSION_DIR||'');
  const unlock=acquireWalletLock(owner);
  let finalized=false;
  try{
    const result=await perform();
    finalized=true;
    return result;
  }catch(error){
    // A Raydium v4 order rejected at finalized slippage is a proven
    // terminal FAILURE. Preserve its failed trade journal, but release the
    // wallet's pending-unknown lock: no trade ever filled. The caller can
    // skip this order while other wallets continue. Never unlock on timeouts,
    // missing receipts or any other failed/unrecognized status.
    if(isNoBroadcastProven(error)||isFinalizedAmmV4SlippageError(error)||
       isFinalizedCpmmSlippageError(error)||
       isFinalizedPumpSwapSlippageError(error))finalized=true;
    throw error;
  }finally{
    if(finalized)unlock();
  }
}

/**
 * Grouped Jito dispatch must acquire the SAME persistent wallet-wide locks
 * as individual Jupiter/Raydium swaps, not merely an in-memory Set.
 *
 * If acquiring one lock fails, release the locks already acquired because
 * nothing has yet been submitted. After an attempted bundle, ANY ambiguous
 * outcome retains ALL group locks for explicit original-signature recovery.
 */
export async function executeUnderForwardWalletGroupLocks<T>(
  owners:string[],perform:()=>Promise<T>,
):Promise<T>{
  if(!Array.isArray(owners)||owners.length<1||owners.length>4||
     new Set(owners).size!==owners.length)
    throw Error('FORWARD_WALLET_GROUP_INVALID');
  requireResolvedForwardWallets(owners,process.env.SESSION_DIR||'');
  const unlocks:Array<()=>void>=[];
  try{
    for(const owner of owners)unlocks.push(acquireWalletLock(owner));
  }catch(error){
    for(const unlock of unlocks.reverse())unlock();
    throw error;
  }
  let settled=false;
  try{
    const result=await perform();
    settled=true;
    return result;
  }catch(error){
    // Only a controlled signer path can attest that it failed before any
    // transport attempt. Never release group locks after an ambiguous send.
    if(isNoBroadcastProven(error))settled=true;
    throw error;
  }finally{
    if(settled)for(const unlock of unlocks.reverse())unlock();
  }
}

export async function executeForwardSpotPlan(
  plan:ForwardSpotPlan,signer:Keypair,conn:Connection,
  sessionJournalId?:string,
):Promise<ForwardSpotResult>{
  const i=checkedRequest(plan.request);
  if(sessionJournalId && !/^[a-zA-Z0-9_.-]{1,128}$/.test(sessionJournalId))
    throw Error('FORWARD_INVALID_SESSION_JOURNAL_ID');
  if(process.env.DRY_RUN==='true')throw Error('FORWARD_CANNOT_BROADCAST_IN_DRY_RUN');
  if(i.owner!==signer.publicKey.toBase58())
    throw Error('FORWARD_SIGNER_OWNER_MISMATCH');
  if(Date.now()-plan.checkedAt>12000||
     Date.now()-plan.selectedQuote.observedAtMs>12000)
    throw Error('FORWARD_PLAN_EXPIRED_NEW_APPROVAL_REQUIRED');
  if(plan.selectedQuote.venue!==plan.selection.venue||
     plan.candidate.venue!==plan.selection.venue)
    throw Error('FORWARD_CROSS_VENUE_DISPATCH_REJECTED');
  const unlock=acquireWalletLock(i.owner);
  let verified=false;
  try{
    let receipt:AuthorizedSpotReceipt|ForwardJupiterReceipt;
    if(plan.candidate.venue==='raydium-direct'){
      const original=plan.candidate.plan;
      if(original.candidate.kind!=='raydium-direct'||
        Date.now()-original.checkedAt>12000)
        throw Error('FORWARD_DIRECT_POOL_QUOTE_EXPIRED');
      // Existing audited Raydium execution obtains a fresh selection, with
      // its Metis branch deliberately disabled. The ONLY eligible adapter
      // is this same validated CPMM market for the exact original intent.
      const directQuote=original.quotes.find(q=>q.venue==='raydium-direct')!;
      const market=original.candidate;
      const exec=await executeAuthorizedAutoSpot(i,signer,conn,{
        jupiterQuote:JUPITER_DISABLED,
        directQuote:async()=>({
          market,expectedOutputBaseUnits:directQuote.expectedOutputBaseUnits,
          feeLamports:directQuote.estimatedNativeFeeLamports,
        }),
      });
      if(exec.plan.selection.chosen!=='raydium-direct')
        throw Error('FORWARD_DIRECT_DISPATCH_WRONG_ADAPTER');
      receipt=exec.receipt;
      // Direct SDK execution has its own on-chain slippage control. Also
      // enforce the exact quote the owner approved at the unified router.
      const minimum=BigInt(plan.selectedQuote.expectedOutputBaseUnits)*98n/100n;
      if(i.direction==='buy'&&BigInt(receipt.tokenDeltaBaseUnits)<minimum||
        i.direction==='sell'&&BigInt(receipt.netSolDeltaLamports)<
          minimum-55000n)
        throw Error('FORWARD_DIRECT_FINALIZED_BELOW_APPROVED_MINIMUM');
    }else receipt=await executeForwardJupiter(plan.candidate,signer,conn,sessionJournalId);
    verified=true;
    return {plan,receipt};
  }catch(error){
    // A pre-send RPC 429/expired blockhash has no submitted signature;
    // releasing only these explicitly attested no-broadcast failures keeps
    // the wallet usable. Signed or unknown outcomes keep the durable lock.
    if(isNoBroadcastProven(error))verified=true;
    throw error;
  }finally{
    if(verified)unlock();
  }
}

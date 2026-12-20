/**
 * Funded-QA-derived ONE-WALLET Jupiter Order (Metis/DFlow) and Build (Metis)
 * spot execution adapters. Eight independent SOL/USDC legs were funded-tested
 * in Stance QA run 48992749826. This adapter generalizes the original mint
 * under strict instruction, signer, spend, and finalized-receipt checks.
 *
 * JupiterZ (RFQ co-signer) and OKX are deliberately NOT executable here:
 * the successful eight-leg QA did not prove their signing protocols.
 * An uncertain signed transaction outcome must be reconciled without automatic resubmission.
 */
import {
  Connection,Keypair,PublicKey,VersionedTransaction,TransactionMessage,
  TransactionInstruction,AddressLookupTableAccount,ComputeBudgetProgram,
  SystemProgram,
} from '@solana/web3.js';
import {
  getAssociatedTokenAddressSync,TOKEN_PROGRAM_ID,TOKEN_2022_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
} from '@solana/spl-token';
import bs58 from 'bs58';
import {prepareStandaloneJupiterOrder,JupiterPreparedSpotOrder} from './jupiterOrder';
import {reviewStandaloneJupiterInstructions} from './jupiterInstructionPolicy';
import {jupiterSlippageBps} from './smartSlippage';
import {waitForJupiterGeneralApiBudget} from './jupiterApiRateGate';
import {prepareStandaloneSpotJournal,markStandaloneSpotJournal} from './jupiterSpotJournal';
import {prepareTradeJournal,markTradeJournal} from './tradeJournal';
import {sendJitoBundle} from './jito';
import type {ForwardQuote,ForwardVenue} from './spotForwardRoutes';

const SOL='So11111111111111111111111111111111111111112';
const METIS='JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4';
const DFLOW='DF1ow4tspfHX9JwWJsAb9epbkA8hmpSEAtxXy1V27QBH';
const MEMO='MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';
const NETWORK_FEE_CAP=55000n; // owner signature + up to 50k priority.
const INPUT_SOL_CAP=5000000000n; // 5 SOL, further constrained by CLI.
const MAX_NATIVE_BUY_DEBIT_OVERHEAD=9000000n; // network fee + account rent.
const U64=(1n<<64n)-1n;
const sleep=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms));
function positive(s:unknown,name:string):bigint{
  if(typeof s!=='string'||!/^[1-9][0-9]*$/.test(s))throw Error('FORWARD_INVALID_'+name);
  const n=BigInt(s);if(n>U64)throw Error('FORWARD_OVERFLOW_'+name);
  return n;
}
function canonical(s:string):string{
  if(new PublicKey(s).toBase58()!==s)throw Error('FORWARD_NONCANONICAL_ADDRESS');
  return s;
}
function sanitize(e:unknown):string {
  return String(e instanceof Error?e.message:e)
    .replace(/https?:\/\/\S+/g,'[endpoint]').slice(0,150);
}
export interface ForwardSpotIntent {
  owner:string;inputMint:string;outputMint:string;inputAmountBaseUnits:string;
  direction:'buy'|'sell';
}
export interface ForwardJupiterCandidate{
  venue:'jupiter-order'|'jupiter-build';router:'metis'|'dflow';
  intent:ForwardSpotIntent;quote:ForwardQuote;order:JupiterPreparedSpotOrder;
  checkedAt:number;
  /** Jito Build's executable minimum output, bounded before signing. */
  minOutputBaseUnits?:string;
}
export interface ForwardJupiterReceipt{
  venue:ForwardVenue;router:string;direction:'buy'|'sell';
  signature:string;slot:number;tokenDeltaBaseUnits:string;
  netSolDeltaLamports:string;feeLamports:number;explorerUrl:string;
  /** Owner SOL plus the owner's wrapped-SOL ATA when a buy closes that ATA. */
  effectiveNativeDeltaLamports?:string;
}
function checkIntent(i:ForwardSpotIntent):ForwardSpotIntent{
  if(i.direction!=='buy'&&i.direction!=='sell')throw Error('FORWARD_DIRECTION');
  canonical(i.owner);canonical(i.inputMint);canonical(i.outputMint);
  if(i.inputMint===i.outputMint||
      i.direction==='buy'&&(i.inputMint!==SOL||i.outputMint===SOL)||
      i.direction==='sell'&&(i.outputMint!==SOL||i.inputMint===SOL))
    throw Error('FORWARD_UNSUPPORTED_PAIR');
  const n=positive(i.inputAmountBaseUnits,'INPUT');
  if(i.direction==='buy'&&n>INPUT_SOL_CAP)throw Error('FORWARD_SOL_BUY_CAP');
  return {...i};
}
type TxAccountKeys=ReturnType<VersionedTransaction['message']['getAccountKeys']>;
async function resolveKeys(conn:Connection,tx:VersionedTransaction):Promise<TxAccountKeys>{
  const tables:AddressLookupTableAccount[]=[];
  for(const lookup of tx.message.addressTableLookups){
    const v=await conn.getAddressLookupTable(lookup.accountKey);
    if(!v.value||!v.value.key.equals(lookup.accountKey))
      throw Error('FORWARD_LOOKUP_TABLE_MISSING');
    tables.push(v.value);
  }
  return tx.message.getAccountKeys({addressLookupTableAccounts:tables});
}
/**
 * Reject every unexpected top-level instruction, signer, owner, wallet-native
 * transfer and token authority operation. This is the audited subset that
 * actually passed on-chain (Metis and DFlow, one wallet signer).
 */
export async function inspectForwardTransaction(
  conn:Connection,tx:VersionedTransaction,intent:ForwardSpotIntent,
  router:'metis'|'dflow',
):Promise<{priorityLamports:string;programIds:string[]}>{
  checkIntent(intent);
  const keys=await resolveKeys(conn,tx);
  if(tx.version!==0||tx.message.header.numRequiredSignatures!==1||
    tx.message.staticAccountKeys[0]?.toBase58()!==intent.owner||
    tx.signatures.length!==1||tx.serialize().length>1232||
    tx.message.compiledInstructions.length<1||
    tx.message.compiledInstructions.length>24)
    throw Error('FORWARD_SIGNER_OR_MESSAGE_SHAPE');
  const allowed=new Set([router==='metis'?METIS:DFLOW,
    ComputeBudgetProgram.programId.toBase58(),
    SystemProgram.programId.toBase58(),TOKEN_PROGRAM_ID.toBase58(),
    TOKEN_2022_PROGRAM_ID.toBase58(),
    ASSOCIATED_TOKEN_PROGRAM_ID.toBase58(),MEMO]);
  const wallet=new PublicKey(intent.owner);
  const wrappedAta=getAssociatedTokenAddressSync(new PublicKey(SOL),wallet);
  let swaps=0,swapReferencesOwner=false;
  let transfer=0n,price=0n,limit=200000n,nonCompute=0n;
  let priceSeen=false,limitSeen=false;
  const used:string[]=[];
  for(const ix of tx.message.compiledInstructions){
    const pid=keys.get(ix.programIdIndex)?.toBase58();
    if(!pid||!allowed.has(pid))throw Error('FORWARD_UNAPPROVED_PROGRAM');
    used.push(pid);
    const data=Buffer.from(ix.data);
    const key=(index:number):PublicKey=>{
      const n=ix.accountKeyIndexes[index];
      const k=n===undefined?undefined:keys.get(n);
      if(!k)throw Error('FORWARD_BAD_ACCOUNT_INDEX');
      return k;
    };
    if(pid===METIS||pid===DFLOW){
      swaps++;
      if(ix.accountKeyIndexes.some(n=>keys.get(n)?.equals(wallet)))
        swapReferencesOwner=true;
    }else if(pid===ComputeBudgetProgram.programId.toBase58()){
      if(data[0]===2&&data.length===5&&!limitSeen){
        limitSeen=true;limit=BigInt(data.readUInt32LE(1));
        if(limit<1n||limit>1400000n)throw Error('FORWARD_COMPUTE_LIMIT');
      }else if(data[0]===3&&data.length===9&&!priceSeen){
        priceSeen=true;price=data.readBigUInt64LE(1);
      }else throw Error('FORWARD_COMPUTE_INSTRUCTION');
    }else{
      nonCompute++;
      if(pid===SystemProgram.programId.toBase58()){
        if(intent.direction!=='buy'||data.length!==12||
          data.readUInt32LE(0)!==2||!key(0).equals(wallet)||
          !key(1).equals(wrappedAta))
          throw Error('FORWARD_UNAUTHORIZED_SOL_TRANSFER');
        transfer+=data.readBigUInt64LE(4);
        if(transfer>BigInt(intent.inputAmountBaseUnits))
          throw Error('FORWARD_TRANSFER_EXCEEDS_INPUT');
      }else if(pid===TOKEN_PROGRAM_ID.toBase58()||
                pid===TOKEN_2022_PROGRAM_ID.toBase58()){
        if(data.length!==1||pid!==TOKEN_PROGRAM_ID.toBase58())
          throw Error('FORWARD_UNSAFE_TOKEN_INSTRUCTION');
        if(data[0]===17){
          if(!key(0).equals(wrappedAta))throw Error('FORWARD_SYNC_NON_WSOLA');
        }else if(data[0]===9){
          if(!key(0).equals(wrappedAta)||!key(1).equals(wallet)||
             !key(2).equals(wallet))
            throw Error('FORWARD_CLOSE_NON_WSOLA');
        }else throw Error('FORWARD_UNSAFE_TOKEN_OPCODE');
      }else if(pid===ASSOCIATED_TOKEN_PROGRAM_ID.toBase58()){
        const m=key(3),owner=key(2),ata=key(1),program=key(5);
        if(!owner.equals(wallet)||!key(0).equals(wallet)||
          !program.equals(TOKEN_PROGRAM_ID)||
          ![SOL,intent.inputMint,intent.outputMint].includes(m.toBase58())||
          !ata.equals(getAssociatedTokenAddressSync(m,wallet))||
          data.length>1||(data.length===1&&data[0]!==1))
          throw Error('FORWARD_UNAUTHORIZED_ATA');
      }
    }
  }
  // The funded DFlow Order used a TWO-INSTRUCTION router envelope.
  // Metis remains exactly one swap instruction; DFlow permits its proven
  // one- or two-instruction envelope, never an arbitrary instruction chain.
  if(!swapReferencesOwner||router==='metis'&&swaps!==1||
     router==='dflow'&&(swaps<1||swaps>2))
    throw Error('FORWARD_ROUTER_INSTRUCTION_ENVELOPE_REJECTED');
  // Round UP the exact maximum possible compute priority fee.
  const effective=limitSeen?limit:
    (nonCompute+BigInt(swaps))*200000n<1400000n?
      (nonCompute+BigInt(swaps))*200000n:1400000n;
  const priority=(price*effective+999999n)/1000000n;
  if(priority>50000n)throw Error('FORWARD_NETWORK_PRIORITY_FEE_CAP');
  return {priorityLamports:priority.toString(),programIds:used};
}
function orderQuote(i:ForwardSpotIntent,out:string,fee:bigint,router:'metis'|'dflow'):ForwardQuote{
  return {venue:'jupiter-order',router,inputMint:i.inputMint,outputMint:i.outputMint,
    inputAmountBaseUnits:i.inputAmountBaseUnits,expectedOutputBaseUnits:out,
    estimatedNativeFeeLamports:(fee+5000n).toString(),observedAtMs:Date.now()};
}
export async function prepareForwardOrder(
  raw:ForwardSpotIntent,conn:Connection,
):Promise<ForwardJupiterCandidate>{
  const intent=checkIntent(raw);
  const order=await prepareStandaloneJupiterOrder({
    inputMint:intent.inputMint,outputMint:intent.outputMint,
    inputAmountBaseUnits:intent.inputAmountBaseUnits,
    maxInputAmountBaseUnits:intent.inputAmountBaseUnits,
    taker:intent.owner,slippageBps:jupiterSlippageBps()==='rtse'?undefined:jupiterSlippageBps() as number,maxFeeBps:200,
    priorityFeeLamports:30000,broadcastFeeType:'maxCap',timeoutMs:15000,
  });
  // JupiterZ and OKX still need separate funded signer-policy acceptance.
  if(order.router!=='metis'&&order.router!=='dflow')
    throw Error('FORWARD_ORDER_UNTESTED_ROUTER_'+order.router);
  if(order.feePayer!==intent.owner||order.requiredSigners.length!==1||
     order.requiredSigners[0]!==intent.owner)
    throw Error('FORWARD_ORDER_UNSUPPORTED_SIGNING');
  const tx=VersionedTransaction.deserialize(Buffer.from(order.transactionBase64,'base64'));
  const review=await inspectForwardTransaction(conn,tx,intent,order.router);
  if(order.router==='metis')await reviewStandaloneJupiterInstructions(order,conn);
  return {venue:'jupiter-order',router:order.router,intent,order,
    quote:orderQuote(intent,order.expectedOutputAmountBaseUnits,
      BigInt(review.priorityLamports),order.router),
    checkedAt:Date.now()};
}
function ixOf(raw:any):TransactionInstruction{
  if(!raw||typeof raw.programId!=='string'||typeof raw.data!=='string'||
     !Array.isArray(raw.accounts))throw Error('FORWARD_BUILD_BAD_INSTRUCTION');
  const bytes=Buffer.from(raw.data,'base64');
  if(bytes.toString('base64')!==raw.data)throw Error('FORWARD_BUILD_DATA_ENCODING');
  const keys=raw.accounts.map((a:any)=>{
    if(!a||typeof a.pubkey!=='string')throw Error('FORWARD_BUILD_BAD_ACCOUNT');
    return {pubkey:new PublicKey(a.pubkey),isSigner:a.isSigner===true,
      isWritable:a.isWritable===true};
  });
  return new TransactionInstruction({programId:new PublicKey(raw.programId),
    keys,data:bytes});
}
async function buildTables(raw:any,conn:Connection):Promise<AddressLookupTableAccount[]>{
  if(raw===null||raw===undefined)return [];
  if(typeof raw!=='object'||Array.isArray(raw)||
     Object.keys(raw).length>8)throw Error('FORWARD_BUILD_LOOKUP_FORMAT');
  const result:AddressLookupTableAccount[]=[];
  for(const [id,addresses] of Object.entries(raw)){
    if(!Array.isArray(addresses)||addresses.length>256)
      throw Error('FORWARD_BUILD_LOOKUP_ACCOUNTS');
    const key=new PublicKey(id),v=await conn.getAddressLookupTable(key);
    if(!v.value||v.value.state.addresses.length<addresses.length||
       addresses.some((a,index)=>v.value!.state.addresses[index].toBase58()!==a))
      throw Error('FORWARD_BUILD_UNVERIFIED_LOOKUP_TABLE');
    result.push(v.value);
  }
  return result;
}
async function getBuildJson(i:ForwardSpotIntent,forJitoBundle=false):Promise<any>{
  await waitForJupiterGeneralApiBudget();
  const query=new URLSearchParams({inputMint:i.inputMint,outputMint:i.outputMint,
    amount:i.inputAmountBaseUnits,taker:i.owner,slippageBps:String(jupiterSlippageBps()),
    // Jupiter can also issue v1 transactions; this signer requires v0.
    transactionVersion:'0'});
  // The official v2 Build API excludes bundle-incompatible DEX routes.
  if(forJitoBundle)query.set('forJitoBundle','true');
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),15000);
  try{
    const resp=await fetch('https://api.jup.ag/swap/v2/build?'+query.toString(),{
      signal:abort.signal,
      headers:{Accept:'application/json',...(process.env.JUPITER_API_KEY?
        {'x-api-key':process.env.JUPITER_API_KEY}:{})},
    });
    if(!resp.ok)throw Error('FORWARD_BUILD_HTTP_'+resp.status);
    return await resp.json();
  }catch(e){throw Error('FORWARD_BUILD_REQUEST_FAILED_'+sanitize(e));}
  finally{clearTimeout(timer);}
}
export async function prepareForwardBuild(
  raw:ForwardSpotIntent,conn:Connection,
  options:{forJitoBundle?:boolean}={},
):Promise<ForwardJupiterCandidate>{
  const intent=checkIntent(raw);
  if(options.forJitoBundle!==undefined&&typeof options.forJitoBundle!=='boolean')
    throw Error('FORWARD_BUILD_INVALID_JITO_COMPATIBILITY');
  const b=await getBuildJson(intent,options.forJitoBundle===true);
  if(!b||b.inputMint!==intent.inputMint||b.outputMint!==intent.outputMint||
    String(b.inAmount)!==intent.inputAmountBaseUnits||!b.swapInstruction||
    b.swapInstruction.programId!==METIS)
    throw Error('FORWARD_BUILD_INTENT_MISMATCH');
  const expected=positive(String(b.outAmount),'BUILD_OUTPUT');
  // Jito's on-chain Build slippage can be wider than the old hard-coded 2%
  // finalized-receipt tolerance. A VALID landed swap must not be mislabeled
  // unresolved simply because RTSE chose 3-6% for that market.
  // Prefer the exact /build minimum, never less than the existing 6% cap.
  const lowestProtectedOutput=(expected*94n)/100n;
  const jitoMinOutput=options.forJitoBundle===true
    ?b.otherAmountThreshold===undefined?lowestProtectedOutput:
      positive(String(b.otherAmountThreshold),'BUILD_MIN_OUTPUT')
    :undefined;
  if(jitoMinOutput!==undefined && (
    jitoMinOutput>expected || jitoMinOutput<lowestProtectedOutput))
    throw Error('FORWARD_JITO_BUILD_OUTPUT_FLOOR_OUTSIDE_SIX_PERCENT_CAP');
  if(b.tipInstruction)throw Error('FORWARD_BUILD_UNEXPECTED_TIP');
  if(b.transactionVersion!=null&&String(b.transactionVersion)!=='0')
    throw Error('FORWARD_BUILD_VERSION');
  const lists=['setupInstructions','otherInstructions','computeBudgetInstructions'];
  for(const name of lists)
    if(b[name]!==undefined&&!Array.isArray(b[name]))
      throw Error('FORWARD_BUILD_INVALID_'+name);
  const setup=(b.setupInstructions||[]).map(ixOf);
  const others=(b.otherInstructions||[]).map(ixOf);
  const cleanup=b.cleanupInstruction?[ixOf(b.cleanupInstruction)]:[];
  const compute=(b.computeBudgetInstructions||[]).map(ixOf);
  const swap=ixOf(b.swapInstruction);
  const steps=[...setup,swap,...cleanup,...others];
  if(steps.length>23)throw Error('FORWARD_BUILD_TOO_MANY_INSTRUCTIONS');
  // The Build API may supply a compute PRICE, but never a second CU limit
  // or arbitrary compute opcodes. We derive the CU limit from simulation.
  if(compute.length>1||compute.some(x=>!x.programId.equals(ComputeBudgetProgram.programId)||
    x.data.length!==9||x.data[0]!==3))
    throw Error('FORWARD_BUILD_COMPUTE_POLICY');
  const tables=await buildTables(b.addressesByLookupTableAddress,conn);
  const payer=new PublicKey(intent.owner);
  const make=(units:number,hash:string)=>new VersionedTransaction(
    new TransactionMessage({payerKey:payer,recentBlockhash:hash,
      instructions:[ComputeBudgetProgram.setComputeUnitLimit({units}),
        ...compute,...steps]}).compileToV0Message(tables));
  const hash=await conn.getLatestBlockhash('confirmed');
  const pre=make(1400000,hash.blockhash);
  if(pre.serialize().length>1232)throw Error('FORWARD_BUILD_BYTES_CAP');
  await inspectForwardTransaction(conn,pre,intent,'metis');
  const unsigned=await conn.simulateTransaction(pre,{
    commitment:'confirmed',replaceRecentBlockhash:false,sigVerify:false});
  if(!unsigned?.value||unsigned.value.err!==null)
    throw Error('FORWARD_BUILD_UNSIGNED_PREFLIGHT_FAILED');
  const consumed=unsigned.value.unitsConsumed;
  const limit=Math.min(1400000,Math.max(120000,
    Math.ceil((Number.isSafeInteger(consumed)?consumed:1000000)*1.2)));
  const updatedHash=await conn.getLatestBlockhash('confirmed');
  const tx=make(limit,updatedHash.blockhash);
  if(tx.serialize().length>1232)throw Error('FORWARD_BUILD_FINAL_BYTES_CAP');
  const reviewed=await inspectForwardTransaction(conn,tx,intent,'metis');
  const checked=await conn.simulateTransaction(tx,{
    commitment:'confirmed',replaceRecentBlockhash:false,sigVerify:false});
  if(!checked.value||checked.value.err!==null)
    throw Error('FORWARD_BUILD_CURRENT_HASH_SIMULATION_FAILED');
  const order:JupiterPreparedSpotOrder={
    source:'jupiter-v2-unexecuted-order',
    inputMint:intent.inputMint,outputMint:intent.outputMint,
    taker:intent.owner,feePayer:intent.owner,
    inputAmountBaseUnits:intent.inputAmountBaseUnits,
    expectedOutputAmountBaseUnits:expected.toString(),quotedFeeBps:0,
    router:'metis',requestId:'build-'+Date.now().toString(36),
    transactionBase64:Buffer.from(tx.serialize()).toString('base64'),
    transactionBytes:tx.serialize().length,messageVersion:'v0',
    requiredSigners:[intent.owner],lastValidBlockHeight:updatedHash.lastValidBlockHeight,
    expiresAt:null,fetchedAt:new Date().toISOString(),
    readyForAutomaticExecution:false,signed:false,broadcast:false,
  };
  const quote:ForwardQuote={venue:'jupiter-build',router:'metis',
    inputMint:intent.inputMint,outputMint:intent.outputMint,
    inputAmountBaseUnits:intent.inputAmountBaseUnits,
    expectedOutputBaseUnits:expected.toString(),
    estimatedNativeFeeLamports:(BigInt(reviewed.priorityLamports)+5000n).toString(),
    observedAtMs:Date.now()};
  return {venue:'jupiter-build',router:'metis',intent,order,quote,
    checkedAt:Date.now(),
    ...(jitoMinOutput===undefined?{}:{minOutputBaseUnits:jitoMinOutput.toString()})};
}
function ownedTotal(rows:any[]|null|undefined,mint:string,owner:string):bigint{
  let count=0n;const seen=new Set<number>();
  for(const r of rows||[]){
    if(r.mint!==mint)continue;
    if(r.owner==null)throw Error('FORWARD_RECEIPT_OWNER_UNKNOWN');
    if(r.owner!==owner)continue;
    if(seen.has(r.accountIndex))throw Error('FORWARD_RECEIPT_DUPLICATE_ACCOUNT');
    seen.add(r.accountIndex);
    const v=r.uiTokenAmount?.amount;
    if(typeof v!=='string'||!/^(0|[1-9][0-9]*)$/.test(v))
      throw Error('FORWARD_RECEIPT_BAD_TOKEN_AMOUNT');
    count+=BigInt(v);
  }
  return count;
}
/** A Jupiter buy may close a pre-existing WSOL ATA and refund its rent and
 * unused WSOL. The owner's SOL balance then rises even though the exact
 * approved input was transferred and spent. Admit that case only when the
 * finalized signed message proves the input transfer and authorized close,
 * and the combined native balances prove the full input debit. */
function verifiedNativeBuyDelta(
  r:NonNullable<Awaited<ReturnType<Connection['getTransaction']>>>,
  owner:string,input:bigint,solDelta:bigint,
):bigint{
  if(solDelta<=-input)return solDelta;
  if(solDelta<=0n||!r.meta)throw Error('FORWARD_BUY_WSOLA_CREDIT_NOT_PROVEN');
  const message=r.transaction.message;
  const ownerIndex=message.staticAccountKeys.findIndex(k=>k.toBase58()===owner);
  const wrapped=getAssociatedTokenAddressSync(new PublicKey(SOL),new PublicKey(owner));
  const wrappedIndex=message.staticAccountKeys.findIndex(k=>k.equals(wrapped));
  if(ownerIndex!==0||wrappedIndex<0||wrappedIndex>=r.meta.preBalances.length)
    throw Error('FORWARD_BUY_WSOLA_ACCOUNT_NOT_PROVEN');
  const before=(r.meta.preTokenBalances||[]).filter(row=>
    row.accountIndex===wrappedIndex&&row.owner===owner&&row.mint===SOL);
  const after=(r.meta.postTokenBalances||[]).filter(row=>
    row.accountIndex===wrappedIndex&&row.owner===owner&&row.mint===SOL);
  const initial=BigInt(r.meta.preBalances[wrappedIndex]);
  if(before.length!==1||after.length!==0||initial<=0n||
     BigInt(r.meta.postBalances[wrappedIndex])!==0n||
     !/^(0|[1-9][0-9]*)$/.test(before[0].uiTokenAmount?.amount||'')||
     initial<BigInt(before[0].uiTokenAmount.amount))
    throw Error('FORWARD_BUY_WSOLA_CLOSURE_NOT_PROVEN');
  let exactInput=false,close=false;
  for(const ix of message.compiledInstructions){
    const program=message.staticAccountKeys[ix.programIdIndex];
    const data=Buffer.from(ix.data),keys=ix.accountKeyIndexes;
    if(program?.equals(SystemProgram.programId)&&data.length===12&&
       data.readUInt32LE(0)===2&&keys[0]===ownerIndex&&
       keys[1]===wrappedIndex&&data.readBigUInt64LE(4)===input)
      exactInput=true;
    if(program?.equals(TOKEN_PROGRAM_ID)&&data.length===1&&data[0]===9&&
       keys[0]===wrappedIndex&&keys[1]===ownerIndex&&keys[2]===ownerIndex)
      close=true;
  }
  if(!exactInput||!close)throw Error('FORWARD_BUY_WSOLA_INSTRUCTIONS_NOT_PROVEN');
  return solDelta-initial;
}
async function settleForwardJupiter(
  conn:Connection,candidate:ForwardJupiterCandidate,signature:string,
  signedMessage:Buffer,
):Promise<ForwardJupiterReceipt>{
  const i=candidate.intent;
  for(let attempt=0;attempt<35;attempt++){
    let r:Awaited<ReturnType<Connection['getTransaction']>>|null=null;
    try{r=await conn.getTransaction(signature,{
      commitment:'finalized',maxSupportedTransactionVersion:0});}catch{}
    if(r){
      if(!r.meta||r.meta.err||r.transaction.signatures[0]!==signature||
        !Buffer.from(r.transaction.message.serialize()).equals(signedMessage)||
        r.transaction.message.staticAccountKeys[0]?.toBase58()!==i.owner)
        throw Error('FORWARD_FINALIZED_IDENTITY_OR_STATUS_INVALID_'+signature);
      const ownerIndex=r.transaction.message.staticAccountKeys.findIndex(x=>
        x.toBase58()===i.owner);
      if(ownerIndex<0)throw Error('FORWARD_FINALIZED_WALLET_NOT_FOUND');
      const solDelta=BigInt(r.meta.postBalances[ownerIndex])-
        BigInt(r.meta.preBalances[ownerIndex]);
      const mint=i.direction==='buy'?i.outputMint:i.inputMint;
      const tokenDelta=ownedTotal(r.meta.postTokenBalances,mint,i.owner)-
        ownedTotal(r.meta.preTokenBalances,mint,i.owner);
      const expected=BigInt(candidate.quote.expectedOutputBaseUnits);
      // Only explicit Jito Build candidates may use the bounded, quoted
      // RTSE minimum. All existing standard and Order receipts retain their
      // previous 2% floor; no routing or non-Jito policy is changed.
      const min=candidate.minOutputBaseUnits===undefined
        ?(expected*98n)/100n:positive(candidate.minOutputBaseUnits,'MIN_OUTPUT');
      if(min>expected||candidate.minOutputBaseUnits!==undefined&&
         min<(expected*94n)/100n)
        throw Error('FORWARD_JITO_RECEIPT_OUTPUT_FLOOR_INVALID');
      if(!Number.isSafeInteger(r.meta.fee)||r.meta.fee<0||
        BigInt(r.meta.fee)>NETWORK_FEE_CAP)
        throw Error('FORWARD_FINALIZED_FEE_CAP_'+signature);
      if(i.direction==='buy'){
        let effective:bigint;
        try{effective=verifiedNativeBuyDelta(r,i.owner,
          BigInt(i.inputAmountBaseUnits),solDelta);}catch{
          throw Error('FORWARD_FINALIZED_BUY_BALANCE_POLICY_'+signature);
        }
        if(tokenDelta<min||effective> -BigInt(i.inputAmountBaseUnits)||
          -effective>BigInt(i.inputAmountBaseUnits)+MAX_NATIVE_BUY_DEBIT_OVERHEAD)
          throw Error('FORWARD_FINALIZED_BUY_BALANCE_POLICY_'+signature);
        return {venue:candidate.venue,router:candidate.router,direction:i.direction,
          signature,slot:r.slot,tokenDeltaBaseUnits:tokenDelta.toString(),
          netSolDeltaLamports:solDelta.toString(),feeLamports:r.meta.fee,
          effectiveNativeDeltaLamports:effective.toString(),
          explorerUrl:'https://solscan.io/tx/'+signature};
      }else if(tokenDelta!== -BigInt(i.inputAmountBaseUnits)||
        solDelta<min-NETWORK_FEE_CAP||solDelta<=0n)
        throw Error('FORWARD_FINALIZED_SELL_BALANCE_POLICY_'+signature);
      return {venue:candidate.venue,router:candidate.router,direction:i.direction,
        signature,slot:r.slot,tokenDeltaBaseUnits:tokenDelta.toString(),
        netSolDeltaLamports:solDelta.toString(),feeLamports:r.meta.fee,
        explorerUrl:'https://solscan.io/tx/'+signature};
    }
    await sleep(1600);
  }
  throw Error('FORWARD_UNKNOWN_FINALITY_NO_RESUBMISSION_'+signature);
}
/**
 * An independently inspected, signed and simulated Jupiter Build leg.
 * Preparing it cannot broadcast. A multi-wallet Jito bundle may include at
 * most four such legs; the ADMIN signer funds the single bundle tip.
 */
export interface PreparedForwardJitoBuild {
  candidate: ForwardJupiterCandidate
  transaction: VersionedTransaction
  signature: string
  signedMessage: Buffer
  signedTransactionBase64: string
}

export async function signForwardJitoBuild(
  candidate: ForwardJupiterCandidate, signer: Keypair, conn: Connection,
): Promise<PreparedForwardJitoBuild> {
  const intent=checkIntent(candidate.intent);
  if(candidate.venue!=='jupiter-build'||candidate.router!=='metis'||
     candidate.order.taker!==intent.owner||
     signer.publicKey.toBase58()!==intent.owner||
     candidate.order.inputMint!==intent.inputMint||
     candidate.order.outputMint!==intent.outputMint||
     candidate.order.inputAmountBaseUnits!==intent.inputAmountBaseUnits)
    throw Error('FORWARD_JITO_GROUP_CANDIDATE_IDENTITY_MISMATCH');
  if(Date.now()-candidate.checkedAt>9500||candidate.checkedAt>Date.now()+500)
    throw Error('FORWARD_JITO_GROUP_QUOTE_EXPIRED');
  const tx=VersionedTransaction.deserialize(Buffer.from(candidate.order.transactionBase64,'base64'));
  await inspectForwardTransaction(conn,tx,intent,'metis');
  const valid=await conn.isBlockhashValid(tx.message.recentBlockhash,{commitment:'confirmed'});
  if(!valid.value)throw Error('FORWARD_JITO_GROUP_STALE_BLOCKHASH_NO_SEND');
  tx.sign([signer]);
  if(tx.message.header.numRequiredSignatures!==1||
     !tx.message.staticAccountKeys[0].equals(signer.publicKey))
    throw Error('FORWARD_JITO_GROUP_WRONG_SIGNING_ENVELOPE');
  const signature=bs58.encode(Buffer.from(tx.signatures[0]));
  const checked=await conn.simulateTransaction(tx,{
    commitment:'confirmed',sigVerify:true,replaceRecentBlockhash:false,
  });
  if(!checked.value||checked.value.err!==null)
    throw Error('FORWARD_JITO_GROUP_SIGNED_SIMULATION_FAILED');
  return {candidate,transaction:tx,signature,
    signedMessage:Buffer.from(tx.message.serialize()),
    signedTransactionBase64:Buffer.from(tx.serialize()).toString('base64')};
}

/** Fail closed: crash after durable reservation must not permit a second swap. */
export function reserveForwardJitoBuild(prepared: PreparedForwardJitoBuild): void {
  prepareStandaloneSpotJournal(
    prepared.candidate.order,prepared.signature,prepared.signedTransactionBase64,
  );
}

export function markForwardJitoBuildUnknown(
  prepared: PreparedForwardJitoBuild,reason: string,
): void {
  markStandaloneSpotJournal(prepared.signature,'unknown',sanitize(reason));
}

/** Verify exact finalized swap message and balances before releasing its lock. */
export async function finalizeForwardJitoBuild(
  prepared: PreparedForwardJitoBuild,conn: Connection,
): Promise<ForwardJupiterReceipt> {
  try {
    const receipt=await settleForwardJupiter(conn,prepared.candidate,
      prepared.signature,prepared.signedMessage);
    if(receipt.signature!==prepared.signature)
      throw Error('FORWARD_JITO_GROUP_FINAL_RECEIPT_SIGNATURE_MISMATCH');
    markStandaloneSpotJournal(prepared.signature,'finalized-verified',
      'EXACT_BUNDLED_MESSAGE_AND_BALANCES_MATCH');
    return receipt;
  }catch(error){
    // Keep wallet locked until its original signed transaction is reconciled.
    try { markForwardJitoBuildUnknown(prepared,sanitize(error)); } catch {}
    throw error;
  }
}

export async function executeForwardJupiter(
  candidate:ForwardJupiterCandidate,signer:Keypair,conn:Connection,
  sessionJournalId?:string,
  transport:'standard'|'jito'='standard',
):Promise<ForwardJupiterReceipt>{
  const i=checkIntent(candidate.intent);
  // Only Jupiter Build provides independently executable Metis transactions.
  // Jupiter Order can require provider-side execution, including RFQ.
  if(transport!=='standard'&&transport!=='jito')
    throw Error('FORWARD_UNSUPPORTED_SUBMISSION_TRANSPORT');
  if(transport==='jito'&&(candidate.venue!=='jupiter-build'||candidate.router!=='metis'))
    throw Error('FORWARD_JITO_REQUIRES_INDEPENDENT_METIS_BUILD');
  if(process.env.DRY_RUN==='true')throw Error('FORWARD_REAL_EXECUTION_DISABLED');
  if(signer.publicKey.toBase58()!==i.owner||
    candidate.order.taker!==i.owner||
    candidate.order.inputMint!==i.inputMint||
    candidate.order.outputMint!==i.outputMint||
    candidate.order.inputAmountBaseUnits!==i.inputAmountBaseUnits)
    throw Error('FORWARD_CANDIDATE_OWNER_OR_INTENT_MISMATCH');
  if(Date.now()-candidate.checkedAt>15000)
    throw Error('FORWARD_CANDIDATE_EXPIRED_REQUOTE_AND_REAUTHORIZE');
  const tx=VersionedTransaction.deserialize(Buffer.from(
    candidate.order.transactionBase64,'base64'));
  // Everything in this block is inspection or simulation only. A 429 (or
  // expired quote) here proves that no network submission occurred. Mark it
  // as such so the wallet's persistent lock can be released and the caller
  // can safely request a fresh quote instead of becoming permanently stuck.
  // NEVER apply this marker to errors after journal reservation / send.
  try {
    await inspectForwardTransaction(conn,tx,i,candidate.router);
    if(candidate.venue==='jupiter-order'&&candidate.router==='metis')
      await reviewStandaloneJupiterInstructions(candidate.order,conn);
    if(candidate.venue==='jupiter-build'&&candidate.router!=='metis')
      throw Error('FORWARD_BUILD_ROUTER_IDENTITY');
    const valid=await conn.isBlockhashValid(tx.message.recentBlockhash,{commitment:'confirmed'});
    if(!valid.value)throw Error('FORWARD_ORDER_STALE_BLOCKHASH_NO_SEND');
    tx.sign([signer]);
    if(tx.message.header.numRequiredSignatures!==1||
      !tx.message.staticAccountKeys[0].equals(signer.publicKey))
      throw Error('FORWARD_WRONG_SIGNING_ENVELOPE');
    const checked=await conn.simulateTransaction(tx,{
      commitment:'confirmed',sigVerify:true,replaceRecentBlockhash:false});
    if(!checked.value||checked.value.err!==null)
      throw Error('FORWARD_SIGNED_SIMULATION_FAILED');
  } catch (error) {
    const failure=error instanceof Error?error:new Error(String(error));
    Object.defineProperty(failure,'noBroadcastProven',{value:true,enumerable:false});
    throw failure;
  }
  const signature=bs58.encode(Buffer.from(tx.signatures[0]));
  const signedBytes=Buffer.from(tx.serialize());
  const signedMessage=Buffer.from(tx.message.serialize());
  prepareStandaloneSpotJournal(candidate.order,signature,signedBytes.toString('base64'));
  // For trades entered through the bot session, record the identical signed
  // transaction in its own durable restart journal BEFORE any network send.
  // The standalone journal remains the wallet-wide replay lock.
  // The Jito bundle submitter journals both swap and tip with a shared
  // bundle key; never create a conflicting standalone swap journal entry.
  if(sessionJournalId&&transport!=='jito')
    prepareTradeJournal(tx,signature,'swap',sessionJournalId);
  let reason='SUBMISSION_UNKNOWN';
  let rpcErrorDetail:string|undefined;
  if(transport==='jito'){
    try{
      // One independently authorized signed Jupiter Build transaction plus
      // one independently funded Jito tip. No coordinated wallet batches.
      const result=await sendJitoBundle([tx],conn,signer,undefined,sessionJournalId);
      if(result.status!=='landed'||result.signatures?.length!==1||
         result.signatures[0]!==signature)
        throw Error('FORWARD_JITO_BUNDLE_NOT_VERIFIED_'+result.status);
      reason='JITO_BUNDLE_FINALIZED';
    }catch(error){
      // Never send this signed message through RPC or Jupiter after any Jito
      // submission error. Persistent standalone and Jito locks remain.
      markStandaloneSpotJournal(signature,'unknown',sanitize(error));
      throw Error('FORWARD_JITO_OUTCOME_UNRESOLVED_'+signature+': '+sanitize(error));
    }
  }else if(candidate.venue==='jupiter-order'){
    const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),20000);
    try{
      const response=await fetch('https://api.jup.ag/swap/v2/execute',{
        method:'POST',signal:abort.signal,
        headers:{'Content-Type':'application/json',
          ...(process.env.JUPITER_API_KEY?{'x-api-key':process.env.JUPITER_API_KEY}:{})},
        body:JSON.stringify({signedTransaction:signedBytes.toString('base64'),
          requestId:candidate.order.requestId}),
      });
      const v:any=await response.json().catch(()=>null);
      if(v?.signature===signature&&v?.status==='Success')
        reason='JUPITER_PROVIDER_REPORTED_SUCCESS';
      else reason='JUPITER_PROVIDER_STATUS_UNKNOWN';
    }catch{reason='JUPITER_EXECUTE_OUTCOME_UNKNOWN';}
    finally{clearTimeout(timer);}
  }else{
    try{
      // This exact signed message already passed explicit sigVerify:true
      // simulation above. RPC preflight can fail on a different bank slot,
      // and maxRetries:0 can silently drop a transaction before the leader.
      // Let the RPC rebroadcast this SAME signature (never re-sign/requote).
      // Solana executes a signature at most once; the durable journal retains
      // the original signature if finality remains uncertain.
      const returned=await conn.sendRawTransaction(signedBytes,{
        maxRetries:8,skipPreflight:true,preflightCommitment:'confirmed'});
      reason=returned===signature?'RPC_ACKNOWLEDGED':
        'RPC_DIFFERENT_SIGNATURE_UNKNOWN';
    }catch(error){
      // Do not re-sign. Preserve the failure reason alongside the original
      // signature; it may have reached the network despite this exception.
      rpcErrorDetail='RPC_SUBMISSION_ERROR_'+sanitize(error);
      reason='RPC_SUBMISSION_OUTCOME_UNKNOWN';
    }
  }
  const submissionUnknown=reason.endsWith('UNKNOWN');
  markStandaloneSpotJournal(signature,submissionUnknown?'unknown':'submitted',rpcErrorDetail??reason);
  if(sessionJournalId&&transport!=='jito')
    markTradeJournal(signature,submissionUnknown?'unknown':'submitted',sessionJournalId,rpcErrorDetail??reason);
  let receipt:ForwardJupiterReceipt;
  try{
    receipt=await settleForwardJupiter(conn,candidate,signature,signedMessage);
  }catch(error){
    // Keep both replay locks unresolved if finality or receipt policy failed.
    // Never construct a second signed transaction on this branch.
    if(!String(error).includes('UNKNOWN_FINALITY'))
      markStandaloneSpotJournal(signature,'unknown',sanitize(error));
    if(sessionJournalId&&transport!=='jito')markTradeJournal(signature,'unknown',sessionJournalId,
      'Jupiter settlement unresolved: '+sanitize(error));
    throw error;
  }
  // Once the exact finalized message and balance policy pass, persist the
  // bot session terminal record BEFORE unlocking the standalone spot wallet.
  // A disk error cannot accidentally turn a verified wallet into a retryable
  // one, and cannot downgrade a terminal record inside the catch block.
  if(sessionJournalId&&transport!=='jito')markTradeJournal(signature,'confirmed',sessionJournalId,
    'Finalized Jupiter receipt; exact signed message and balances',receipt.slot);
  markStandaloneSpotJournal(signature,'finalized-verified','EXACT_MESSAGE_AND_BALANCES_MATCH');
  return receipt;
}

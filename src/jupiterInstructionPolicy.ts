/**
 * Restrictive standalone Jupiter v0 instruction policy.
 * An order signed by a wallet is not inherently safe to execute.
 *
 * Only accepts single-signer Metis swaps through the audited Jupiter
 * aggregator, narrowly scoped account setup, WSOL wrapping/closing and
 * bounded compute fees. Other routers and unknown instructions FAIL CLOSED.
 * Loaded address table entries are read from Solana RPC before review.
 *
 * This review is a top-level instruction boundary, NOT a proof of arbitrary
 * CPI behaviour or a guarantee of economic execution. Final balance checks
 * and wallet consent remain mandatory.
 */
import {
  Connection, PublicKey, VersionedTransaction, SystemProgram,
  ComputeBudgetProgram,
} from '@solana/web3.js';
import {
  ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token';
import type { JupiterPreparedSpotOrder } from './jupiterOrder';

const JUPITER_METIS='JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4';
const SOL_MINT='So11111111111111111111111111111111111111112';
const MAX_TX_BYTES=1232;
export interface JupiterInstructionReview {
  passed:true;
  programIds:string[];
  instructionCount:number;
  lookupTables:number;
  systemTransferLamports:string;
  maxComputePriceMicroLamports:string;
  maxComputeUnits:number;
  maxPriorityFeeLamports:string;
  approvalGranted:false;
  signed:false;
  broadcast:false;
}
type Reader=Pick<Connection,'getAddressLookupTable'>;
function fail(code:string):never {throw Error('JUPITER_INSTRUCTION_'+code);}
function canonical(s:string):string {try {
  const key=new PublicKey(s).toBase58();
  if(s!==key)fail('INVALID_PUBKEY');
  return key;
} catch {return fail('INVALID_PUBKEY');}}
function readU64(data:Buffer,offset:number):bigint {
  if(data.length<offset+8)fail('TRUNCATED_U64');
  return data.readBigUInt64LE(offset);
}

export async function reviewStandaloneJupiterInstructions(
  order:JupiterPreparedSpotOrder,
  rpc:Reader,
):Promise<JupiterInstructionReview> {
  if (!order || order.source!=='jupiter-v2-unexecuted-order' ||
      order.readyForAutomaticExecution!==false || order.signed!==false ||
      order.broadcast!==false || order.messageVersion!=='v0' ||
      order.router!=='metis') fail('ROUTER_NOT_APPROVED');
  const payer=canonical(order.taker);
  if(order.feePayer!==payer || order.requiredSigners.length!==1 ||
     order.requiredSigners[0]!==payer) fail('UNSUPPORTED_SIGNERS');
  const raw=Buffer.from(order.transactionBase64,'base64');
  if(raw.length<80||raw.length>MAX_TX_BYTES ||
     raw.length!==order.transactionBytes ||
     raw.toString('base64')!==order.transactionBase64) fail('TRANSACTION_ENCODING');
  let tx:VersionedTransaction;
  try {tx=VersionedTransaction.deserialize(raw);}catch {return fail('BAD_TRANSACTION');}
  if(tx.version!==0||tx.message.header.numRequiredSignatures!==1||
     tx.message.staticAccountKeys[0]?.toBase58()!==payer ||
     tx.signatures.length!==1) fail('SIGNATURE_LAYOUT');
  const message=tx.message;
  if(message.compiledInstructions.length<1||message.compiledInstructions.length>24 ||
     message.addressTableLookups.length>8) fail('SIZE_LIMIT');
  const tables=[];
  for(const lookup of message.addressTableLookups){
    let data:Awaited<ReturnType<Connection['getAddressLookupTable']>>;
    try {data=await rpc.getAddressLookupTable(lookup.accountKey);}catch {return fail('LOOKUP_RPC_FAILED');}
    if(!data?.value||!data.value.key.equals(lookup.accountKey) ||
       data.value.state.deactivationSlot!==BigInt('18446744073709551615')) {
      fail('INVALID_LOOKUP_TABLE');
    }
    tables.push(data.value);
  }
  let keys:ReturnType<typeof message.getAccountKeys>;
  try {keys=message.getAccountKeys({addressLookupTableAccounts:tables});}
  catch{return fail('UNRESOLVED_ACCOUNTS');}
  const allKeys=keys.keySegments().flat().map(k=>k.toBase58());
  const payerKey=new PublicKey(payer);
  const wsolATA=getAssociatedTokenAddressSync(
    new PublicKey(SOL_MINT),payerKey,false,TOKEN_PROGRAM_ID,
    ASSOCIATED_TOKEN_PROGRAM_ID).toBase58();
  const allowedMints=new Set([order.inputMint,order.outputMint,SOL_MINT]);
  // Metis can route through temporary ATAs owned by the taker. Bound how
  // many unrelated mint accounts it may create; creation still requires the
  // exact canonical ATA, original payer, token program and idempotent opcode.
  const intermediateMints=new Set<string>();
  const allCreatedATAs=new Set<string>();
  const programs=new Set<string>();
  let swapCount=0, transferLamports=0n, price=0n, limit=200000;
  let nonComputeInstructions=0;
  let limitSeen=false, priceSeen=false;
  for(const ix of message.compiledInstructions){
    const program=allKeys[ix.programIdIndex];
    if(!program)fail('BAD_PROGRAM_INDEX');
    const addresses=Array.from(ix.accountKeyIndexes).map(i=>allKeys[i]);
    if(addresses.some(x=>!x))fail('BAD_ACCOUNT_INDEX');
    const data=Buffer.from(ix.data);
    programs.add(program);
    if(program!==ComputeBudgetProgram.programId.toBase58())nonComputeInstructions++;
    if(program===JUPITER_METIS){
      swapCount++;
      if(!addresses.includes(payer))fail('SWAP_MISSING_TAKER');
    }else if(program===ComputeBudgetProgram.programId.toBase58()){
      if(data[0]===2 && data.length===5 && !limitSeen){
        limitSeen=true;limit=data.readUInt32LE(1);
        if(limit<1||limit>1400000)fail('COMPUTE_LIMIT');
      }else if(data[0]===3 && data.length===9 && !priceSeen){
        priceSeen=true;price=readU64(data,1);
        // Allow a dynamic per-unit quote only when the *total* priority
        // spend is still inside the bounded lamport budget below.
        if(price>2000000n)fail('COMPUTE_PRICE');
      }else fail('COMPUTE_INSTRUCTION');
    }else if(program===SystemProgram.programId.toBase58()){
      if(data.length!==12||data.readUInt32LE(0)!==2 ||
         addresses.length<2||addresses[0]!==payer||addresses[1]!==wsolATA) {
        fail('UNSAFE_SYSTEM_INSTRUCTION');
      }
      transferLamports+=readU64(data,4);
      if(transferLamports>BigInt(order.inputAmountBaseUnits) ||
         order.inputMint!==SOL_MINT) fail('SYSTEM_TRANSFER_CAP');
    }else if(program===ASSOCIATED_TOKEN_PROGRAM_ID.toBase58()){
      // Jupiter sometimes creates wallet-owned intermediary token accounts.
      // A route is rejected unless all accounts are exact canonical ATAs
      // for this same wallet, and at most three intermediary mints appear.
      if(data.length!==1||data[0]!==1 ||
         addresses.length!==6||addresses[0]!==payer||
         addresses[2]!==payer) fail('UNSAFE_ATA_SETUP');
      if(!allowedMints.has(addresses[3])){
        intermediateMints.add(addresses[3]);
        if(intermediateMints.size>3)fail('TOO_MANY_INTERMEDIATE_ATAS');
      }
      const mint=new PublicKey(addresses[3]);
      const tokenProgram=addresses[5]===TOKEN_2022_PROGRAM_ID.toBase58()
        ?TOKEN_2022_PROGRAM_ID:TOKEN_PROGRAM_ID;
      const ata=getAssociatedTokenAddressSync(mint,payerKey,false,tokenProgram,
        ASSOCIATED_TOKEN_PROGRAM_ID).toBase58();
      if(addresses[1]!==ata || addresses[5]!==tokenProgram.toBase58() ||
         addresses[4]!==SystemProgram.programId.toBase58()) fail('ATA_IDENTITY');
      allCreatedATAs.add(ata);
      if(allCreatedATAs.size>5)fail('TOO_MANY_ATAS');
    }else if(program===TOKEN_PROGRAM_ID.toBase58()||
             program===TOKEN_2022_PROGRAM_ID.toBase58()){
      // Sync native and close native WSOL ATA to the original payer only.
      // No approvals, delegated transfers, authority changes or burns.
      if(data.length===1&&data[0]===17){
        if(addresses[0]!==wsolATA||program!==TOKEN_PROGRAM_ID.toBase58()) fail('UNSAFE_SYNC_NATIVE');
      }else if(data.length===1&&data[0]===9){
        if(addresses[0]!==wsolATA||addresses[1]!==payer||
           addresses[2]!==payer||program!==TOKEN_PROGRAM_ID.toBase58()) {
          fail('UNSAFE_CLOSE_ACCOUNT');
        }
      }else fail('UNSAFE_TOKEN_INSTRUCTION');
    }else fail('UNAPPROVED_PROGRAM');
  }
  if(swapCount!==1)fail('REQUIRES_EXACTLY_ONE_JUPITER_SWAP');
  // Without a SetComputeUnitLimit instruction, Solana's default budget is
  // 200k CU per non-ComputeBudget instruction, capped at 1.4m. Using only
  // 200k here would UNDERCOUNT possible priority fees on multi-ix swaps.
  const effectiveComputeUnits=limitSeen?limit:Math.min(1400000,nonComputeInstructions*200000);
  // Priority price is in micro-lamports per compute unit. Round UP to
  // prevent fee-estimation truncation from bypassing the strict budget.
  const priorityFeeLamports=(price*BigInt(effectiveComputeUnits)+999999n)/1000000n;
  if(priorityFeeLamports>50000n)fail('COMPUTE_PRIORITY_TOTAL_CAP');
  return Object.freeze({
    passed:true as const,programIds:[...programs].sort(),
    instructionCount:message.compiledInstructions.length,
    lookupTables:tables.length,systemTransferLamports:transferLamports.toString(),
    maxComputePriceMicroLamports:price.toString(),maxComputeUnits:effectiveComputeUnits,
    maxPriorityFeeLamports:priorityFeeLamports.toString(),
    approvalGranted:false as const,signed:false as const,broadcast:false as const,
  });
}

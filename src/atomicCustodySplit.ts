/**
 * Two-recipient native-SOL custody payout, built as ONE atomic transaction.
 *
 * The transfer amounts MUST come from a previously verified, durable
 * accounting obligation. This module does not calculate trading fees,
 * trade, select routes, manage wallets, or automatically retry unknown sends.
 *
 * Both transfers either land together or neither lands. The existing custody
 * settlement path journals the signed transaction before network submission.
 */
import {
  Connection,Keypair,PublicKey,SystemInstruction,SystemProgram,Transaction,
} from '@solana/web3.js';
import {submitCustodyTransfer,CustodyTransferOptions} from './custodySettlement';

const MAX_SAFE=BigInt(Number.MAX_SAFE_INTEGER);
export interface AtomicCustodySplitInput {
  source:PublicKey;
  administrator:PublicKey;
  platform:PublicKey;
  recoverableLamports:string;
  accruedFeeLamports:string;
}
export interface AtomicCustodySplitPlan {
  source:PublicKey;administrator:PublicKey;platform:PublicKey;
  administratorLamports:string;platformLamports:string;
  totalLamports:string;transaction:Transaction;
}
export interface AtomicCustodySplitReceipt {
  signature:string;slot:number;
  administratorLamports:string;platformLamports:string;
}
export interface AtomicCustodySplitDeps {
  submit?:typeof submitCustodyTransfer;
  read?:typeof Connection.prototype.getParsedTransaction;
}
function positiveLamports(input:string,name:string):bigint{
  if(typeof input!=='string'||!/^[1-9][0-9]*$/.test(input))
    throw Error('ATOMIC_SPLIT_INVALID_'+name);
  const value=BigInt(input);
  // web3.js' legacy SystemProgram.transfer accepts a JS number;
  // never silently round a lamport amount.
  if(value>MAX_SAFE)throw Error('ATOMIC_SPLIT_UNSAFE_'+name);
  return value;
}
/** No fee can be silently skipped or replaced by a percent of transferred SOL. */
export function planAtomicCustodySplit(input:AtomicCustodySplitInput):AtomicCustodySplitPlan{
  if(!input?.source||!input?.administrator||!input?.platform)
    throw Error('ATOMIC_SPLIT_MISSING_WALLET');
  const source=input.source.toBase58();
  const admin=input.administrator.toBase58();
  const platform=input.platform.toBase58();
  // Custody principal and accrued trading fee may share the platform payee.
  // They remain separate on-chain transfer instructions and ledger entries.
  if(source===admin||source===platform)
    throw Error('ATOMIC_SPLIT_DESTINATIONS_MUST_DIFFER');
  const total=positiveLamports(input.recoverableLamports,'TOTAL');
  const fee=positiveLamports(input.accruedFeeLamports,'FEE');
  if(fee>=total)throw Error('ATOMIC_SPLIT_FEE_EXCEEDS_RECOVERABLE');
  const administratorLamports=total-fee;
  const transaction=new Transaction().add(
    SystemProgram.transfer({
      fromPubkey:input.source,toPubkey:input.administrator,
      lamports:Number(administratorLamports),
    }),
    SystemProgram.transfer({
      fromPubkey:input.source,toPubkey:input.platform,
      lamports:Number(fee),
    }),
  );
  return {
    source:input.source,administrator:input.administrator,
    platform:input.platform,
    administratorLamports:administratorLamports.toString(),
    platformLamports:fee.toString(),totalLamports:total.toString(),
    transaction,
  };
}
/** Before signing, ensure the transaction still matches the approved split. */
function assertUnmodifiedSplit(plan:AtomicCustodySplitPlan):void{
  const tx=plan.transaction;
  if(tx.instructions.length!==2||
     BigInt(plan.administratorLamports)+BigInt(plan.platformLamports)!==
       BigInt(plan.totalLamports))
    throw Error('ATOMIC_SPLIT_TRANSACTION_MUTATED');
  const destinations=[plan.administrator,plan.platform];
  const amounts=[plan.administratorLamports,plan.platformLamports];
  for(let i=0;i<2;i++){
    try{
      const decoded=SystemInstruction.decodeTransfer(tx.instructions[i]);
      if(!decoded.fromPubkey.equals(plan.source)||
         !decoded.toPubkey.equals(destinations[i])||
         String(decoded.lamports)!==amounts[i])
        throw Error('ATOMIC_SPLIT_TRANSACTION_MUTATED');
    }catch{
      throw Error('ATOMIC_SPLIT_TRANSACTION_MUTATED');
    }
  }
}
/**
 * Independently verify the ORIGINAL signed transaction at finality.
 * A finalized signature alone does not establish that the platform was paid.
 */
export async function verifyAtomicCustodySplit(
  connection:Connection,plan:AtomicCustodySplitPlan,signature:string,
  deps:AtomicCustodySplitDeps={},
):Promise<AtomicCustodySplitReceipt>{
  const read=deps.read??connection.getParsedTransaction.bind(connection);
  const result=await read(signature,{
    commitment:'finalized',maxSupportedTransactionVersion:0,
  });
  if(!result||result.meta?.err!==null||result.transaction.signatures[0]!==signature||
     !Number.isSafeInteger(result.slot)||result.slot<1)
    throw Error('ATOMIC_SPLIT_FINALIZED_RECEIPT_UNVERIFIED');
  const keys=result.transaction.message.accountKeys;
  if(!keys[0]?.signer||!keys[0]?.pubkey.equals(plan.administrator))
    throw Error('ATOMIC_SPLIT_FEE_PAYER_MISMATCH');
  const hasSourceSignature=keys.some(k=>k.signer&&k.pubkey.equals(plan.source));
  if(!hasSourceSignature||result.transaction.message.instructions.length!==2)
    throw Error('ATOMIC_SPLIT_SIGNER_OR_INSTRUCTION_MISMATCH');
  const expected=[
    {source:plan.source.toBase58(),
      destination:plan.administrator.toBase58(),
      lamports:plan.administratorLamports},
    {source:plan.source.toBase58(),
      destination:plan.platform.toBase58(),
      lamports:plan.platformLamports},
  ];
  for(let i=0;i<2;i++){
    const instruction=result.transaction.message.instructions[i];
    if(!('parsed' in instruction)||instruction.program!=='system'||
       (instruction.parsed as any)?.type!=='transfer')
      throw Error('ATOMIC_SPLIT_UNEXPECTED_INSTRUCTION');
    const info=(instruction.parsed as any).info;
    if(info?.source!==expected[i].source||
       info?.destination!==expected[i].destination||
       String(info?.lamports)!==expected[i].lamports)
      throw Error('ATOMIC_SPLIT_WRONG_TRANSFER_DETAILS');
  }
  return {signature,slot:result.slot,
    administratorLamports:plan.administratorLamports,
    platformLamports:plan.platformLamports};
}
/**
 * Sign exactly once. The underlying custody journal guards RPC uncertainty.
 * If post-send receipt verification is unavailable, the ORIGINAL signature
 * must be reconciled; never submit an independent replacement blindly.
 */
export async function submitAtomicCustodySplit(
  connection:Connection,plan:AtomicCustodySplitPlan,
  administratorFeePayer:Keypair,sourceSigner:Keypair,
  options:CustodyTransferOptions={},deps:AtomicCustodySplitDeps={},
):Promise<AtomicCustodySplitReceipt>{
  if(!administratorFeePayer.publicKey.equals(plan.administrator)||
     !sourceSigner.publicKey.equals(plan.source))
    throw Error('ATOMIC_SPLIT_SIGNER_MISMATCH');
  assertUnmodifiedSplit(plan);
  const signature=await (deps.submit??submitCustodyTransfer)(
    connection,plan.transaction,administratorFeePayer,[sourceSigner],options);
  return verifyAtomicCustodySplit(connection,plan,signature,deps);
}

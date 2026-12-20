/** Conservative, read-only SOL/token swap attribution for one watched signer. */
import {ParsedInstruction,ParsedTransactionWithMeta,PublicKey} from '@solana/web3.js';
import {getAssociatedTokenAddressSync} from '@solana/spl-token';

const WSOL='So11111111111111111111111111111111111111112';
const DEX_PROGRAMS=new Set([
  'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4',
  'CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C',
  'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA',
  '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P',
  'LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj',
]);

export type CopySignal={
  signature:string;slot:number;source:string;mint:string;decimals:number;
  direction:'buy'|'sell';sourceTokenDelta:string;sourceSolDeltaLamports:string;
  sourceTokenBefore:string;observedAt:number;
  /** Exact owner-to-WSOL input when independently proven by signed instructions. */
  sourceInputLamports?:string;
  blockTimeMs?:number|null;
};

function wrappedBuyDebit(tx:ParsedTransactionWithMeta,wallet:string):
  {debit:bigint;input:bigint}|null{
  const meta=tx.meta!;
  const keys=tx.transaction.message.accountKeys;
  const wrapped=getAssociatedTokenAddressSync(new PublicKey(WSOL),new PublicKey(wallet)).toBase58();
  const index=keys.findIndex(k=>k.pubkey.toBase58()===wrapped);
  if(index<0||index>=meta.preBalances.length||
     meta.preTokenBalances?.filter(x=>x.accountIndex===index&&x.owner===wallet&&
       x.mint===WSOL).length!==1||
     meta.postTokenBalances?.some(x=>x.accountIndex===index&&x.owner===wallet&&
       x.mint===WSOL)||meta.postBalances[index]!==0)return null;
  const balance=BigInt(meta.preBalances[index]);
  const initialWsol=meta.preTokenBalances!.find(x=>x.accountIndex===index&&
    x.owner===wallet&&x.mint===WSOL)!.uiTokenAmount.amount;
  if(balance<=0n||!/^(0|[1-9][0-9]*)$/.test(initialWsol)||
     BigInt(initialWsol)>balance)return null;
  const ixs=tx.transaction.message.instructions;
  const transfers=ixs.filter((ix):ix is ParsedInstruction=>'parsed' in ix&&
    ix.programId.toBase58()==='11111111111111111111111111111111'&&
    ix.parsed?.type==='transfer'&&ix.parsed.info?.source===wallet&&
    ix.parsed.info?.destination===wrapped);
  const close=ixs.some(ix=>'parsed' in ix&&
    ix.programId.toBase58()==='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'&&
    ix.parsed?.type==='closeAccount'&&
    ix.parsed.info?.account===wrapped&&ix.parsed.info?.destination===wallet&&
    ix.parsed.info?.owner===wallet);
  if(transfers.length!==1||!close||
     !Number.isSafeInteger(transfers[0].parsed.info.lamports)||
     transfers[0].parsed.info.lamports<=0)return null;
  const input=BigInt(transfers[0].parsed.info.lamports);
  const ownerDelta=BigInt(meta.postBalances[0])-BigInt(meta.preBalances[0]);
  const effective=ownerDelta-balance;
  if(effective> -input||-effective>input+9_000_000n)return null;
  return {debit:-effective,input};
}

/** Ignore transfers, ambiguous multi-token activity and missing owner attribution. */
export function classifyCopySignal(
  tx:ParsedTransactionWithMeta|null,watchedWallet:string,now=Date.now(),
):CopySignal|null{
  if(!tx||!tx.meta||tx.meta.err||!Number.isSafeInteger(tx.slot)||tx.slot<=0)return null;
  let wallet:string;
  try{wallet=new PublicKey(watchedWallet).toBase58()}catch{return null}
  if(wallet!==watchedWallet)return null;
  const keys=tx.transaction.message.accountKeys;
  // The watched wallet must authorize the swap and pay its own SOL input.
  if(!keys[0]?.signer||keys[0].pubkey.toBase58()!==wallet)return null;
  const instructions=[...tx.transaction.message.instructions,
    ...(tx.meta.innerInstructions||[]).flatMap(group=>group.instructions)];
  if(!instructions.some(ix=>DEX_PROGRAMS.has(ix.programId.toBase58())))return null;
  const signature=tx.transaction.signatures[0];
  if(typeof signature!=='string'||!/^[1-9A-HJ-NP-Za-km-z]{60,100}$/.test(signature))return null;
  const before=new Map<string,{amount:bigint;decimals:number}>();
  const after=new Map<string,{amount:bigint;decimals:number}>();
  const collect=(balances:NonNullable<typeof tx.meta>['preTokenBalances'],out:typeof before)=>{
    for(const b of balances||[]){
      if(b.owner!==wallet||b.mint===WSOL||!b.mint||
         !Number.isSafeInteger(b.uiTokenAmount.decimals)||
         !/^(0|[1-9][0-9]*)$/.test(b.uiTokenAmount.amount))continue;
      const current=out.get(b.mint);
      if(current&&current.decimals!==b.uiTokenAmount.decimals)return false;
      out.set(b.mint,{amount:(current?.amount||0n)+BigInt(b.uiTokenAmount.amount),
        decimals:b.uiTokenAmount.decimals});
    }
    return true;
  };
  if(!collect(tx.meta.preTokenBalances,before)||
     !collect(tx.meta.postTokenBalances,after))return null;
  const changed=[...new Set([...before.keys(),...after.keys()])].filter(mint=>
    (after.get(mint)?.amount||0n)!==(before.get(mint)?.amount||0n));
  if(changed.length!==1)return null;
  const mint=changed[0];
  if(before.get(mint)&&after.get(mint)&&
     before.get(mint)!.decimals!==after.get(mint)!.decimals)return null;
  const tokenDelta=(after.get(mint)?.amount||0n)-(before.get(mint)?.amount||0n);
  const solDelta=BigInt(tx.meta.postBalances[0])-BigInt(tx.meta.preBalances[0]);
  const wrapped=tokenDelta>0n&&solDelta>=-BigInt(tx.meta.fee)
    ?wrappedBuyDebit(tx,wallet):null;
  if((tokenDelta>0n&&solDelta>=-BigInt(tx.meta.fee)&&!wrapped)||
     (tokenDelta<0n&&solDelta<=0n)||tokenDelta===0n)return null;
  return {signature,slot:tx.slot,source:wallet,mint,
    decimals:(after.get(mint)||before.get(mint))!.decimals,
    direction:tokenDelta>0n?'buy':'sell',sourceTokenDelta:tokenDelta.toString(),
    sourceSolDeltaLamports:(wrapped?-wrapped.debit:solDelta).toString(),
    ...(wrapped?{sourceInputLamports:wrapped.input.toString()}:{}),
    blockTimeMs:typeof tx.blockTime==='number'?tx.blockTime*1000:null,
    sourceTokenBefore:(before.get(mint)?.amount||0n).toString(),observedAt:now};
}

export type CopyLimits={maxBuyLamports:bigint;maxSignalAgeMs:number};
export type CopyIntent={mint:string;direction:'buy'|'sell';inputAmountBaseUnits:string;
  tokenDecimals:number;sourceSignature:string};

/** Quote/execute the follower's amount, never the source's uncapped notional. */
export function planCopyIntent(signal:CopySignal,ownedTokenUnits:bigint,
  limits:CopyLimits,now=Date.now()):CopyIntent{
  if(!Number.isSafeInteger(signal.observedAt)||signal.observedAt>now+500||
     now-signal.observedAt>limits.maxSignalAgeMs||limits.maxSignalAgeMs>30_000||
     limits.maxSignalAgeMs<1)throw Error('COPY_SIGNAL_STALE_NO_SEND');
  if(!Number.isSafeInteger(signal.blockTimeMs)||
     signal.blockTimeMs!>now+500||
     now-signal.blockTimeMs!>limits.maxSignalAgeMs)
    throw Error('COPY_SOURCE_TRADE_STALE_OR_UNTIMED_NO_SEND');
  if(limits.maxBuyLamports<10_000n||limits.maxBuyLamports>5_000_000_000n)
    throw Error('COPY_BUY_CAP_INVALID_NO_SEND');
  if(signal.direction==='buy'){
    const sourceDebit=signal.sourceInputLamports===undefined?
      -BigInt(signal.sourceSolDeltaLamports):BigInt(signal.sourceInputLamports);
    const input=sourceDebit<limits.maxBuyLamports?sourceDebit:limits.maxBuyLamports;
    if(input<10_000n)throw Error('COPY_BUY_TOO_SMALL_NO_SEND');
    return {mint:signal.mint,direction:'buy',inputAmountBaseUnits:input.toString(),
      tokenDecimals:signal.decimals,sourceSignature:signal.signature};
  }
  const sourceBefore=BigInt(signal.sourceTokenBefore);
  const sold=-BigInt(signal.sourceTokenDelta);
  if(sourceBefore<=0n||sold<=0n||sold>sourceBefore||ownedTokenUnits<=0n)
    throw Error('COPY_SELL_INVENTORY_UNVERIFIED_NO_SEND');
  const input=ownedTokenUnits*sold/sourceBefore;
  if(input<=0n)throw Error('COPY_SELL_DUST_NO_SEND');
  return {mint:signal.mint,direction:'sell',inputAmountBaseUnits:input.toString(),
    tokenDecimals:signal.decimals,sourceSignature:signal.signature};
}

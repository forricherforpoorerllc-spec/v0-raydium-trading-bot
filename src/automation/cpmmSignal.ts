/** Read-only proof that a just-observed account is a new SOL-paired CPMM pool. */
import {createHash} from 'crypto';
import bs58 from 'bs58';
import {Connection,PublicKey,ParsedTransactionWithMeta} from '@solana/web3.js';
import {NATIVE_MINT,TOKEN_PROGRAM_ID,unpackAccount,unpackMint} from '@solana/spl-token';
import {CpmmPoolInfoLayout,CpmmConfigInfoLayout,CREATE_CPMM_POOL_PROGRAM,
  getPdaPoolAuthority,getPdaVault,getPdaObservationId} from '@raydium-io/raydium-sdk-v2';

const INIT=createHash('sha256').update('global:initialize').digest().subarray(0,8);
const MAX_AGE_SLOTS=12;
export type FreshCpmmSignal={pool:string;mint:string;creationSignature:string;
  creationSlot:number;observedSlot:number;vaultA:string;vaultB:string;
  decimals:number;verifiedAt:number;noTransactionSubmitted:true};

function initialization(tx:ParsedTransactionWithMeta|null,pool:PublicKey):boolean{
  if(!tx?.meta||tx.meta.err)return false;
  return tx.transaction.message.instructions.some(ix=>{
    if(!ix.programId.equals(CREATE_CPMM_POOL_PROGRAM)||
       !('data' in ix)||!('accounts' in ix))return false;
    let data:Uint8Array;
    try{data=bs58.decode(ix.data)}catch{return false}
    return Buffer.from(data.subarray(0,8)).equals(INIT)&&
      ix.accounts.some(key=>key.equals(pool));
  });
}

/** A missed or ambiguous proof is a skipped opportunity, never permission to trade. */
export async function verifyFreshCpmmSignal(
  conn:Pick<Connection,'getAccountInfo'|'getSignaturesForAddress'|'getParsedTransaction'|'getSlot'>,
  poolId:string,observedSlot:number,now=Date.now(),
):Promise<FreshCpmmSignal>{
  let pool:PublicKey;
  try{pool=new PublicKey(poolId);if(pool.toBase58()!==poolId)throw Error()}
  catch{throw Error('SNIPER_INVALID_POOL_NO_SEND')}
  if(!Number.isSafeInteger(observedSlot)||observedSlot<=0)
    throw Error('SNIPER_INVALID_SLOT_NO_SEND');
  const [account,currentSlot]=await Promise.all([
    conn.getAccountInfo(pool,'confirmed'),conn.getSlot('confirmed'),
  ]);
  if(!account?.owner.equals(CREATE_CPMM_POOL_PROGRAM)||
     account.data.length!==CpmmPoolInfoLayout.span||
     !Number.isSafeInteger(currentSlot)||currentSlot<observedSlot||
     currentSlot-observedSlot>MAX_AGE_SLOTS)
    throw Error('SNIPER_POOL_NOT_FRESH_OR_VERIFIED_NO_SEND');
  const state=CpmmPoolInfoLayout.decode(account.data);
  const mints=[state.mintA.toBase58(),state.mintB.toBase58()];
  const openTime=Number(state.openTime.toString());
  if(mints.filter(m=>m===NATIVE_MINT.toBase58()).length!==1||
     !state.mintProgramA.equals(TOKEN_PROGRAM_ID)||
     !state.mintProgramB.equals(TOKEN_PROGRAM_ID)||
     state.vaultA.equals(state.vaultB)||
     !Number.isInteger(state.status)||(state.status&4)!==0||
     !Number.isSafeInteger(openTime)||openTime>Math.floor(now/1000)||
     !getPdaVault(CREATE_CPMM_POOL_PROGRAM,pool,state.mintA).publicKey.equals(state.vaultA)||
     !getPdaVault(CREATE_CPMM_POOL_PROGRAM,pool,state.mintB).publicKey.equals(state.vaultB)||
     !getPdaObservationId(CREATE_CPMM_POOL_PROGRAM,pool).publicKey.equals(state.observationId))
    throw Error('SNIPER_UNSUPPORTED_POOL_PAIR_NO_SEND');
  const authority=getPdaPoolAuthority(CREATE_CPMM_POOL_PROGRAM).publicKey;
  const [a,b,config,tokenA,tokenB]=await Promise.all([
    conn.getAccountInfo(state.vaultA,'confirmed'),
    conn.getAccountInfo(state.vaultB,'confirmed'),
    conn.getAccountInfo(state.configId,'confirmed'),
    conn.getAccountInfo(state.mintA,'confirmed'),
    conn.getAccountInfo(state.mintB,'confirmed'),
  ]);
  if(!a?.owner.equals(TOKEN_PROGRAM_ID)||!b?.owner.equals(TOKEN_PROGRAM_ID)||
     !config?.owner.equals(CREATE_CPMM_POOL_PROGRAM)||
     config.data.length!==CpmmConfigInfoLayout.span||
     !tokenA?.owner.equals(TOKEN_PROGRAM_ID)||!tokenB?.owner.equals(TOKEN_PROGRAM_ID))
    throw Error('SNIPER_VAULT_OWNER_UNVERIFIED_NO_SEND');
  const fee=CpmmConfigInfoLayout.decode(config.data);
  if(BigInt(fee.tradeFeeRate.toString())+
     BigInt((fee.creatorFeeRate??0).toString())>10_000n)
    throw Error('SNIPER_POOL_FEE_ABOVE_ONE_PERCENT_NO_SEND');
  const ma=unpackMint(state.mintA,tokenA,TOKEN_PROGRAM_ID);
  const mb=unpackMint(state.mintB,tokenB,TOKEN_PROGRAM_ID);
  const token=state.mintA.equals(NATIVE_MINT)?mb:ma;
  if(!ma.isInitialized||!mb.isInitialized||token.mintAuthority||token.freezeAuthority||
     ma.decimals!==state.mintDecimalA||mb.decimals!==state.mintDecimalB)
    throw Error('SNIPER_TOKEN_AUTHORITIES_OR_DECIMALS_UNVERIFIED_NO_SEND');
  const va=unpackAccount(state.vaultA,a,TOKEN_PROGRAM_ID);
  const vb=unpackAccount(state.vaultB,b,TOKEN_PROGRAM_ID);
  if(!va.mint.equals(state.mintA)||!vb.mint.equals(state.mintB)||
     !va.owner.equals(authority)||!vb.owner.equals(authority)||
     !va.isInitialized||!vb.isInitialized||va.isFrozen||vb.isFrozen||
     va.amount===0n||vb.amount===0n||
     (state.mintA.equals(NATIVE_MINT)?va.amount:vb.amount)<1_000_000_000n)
    throw Error('SNIPER_VAULT_RESERVES_UNVERIFIED_NO_SEND');
  const signatures=await conn.getSignaturesForAddress(pool,{limit:20},'confirmed');
  for(const item of signatures){
    if(item.err||item.slot!==observedSlot)continue;
    const tx=await conn.getParsedTransaction(item.signature,{
      commitment:'confirmed',maxSupportedTransactionVersion:0,
    });
    if(initialization(tx,pool))return {pool:poolId,
      mint:mints.find(m=>m!==NATIVE_MINT.toBase58())!,
      creationSignature:item.signature,creationSlot:item.slot,observedSlot,
      vaultA:state.vaultA.toBase58(),vaultB:state.vaultB.toBase58(),
      decimals:token.decimals,
      verifiedAt:now,noTransactionSubmitted:true};
  }
  throw Error('SNIPER_CREATION_TRANSACTION_UNVERIFIED_NO_SEND');
}

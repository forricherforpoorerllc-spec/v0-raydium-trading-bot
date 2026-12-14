/**
 * Real MAINNET QA: create a CPMM pool for an ALREADY-MINTED SPL token.
 * This exercises the bot's production CPMM builder, not a mock/simulated launch.
 * No token creation, snipe, LP burn, wallet sweep, fee settlement, or trading.
 *
 * Requires a dedicated low-balance QA signer containing SOL + the existing mint's
 * tokens. The predictable pool PDA prevents an accidental duplicate on rerun.
 * Never automatically retry an ambiguous transaction; preserve the journal.
 */
import { Connection, Keypair, PublicKey, VersionedTransaction, LAMPORTS_PER_SOL } from '@solana/web3.js';
import { getAccount, getAssociatedTokenAddressSync, getMint, TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { CREATE_CPMM_POOL_PROGRAM, Raydium } from '@raydium-io/raydium-sdk-v2';
import bs58 from 'bs58';
import { mkdirSync, writeFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { exactCpmmPoolAmounts } from './launch/cpmmLiquidityUnits';
import { prepareTradeJournal, markTradeJournal } from './tradeJournal';

const MAINNET_GENESIS = '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d';
const CONFIRM = 'CREATE_CPMM_POOL_ON_MAINNET';
const MAX_WALLET_LAMPORTS = 500_000_000n; // Dedicated QA wallet: at most 0.5 SOL.
const MAX_QUOTE_LAMPORTS = 30_000_000n;   // At most 0.03 SOL in pool liquidity.
const MIN_QUOTE_LAMPORTS = 10_000_000n;   // At least 0.01 SOL to avoid dust.
const SLEEP = (ms:number)=>new Promise<void>(r=>setTimeout(r,ms));

function needed(key:string):string {
  const v=(process.env[key]||'').trim();
  if(!v) throw Error('QA_INPUT_REQUIRED_'+key);
  return v;
}
function record(obj:Record<string,unknown>):void {
  const target=resolve(process.env.QA_REPORT_PATH||'./qa-cpmm-proof.json');
  mkdirSync(dirname(target),{recursive:true});
  writeFileSync(target,JSON.stringify({...obj,recordedAt:new Date().toISOString()},null,2)+'\n',{mode:0o600});
}
function safeString(e:unknown):string {
  return String(e instanceof Error?e.message:e).replace(/https?:\/\/\S+/g,'[RPC URL hidden]').slice(0,300);
}

async function main():Promise<void> {
  // Strictly manual: a push, PR, fork, or regular regression may NEVER broadcast.
  if(process.env.GITHUB_EVENT_NAME!=='workflow_dispatch' ||
     process.env.QA_CPMM_CONFIRMATION!==CONFIRM ||
     process.env.DRY_RUN!=='false' ||
     process.env.JITO_ENABLED!=='false' ||
     process.env.LAUNCH_BURN_LP!=='false' ||
     process.env.LAUNCH_SNIPE_WALLET_COUNT!=='0') {
    throw Error('QA_LIVE_POOL_CREATE_NOT_AUTHORIZED_NO_BROADCAST');
  }
  const rpc=needed('RPC_URL');
  const mintAddress=new PublicKey(needed('QA_MINT_ADDRESS'));
  const expectedOwner=new PublicKey(needed('QA_WALLET_PUBLIC_KEY'));
  const liquidity=Number(needed('QA_QUOTE_SOL'));
  const pct=Number(needed('QA_TOKEN_PERCENT'));
  if(!Number.isFinite(liquidity)||!Number.isFinite(pct)||pct<=0||pct>80)
    throw Error('QA_LIQUIDITY_PARAMETERS_INVALID_NO_BROADCAST');
  const quoteLamports=BigInt(Math.round(liquidity*LAMPORTS_PER_SOL));
  if(quoteLamports<MIN_QUOTE_LAMPORTS||quoteLamports>MAX_QUOTE_LAMPORTS||
     Math.abs(liquidity*LAMPORTS_PER_SOL-Number(quoteLamports))>0.00001)
    throw Error('QA_QUOTE_SOL_OUTSIDE_0_01_TO_0_03_NO_BROADCAST');

  const signer=Keypair.fromSecretKey(bs58.decode(needed('QA_POOL_WALLET_SECRET_B58')));
  if(!signer.publicKey.equals(expectedOwner))
    throw Error('QA_WALLET_PUBLIC_KEY_MISMATCH_NO_BROADCAST');
  const connection=new Connection(rpc,'confirmed');
  const genesis=await connection.getGenesisHash();
  if(genesis!==MAINNET_GENESIS)throw Error('QA_RPC_NOT_SOLANA_MAINNET_NO_BROADCAST');

  const balance=BigInt(await connection.getBalance(signer.publicKey,'confirmed'));
  if(balance>MAX_WALLET_LAMPORTS)
    throw Error('QA_WALLET_EXCEEDS_0_5_SOL_CAP_NO_BROADCAST');
  if(balance<quoteLamports+280_000_000n)
    throw Error('QA_WALLET_INSUFFICIENT_SOL_FOR_0_15_FEE_RENT_AND_GAS_NO_BROADCAST');
  const mint=await getMint(connection,mintAddress,'confirmed',TOKEN_PROGRAM_ID);
  if(mint.decimals>9 || mint.supply>BigInt(Number.MAX_SAFE_INTEGER) || mint.supply<=0n)
    throw Error('QA_UNSUPPORTED_MINT_SUPPLY_OR_DECIMALS_NO_BROADCAST');
  if(mint.mintAuthority===null && mint.supply===0n)
    throw Error('QA_MINT_HAS_NO_SUPPLY_NO_BROADCAST');

  const {tokenUnits,solLamports}=exactCpmmPoolAmounts(mint.supply,pct,liquidity);
  if(solLamports!==quoteLamports || tokenUnits<=0n)
    throw Error('QA_POOL_AMOUNTS_MISMATCH_NO_BROADCAST');
  const ownerAta=getAssociatedTokenAddressSync(mintAddress,signer.publicKey);
  const ownerTokens=await getAccount(connection,ownerAta,'confirmed',TOKEN_PROGRAM_ID);
  if(ownerTokens.amount<tokenUnits)
    throw Error('QA_WALLET_MISSING_INITIAL_POOL_TOKENS_NO_BROADCAST');
  // The existing production builder expects a human-readable supply.
  const totalSupply=Number(mint.supply)/10**mint.decimals;
  const builderUnits=Math.floor(totalSupply*(pct/100)*10**mint.decimals);
  if(!Number.isSafeInteger(builderUnits)||BigInt(builderUnits)!==tokenUnits)
    throw Error('QA_PRODUCTION_BUILDER_FLOAT_PRECISION_UNSAFE_NO_BROADCAST');
  process.env.LAUNCH_TOKEN_TOTAL_SUPPLY=String(totalSupply);
  process.env.LAUNCH_TOKEN_DECIMALS=String(mint.decimals);
  process.env.LAUNCH_INITIAL_LIQUIDITY_TOKEN_PERCENT=String(pct);
  process.env.LAUNCH_INITIAL_LIQUIDITY_SOL=String(liquidity);
  // Load only after updating the env read by launchConfig. No production branching.
  const {buildCreateCpmmPoolTx}=require('./launch/raydiumLaunch') as typeof import('./launch/raydiumLaunch');

  console.log('QA CPMM read-only preflight PASSED; preparing production pool transaction.');
  console.log('QA mint:',mintAddress.toBase58(),'owner:',signer.publicKey.toBase58());
  const {poolCreateResult,poolId,lpMint}=await buildCreateCpmmPoolTx(
    signer,{publicKey:mintAddress},connection
  );
  if(poolId==='unknown'||lpMint==='unknown')throw Error('QA_POOL_IDENTITIES_MISSING_NO_BROADCAST');
  const poolAddress=new PublicKey(poolId);
  if(await connection.getAccountInfo(poolAddress,'confirmed'))
    throw Error('QA_POOL_ALREADY_EXISTS_NO_BROADCAST: '+poolId);

  const tx=poolCreateResult.transaction as VersionedTransaction;
  if(!(tx instanceof VersionedTransaction)||!tx.message.staticAccountKeys[0]?.equals(signer.publicKey))
    throw Error('QA_POOL_CREATE_UNSIGNED_OR_WRONG_PAYER_NO_BROADCAST');
  const extra:Keypair[]=Array.isArray(poolCreateResult.signers)?poolCreateResult.signers:[];
  tx.sign([signer,...extra.filter(k=>!k.publicKey.equals(signer.publicKey))]);
  if(tx.signatures.length!==tx.message.header.numRequiredSignatures||
     tx.signatures.some(sig=>sig.every(b=>b===0))||
     tx.serialize().length>1232)
    throw Error('QA_POOL_CREATE_BAD_SIGNATURE_OR_TX_SIZE_NO_BROADCAST');
  if(!(await connection.isBlockhashValid(tx.message.recentBlockhash,'confirmed')).value)
    throw Error('QA_POOL_CREATE_BLOCKHASH_EXPIRED_NO_BROADCAST');
  const simulated=await connection.simulateTransaction(tx,{sigVerify:true,commitment:'confirmed'});
  if(simulated.value.err)throw Error('QA_POOL_CREATE_SIMULATION_FAILED_NO_BROADCAST: '+JSON.stringify(simulated.value.err));

  const signature=bs58.encode(Buffer.from(tx.signatures[0]));
  record({status:'prepared',poolId,lpMint,mint:mintAddress.toBase58(),owner:signer.publicKey.toBase58(),
    quoteLamports:quoteLamports.toString(),tokenUnits:tokenUnits.toString(),signature});
  // Durable signed identity goes to the action artifact even if RPC response is ambiguous.
  prepareTradeJournal(tx,signature,'pool-create');
  console.log('SIGNED_POOL_CREATE_SIGNATURE:',signature);
  console.log('EXPECTED_POOL_ID:',poolId);
  try {
    const ack=await connection.sendTransaction(tx,{skipPreflight:false,preflightCommitment:'confirmed',maxRetries:0});
    if(ack!==signature)throw Error('RPC_SIGNATURE_MISMATCH');
    markTradeJournal(signature,'submitted',undefined,'QA pool-create transaction submitted once');
  } catch(error) {
    markTradeJournal(signature,'unknown',undefined,'QA submission outcome ambiguous; do not retry');
    record({status:'unknown',poolId,lpMint,mint:mintAddress.toBase58(),signature,
      note:'Original signature requires on-chain reconciliation; DO NOT retry this test automatically.'});
    throw Error('QA_POOL_CREATE_OUTCOME_UNKNOWN_RECONCILE_SIGNATURE '+signature+': '+safeString(error));
  }

  let finalizedSlot:number|undefined;
  for(let i=0;i<55;i++){
    const status=(await connection.getSignatureStatus(signature,{searchTransactionHistory:true})).value;
    if(status?.confirmationStatus==='finalized'){
      if(status.err){
        markTradeJournal(signature,'failed',undefined,JSON.stringify(status.err));
        record({status:'failed',poolId,lpMint,mint:mintAddress.toBase58(),signature,err:status.err});
        throw Error('QA_POOL_CREATE_ONCHAIN_FAILED '+signature);
      }
      finalizedSlot=status.slot;break;
    }
    await SLEEP(2000);
  }
  if(finalizedSlot===undefined){
    markTradeJournal(signature,'unknown',undefined,'QA receipt not finalized; do not retry');
    record({status:'unknown',poolId,lpMint,mint:mintAddress.toBase58(),signature,
      note:'Finalization unverified; reconcile original transaction before any further launch.'});
    throw Error('QA_POOL_CREATE_FINALIZATION_UNKNOWN '+signature);
  }
  markTradeJournal(signature,'confirmed',undefined,'QA finalized pool creation',finalizedSlot);
  const poolInfo=await connection.getAccountInfo(poolAddress,'finalized');
  if(!poolInfo?.owner.equals(CREATE_CPMM_POOL_PROGRAM))
    throw Error('QA_FINALIZED_POOL_PROGRAM_MISMATCH '+poolId);

  const raydium=await Raydium.load({owner:signer,connection,cluster:'mainnet',
    disableFeatureCheck:true,disableLoadToken:true,blockhashCommitment:'finalized'});
  const {poolKeys}=await raydium.cpmm.getPoolInfoFromRpc(poolId);
  const vaultA=poolKeys.vaultA,vaultB=poolKeys.vaultB;
  const [vaultABalance,vaultBBalance,lpInfo]=await Promise.all([
    connection.getTokenAccountBalance(new PublicKey(vaultA),'finalized'),
    connection.getTokenAccountBalance(new PublicKey(vaultB),'finalized'),
    getMint(connection,new PublicKey(lpMint),'finalized',TOKEN_PROGRAM_ID),
  ]);
  if(BigInt(vaultABalance.value.amount)<=0n||BigInt(vaultBBalance.value.amount)<=0n||lpInfo.supply<=0n)
    throw Error('QA_FINALIZED_POOL_VAULT_OR_LP_BALANCE_INVALID');
  const lpAta=getAssociatedTokenAddressSync(new PublicKey(lpMint),signer.publicKey);
  const lpWallet=await getAccount(connection,lpAta,'finalized',TOKEN_PROGRAM_ID);
  if(lpWallet.amount<=0n)
    throw Error('QA_LP_WALLET_BALANCE_ZERO_OR_MISSING');
  const endingBalance=await connection.getBalance(signer.publicKey,'finalized');
  const result={status:'finalized',poolId,lpMint,mint:mintAddress.toBase58(),
    owner:signer.publicKey.toBase58(),signature,slot:finalizedSlot,
    vaultA,vaultB,vaultAAmount:vaultABalance.value.amount,
    vaultBAmount:vaultBBalance.value.amount,lpSupply:lpInfo.supply.toString(),
    lpOwnerBalance:lpWallet.amount.toString(),lpBurn:false,
    totalSolBalanceDeltaLamports:(balance-BigInt(endingBalance)).toString()};
  record(result);
  console.log('QA_CPMM_POOL_CREATION_PROVED:',JSON.stringify(result));
}
main().catch(error=>{console.error('QA_CPMM_POOL_CREATION_NOT_PROVED:',safeString(error));process.exitCode=1;});

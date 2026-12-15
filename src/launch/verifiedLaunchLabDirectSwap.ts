/** On-chain validated Raydium LaunchLab SOL bonding curve support.
 * This is the existing SDK-v2 buyToken/sellToken builder, NOT sdk.execute().
 * Its returned signed V0 transaction is submitted exclusively through the
 * bot's existing journal-before-broadcast direct swap method.
 */
import {
  Connection,Keypair,PublicKey,VersionedTransaction,
} from '@solana/web3.js';
import {NATIVE_MINT,TOKEN_PROGRAM_ID} from '@solana/spl-token';
import {
  Raydium,TxVersion,LAUNCHPAD_PROGRAM,LaunchpadPool,PlatformConfig,
  getPdaLaunchpadPoolId,
} from '@raydium-io/raydium-sdk-v2';
import BN from 'bn.js';
import type {PoolState} from '../pool-keys';

const MIN_POOL_BYTES=100;
const AMOUNT_MAX=(1n<<64n)-1n;

/** Read-only, authoritative recognition of a fresh LaunchLab curve. */
export async function verifiedLaunchLabPool(
  conn:Connection,mint:PublicKey,
):Promise<PoolState|null>{
  const id=getPdaLaunchpadPoolId(LAUNCHPAD_PROGRAM,mint,NATIVE_MINT).publicKey;
  const account=await conn.getAccountInfo(id,'confirmed');
  if(!account)return null;
  if(!account.owner.equals(LAUNCHPAD_PROGRAM)||
     account.data.length<MIN_POOL_BYTES)
    throw Error('LAUNCHLAB_UNVERIFIED_POOL_PROGRAM');
  const pool=LaunchpadPool.decode(account.data);
  if(!pool.mintA.equals(mint)||!pool.mintB.equals(NATIVE_MINT)||
     Number(pool.migrateType)!==1)
    throw Error('LAUNCHLAB_POOL_MINT_OR_QUOTE_MISMATCH');
  if(Number(pool.status)!==0)
    throw Error('LAUNCHLAB_CURVE_NOT_ACTIVE_NEEDS_MIGRATION_VERIFICATION');
  return {poolType:'LaunchLab',poolId:id.toBase58(),
    poolInfo:{id:id.toBase58(),mint:mint.toBase58(),dexId:'launchlab'}};
}

/** The caller must sign once, then use the existing persisted swap journal. */
export async function buildVerifiedLaunchLabTrade(
  conn:Connection,payer:Keypair,direction:'buy'|'sell',
  mint:PublicKey,inputUnits:bigint,approvedPoolId:string,
  slippageBps:number,
):Promise<VersionedTransaction>{
  if(inputUnits<=0n||inputUnits>AMOUNT_MAX||
     !Number.isSafeInteger(slippageBps)||slippageBps<1||slippageBps>1000)
    throw Error('LAUNCHLAB_INVALID_SWAP_AMOUNT_OR_SLIPPAGE');
  const verified=await verifiedLaunchLabPool(conn,mint);
  if(!verified||verified.poolId!==approvedPoolId)
    throw Error('LAUNCHLAB_VERIFIED_POOL_CHANGED');
  const sdk=await Raydium.load({
    owner:payer,connection:conn,cluster:'mainnet',
    disableFeatureCheck:true,disableLoadToken:true,
    blockhashCommitment:'confirmed',
  });
  const poolId=new PublicKey(verified.poolId);
  const poolInfo=await sdk.launchpad.getRpcPoolInfo({poolId});
  if(!poolInfo.mintA.equals(mint)||!poolInfo.mintB.equals(NATIVE_MINT)||
     Number(poolInfo.status)!==0)
    throw Error('LAUNCHLAB_POOL_RPC_IDENTITY_CHANGED');
  const platformAccount=await conn.getAccountInfo(poolInfo.platformId,'confirmed');
  if(!platformAccount||!platformAccount.owner.equals(LAUNCHPAD_PROGRAM))
    throw Error('LAUNCHLAB_PLATFORM_ACCOUNT_OWNER_MISMATCH');
  const platform=PlatformConfig.decode(platformAccount.data);
  const shared={
    programId:LAUNCHPAD_PROGRAM,mintA:mint,mintAProgram:TOKEN_PROGRAM_ID,
    mintB:NATIVE_MINT,poolInfo,configInfo:poolInfo.configInfo,
    platformFeeRate:platform.feeRate,
    txVersion:TxVersion.V0,slippage:new BN(slippageBps),
  };
  const prepared=direction==='buy'
    ?await sdk.launchpad.buyToken({...shared,buyAmount:new BN(inputUnits.toString())})
    :await sdk.launchpad.sellToken({...shared,sellAmount:new BN(inputUnits.toString())});
  const tx=prepared.transaction;
  if(!(tx instanceof VersionedTransaction)||
     !tx.message.staticAccountKeys[0]?.equals(payer.publicKey)||
     tx.message.header.numRequiredSignatures!==1||
     tx.signatures.length!==1)
    throw Error('LAUNCHLAB_UNVERIFIED_SIGNER_ENVELOPE');
  // SDK-v2 currently returns an ALREADY signed Launchpad transaction when
  // Raydium.load receives the payer Keypair. Verify that SDK's signature is
  // exactly the signature of this original message from our same payer.
  // Never replace a different signature or add an unknown cosigner.
  const prior=Buffer.from(tx.signatures[0]);
  tx.sign([payer]);
  if(!tx.signatures[0]||tx.signatures[0].every(x=>x===0)||
     (prior.some(byte=>byte!==0) &&
       !Buffer.from(tx.signatures[0]).equals(prior)))
    throw Error('LAUNCHLAB_UNVERIFIED_SIGNED_TRANSACTION');
  return tx;
}

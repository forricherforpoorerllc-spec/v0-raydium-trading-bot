/**
 * Read-only 2026 bonding-curve/graduation state verification.
 *
 * DO NOT sign, send, migrate, buy or switch trading routes from this helper.
 * Pump.fun completion != migration. Raydium LaunchLab migration is performed
 * by the protocol-designated crank wallet, NOT an arbitrary token owner.
 *
 * Sources:
 * - pump-fun/pump-public-docs/docs/SYNTHETIC_MIGRATION.md
 * - Raydium SDK V2 LaunchpadPool layout, status (0=funding,
 *   1=awaiting migration, 2=migration reported completed)
 * - raydium-docs-v1/products/launchlab/code-demos.mdx
 */
import {Connection,PublicKey} from '@solana/web3.js'
import {NATIVE_MINT} from '@solana/spl-token'
import {OnlinePumpSdk,PUMP_PROGRAM_ID,bondingCurvePda} from '@pump-fun/pump-sdk'
import {
  canonicalPumpPoolPda
} from '@pump-fun/pump-swap-sdk'
import {
  LaunchpadPool,LAUNCHPAD_PROGRAM,PlatformConfig,CpmmPoolInfoLayout,
  CREATE_CPMM_POOL_PROGRAM,getCpmmPdaPoolId,
} from '@raydium-io/raydium-sdk-v2'
import bs58 from 'bs58'
import {PUMPSWAP_PROGRAM_ID} from './verifiedPumpSwapPoolBuilder'

export type GraduationPhase=
  |'curve-active'|'curve-complete-awaiting-migration'
  |'migration-reported-awaiting-pool-verification'
  |'migration-confirmed'|'unknown'

export interface GraduationStatus{
  venue:'pumpfun'|'launchlab'
  mintAddress:string
  curveAddress:string
  phase:GraduationPhase
  curveComplete:boolean
  canonicalDestinationPool:string|null
  destinationPoolProgramVerified:boolean
  safeToAssumeTradableDestination:false
  note:string
}

/**
 * A safeToAssumeTradableDestination=false result is intentional: a verified
 * program-owned destination must ALSO be checked for swap readiness and
 * effective live liquidity before any trading adapter can use it.
 */
export async function readPumpfunGraduation(
  connection:Connection,mint:PublicKey
):Promise<GraduationStatus>{
  const sdk=new OnlinePumpSdk(connection)
  const curveKey=bondingCurvePda(mint)
  const curve=await sdk.fetchBondingCurve(mint)
  // SOL curves encode the quote mint as the zero public key. Older PumpSwap
  // SDK versions do not normalize that sentinel when deriving the pool PDA.
  // Normalize explicitly so a real migrated SOL pool is not missed.
  const quoteMint=curve.quoteMint.equals(PublicKey.default)?NATIVE_MINT:curve.quoteMint
  const canonical=canonicalPumpPoolPda(mint,quoteMint)
  const curveComplete=curve.complete===true
  const [curveAccount,destination]=await Promise.all([
    connection.getAccountInfo(curveKey,'confirmed'),
    connection.getAccountInfo(canonical,'confirmed')
  ])
  if(!curveAccount?.owner.equals(PUMP_PROGRAM_ID))
    throw Error('PUMP_GRADUATION_UNVERIFIED_BONDING_CURVE_OWNER')
  const poolProgramVerified=Boolean(
    destination?.owner.equals(PUMPSWAP_PROGRAM_ID))
  const zeroedReserves=[
    curve.virtualTokenReserves,curve.virtualQuoteReserves,
    curve.realTokenReserves,curve.realQuoteReserves
  ].every(v=>v.isZero())
  let phase:GraduationPhase
  if(!curveComplete)phase='curve-active'
  else if(!zeroedReserves)phase='curve-complete-awaiting-migration'
  else if(poolProgramVerified)phase='migration-confirmed'
  else phase='migration-reported-awaiting-pool-verification'
  return {
    venue:'pumpfun',mintAddress:mint.toBase58(),
    curveAddress:curveKey.toBase58(),
    phase,curveComplete,canonicalDestinationPool:canonical.toBase58(),
    destinationPoolProgramVerified:poolProgramVerified,
    safeToAssumeTradableDestination:false,
    note:phase==='migration-confirmed'
      ?'Curve reserve zeroing and canonical PumpSwap program ownership verified; destination liquidity and swap readiness still require independent checks.'
      :phase==='curve-complete-awaiting-migration'
        ?'Bonding curve complete; do not submit curve trades or assume the PumpSwap pool exists.'
        :phase==='curve-active'
          ?'Curve is still active; migration has not been proven.'
          :'Curve looks migrated but canonical pool account is not verified; keep trading route unresolved.'
  }
}

// Read-only migration discovery. Raydium's official MigrateToCpswap IDL
// places the destination CPMM pool at account index 5 and the source
// LaunchLab curve at index 17. The pool can be canonical or a signed account.
const LAUNCHLAB_MIGRATE_CPMM_DISCRIMINATOR=Buffer.from([
  136,92,200,103,28,218,144,140,
]);

export function migratedCpmmAccountFromInstruction(
  ix:unknown,curve:PublicKey,mint:PublicKey,platform:PublicKey,
):PublicKey|null{
  if(!ix||typeof ix!=='object')return null
  const item=ix as {programId?:PublicKey;data?:string;accounts?:PublicKey[]}
  if(!item.programId?.equals(LAUNCHPAD_PROGRAM)||
     typeof item.data!=='string'||!Array.isArray(item.accounts)||
     item.accounts.length<18)return null
  let decoded:Uint8Array
  try{decoded=bs58.decode(item.data)}catch{return null}
  if(!Buffer.from(decoded.subarray(0,8)).equals(LAUNCHLAB_MIGRATE_CPMM_DISCRIMINATOR))
    return null
  const accounts=item.accounts
  if(!accounts[1]?.equals(mint)||
     !accounts[2]?.equals(NATIVE_MINT)||
     !accounts[3]?.equals(platform)||
     !accounts[4]?.equals(CREATE_CPMM_POOL_PROGRAM)||
     !accounts[17]?.equals(curve))return null
  return accounts[5]||null
}

async function verifiedLaunchLabDestination(
  conn:Connection,id:PublicKey,config:PublicKey,mint:PublicKey,
):Promise<boolean>{
  const account=await conn.getAccountInfo(id,'confirmed')
  if(!account?.owner.equals(CREATE_CPMM_POOL_PROGRAM))return false
  const state=CpmmPoolInfoLayout.decode(account.data)
  if(!state.configId.equals(config))return false
  const mints=[state.mintA.toBase58(),state.mintB.toBase58()].sort()
  return mints[0]===[mint.toBase58(),NATIVE_MINT.toBase58()].sort()[0]&&
    mints[1]===[mint.toBase58(),NATIVE_MINT.toBase58()].sort()[1]
}

async function findLaunchLabCpmmDestination(
  conn:Connection,curve:PublicKey,mint:PublicKey,platformId:PublicKey,
):Promise<PublicKey|null>{
  const platformAcc=await conn.getAccountInfo(platformId,'confirmed')
  if(!platformAcc?.owner.equals(LAUNCHPAD_PROGRAM))
    throw Error('LAUNCHLAB_GRADUATION_PLATFORM_CONFIG_UNVERIFIED')
  const platform=PlatformConfig.decode(platformAcc.data)
  const config=platform.cpConfigId
  const ordered=[mint,NATIVE_MINT].sort(
    (a,b)=>Buffer.compare(a.toBuffer(),b.toBuffer()))
  const canonical=getCpmmPdaPoolId(
    CREATE_CPMM_POOL_PROGRAM,config,ordered[0],ordered[1]).publicKey
  if(await verifiedLaunchLabDestination(conn,canonical,config,mint))
    return canonical

  // Random-keypair CPMM pools are valid according to the migration IDL.
  // Read a bounded set of original migration signatures rather than assuming
  // a PDA or allowing an unrelated mint-pair pool to be selected.
  let signatures:Awaited<ReturnType<Connection['getSignaturesForAddress']>>
  try{
    signatures=await conn.getSignaturesForAddress(curve,{limit:40},'confirmed')
  }catch{
    return null // history unavailable: report unresolved rather than invent a pool
  }
  for(const signature of signatures){
    if(signature.err)continue
    let tx:Awaited<ReturnType<Connection['getParsedTransaction']>>
    try{
      tx=await conn.getParsedTransaction(signature.signature,{
        commitment:'confirmed',maxSupportedTransactionVersion:0,
      })
    }catch{continue}
    if(!tx||tx.meta?.err)continue
    for(const ix of tx.transaction.message.instructions){
      const dest=migratedCpmmAccountFromInstruction(ix,curve,mint,platformId)
      if(dest&&await verifiedLaunchLabDestination(conn,dest,config,mint))
        return dest
    }
  }
  return null
}

export async function readLaunchLabGraduation(
  connection:Connection,mint:PublicKey,poolId:PublicKey
):Promise<GraduationStatus>{
  const account=await connection.getAccountInfo(poolId,'confirmed')
  if(!account?.owner.equals(LAUNCHPAD_PROGRAM))
    throw Error('LAUNCHLAB_GRADUATION_UNVERIFIED_PROGRAM_OWNER')
  const pool=LaunchpadPool.decode(account.data)
  if(!pool.mintA.equals(mint)||!pool.mintB.equals(NATIVE_MINT))
    throw Error('LAUNCHLAB_GRADUATION_MINT_POOL_MISMATCH')
  if(pool.migrateType!==1)
    throw Error('LAUNCHLAB_NEW_POOL_MIGRATION_TYPE_NOT_CPSWAP')
  const status=Number(pool.status)
  if(![0,1,2].includes(status))
    throw Error('LAUNCHLAB_GRADUATION_UNKNOWN_POOL_STATE')
  const destination=status===2
    ?await findLaunchLabCpmmDestination(connection,poolId,mint,pool.platformId)
    :null
  const verified=destination!==null
  const phase:GraduationPhase=status===0?'curve-active':
    status===1?'curve-complete-awaiting-migration':
    verified?'migration-confirmed':
    'migration-reported-awaiting-pool-verification'
  return {
    venue:'launchlab',mintAddress:mint.toBase58(),
    curveAddress:poolId.toBase58(),
    phase,curveComplete:status!==0,
    canonicalDestinationPool:destination?.toBase58()||null,
    destinationPoolProgramVerified:verified,
    safeToAssumeTradableDestination:false,
    note:status===2
      ?verified
        ?'LaunchLab migration and destination CPMM program/config/mints verified on-chain. Swap-readiness and live reserves require an independent check before routing trades.'
        :'LaunchLab migration reported; canonical destination not verified and no valid migration receipt found. Do not assume a CPMM trading pool.'
      :status===1
        ?'Curve fundraising complete; protocol-designated Raydium crank performs CPMM migration. Do not attempt an owner-signed graduation.'
        :'LaunchLab curve funding in progress; no graduation or CPMM destination proven.'
  }
}

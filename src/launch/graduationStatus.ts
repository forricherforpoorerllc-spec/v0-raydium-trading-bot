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
import {LaunchpadPool,LAUNCHPAD_PROGRAM} from '@raydium-io/raydium-sdk-v2'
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

export async function readLaunchLabGraduation(
  connection:Connection,mint:PublicKey,poolId:PublicKey
):Promise<GraduationStatus>{
  const account=await connection.getAccountInfo(poolId,'confirmed')
  if(!account?.owner.equals(LAUNCHPAD_PROGRAM))
    throw Error('LAUNCHLAB_GRADUATION_UNVERIFIED_PROGRAM_OWNER')
  const pool=LaunchpadPool.decode(account.data)
  if(!pool.mintA.equals(mint))
    throw Error('LAUNCHLAB_GRADUATION_MINT_POOL_MISMATCH')
  if(pool.migrateType!==1)
    throw Error('LAUNCHLAB_NEW_POOL_MIGRATION_TYPE_NOT_CPSWAP')
  const status=Number(pool.status)
  if(![0,1,2].includes(status))
    throw Error('LAUNCHLAB_GRADUATION_UNKNOWN_POOL_STATE')
  const phase:GraduationPhase=status===0?'curve-active':
    status===1?'curve-complete-awaiting-migration':
    'migration-reported-awaiting-pool-verification'
  return {
    venue:'launchlab',mintAddress:mint.toBase58(),
    curveAddress:poolId.toBase58(),
    phase,curveComplete:status!==0,
    canonicalDestinationPool:null,destinationPoolProgramVerified:false,
    safeToAssumeTradableDestination:false,
    note:status===2
      ?'LaunchLab reports migration completed; destination CPMM address, program owner, reserves and swap readiness must still be independently verified.'
      :status===1
        ?'Curve fundraising complete; protocol-designated Raydium crank performs CPMM migration. Do not attempt an owner-signed graduation.'
        :'LaunchLab curve funding in progress; no graduation or CPMM destination proven.'
  }
}

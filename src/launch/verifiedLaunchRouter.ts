/**
 * Shared no-send launch venue dispatcher.
 *
 * The same source-level builders must be used by dashboard, CLI and Stance QA.
 * Does NOT create a mint, broadcast transactions, or expose signing keys.
 * Mints/wallet ATAs have to be initialized and backed up before a caller uses
 * the output. A failure never automatically falls back to a different route.
 */
import {Connection,Keypair,PublicKey,VersionedTransaction} from '@solana/web3.js'
import {AtomicLaunchFee} from './atomicLaunchFee'
import {
  VerifiedTokenMetadata,buildPumpFunCreateV2WithAtomicFee,
  buildLaunchLabInitializeV2WithAtomicFee
} from './verifiedBondingCurveBuilders'
import {buildVerifiedCpmmPoolOnly} from './verifiedCpmmPoolBuilder'
import {buildVerifiedPumpSwapDirectPool} from './verifiedPumpSwapPoolBuilder'
import {buildVerifiedAmmV4CreateAndInitialBuys} from './verifiedAmmV4BundleBuilder'

interface Common{
  connection:Connection
  owner:Keypair
  fee:AtomicLaunchFee|null
}
export type VerifiedLaunchRequest=
  | (Common&{
      venue:'pumpfun'
      mint:Keypair
      metadata:VerifiedTokenMetadata
      buyWallets?:never
    })
  | (Common&{
      venue:'raydium-launchlab-standard'
      mint:Keypair
      metadata:VerifiedTokenMetadata
      creatorBuyLamports:number
      decimals:number
      buyWallets?:never
    })
  | (Common&{
      venue:'raydium-cpmm'
      mint:PublicKey
      mintDecimals:number
      baseUnits:bigint
      quoteSolLamports:bigint
      buyWallets?:never
    })
  | (Common&{
      venue:'pumpswap-direct'
      mint:PublicKey
      baseUnits:bigint
      quoteSolLamports:bigint
      poolIndex?:number
      buyWallets?:never
    })
  | (Common&{
      venue:'raydium-amm-v4'
      mint:PublicKey
      mintDecimals:number
      baseUnits:bigint
      quoteSolLamports:bigint
      marketSeed:PublicKey
      marketProgramPlaceholder:PublicKey
      buyers:Array<{payer:Keypair;solLamports:bigint}>
      slippageBps:number
      fundBuyersInsideCreate?:boolean
    })
  | (Common&{
      venue:'raydium-launchlab-custom'
      mint:Keypair
      metadata:VerifiedTokenMetadata
      customConfig:unknown
    })

export interface PreparedVerifiedLaunchRoute{
  venue:string
  mintAddress:string
  poolId:string|null
  signedCreate:VersionedTransaction
  signedInitialBuys:VersionedTransaction[]
  platformFeeLamports:number
  platformFeeRecipient:string|null
  mainnetJitoLandingProven:false
  submitted:false
  note:string
}

export async function prepareVerifiedLaunchRoute(
  input:VerifiedLaunchRequest
):Promise<PreparedVerifiedLaunchRoute>{
  let poolId:string|null=null,tx:VersionedTransaction
  let buyers:VersionedTransaction[]=[]
  let mintAddress:string
  let platformFeeLamports=0,platformFeeRecipient:string|null=null
  if(input.venue==='raydium-launchlab-custom')
    throw Error('LAUNCHLAB_CUSTOM_CURVE_NOT_E2E_VERIFIED_NO_SEND')
  if(input.venue==='pumpfun'){
    const built=await buildPumpFunCreateV2WithAtomicFee(input)
    tx=built.transaction
    mintAddress=input.mint.publicKey.toBase58()
    platformFeeLamports=built.feeAmountLamports
    platformFeeRecipient=built.feeRecipient
  }else if(input.venue==='raydium-launchlab-standard'){
    const built=await buildLaunchLabInitializeV2WithAtomicFee(input)
    tx=built.transaction
    poolId=built.poolId.toBase58()
    mintAddress=input.mint.publicKey.toBase58()
    platformFeeLamports=built.feeAmountLamports
    platformFeeRecipient=built.feeRecipient
  }else if(input.venue==='raydium-cpmm'){
    const built=await buildVerifiedCpmmPoolOnly({
      owner:input.owner,connection:input.connection,mint:input.mint,
      mintDecimals:input.mintDecimals,
      tokenUnits:input.baseUnits,solLamports:input.quoteSolLamports,
      fee:input.fee
    })
    tx=built.transaction
    mintAddress=input.mint.toBase58()
    poolId=built.poolId.toBase58()
    platformFeeLamports=built.feeAmountLamports
    platformFeeRecipient=built.feeRecipient
  }else if(input.venue==='pumpswap-direct'){
    const built=await buildVerifiedPumpSwapDirectPool({
      owner:input.owner,connection:input.connection,
      baseMint:input.mint,baseUnits:input.baseUnits,
      solLamports:input.quoteSolLamports,
      poolIndex:input.poolIndex,fee:input.fee
    })
    tx=built.transaction
    mintAddress=input.mint.toBase58()
    poolId=built.poolId.toBase58()
    platformFeeLamports=built.feeAmountLamports
    platformFeeRecipient=built.feeRecipient
  }else if(input.venue==='raydium-amm-v4'){
    const built=await buildVerifiedAmmV4CreateAndInitialBuys({
      owner:input.owner,connection:input.connection,
      baseMint:input.mint,baseDecimals:input.mintDecimals,
      baseLiquidityUnits:input.baseUnits,
      quoteLiquidityLamports:input.quoteSolLamports,
      marketId:input.marketSeed,
      marketProgramId:input.marketProgramPlaceholder,
      buyers:input.buyers,slippageBps:input.slippageBps,
      fundBuyersInsideCreate:input.fundBuyersInsideCreate,
      fee:input.fee
    })
    tx=built.create.transaction
    buyers=built.buys
    mintAddress=input.mint.toBase58()
    poolId=built.poolId.toBase58()
    platformFeeLamports=built.create.feeAmountLamports
    platformFeeRecipient=built.create.feeRecipient
  }else{
    const impossible:never=input
    throw Error('UNKNOWN_LAUNCH_VENUE_'+String(impossible))
  }
  if(tx.serialize().length>1232||buyers.some(b=>b.serialize().length>1232))
    throw Error('LAUNCH_ROUTE_TRANSACTION_EXCEEDS_SOLANA_PACKET')
  if(buyers.length>3)
    throw Error('LAUNCH_ROUTE_INITIAL_BUY_COUNT_LIMIT_EXCEEDED')
  return {
    venue:input.venue,mintAddress,poolId,signedCreate:tx,
    signedInitialBuys:buyers,
    platformFeeLamports,platformFeeRecipient,
    mainnetJitoLandingProven:false,submitted:false,
    note:buyers.length?
      'Signed pool and buys constructed together. No Jito broadcast; public first purchase not guaranteed.':
      'Signed create transaction only. No chain submission.'
  }
}

/**
 * Protocol-level launch creation adapters backed by exact locally executed
 * 2026 Pump.fun CreateV2 and Raydium LaunchLab InitializeV2 instructions.
 *
 * This module performs NO blockchain writes. Only a caller with a separate
 * durable attempt reservation and explicit user authorization may submit
 * returned signed bytes. Exposed for the Stance Marketing validation gate.
 */
import {
  Connection, ComputeBudgetProgram, Keypair, PublicKey,
  TransactionMessage, VersionedTransaction,
} from '@solana/web3.js'
import {NATIVE_MINT, TOKEN_PROGRAM_ID} from '@solana/spl-token'
import {Raydium,TxVersion,LaunchpadConfig,LAUNCHPAD_PROGRAM,getPdaLaunchpadConfigId,getPdaLaunchpadPoolId} from '@raydium-io/raydium-sdk-v2'
import {PUMP_SDK,PUMP_PROGRAM_ID} from '@pump-fun/pump-sdk'
import BN from 'bn.js'
import {
  appendAtomicLaunchFee,AtomicLaunchFee,LaunchFeeAdjustedTransaction
} from './atomicLaunchFee'

export const VERIFIED_LAUNCHLAB_MAINNET_PROGRAM='LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj'
export const VERIFIED_PUMP_MAINNET_PROGRAM='6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P'

export interface VerifiedTokenMetadata {
  name:string;symbol:string;uri:string
}

function validateMetadata(metadata:VerifiedTokenMetadata):void{
  const nameBytes=Buffer.byteLength(metadata.name?.trim()||'','utf8')
  const tickerBytes=Buffer.byteLength(metadata.symbol?.trim()||'','utf8')
  if(nameBytes<1||nameBytes>32||tickerBytes<1||tickerBytes>10||
    !/^https:\/\//i.test(metadata.uri||'')||metadata.uri.length>200)
    throw Error('LAUNCH_METADATA_LIMIT_OR_URI_INVALID')
}

export async function buildPumpFunCreateV2WithAtomicFee(params:{
  owner:Keypair
  mint:Keypair
  connection:Connection
  metadata:VerifiedTokenMetadata
  fee:AtomicLaunchFee|null
}):Promise<LaunchFeeAdjustedTransaction>{
  validateMetadata(params.metadata)
  if(PUMP_PROGRAM_ID.toBase58()!==VERIFIED_PUMP_MAINNET_PROGRAM)
    throw Error('PUMP_DEPLOYED_PROGRAM_ID_CHANGED')
  const ix=await PUMP_SDK.createV2Instruction({
    mint:params.mint.publicKey,
    user:params.owner.publicKey,creator:params.owner.publicKey,
    name:params.metadata.name,symbol:params.metadata.symbol,
    uri:params.metadata.uri,mayhemMode:false,
  })
  if(!ix.programId.equals(PUMP_PROGRAM_ID))
    throw Error('PUMP_CREATEV2_INSTRUCTION_NOT_FROM_PUMP_PROGRAM')
  const {blockhash}=await params.connection.getLatestBlockhash('confirmed')
  const tx=new VersionedTransaction(new TransactionMessage({
    payerKey:params.owner.publicKey,recentBlockhash:blockhash,
    instructions:[ComputeBudgetProgram.setComputeUnitLimit({units:800000}),ix]
  }).compileToV0Message())
  return appendAtomicLaunchFee(tx,params.owner,[params.mint],params.fee)
}

export interface VerifiedLaunchLabPrepared extends LaunchFeeAdjustedTransaction{
  poolId:PublicKey
  baseMint:PublicKey
  quoteMint:PublicKey
}
export async function buildLaunchLabInitializeV2WithAtomicFee(params:{
  owner:Keypair
  mint:Keypair
  connection:Connection
  metadata:VerifiedTokenMetadata
  fee:AtomicLaunchFee|null
  creatorBuyLamports:number
  decimals:number
}):Promise<VerifiedLaunchLabPrepared>{
  validateMetadata(params.metadata)
  if(LAUNCHPAD_PROGRAM.toBase58()!==VERIFIED_LAUNCHLAB_MAINNET_PROGRAM)
    throw Error('LAUNCHLAB_DEPLOYED_PROGRAM_ID_CHANGED')
  if(!Number.isSafeInteger(params.creatorBuyLamports)||params.creatorBuyLamports<0||
    params.creatorBuyLamports>100*1_000_000_000)
    throw Error('LAUNCHLAB_CREATOR_BUY_INVALID_AMOUNT')
  if(!Number.isSafeInteger(params.decimals)||params.decimals<0||params.decimals>9)
    throw Error('LAUNCHLAB_INVALID_DECIMALS')
  const configId=getPdaLaunchpadConfigId(LAUNCHPAD_PROGRAM,NATIVE_MINT,0,0).publicKey
  const raw=await params.connection.getAccountInfo(configId,'confirmed')
  if(!raw?.owner.equals(LAUNCHPAD_PROGRAM))
    throw Error('LAUNCHLAB_MAINNET_CONFIG_REQUIRED')
  const configInfo=LaunchpadConfig.decode(raw.data)
  if(!configInfo.mintB.equals(NATIVE_MINT))
    throw Error('LAUNCHLAB_SOL_QUOTE_CONFIG_REQUIRED')
  const raydium=await Raydium.load({
    owner:params.owner,connection:params.connection,
    cluster:'mainnet',disableFeatureCheck:true,blockhashCommitment:'confirmed'
  })
  const built=await raydium.launchpad.createLaunchpad({
    programId:LAUNCHPAD_PROGRAM,mintA:params.mint.publicKey,
    decimals:params.decimals,
    name:params.metadata.name,symbol:params.metadata.symbol,
    uri:params.metadata.uri,migrateType:'cpmm',
    configId,configInfo,mintBDecimals:9,mintBProgram:TOKEN_PROGRAM_ID,
    txVersion:TxVersion.V0,slippage:new BN(100),
    buyAmount:new BN(String(params.creatorBuyLamports)),
    createOnly:params.creatorBuyLamports===0,
    extraSigners:[params.mint]
  })
  if(!Array.isArray(built.transactions)||built.transactions.length!==1)
    throw Error('LAUNCHLAB_UNEXPECTED_MULTI_TRANSACTION_CREATION')
  const transaction=(built.transactions[0] as any).transaction||built.transactions[0]
  if(!(transaction instanceof VersionedTransaction))
    throw Error('LAUNCHLAB_BUILDER_DID_NOT_PRODUCE_V0')
  const signed=appendAtomicLaunchFee(transaction,params.owner,[params.mint],params.fee)
  return {...signed,
    poolId:getPdaLaunchpadPoolId(LAUNCHPAD_PROGRAM,params.mint.publicKey,NATIVE_MINT).publicKey,
    baseMint:params.mint.publicKey,quoteMint:NATIVE_MINT
  }
}

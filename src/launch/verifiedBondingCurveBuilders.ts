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
import {PUMP_SDK,PUMP_PROGRAM_ID,OnlinePumpSdk,bondingCurvePda,getBuyTokenAmountFromSolAmount} from '@pump-fun/pump-sdk'
import BN from 'bn.js'
import {
  appendAtomicLaunchFee,AtomicLaunchFee,LaunchFeeAdjustedTransaction
} from './atomicLaunchFee'

export const VERIFIED_LAUNCHLAB_MAINNET_PROGRAM='LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj'
export const VERIFIED_PUMP_MAINNET_PROGRAM='6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P'
export const verifiedPumpCurveAddress=(mint:PublicKey):PublicKey=>bondingCurvePda(mint)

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

/**
 * Native CreateV2 plus the creator's FIRST purchase, PREPARED as a signed
 * ordered Jito group. Create + platform fee remains ONE atomic transaction;
 * the next signed transaction buys tokens on the just-created bonding curve.
 *
 * We intentionally never pretend the combined create+fee+buy can fit into a
 * single 1232-byte Solana packet: it exceeds Solana's packet limit. Building
 * each signed packet separately permits an actual ordered Jito submission.
 *
 * This function performs only reads/signing. Its two original signatures
 * must be durably journaled and submitted TOGETHER by an authorized caller.
 */
export async function buildPumpFunCreateV2AndCreatorBuyBundleWithAtomicFee(params:{
  owner:Keypair
  mint:Keypair
  connection:Connection
  metadata:VerifiedTokenMetadata
  creatorBuyLamports:number
  fee:AtomicLaunchFee|null
}):Promise<LaunchFeeAdjustedTransaction & {
  creatorBuyTransaction:VersionedTransaction
  creatorTokenUnits:bigint
}>{
  validateMetadata(params.metadata)
  if(PUMP_PROGRAM_ID.toBase58()!==VERIFIED_PUMP_MAINNET_PROGRAM)
    throw Error('PUMP_DEPLOYED_PROGRAM_ID_CHANGED')
  if(!Number.isSafeInteger(params.creatorBuyLamports) ||
    params.creatorBuyLamports<10_000 ||
    params.creatorBuyLamports>10*1_000_000_000)
    throw Error('PUMP_CREATOR_BUY_INVALID_LAMPORTS')
  const online=new OnlinePumpSdk(params.connection)
  const [global,feeConfig]=await Promise.all([
    online.fetchGlobal(),online.fetchFeeConfig()
  ])
  const quoteAmount=new BN(params.creatorBuyLamports.toString())
  const amount=getBuyTokenAmountFromSolAmount({
    global,feeConfig,mintSupply:null,bondingCurve:null,
    quoteMint:NATIVE_MINT,amount:quoteAmount
  })
  if(!amount||amount.lte(new BN(0)))
    throw Error('PUMP_CREATOR_BUY_ZERO_TOKEN_QUOTE')
  const instructions=await PUMP_SDK.createV2AndBuyV2Instructions({
    global,mint:params.mint.publicKey,
    user:params.owner.publicKey,creator:params.owner.publicKey,
    name:params.metadata.name,symbol:params.metadata.symbol,
    uri:params.metadata.uri,
    amount,quoteAmount,mayhemMode:false,
  })
  if(!Array.isArray(instructions)||instructions.length<2)
    throw Error('PUMP_CREATE_AND_CREATOR_BUY_INSTRUCTIONS_INVALID')
  const pumpIndexes=instructions.map((ix,index)=>
    ix.programId.equals(PUMP_PROGRAM_ID)?index:-1).filter(i=>i>=0)
  if(pumpIndexes.length!==2||pumpIndexes[0]!==0 ||
    pumpIndexes[1]!==instructions.length-1)
    throw Error('PUMP_EXPECTED_CREATE_THEN_EXACTLY_ONE_CREATOR_BUY')
  const [createInstruction,...buyInstructions]=instructions
  const {blockhash}=await params.connection.getLatestBlockhash('confirmed')
  const create=new VersionedTransaction(new TransactionMessage({
    payerKey:params.owner.publicKey,recentBlockhash:blockhash,
    instructions:[
      ComputeBudgetProgram.setComputeUnitLimit({units:550000}),
      createInstruction
    ]
  }).compileToV0Message())
  const signed=appendAtomicLaunchFee(create,params.owner,[params.mint],params.fee)
  const creatorBuyTransaction=new VersionedTransaction(new TransactionMessage({
    payerKey:params.owner.publicKey,recentBlockhash:blockhash,
    instructions:[
      ComputeBudgetProgram.setComputeUnitLimit({units:650000}),
      ...buyInstructions
    ]
  }).compileToV0Message())
  creatorBuyTransaction.sign([params.owner])
  if(creatorBuyTransaction.serialize().length>1232)
    throw Error('PUMP_CREATOR_BUY_TRANSACTION_EXCEEDS_SOLANA_PACKET')
  if(creatorBuyTransaction.message.header.numRequiredSignatures!==1)
    throw Error('PUMP_CREATOR_BUY_UNEXPECTED_SIGNER')
  return {...signed,creatorBuyTransaction,creatorTokenUnits:BigInt(amount.toString())}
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
  if(!transaction || transaction.version!==0 ||
    typeof transaction.serialize!=='function')
    throw Error('LAUNCHLAB_BUILDER_DID_NOT_PRODUCE_V0')
  // Recent Raydium SDK builds emit v0 messages with address lookup tables.
  // Fetch their on-chain contents before modifying the signed message; changing
  // the compiled instructions without these tables used to abort every launch.
  const lookupTables=[]
  for(const lookup of transaction.message.addressTableLookups){
    const resolved=await params.connection.getAddressLookupTable(
      lookup.accountKey,{commitment:'confirmed'})
    if(!resolved.value || !resolved.value.key.equals(lookup.accountKey))
      throw Error('LAUNCHLAB_ADDRESS_LOOKUP_TABLE_UNAVAILABLE')
    lookupTables.push(resolved.value)
  }
  // SDK account fetching/building can consume a large part of blockhash TTL.
  // Refresh immediately before final signing; submitters must not cache the
  // resulting signed bytes beyond the current blockhash validity window.
  const {blockhash}=await params.connection.getLatestBlockhash('confirmed')
  const signed=appendAtomicLaunchFee(transaction,params.owner,[params.mint],params.fee,{
    addressLookupTableAccounts:lookupTables,recentBlockhash:blockhash
  })
  return {...signed,
    poolId:getPdaLaunchpadPoolId(LAUNCHPAD_PROGRAM,params.mint.publicKey,NATIVE_MINT).publicKey,
    baseMint:params.mint.publicKey,quoteMint:NATIVE_MINT
  }
}

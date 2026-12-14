/**
 * Official PumpSwap 2.1.0 direct pool creation adapter.
 * Requires an existing SPL mint, funded owner token + WSOL accounts, and
 * a real Pool index. NOT the Pump.fun bonding-curve/token-creation path.
 *
 * Read-only account discovery and signed transaction PREPARATION only.
 * No submission, market-making, payment or account mutations occur here.
 */
import {
  Connection,Keypair,PublicKey,VersionedTransaction,TransactionMessage,
  ComputeBudgetProgram
} from '@solana/web3.js'
import {
  NATIVE_MINT,TOKEN_PROGRAM_ID,getAssociatedTokenAddressSync,getAccount,getMint
} from '@solana/spl-token'
import {OnlinePumpAmmSdk,PUMP_AMM_SDK} from '@pump-fun/pump-swap-sdk'
import BN from 'bn.js'
import {
  AtomicLaunchFee,appendAtomicLaunchFee,LaunchFeeAdjustedTransaction
} from './atomicLaunchFee'

export const PUMPSWAP_PROGRAM_ID=new PublicKey('pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA')
export const PUMPSWAP_GLOBAL_ID=new PublicKey('ADyA8hdefvWN2dbGGWFotbzWxrAvLW83WG6QCVXvJKqw')

const MAX_U64=(1n<<64n)-1n

export interface VerifiedPumpSwapPoolCreation extends LaunchFeeAdjustedTransaction{
  poolId:PublicKey
  baseMint:PublicKey
  quoteMint:PublicKey
  baseVault:PublicKey
  quoteVault:PublicKey
  baseDepositedUnits:bigint
  quoteDepositedLamports:bigint
}

export async function buildVerifiedPumpSwapDirectPool(params:{
  connection:Connection
  owner:Keypair
  baseMint:PublicKey
  baseUnits:bigint
  solLamports:bigint
  poolIndex?:number
  fee:AtomicLaunchFee|null
}):Promise<VerifiedPumpSwapPoolCreation>{
  const {connection,owner,baseMint,baseUnits,solLamports,fee}=params
  const poolIndex=params.poolIndex??0
  if(!Number.isSafeInteger(poolIndex)||poolIndex<0||poolIndex>65535)
    throw Error('PUMPSWAP_POOL_INDEX_OUT_OF_RANGE')
  for(const [key,units] of [['BASE',baseUnits],['SOL',solLamports]] as const)
    if(typeof units!=='bigint'||units<=0n||units>MAX_U64)
      throw Error('PUMPSWAP_INVALID_'+key+'_LIQUIDITY')
  if(baseMint.equals(NATIVE_MINT))throw Error('PUMPSWAP_NON_WSOL_BASE_MINT_REQUIRED')
  const [program,global]=await Promise.all([
    connection.getAccountInfo(PUMPSWAP_PROGRAM_ID,'confirmed'),
    connection.getAccountInfo(PUMPSWAP_GLOBAL_ID,'confirmed')
  ])
  if(!program?.executable||!global?.owner.equals(PUMPSWAP_PROGRAM_ID))
    throw Error('PUMPSWAP_MAINNET_PROGRAM_OR_GLOBAL_NOT_AVAILABLE')
  const mint=await getMint(connection,baseMint,'confirmed',TOKEN_PROGRAM_ID)
  if(mint.decimals>9)throw Error('PUMPSWAP_UNSUPPORTED_BASE_DECIMALS')
  const [baseATA,quoteATA]=[
    getAssociatedTokenAddressSync(baseMint,owner.publicKey,false,TOKEN_PROGRAM_ID),
    getAssociatedTokenAddressSync(NATIVE_MINT,owner.publicKey,false,TOKEN_PROGRAM_ID)
  ]
  const [baseAccount,quoteAccount]=await Promise.all([
    getAccount(connection,baseATA,'confirmed',TOKEN_PROGRAM_ID),
    getAccount(connection,quoteATA,'confirmed',TOKEN_PROGRAM_ID)
  ])
  if(baseAccount.amount<baseUnits||quoteAccount.amount<solLamports)
    throw Error('PUMPSWAP_UNDERFUNDED_OWNER_LIQUIDITY_ACCOUNTS')
  const sdk=new OnlinePumpAmmSdk(connection)
  const state=await sdk.createPoolSolanaState(
    poolIndex,owner.publicKey,baseMint,NATIVE_MINT)
  if(await connection.getAccountInfo(state.poolKey,'confirmed'))
    throw Error('PUMPSWAP_POOL_ALREADY_EXISTS_ABORT')
  const result=await PUMP_AMM_SDK.createPoolInstructions(
    state,new BN(baseUnits.toString()),new BN(solLamports.toString()))
  const ixs=Array.isArray(result)?result:(result as any)?.instructions
  if(!Array.isArray(ixs)||ixs.length<1||!ixs.some((x:any)=>x.programId.equals(PUMPSWAP_PROGRAM_ID)))
    throw Error('PUMPSWAP_SDK_CREATE_POOL_INSTRUCTION_MISSING')
  const {blockhash}=await connection.getLatestBlockhash('confirmed')
  const tx=new VersionedTransaction(new TransactionMessage({
    payerKey:owner.publicKey,recentBlockhash:blockhash,
    instructions:[ComputeBudgetProgram.setComputeUnitLimit({units:850000}),...ixs]
  }).compileToV0Message())
  const signed=appendAtomicLaunchFee(tx,owner,[],fee)
  return {
    ...signed,
    poolId:state.poolKey,
    baseMint,quoteMint:NATIVE_MINT,
    baseVault:state.poolBaseTokenAccount,
    quoteVault:state.poolQuoteTokenAccount,
    baseDepositedUnits:baseUnits,quoteDepositedLamports:solLamports
  }
}

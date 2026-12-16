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
  ComputeBudgetProgram,SystemProgram,TransactionInstruction
} from '@solana/web3.js'
import {
  NATIVE_MINT,TOKEN_PROGRAM_ID,getAssociatedTokenAddressSync,getAccount,getMint,
  createAssociatedTokenAccountIdempotentInstruction,createSyncNativeInstruction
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
  wsolTopUpLamports:bigint
  wsolAtaCreated:boolean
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
  const baseAccount=await getAccount(connection,baseATA,'confirmed',TOKEN_PROGRAM_ID)
  if(baseAccount.amount<baseUnits)
    throw Error('PUMPSWAP_UNDERFUNDED_OWNER_BASE_TOKENS')
  // A user funding a freshly generated wallet has SOL, not pre-wrapped
  // WSOL. Include ATA creation and wrap instructions INSIDE the exact
  // same signed pool-create transaction so a failed pool cannot strand
  // SOL in an earlier independent funding transaction.
  const existingQuote=await connection.getAccountInfo(quoteATA,'confirmed')
  if(existingQuote&&!existingQuote.owner.equals(TOKEN_PROGRAM_ID))
    throw Error('PUMPSWAP_WSOL_ACCOUNT_HAS_WRONG_OWNER')
  const quoteAccount=existingQuote
    ?await getAccount(connection,quoteATA,'confirmed',TOKEN_PROGRAM_ID)
    :null
  const heldWsol=quoteAccount?.amount??0n
  const wsolTopUpLamports=solLamports>heldWsol?solLamports-heldWsol:0n
  if(wsolTopUpLamports>BigInt(Number.MAX_SAFE_INTEGER))
    throw Error('PUMPSWAP_WSOL_TOPUP_EXCEEDS_SAFE_LAMPORTS')
  const rent=existingQuote?0:
    await connection.getMinimumBalanceForRentExemption(165,'confirmed')
  const fees=BigInt(fee?.lamports||0)
  const ownerLamports=await connection.getBalance(owner.publicKey,'confirmed')
  // Check only unavoidable native outlays here. The exact signed pool
  // creation is simulated by the launch API before it reserves or broadcasts
  // the original transaction. No arbitrary 0.015 SOL or 0.20 SOL wallet gate.
  const feeQuoteReserve=BigInt(await connection.getMinimumBalanceForRentExemption(0,'confirmed'))
  if(BigInt(ownerLamports)<wsolTopUpLamports+BigInt(rent)+fees+feeQuoteReserve+5_000n)
    throw Error('PUMPSWAP_OWNER_UNDERFUNDED_FOR_ATOMIC_WSOL_WRAP_AND_FEE')
  const wsolPrep:TransactionInstruction[]=[]
  if(!existingQuote){
    wsolPrep.push(createAssociatedTokenAccountIdempotentInstruction(
      owner.publicKey,quoteATA,owner.publicKey,NATIVE_MINT,
      TOKEN_PROGRAM_ID))
  }
  if(wsolTopUpLamports>0n){
    wsolPrep.push(SystemProgram.transfer({
      fromPubkey:owner.publicKey,toPubkey:quoteATA,
      lamports:Number(wsolTopUpLamports)
    }))
    wsolPrep.push(createSyncNativeInstruction(quoteATA,TOKEN_PROGRAM_ID))
  }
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
    instructions:[ComputeBudgetProgram.setComputeUnitLimit({units:850000}),...wsolPrep,...ixs]
  }).compileToV0Message())
  const signed=appendAtomicLaunchFee(tx,owner,[],fee)
  return {
    ...signed,
    poolId:state.poolKey,
    baseMint,quoteMint:NATIVE_MINT,
    baseVault:state.poolBaseTokenAccount,
    quoteVault:state.poolQuoteTokenAccount,
    baseDepositedUnits:baseUnits,quoteDepositedLamports:solLamports,
    wsolTopUpLamports,wsolAtaCreated:!existingQuote
  }
}

/**
 * No-send Raydium CPMM pool-only creation source adapter.
 *
 * Verified separately against genuine Raydium mainnet BPF on a private
 * Solana local validator (Stance Marketing acceptance).
 * Caller must create/fund the mint, mint-owner ATA and liquidity BEFORE
 * calling. This module never broadcasts or collects any fee by itself.
 */
import {Connection,Keypair,PublicKey,VersionedTransaction} from '@solana/web3.js'
import {NATIVE_MINT,TOKEN_PROGRAM_ID} from '@solana/spl-token'
import {readCpmmMint} from './cpmmMintSupport'
import {Raydium,TxVersion,CREATE_CPMM_POOL_PROGRAM,CREATE_CPMM_POOL_FEE_ACC} from '@raydium-io/raydium-sdk-v2'
import BN from 'bn.js'
import {AtomicLaunchFee,appendAtomicLaunchFee,LaunchFeeAdjustedTransaction} from './atomicLaunchFee'

const MAX_U64=(1n<<64n)-1n

function checkUnits(amount:bigint,what:string):void{
  if(typeof amount!=='bigint'||amount<=0n||amount>MAX_U64)
    throw Error('CPMM_INVALID_'+what+'_AMOUNT')
}

export interface VerifiedCpmmPoolCreation extends LaunchFeeAdjustedTransaction{
  poolId:PublicKey
  lpMint:PublicKey
  baseVault:PublicKey
  quoteVault:PublicKey
  mint:PublicKey
  liquidityTokenUnits:bigint
  liquiditySolLamports:bigint
  protocolFeeLamports:bigint
  protocolFeeReceiver:PublicKey
  feeConfigId:PublicKey
}

export async function buildVerifiedCpmmPoolOnly(params:{
  owner:Keypair
  connection:Connection
  mint:PublicKey
  mintDecimals:number
  tokenUnits:bigint
  solLamports:bigint
  fee:AtomicLaunchFee|null
}):Promise<VerifiedCpmmPoolCreation>{
  const {owner,connection,mint,mintDecimals,tokenUnits,solLamports,fee}=params
  checkUnits(tokenUnits,'TOKEN_LIQUIDITY')
  checkUnits(solLamports,'SOL_LIQUIDITY')
  if(!Number.isSafeInteger(mintDecimals)||mintDecimals<0||mintDecimals>9)
    throw Error('CPMM_INVALID_DECIMALS')
  if(mint.equals(NATIVE_MINT))throw Error('CPMM_BASE_MINT_MUST_BE_NON_WSOL')
  const mintInfo=await readCpmmMint(connection,mint)
  if(mintInfo.decimals!==mintDecimals)
    throw Error('CPMM_MINT_DECIMALS_CHANGED')
  const cpmmProgram=await connection.getAccountInfo(CREATE_CPMM_POOL_PROGRAM,'confirmed')
  if(!cpmmProgram?.executable)throw Error('CPMM_REAL_PROGRAM_NOT_EXECUTABLE')
  const sdk=await Raydium.load({
    owner,connection,cluster:'mainnet',disableFeatureCheck:true,
    disableLoadToken:true,blockhashCommitment:'confirmed'
  })
  await sdk.account.fetchWalletTokenAccounts({forceUpdate:true})
  const configs=await sdk.api.getCpmmConfigs()
  const config=configs.find(x=>Number(x.index)===0)
  if(!config||!Number.isSafeInteger(Number(config.createPoolFee))||
    Number(config.createPoolFee)<=0)
    throw Error('CPMM_STANDARD_CONFIG_INVALID')
  // Raydium resolves Token-2022 transfer-fee metadata using its own mint
  // adapter. Classic SPL keeps its original stable request shape.
  const mintA=mintInfo.tokenStandard==='token2022'
    ?await sdk.token.getTokenInfo(mint)
    :{address:mint.toBase58(),decimals:mintDecimals,
      programId:TOKEN_PROGRAM_ID.toBase58()}
  if(mintInfo.tokenStandard==='token2022'&&
     (!mintA||mintA.programId!==mintInfo.programId.toBase58()))
    throw Error('CPMM_TOKEN_2022_SDK_MINT_PROGRAM_MISMATCH')
  const built=await sdk.cpmm.createPool({
    programId:CREATE_CPMM_POOL_PROGRAM,poolFeeAccount:CREATE_CPMM_POOL_FEE_ACC,
    mintA,
    mintB:{address:NATIVE_MINT.toBase58(),decimals:9,
      programId:TOKEN_PROGRAM_ID.toBase58()},
    mintAAmount:new BN(tokenUnits.toString()),mintBAmount:new BN(solLamports.toString()),
    startTime:new BN(0),feeConfig:config,associatedOnly:true,
    ownerInfo:{useSOLBalance:true},txVersion:TxVersion.V0,
    computeBudgetConfig:{units:600000,microLamports:50000}
  })
  const addr=(built as any).extInfo?.address
  const tx=(built as any).transaction
  if(!(tx instanceof VersionedTransaction)||!addr?.poolId||!addr?.lpMint||
    !addr?.vaultA||!addr?.vaultB)
    throw Error('CPMM_SDK_INCOMPLETE_CREATE_TRANSACTION')
  if(await connection.getAccountInfo(addr.poolId,'confirmed'))
    throw Error('CPMM_POOL_ALREADY_EXISTS_ABORT')
  const signed=appendAtomicLaunchFee(tx,owner,(built as any).signers||[],fee)
  return {
    ...signed,
    poolId:addr.poolId,lpMint:addr.lpMint,
    baseVault:addr.vaultA,quoteVault:addr.vaultB,
    mint,liquidityTokenUnits:tokenUnits,liquiditySolLamports:solLamports,
    protocolFeeLamports:BigInt(String(config.createPoolFee)),
    protocolFeeReceiver:CREATE_CPMM_POOL_FEE_ACC,
    feeConfigId:new PublicKey(config.id)
  }
}

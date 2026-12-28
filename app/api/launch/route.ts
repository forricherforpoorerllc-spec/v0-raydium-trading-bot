import {launchPlatformFeeLamports,mintOnlyPlatformFeeLamports} from '@/src/launch/launchPricing'
import { NextRequest, NextResponse } from 'next/server'
import {
  type Connection,
  Keypair,
  PublicKey,
  SendTransactionError,
  SystemProgram,
  Transaction,
  TransactionMessage,
  VersionedTransaction,
  sendAndConfirmTransaction,
  LAMPORTS_PER_SOL,
} from '@solana/web3.js'
import {
  createInitializeMintInstruction,
  createMintToInstruction,
  createBurnCheckedInstruction,
  AuthorityType,
  createSetAuthorityInstruction,
  TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountInstruction,
  getAssociatedTokenAddressSync,
  getMint,
  getAccount,
  NATIVE_MINT,
  getMinimumBalanceForRentExemptMint,
  MINT_SIZE,
} from '@solana/spl-token'
import bs58 from 'bs58'
import { uploadPumpMetadata } from '@/src/launch/pinataMetadata'
import {buildSharedPumpCreateTx} from '@/src/launch/pumpfunSharedCreate'
import {createSPLTokenWithMetadata,exactSplMintSupply} from '@/src/launch/splMintWithMetadata'
import {
  createToken2022WithOnMintMetadata,token2022RevokeMetadataAuthorityTx,
} from '@/src/launch/token2022Metadata'
import {getTokenMetadata} from '@solana/spl-token'
import {validateFungibleMetadata} from '@/src/launch/metaplexMetadata'
import {calculatePumpLaunchBudget} from '@/src/launch/pumpLaunchBudget'
import {validateToken2022TransferFee} from '@/src/launch/token2022TransferFee'
import {reserveLaunchAttempt,updateLaunchAttempt,findLaunchAttempt,recordConfirmedLaunchOutcome,LaunchAttemptConflict} from '@/lib/launch-attempts'
import {reconcileSavedLaunchAttempt} from '@/lib/launch-reconciliation'
import {listTradeJournal} from '@/src/tradeJournal'
import {listCustodyJournal} from '@/src/custodyJournal'
import { sendJitoBundle,JitoLaunchPreSubmissionError } from '@/src/jito'
import { selectPoolLaunchRoute } from '@/src/launch/poolRoutePolicy'
import { backupWalletsVerified } from '@/lib/wallet-recovery'
import { getUserId } from '@/lib/user'
import { liveLaunchPersistenceIssue,liveAmmV4ReleaseIssue } from '@/lib/launch-runtime'
import { submitCustodyTransfer } from '@/src/custodySettlement'
import { planExactSolDistribution } from '@/src/rotationFunding'
import {exactCpmmPoolAmounts} from '@/src/launch/cpmmLiquidityUnits'
import {buildVerifiedCpmmPoolOnly} from '@/src/launch/verifiedCpmmPoolBuilder'
import {readCpmmMint} from '@/src/launch/cpmmMintSupport'
import {settleConfirmedPoolAuthorityChanges} from '@/lib/pool-authority-followups'
import {buildVerifiedAmmV4CreateAndInitialBuys} from '@/src/launch/verifiedAmmV4BundleBuilder'
import {AmmV4NativeBudgetError,quoteAmmV4WalletBudget,requireAmmV4NativeBudget} from '@/src/launch/ammV4PoolCostQuote'
import {buildVerifiedPumpSwapDirectPool,PUMPSWAP_PROGRAM_ID} from '@/src/launch/verifiedPumpSwapPoolBuilder'
import {buildLaunchLabInitializeV2WithAtomicFee,VERIFIED_LAUNCHLAB_MAINNET_PROGRAM,
  buildPumpFunCreateV2WithAtomicFee,buildPumpFunCreateV2AndCreatorBuyBundleWithAtomicFee,
  verifiedPumpCurveAddress,VERIFIED_PUMP_MAINNET_PROGRAM
} from '@/src/launch/verifiedBondingCurveBuilders'
import {readLaunchLabGraduation,readPumpfunGraduation} from '@/src/launch/graduationStatus'
import {submitVerifiedCpmmPoolOnly,submitVerifiedDirectPoolOnly} from '@/src/launch/verifiedDirectCpmmSettlement'
import {verifySignedVersionedTransaction} from '@/src/launch/verifiedJitoLaunchEnvelope'
import {verifyFinalizedAtomicLaunchFee} from '@/lib/launch-atomic-fee-receipt'
import { randomBytes } from 'crypto'
import * as path from 'node:path'
import {claimPlatformWalletProof} from '@/lib/platform-wallet-issuance'
import {readTemporaryLaunchWallet,recordTemporaryLaunchWallet,registerTemporaryLaunchGeneratedWallets} from '@/lib/temporary-launch-wallet'

// ── Constants ──────────────────────────────────────────────────────────────────
const PUMPPORTAL_URL = process.env.PUMPPORTAL_URL || 'https://pumpportal.fun/api/trade-local'
import { getConnection } from '@/lib/rpc'

/** Save encrypted admin/snipe wallet keys before any possible chain submission. */
function backupLaunchKeys(
  userId: string, launchRecoveryId: string, tokenAddress: string,
  wallets: Keypair[], role: 'admin' | 'trading' | 'mint',
): void {
  const key = process.env.SESSION_ENCRYPTION_KEY || ''
  if (!/^[0-9a-fA-F]{64}$/.test(key)) {
    throw new Error('Launch requires SESSION_ENCRYPTION_KEY for encrypted wallet recovery')
  }
  const createdAt = new Date().toISOString()
  backupWalletsVerified(wallets.map(kp => ({
    sessionId:launchRecoveryId, userId, lap:0, role,
    publicKey:kp.publicKey.toBase58(),privateKey:bs58.encode(kp.secretKey),
    tokenAddress,createdAt,
  })))
  if(role==='trading'&&readTemporaryLaunchWallet(launchRecoveryId))
    registerTemporaryLaunchGeneratedWallets(launchRecoveryId,userId,
      wallets.map(kp=>kp.publicKey.toBase58()))
}

// ── Distribute SOL from admin wallet to trading wallets ───────────────────────
// Called before startSession so wallets have SOL on lap 1.
// Transfer receipts are persisted with the existing custody journal.
async function distributeToTradingWallets(
  adminKeypair: Keypair,
  wallets: Array<{ address: string }>,
  totalSolToDistribute: number,
  connection: Connection,
  custodySessionId: string,
): Promise<void> {
  if (wallets.length === 0) return
  const PLATFORM_FEE_WALLET_ADDR = process.env.PLATFORM_FEE_WALLET || '5bVGpohGj5YPq783rV21eQrN43VHPUYiBB2A5898uX1s'
  const LAUNCH_FEE_BPS = parseInt(process.env.PLATFORM_FEE_BPS || '150', 10)
  const GAS_RESERVE_LAMPORTS = Math.ceil(0.02 * LAMPORTS_PER_SOL) // reserve ~0.02 SOL for tx fees
  const adminBalance = await connection.getBalance(adminKeypair.publicKey, 'confirmed')
  const requestedLamports = Math.floor(totalSolToDistribute * LAMPORTS_PER_SOL)
  if (!Number.isFinite(totalSolToDistribute) || requestedLamports <= 0) {
    throw new Error('Trading distribution amount must be greater than 0 SOL')
  }

  const feeLamports = Math.floor(requestedLamports * LAUNCH_FEE_BPS / 10_000)
  const requiredLamports = requestedLamports + feeLamports + GAS_RESERVE_LAMPORTS
  if (adminBalance < requiredLamports) {
    throw new Error(
      `Auto-trade funding needs ${(requiredLamports / LAMPORTS_PER_SOL).toFixed(4)} SOL total ` +
      `(${totalSolToDistribute.toFixed(4)} SOL to wallets + fee + gas reserve)`
    )
  }

  // Apply the SAME lamport-preserving plan as normal wallet distribution.
  // Reject an underfunded or non-unique set before a fee is sent.
  if(!Number.isInteger(LAUNCH_FEE_BPS)||LAUNCH_FEE_BPS<0||LAUNCH_FEE_BPS>=10_000)
    throw Error('Invalid launch distribution platform fee')
  const recipients=wallets.map(w=>new PublicKey(w.address))
  if(new Set(recipients.map(x=>x.toBase58())).size!==recipients.length ||
      recipients.some(x=>x.equals(adminKeypair.publicKey)))
    throw Error('Launch distribution requires distinct non-admin wallets')
  const plan=planExactSolDistribution({
    grossLamports:requestedLamports,walletCount:wallets.length,
    feeBps:0,jitterPercent:10,minLamports:2_000_000,
  })
  const walletAmountList=wallets.map((wallet,i)=>({
    wallet,lamports:plan.amountLamports[i],
  }))

  // Platform fee tx
  if (feeLamports > 0) {
    const { blockhash } = await connection.getLatestBlockhash('confirmed')
    const feeTx = new Transaction()
    feeTx.recentBlockhash = blockhash
    feeTx.feePayer = adminKeypair.publicKey
    feeTx.add(SystemProgram.transfer({
      fromPubkey: adminKeypair.publicKey,
      toPubkey: new PublicKey(PLATFORM_FEE_WALLET_ADDR),
      lamports: feeLamports,
    }))
    await submitCustodyTransfer(connection, feeTx, adminKeypair, [], {sessionId:custodySessionId})
  }

  // Distribute to trading wallets in batches of 20 to stay within tx size limits
  const BATCH_SIZE = 20
  for (let i = 0; i < walletAmountList.length; i += BATCH_SIZE) {
    const batch = walletAmountList.slice(i, i + BATCH_SIZE)
    const { blockhash } = await connection.getLatestBlockhash('confirmed')
    const distTx = new Transaction()
    distTx.recentBlockhash = blockhash
    distTx.feePayer = adminKeypair.publicKey
    for (const { wallet, lamports } of batch) {
      if (lamports > 0) {
        distTx.add(SystemProgram.transfer({
          fromPubkey: adminKeypair.publicKey,
          toPubkey: new PublicKey(wallet.address),
          lamports,
        }))
      }
    }
    if (distTx.instructions.length > 0) {
      await submitCustodyTransfer(connection, distTx, adminKeypair, [], {sessionId:custodySessionId})
    }
  }
}

/** The same existing customer session manager/worker used by Raydium CPMM.
 * No parallel strategy, no new session page, no independently submitted swaps.
 * Called ONLY after the original launch and atomic platform fee finalize.
 */
async function startVerifiedLaunchedTradingSession(params:{
  userId:string;name:string;symbol:string;tokenAddress:string;poolId:string;
  poolType:'LaunchLab'|'PumpSwap';admin:Keypair;connection:Connection;
  launchRecoveryId:string;walletCount:number;totalSol:number;
  strategy:'INCREASE_MAKERS_VOLUME'|'INCREASE_VOLUME_ONLY'|'INCREASE_HOLDERS';
}):Promise<{sessionId:string;status:'created'|'starting';error?:string}>{
  const {getSessionManager}=await import('@/lib/session-manager')
  const mgr=getSessionManager()
  const result=await mgr.createSession({
    tokenAddress:params.tokenAddress,
    tokenName:params.name,tokenSymbol:params.symbol,
    strategy:params.strategy,walletCount:params.walletCount,
    adminKeyMode:'import',adminPrivateKey:bs58.encode(params.admin.secretKey),
    solToDistribute:params.totalSol,
    temporaryRecoveryAccepted:true,residualCustodyAccepted:true,
    userId:params.userId,
    poolInfo:{
      poolId:params.poolId,poolType:params.poolType,
      baseMint:params.tokenAddress,
      quoteMint:'So11111111111111111111111111111111111111112',
    },
  })
  // The session ID must survive ANY subsequent funding/start failure. Users
  // need that original recovery reference, not a generic launch error that
  // can tempt a second irreversible payment.
  try{
    await distributeToTradingWallets(params.admin,result.wallets,
      params.totalSol,params.connection,params.launchRecoveryId)
    if(!(await mgr.startSession(result.sessionId)))
      throw Error('LAUNCH_TRADING_SESSION_START_NOT_ACCEPTED')
    return {sessionId:result.sessionId,status:'starting'}
  }catch(error:any){
    return {sessionId:result.sessionId,status:'created',
      error:'Trading funding/start incomplete; reconcile original session and transfer receipts: '+
        String(error?.message||error).slice(0,160)}
  }
}

// ── pump.fun helpers ──────────────────────────────────────────────────────────

async function uploadToIPFS(params: {
  name: string; symbol: string; description: string; imageUri: string
  twitter?: string; telegram?: string; website?: string
}): Promise<string> {
  // Resolve image bytes — supports both remote URLs and data: URIs (from file uploads)
  let imgBuf: Buffer
  let imgMime = 'image/png'
  if (params.imageUri.startsWith('data:')) {
    const commaIdx = params.imageUri.indexOf(',')
    if (commaIdx === -1) throw new Error('Invalid data URI: missing comma separator')
    const header = params.imageUri.slice(5, commaIdx) // strip 'data:'
    const b64 = params.imageUri.slice(commaIdx + 1)
    imgMime = header.split(';')[0] || 'image/png'
    imgBuf = Buffer.from(b64, 'base64')
  } else {
    const imgRes = await fetch(params.imageUri)
    if (!imgRes.ok) throw new Error(`Failed to fetch image: ${imgRes.status}`)
    imgBuf = Buffer.from(await imgRes.arrayBuffer())
    imgMime = imgRes.headers.get('content-type')?.split(';')[0] || 'image/png'
  }

  return uploadPumpMetadata({
    name:params.name,
    symbol:params.symbol,
    description:params.description,
    image:imgBuf,
    imageMime:imgMime,
    twitter:params.twitter,
    telegram:params.telegram,
    website:params.website,
  });
}

async function buildPumpfunCreateTx(
  adminKeypair: Keypair,
  mintKeypair: Keypair,
  metadataUri: string,
  devBuySol: number,
  tokenName: string,
  tokenSymbol: string,
  slippage = 5,
  priorityFee = 0.0001,
):Promise<VersionedTransaction> {
  // Same construction, signer checks and encoding used by the verified CLI.
  return buildSharedPumpCreateTx(adminKeypair,mintKeypair,{
    name:tokenName,symbol:tokenSymbol,uri:metadataUri,
  },{
    devBuySol,slippagePercent:slippage,priorityFeeSol:priorityFee,
    portalUrl:PUMPPORTAL_URL,
  })
}

async function buildPumpfunSnipeTx(
  walletKeypair: Keypair,
  mintAddress: string,
  solAmount: number,
  slippage = 5,
  priorityFee = 0.0001,
): Promise<VersionedTransaction> {
  const body = {
    publicKey: walletKeypair.publicKey.toBase58(),
    action: 'buy',
    mint: mintAddress,
    amount: String(solAmount),
    denominatedInSol: 'true',
    slippage,
    priorityFee,
    pool: 'pump',
  }
  const res = await fetch(PUMPPORTAL_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`PumpPortal buy API ${res.status}: ${(await res.text()).slice(0, 300)}`)
  const bytes = new Uint8Array(Buffer.from(await res.arrayBuffer()))
  const tx = VersionedTransaction.deserialize(bytes)
  tx.sign([walletKeypair])
  return tx
}

async function buildRaydiumCpmmSnipeTx(
  walletKeypair: Keypair,
  mintAddress: string,
  poolId: string,
  solAmount: number,
  connection: Connection,
): Promise<VersionedTransaction> {
  // @ts-ignore
  const { Raydium, TxVersion, CurveCalculator } = await import('@raydium-io/raydium-sdk-v2') as {
    Raydium: any
    TxVersion: any
    CurveCalculator: any
  }
  // @ts-ignore
  const { default: BN } = await import('bn.js') as { default: new (...args: any[]) => any }

  const WSOL = 'So11111111111111111111111111111111111111112'
  const raydium = await Raydium.load({
    owner: walletKeypair,
    connection,
    cluster: 'mainnet',
    disableFeatureCheck: true,
    disableLoadToken: true,
    blockhashCommitment: 'confirmed',
  })

  await raydium.account.fetchWalletTokenAccounts()
  const { poolInfo: cpmmPoolInfo, poolKeys: cpmmKeys, rpcData } = await raydium.cpmm.getPoolInfoFromRpc(poolId)
  const amountIn = new BN(Math.floor(solAmount * LAMPORTS_PER_SOL).toString())
  const baseIn = WSOL === cpmmPoolInfo.mintA.address
  const swapResult = CurveCalculator.swapBaseInput(
    amountIn,
    baseIn ? rpcData.baseReserve : rpcData.quoteReserve,
    baseIn ? rpcData.quoteReserve : rpcData.baseReserve,
    rpcData.configInfo!.tradeFeeRate,
    rpcData.configInfo!.creatorFeeRate,
    rpcData.configInfo!.protocolFeeRate,
    rpcData.configInfo!.fundFeeRate,
    rpcData.enableCreatorFee,
  )

  const { execute } = await raydium.cpmm.swap({
    poolInfo: cpmmPoolInfo,
    poolKeys: cpmmKeys,
    inputAmount: amountIn,
    swapResult,
    slippage: 0.05,
    baseIn,
    txVersion: TxVersion.V0,
    computeBudgetConfig: { units: 600_000, microLamports: 50_000 },
  })

  const result = await execute({ sendAndConfirm: false })
  const signedTx = (result as any)?.signedTx as VersionedTransaction | undefined
  if (!signedTx) {
    throw new Error('Raydium SDK did not return signedTx for CPMM snipe build')
  }
  return signedTx
}

async function buildRaydiumCpmmSnipeTxWithRetry(
  walletKeypair: Keypair,
  mintAddress: string,
  poolId: string,
  solAmount: number,
  connection: Connection,
): Promise<VersionedTransaction> {
  let lastErr: any
  const maxAttempts = 5
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await buildRaydiumCpmmSnipeTx(walletKeypair, mintAddress, poolId, solAmount, connection)
    } catch (err: any) {
      lastErr = err
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 1_200 * attempt))
      }
    }
  }
  throw lastErr
}

// SPL mint + metadata are constructed by src/launch/splMintWithMetadata.

async function revokeAuthority(
  adminKeypair:Keypair,mintAddress:string,
  authorityType:AuthorityType,connection:Connection,sessionId='mint_authority',
):Promise<string|null> {
  const mint=new PublicKey(mintAddress)
  const account=await connection.getAccountInfo(mint,'confirmed')
  if(!account || (!account.owner.equals(TOKEN_PROGRAM_ID)&&
                  !account.owner.equals(TOKEN_2022_PROGRAM_ID)))
    throw Error('UNSUPPORTED_MINT_PROGRAM_FOR_AUTHORITY_REVOCATION')
  const programId=account.owner
  const existing=await getMint(connection,mint,'confirmed',programId)
  const authority=authorityType===AuthorityType.MintTokens
    ? existing.mintAuthority : existing.freezeAuthority
  if(!authority)return null
  if(!authority.equals(adminKeypair.publicKey))
    throw Error('MINT_AUTHORITY_SIGNER_MISMATCH')
  const tx=new Transaction().add(createSetAuthorityInstruction(
    mint,adminKeypair.publicKey,authorityType,null,[],programId,
  ))
  const sig=await submitCustodyTransfer(
    connection,tx,adminKeypair,[],{sessionId},
  )
  const verified=await getMint(connection,mint,'confirmed',programId)
  const remaining=authorityType===AuthorityType.MintTokens
    ? verified.mintAuthority : verified.freezeAuthority
  if(remaining)throw Error('AUTHORITY_REVOCATION_RECEIPT_UNCERTAIN_'+sig)
  return sig
}

// ── Main handler ──────────────────────────────────────────────────────────────

interface LaunchBody {
  mode: 'pumpfun' | 'raydium' | 'pumpswap' | 'launchlab'
  /** Stable browser-generated UUID, required for funded Pump.fun launch. */
  requestId?: string
  adminPrivateKey?: string
  adminWalletProof?:string
  sourceLaunchRecoveryId?:string
  temporaryRecoveryAccepted?:boolean
  name: string
  symbol: string
  description: string
  imageUri?: string
  metadataUri?: string
  twitter?: string
  telegram?: string
  website?: string
  // pump.fun
  devBuySol?: number
  snipeCount?: number
  snipeSolPerWallet?: number
  // SPL mint program: classic by default; Token-2022 has its own on-mint metadata.
  tokenStandard?: 'spl'|'token2022'
  revokeMetadataUpdate?: boolean
  token2022TransferFee?:{basisPoints:number;maximumFeeBaseUnits:string}
  // Raydium
  initialLiquiditySol?: number
  liquidityTokenPct?: number
  totalSupply?: number
  decimals?: number
  burnLp?: boolean
  createPool?: boolean
  existingMintAddress?: string
  poolIndex?:number
  // Post-launch
  revokeMint?: boolean
  revokeFreeze?: boolean
  jitoTipLamports?: number
  dryRun?: boolean
  // Auto-trade after launch
  startTrading?: boolean
  tradingStrategy?: 'INCREASE_MAKERS_VOLUME' | 'INCREASE_VOLUME_ONLY' | 'INCREASE_HOLDERS'
  tradingWalletCount?: number
  tradingSolToDistribute?: number
}

export async function POST(req: NextRequest) {
  const authErr = (await import('@/lib/auth')).requireAuth(req)
  if (authErr) return authErr

  let body: LaunchBody
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 })
  }

  if(!body || typeof body!=='object'||Array.isArray(body))
    return NextResponse.json({ok:false,error:'Invalid launch request'},{status:400})

  const { mode, adminPrivateKey, name, symbol, dryRun = false } = body
  // The server-level dry-run gate is authoritative. A browser cannot opt out
  // by sending dryRun:false while the deployment explicitly forbids spends.
  if(process.env.DRY_RUN==='true' && dryRun!==true)
    return NextResponse.json({
      ok:false,error:'DRY_RUN_LIVE_LAUNCH_DISABLED: request a preview explicitly',
    },{status:409})

  // A new token needs a name/symbol. Creating an AMM v4 pool on an
  // existing classic SPL mint does not re-mint or change metadata, so the
  // authenticated Create Pool & Snipe flow must not demand those fields.
  const existingAmmV4PoolWithBuys=mode==='raydium' &&
    Number.isSafeInteger(body.snipeCount) && body.snipeCount>0 &&
    typeof body.existingMintAddress==='string' && !!body.existingMintAddress.trim()
  if (!mode || (mode!=='pumpswap' && !existingAmmV4PoolWithBuys && (!name || !symbol))) {
    return NextResponse.json({ ok: false, error: 'mode, name, and symbol are required for new-token creation' }, { status: 400 })
  }
  if(!['pumpfun','raydium','pumpswap','launchlab'].includes(mode))
    return NextResponse.json({ok:false,error:'Unknown launch mode'},{status:400})
  // An existing mint is not a new mint-only operation. Do not create a
  // durable launch reservation that can never be terminally confirmed.
  if(mode==='raydium' && body.existingMintAddress && body.createPool===false)
    return NextResponse.json({ok:false,
      error:'An existing mint requires pool creation. For mint-only, omit existingMintAddress.',
    },{status:400})
  if(body.snipeCount!==undefined &&
     (!Number.isSafeInteger(body.snipeCount)||body.snipeCount<0||body.snipeCount>3))
    return NextResponse.json({ok:false,
      error:'SNIPE_WALLET_COUNT_OUT_OF_RANGE: expected an integer between 0 and 3',
    },{status:400})
  if(body.startTrading && (mode==='launchlab'||mode==='pumpswap')){
    if(body.temporaryRecoveryAccepted!==true)
      return NextResponse.json({ok:false,error:'Generated trading wallets require 12-hour recovery authorization before launch.'},{status:422})
    if(body.tradingWalletCount!==undefined &&
       (!Number.isSafeInteger(body.tradingWalletCount)||body.tradingWalletCount<1||body.tradingWalletCount>100))
      return NextResponse.json({ok:false,error:'Trading wallet count must be 1–100.'},{status:400})
    if(body.tradingSolToDistribute!==undefined &&
       (typeof body.tradingSolToDistribute!=='number'||
        !Number.isFinite(body.tradingSolToDistribute)||
        body.tradingSolToDistribute<=0||body.tradingSolToDistribute>500))
      return NextResponse.json({ok:false,error:'Trading distribution must be positive SOL within the supported funding limit.'},{status:400})
    if(body.tradingStrategy!==undefined &&
       !['INCREASE_MAKERS_VOLUME','INCREASE_VOLUME_ONLY','INCREASE_HOLDERS'].includes(body.tradingStrategy))
      return NextResponse.json({ok:false,error:'Invalid existing trading strategy'},{status:400})
    // The real wallet distribution requires 2M lamports per wallet. Its
    // jitter may reduce an individual allocation by up to 10%. Detect that
    // constraint BEFORE any paid, irreversible mint or pool signature.
    const count=body.tradingWalletCount??20
    const distribution=body.tradingSolToDistribute??1
    if(Math.floor(distribution*LAMPORTS_PER_SOL)<
       count*2_300_000)
      return NextResponse.json({ok:false,
        error:'Increase trading SOL or reduce wallet count (minimum funded balance per wallet).'
      },{status:422})
  }
  // LaunchLab standard uses the on-chain 2026 InitializeV2 curve +
  // optional SAME-transaction creator purchase. No unsupported separate
  // sniper wallet, custom vesting, authority changes, or auto-trading.
  if(mode==='launchlab'){
    if(dryRun)return NextResponse.json({ok:false,error:'LaunchLab dry-run cannot certify an onchain launch; no launch submitted.'},{status:422})
    if(body.existingMintAddress||body.snipeCount||
      body.revokeMint||body.revokeFreeze||body.burnLp||
      body.tokenStandard==='token2022'||body.token2022TransferFee)
      return NextResponse.json({ok:false,
        error:'LaunchLab standard requires a NEW classic SPL mint with no sniper wallets, authority changes or trading session.'},{status:422})
    if(body.decimals!==undefined&&body.decimals!==6)
      return NextResponse.json({ok:false,error:'LaunchLab standard currently uses 6 decimals.'},{status:422})
    if(typeof body.devBuySol!=='number'||
      !Number.isFinite(body.devBuySol)||body.devBuySol<0||body.devBuySol>10)
      return NextResponse.json({ok:false,error:'LaunchLab creator purchase must be 0-10 SOL.'},{status:400})
    if(!body.requestId||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.requestId))
      return NextResponse.json({ok:false,error:'Stable UUID is required for LaunchLab token creation.'},{status:400})
    if(!body.metadataUri?.trim()&&!body.imageUri?.trim())
      return NextResponse.json({ok:false,error:'LaunchLab token requires metadata URI or an image for Pinata upload.'},{status:400})
    if(body.metadataUri!==undefined&&
      (!/^https:\/\//i.test(body.metadataUri)||body.metadataUri.length>200))
      return NextResponse.json({ok:false,error:'Invalid HTTPS LaunchLab metadata URI.'},{status:400})
    if(!body.metadataUri&&!process.env.PINATA_JWT)
      return NextResponse.json({ok:false,error:'Pinata JWT required for LaunchLab metadata upload.'},{status:503})
    if(body.createPool===false)
      return NextResponse.json({ok:false,error:'LaunchLab is a bonding-curve launch, not mint-only.'},{status:422})
  }
  // Direct PumpSwap is a pool on an EXISTING classic SPL token, not a
  // Pump.fun bonding-curve creation or Raydium initial-buy snipe.
  // Reject unsupported options before any wallet operation.
  if(mode==='pumpswap'){
    if(dryRun)return NextResponse.json({ok:false,
      error:'PumpSwap direct pool preview is not an execution proof. Run the funded pool creation when ready.'},{status:422})
    if(!body.existingMintAddress||typeof body.existingMintAddress!=='string')
      return NextResponse.json({ok:false,error:'PumpSwap requires an existing classic SPL token mint.'},{status:400})
    try{new PublicKey(body.existingMintAddress.trim())}
    catch{return NextResponse.json({ok:false,error:'Invalid PumpSwap existing token mint.'},{status:400})}
    if((body.snipeCount??0)!==0)
      return NextResponse.json({ok:false,error:'PUMPSWAP_INITIAL_BUY_NOT_VERIFIED_NO_SUBMISSION'},{status:422})
    if(body.tokenStandard==='token2022'||body.token2022TransferFee||body.createPool===false)
      return NextResponse.json({ok:false,error:'PumpSwap direct pool needs classic SPL mint and pool creation.'},{status:422})
    // Independent mint and freeze authority revocations are supported after
    // finalized pool+fee receipts. LP burn is not a PumpSwap pool action.
    if(body.burnLp)
      return NextResponse.json({ok:false,
        error:'PumpSwap pool liquidity does not use Raydium LP-token burning.'},{status:422})
    const amount=body.initialLiquiditySol,pct=body.liquidityTokenPct
    if(typeof amount!=='number'||!Number.isFinite(amount)||amount<=0||
      typeof pct!=='number'||!Number.isFinite(pct)||pct<=0||pct>100)
      return NextResponse.json({ok:false,error:'PumpSwap liquidity SOL and token percent must be positive.'},{status:400})
    if(body.poolIndex!==undefined&&
      (!Number.isSafeInteger(body.poolIndex)||body.poolIndex<0||body.poolIndex>65535))
      return NextResponse.json({ok:false,error:'PumpSwap pool index out of range.'},{status:400})
    if(!body.requestId||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.requestId))
      return NextResponse.json({ok:false,error:'Stable UUID requestId required for PumpSwap.'},{status:400})
  }
  // A Raydium pool and initial purchases must be prepared for ONE ordered
  // Jito bundle, not submitted as two independent stages. The current
  // CPMM builder requires an already-confirmed pool to construct swaps,
  // which cannot satisfy the requested initial-purchase ordering.
  // Block before metadata, funding, minting or any on-chain submission.
  // Never substitute a pool-only launch when purchases were requested.
  if(mode==='raydium'){
    if((body.snipeCount??0)>0){
      // The verified one-bundle AMM v4 adapter is scoped to an EXISTING SPL
      // mint. Minting a new token is a separate irreversible operation.
      // Never silently run the older two-stage CPMM pool+later-buy fallback.
      if(!body.existingMintAddress)
        return NextResponse.json({ok:false,
          error:'AMMV4_EXISTING_CLASSIC_SPL_MINT_REQUIRED: create the token first, then run Create Pool & Snipe.',
        },{status:422})
      if(dryRun)
        return NextResponse.json({ok:false,
          error:'AMMV4_ATOMIC_LAUNCH_REQUIRES_REAL_ONCHAIN_TEST: a preview cannot prove buyer fills.',
        },{status:422})
      if(body.burnLp||body.startTrading||body.revokeMint||body.revokeFreeze||
         body.tokenStandard==='token2022'||body.token2022TransferFee||body.createPool===false)
        return NextResponse.json({ok:false,
          error:'AMMV4_UNVERIFIED_POST_LAUNCH_OPTION: use an existing classic SPL mint and pool+buyers only.',
        },{status:422})
      if(!body.requestId||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.requestId))
        return NextResponse.json({ok:false,error:'Stable UUID required for atomic AMM v4 launch.'},{status:400})
      if(typeof body.snipeSolPerWallet!=='number'||
         !Number.isFinite(body.snipeSolPerWallet)||body.snipeSolPerWallet<=0)
        return NextResponse.json({ok:false,error:'AMMV4_INVALID_BUY_SOL_AMOUNT'},{status:400})
      try{new PublicKey(body.existingMintAddress.trim())}
      catch{return NextResponse.json({ok:false,error:'AMMV4_INVALID_EXISTING_MINT'},{status:400})}
    }else{
      const poolRoute=selectPoolLaunchRoute(0)
      if('code' in poolRoute)
        return NextResponse.json({ok:false,error:poolRoute.code},{status:422})
    }
  }
  if(body.tokenStandard && !['spl','token2022'].includes(body.tokenStandard))
    return NextResponse.json({ok:false,error:'Unknown token program'},{status:400})
  if(body.token2022TransferFee){
    if(body.tokenStandard!=='token2022')return NextResponse.json({
      ok:false,error:'Transfer fees require Token-2022 mint program',
    },{status:400})
    try{validateToken2022TransferFee(body.token2022TransferFee)}
    catch(error:any){return NextResponse.json({
      ok:false,error:String(error?.message||error),
    },{status:400})}
  }
  // CPMM supports eligible Token-2022 mints. Detect the actual mint owner
  // on-chain in the CPMM builder, not from an untrusted browser selection.
  // AMM v4/PumpSwap are different programs and retain their protocol checks.
  // Reject invalid pool size BEFORE creating a mint, reserving a paid
  // launch, uploading metadata, or submitting any transaction.
  if(mode==='raydium' && body.createPool!==false){
    const initial=body.initialLiquiditySol??5
    const percent=body.liquidityTokenPct??20
    if(typeof initial!=='number'||!Number.isFinite(initial)||initial<=0 ||
       typeof percent!=='number'||!Number.isFinite(percent)||
       percent<=0||percent>100){
      return NextResponse.json({ok:false,
        error:'Pool liquidity must be positive SOL and token allocation between 0 and 100 percent'
      },{status:400})
    }
  }
  if(!dryRun && mode==='raydium' && !body.existingMintAddress){
    if(!body.imageUri?.trim())
      return NextResponse.json({ok:false,error:'Token image is required for Metaplex metadata'},{status:400})
    if(!process.env.PINATA_JWT)
      return NextResponse.json({ok:false,error:'Metadata image/JSON upload unavailable: configure PINATA_JWT'},{status:503})
    try{
      // Validate token name/symbol and supply before any IPFS upload or SOL spend.
      validateFungibleMetadata({name:name.trim(),symbol:symbol.trim().toUpperCase(),uri:'https://ipfs.io/ipfs/bafybeigdyrztauzbzl5yfrkxsbl3krlrjkewgiwdzctne6g2jwqthxdtii'})
      exactSplMintSupply(body.totalSupply ?? 1_000_000_000,body.decimals ?? 9)
    }catch(error:any){
      return NextResponse.json({ok:false,error:error.message},{status:400})
    }
  }

  // Validate trading wallet count up-front so users don't silently get fewer wallets than requested
  if (body.tradingWalletCount !== undefined) {
    if (!Number.isSafeInteger(body.tradingWalletCount) || body.tradingWalletCount < 1 || body.tradingWalletCount > 100) {
      return NextResponse.json(
        { ok: false, error: 'tradingWalletCount must be between 1 and 100' },
        { status: 400 }
      )
    }
  }

  let adminKeypair: Keypair
  if (adminPrivateKey) {
    try {
      adminKeypair = Keypair.fromSecretKey(bs58.decode(adminPrivateKey))
    } catch {
      return NextResponse.json({ ok: false, error: 'Invalid adminPrivateKey' }, { status: 400 })
    }
  } else {
    adminKeypair = Keypair.generate()
  }

  // ── DRY RUN ───────────────────────────────────────────────────────────────
  if (dryRun) {
    const fakeMint = Keypair.generate().publicKey.toBase58()
    const shouldCreatePool = mode === 'raydium' ? body.createPool !== false : false

    // A preview must be side-effect free: no on-disk session, wallet funding,
    // sessionRunner, Jito submission, network trade, or auto-start.
    const tradingSession: undefined = undefined
    const note = body.startTrading
      ? 'Preview only: no trading session or wallet distribution was created or started.'
      : undefined

    return NextResponse.json({
      ok: true,
      data: {
        dryRun: true,
        adminWallet: adminKeypair.publicKey.toBase58(),
        generatedPrivateKey: adminPrivateKey ? undefined : bs58.encode(adminKeypair.secretKey),
        mintAddress: fakeMint,
        poolId: shouldCreatePool ? `POOL_${fakeMint.slice(0, 8)}` : undefined,
        bundleStatus: 'DRY RUN — no transactions sent',
        snipeCount: body.snipeCount || 0,
        tradingSession,
        note,
      },
    })
  }

  // The production signer cannot use ephemeral app paths for keys or journals.
  // This validation occurs before any live RPC send, funding or mint reservation.
  if(mode==='raydium'&&(body.snipeCount??0)>0){
    const releaseIssue=liveAmmV4ReleaseIssue()
    if(releaseIssue)return NextResponse.json({
      ok:false,error:releaseIssue,
    },{status:503})
  }
  const persistenceIssue=liveLaunchPersistenceIssue()
  if(persistenceIssue)return NextResponse.json({
    ok:false,error:persistenceIssue,retryBlocked:true,
  },{status:503})

  const launchUserId = getUserId(req)
  if (!launchUserId) return NextResponse.json({ok:false,error:'User identity required'},{status:401})
  // One stable recovery reference is used by the API, trade journal, and UI.
  const newMintOnly=mode==='raydium' && body.createPool===false && !body.existingMintAddress
  if(!dryRun && newMintOnly && (!body.requestId ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.requestId)))
    return NextResponse.json({ok:false,
      error:'A stable UUID request ID is required for mint-only creation; refresh the token wizard.'},
      {status:400})
  const launchRecoveryId = body.requestId || 'launch_' + Date.now() + '_' + randomBytes(4).toString('hex')
  let attemptReserved=false
  let possibleOnChainActivity=false
  const registerLaunchScope=()=>{
    const existing=readTemporaryLaunchWallet(launchRecoveryId)
    const adminAddress=adminKeypair.publicKey.toBase58()
    if(existing){
      if(existing.userId!==launchUserId||existing.adminAddress!==adminAddress)
        throw Error('TEMPORARY_LAUNCH_WALLET_MISMATCH')
      return
    }
    const source=body.sourceLaunchRecoveryId
      ?readTemporaryLaunchWallet(body.sourceLaunchRecoveryId):null
    if(body.sourceLaunchRecoveryId && (!source ||
       source.userId!==launchUserId||source.adminAddress!==adminAddress))
      throw Error('TEMPORARY_LAUNCH_SOURCE_WALLET_MISMATCH')
    const inheritedGenerated=source?.adminOrigin==='verified_generated'
    const generated=!!body.adminWalletProof || !adminPrivateKey||inheritedGenerated
    if(body.adminWalletProof && source?.adminOrigin!=='verified_generated')claimPlatformWalletProof(
      launchUserId,'admin',adminAddress,body.adminWalletProof,launchRecoveryId,
      process.env.SESSION_DIR||path.join(process.cwd(),'sessions'))
    recordTemporaryLaunchWallet(launchRecoveryId,launchUserId,adminAddress,
      generated?'verified_generated':'external_imported',undefined,Date.now(),
      body.temporaryRecoveryAccepted===true)
  }
  if(mode!=='pumpfun') {
    try {
      backupLaunchKeys(launchUserId,launchRecoveryId,body.existingMintAddress || 'pending-launch', [adminKeypair], 'admin')
      // Durable temporary recovery scope covers every supported launch mode.
      registerLaunchScope()
    } catch(error:any) {
      return NextResponse.json({ok:false,error:'Launch wallet recovery registration failed before funding: '+error.message},{status:503})
    }
  }

  let connection: Connection | undefined
  try {
    connection = getConnection()
    const jitoTip = body.jitoTipLamports ?? 100_000
    const snipeCount = Math.min(body.snipeCount ?? 0, 3) // Jito max 5 slots: 1 create + 3 snipes + 1 tip

    // ── Raydium AMM v4: atomic pool + 1-3 initial buyers ───────────────
    // Only this branch supports combined creation and purchases. The old
    // CPMM pool-only path below remains unchanged, with no sequential
    // fallback, post-launch volume trading, or independent buyer funding.
    if(mode==='raydium'&&snipeCount>0){
      const mint=new PublicKey(body.existingMintAddress!.trim())
      const mintInfo=await getMint(connection,mint,'confirmed',TOKEN_PROGRAM_ID)
      const liquiditySol=body.initialLiquiditySol??5
      const liquidityPct=body.liquidityTokenPct??20
      const amounts=exactCpmmPoolAmounts(
        BigInt(mintInfo.supply.toString()),liquidityPct,liquiditySol)
      const buyLamports=Math.floor(body.snipeSolPerWallet!*LAMPORTS_PER_SOL)
      if(!Number.isSafeInteger(buyLamports)||buyLamports<=0)
        return NextResponse.json({ok:false,error:'AMMV4_INVALID_BUY_LAMPORTS'},{status:400})
      if(!Number.isSafeInteger(jitoTip)||jitoTip<1000||jitoTip>5_000_000)
        return NextResponse.json({ok:false,error:'AMMV4_INVALID_JITO_TIP_LAMPORTS'},{status:400})
      const feeLamports=launchPlatformFeeLamports('raydium-amm-v4',snipeCount)
      if(!Number.isSafeInteger(feeLamports)||feeLamports<=0)
        return NextResponse.json({ok:false,error:'AMMV4_INVALID_PLATFORM_FEE'},{status:400})
      const platformFeeRecipient=new PublicKey(
        process.env.PLATFORM_FEE_WALLET||
        '5bVGpohGj5YPq783rV21eQrN43VHPUYiBB2A5898uX1s')
      const walletBudget=await quoteAmmV4WalletBudget(connection,adminKeypair.publicKey,{
        liquiditySol,buyerCount:snipeCount,buyerSol:body.snipeSolPerWallet!,
        separateTransferLamports:jitoTip,
      })
      if(walletBudget.liquidityLamports!==amounts.solLamports||
         walletBudget.buyerSpendLamports!==BigInt(buyLamports)||
         walletBudget.platformFeeLamports!==BigInt(feeLamports))
        throw Error('AMMV4_WALLET_BUDGET_AMOUNT_MISMATCH')
      // Reject underfunding before reservation. The builder independently
      // checks the actual prepared messages before any submission.
      requireAmmV4NativeBudget(walletBudget.availableLamports,[walletBudget.requiredLamports])
      const buyerFundingPerWallet=walletBudget.buyerFundingPerWallet
      // All checks above are read-only. The durable single-flight reservation
      // is created BEFORE any signing or network submission.
      try{
        reserveLaunchAttempt(launchUserId,launchRecoveryId,
          adminKeypair.publicKey.toBase58(),'raydium-amm-v4')
        attemptReserved=true
        updateLaunchAttempt(launchUserId,launchRecoveryId,{
          state:'reserved',mintAddress:mint.toBase58(),snipeCount
        })
      }catch(error:any){
        if(error instanceof LaunchAttemptConflict)
          return NextResponse.json({ok:false,
            error:'Existing AMM v4 pool/buyer attempt must be recovered; no duplicate creation.',
            recoveryId:error.existingRequestId,state:error.state,retryBlocked:true
          },{status:409})
        return NextResponse.json({ok:false,error:
          'AMMV4_REQUEST_REGISTRY_UNAVAILABLE: '+String(error?.message||error).slice(0,160)
        },{status:503})
      }
      const buyers=Array.from({length:snipeCount},()=>Keypair.generate())
      const buyerWallets=buyers.map(x=>x.publicKey.toBase58())
      // The only money-bearing wallet keys are backed up and fsynced in
      // encrypted recovery storage before their signatures can be broadcast.
      backupLaunchKeys(launchUserId,launchRecoveryId,mint.toBase58(),buyers,'trading')
      const marketSeed=Keypair.generate().publicKey
      updateLaunchAttempt(launchUserId,launchRecoveryId,{
        state:'prepared',mintAddress:mint.toBase58(),
        marketSeed:marketSeed.toBase58(),buyerWallets,snipeCount
      })
      const signed=await buildVerifiedAmmV4CreateAndInitialBuys({
        connection,owner:adminKeypair,baseMint:mint,
        baseDecimals:mintInfo.decimals,
        baseLiquidityUnits:amounts.tokenUnits,
        quoteLiquidityLamports:amounts.solLamports,
        marketId:marketSeed,marketProgramId:PublicKey.default,
        buyers:buyers.map(payer=>({payer,solLamports:BigInt(buyLamports)})),
        slippageBps:500,
        fee:{recipient:platformFeeRecipient,lamports:feeLamports},
        fundBuyersInsideCreate:true,
        ownerSeparateTransferLamports:jitoTip,
      })
      if(!signed.buyersFundedInsideCreate||
        signed.buyerFundingLamports.length!==snipeCount||
        signed.buyerFundingLamports.some(v=>v!==buyerFundingPerWallet))
        throw Error('AMMV4_ATOMIC_BUYER_FUNDING_NOT_INCLUDED_IN_CREATE')
      if(signed.create.feeAmountLamports!==feeLamports||
        signed.create.feeRecipient!==platformFeeRecipient.toBase58())
        throw Error('AMMV4_SIGNED_CREATE_PLATFORM_FEE_MISMATCH')
      verifySignedVersionedTransaction(signed.create.transaction)
      signed.buys.forEach(tx=>verifySignedVersionedTransaction(tx))
      const poolId=signed.poolId.toBase58()
      const createSig=bs58.encode(Buffer.from(signed.create.transaction.signatures[0]))
      updateLaunchAttempt(launchUserId,launchRecoveryId,{
        state:'possible_submission',mintAddress:mint.toBase58(),
        poolId,marketSeed:marketSeed.toBase58(),buyerWallets,snipeCount,
        platformFeeMode:'atomic-create',
        platformFeeLamports:feeLamports,
        platformFeeRecipient:platformFeeRecipient.toBase58(),
        platformFeeSignature:createSig,platformFeeStatus:'needs_review',
        note:'Original signed AMM v4 create includes 1-3 buyer native SOL funding and atomic fee; same-slot Jito receipts required',
      })
      possibleOnChainActivity=true
      let result:Awaited<ReturnType<typeof sendJitoBundle>>
      try {
        result=await sendJitoBundle(
          [signed.create.transaction,...signed.buys],
          connection,adminKeypair,jitoTip,launchRecoveryId,{
            venue:'raydium-amm-v4',poolId:signed.poolId,
            platformFee:{recipient:platformFeeRecipient,lamports:feeLamports},
          })
      }catch(error){
        if(error instanceof JitoLaunchPreSubmissionError){
          // Verified failure occurred BEFORE Jito journal or transport.
          possibleOnChainActivity=false
        }
        throw error
      }
      if(result.signatures?.length!==snipeCount+1||
        result.signatures[0]!==createSig)
        throw Error('AMMV4_ORIGINAL_CREATE_OR_BUY_SIGNATURE_MISMATCH')
      const bundleFinalized=result.status==='landed'
      let platformFeeStatus:'confirmed'|'needs_review'='needs_review'
      let note='AMM v4 bundle outcome unresolved; inspect original signatures. Do not retry or fund another wallet.'
      if(bundleFinalized){
        const poolAccount=await connection.getAccountInfo(signed.poolId,'finalized')
        if(!poolAccount?.owner.equals(new PublicKey(
          '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8')))
          throw Error('AMMV4_FINALIZED_POOL_OWNER_NOT_VERIFIED')
        for(const buyer of buyers){
          const ata=getAssociatedTokenAddressSync(mint,buyer.publicKey)
          const delivered=await getAccount(connection,ata,'finalized',TOKEN_PROGRAM_ID)
          if(!delivered.owner.equals(buyer.publicKey)||
            !delivered.mint.equals(mint)||delivered.amount<=0n)
            throw Error('AMMV4_INITIAL_BUYER_TOKEN_DELIVERY_NOT_VERIFIED')
        }
        try{
          const feeReceipt=await verifyFinalizedAtomicLaunchFee(
            connection,createSig,adminKeypair.publicKey.toBase58(),
            platformFeeRecipient.toBase58(),feeLamports)
          if(feeReceipt.proven)platformFeeStatus='confirmed'
          else note='AMM v4 pool and purchases finalized; original fee receipt requires read-only review.'
        }catch{
          note='AMM v4 pool and purchases finalized; original fee receipt temporarily unavailable.'
        }
        if(platformFeeStatus==='confirmed')
          note='AMM v4 create, three-stage ordered purchases and exact atomic platform fee finalized from the original signed Jito group.'
      }
      // Neither a Jito landing claim nor buyer balances substitute for proof
      // of the ORIGINAL, single atomic platform-fee transfer.
      const fullyAccepted=bundleFinalized&&platformFeeStatus==='confirmed'
      updateLaunchAttempt(launchUserId,launchRecoveryId,{
        state:fullyAccepted?'confirmed':'needs_review',
        mintAddress:mint.toBase58(),poolId,bundleId:result.bundleId,
        platformFeeStatus,platformFeeSignature:createSig,note,
      })
      return NextResponse.json({
        ok:fullyAccepted,
        ...(fullyAccepted?{}:{pending:true,retryBlocked:true,
          error:bundleFinalized
            ?'AMM v4 pool and initial buys finalized, but the original atomic fee receipt still requires read-only verification. No second payment or launch is allowed.'
            :'AMM v4 original Jito bundle has not been verified finalized; no new creation or buyer funding is permitted.'}),
        data:{
          mintAddress:mint.toBase58(),poolId,
          lpMint:signed.lpMint.toBase58(),marketSeed:marketSeed.toBase58(),
          recoveryId:launchRecoveryId,bundleId:result.bundleId,
          bundleStatus:result.status,submissionTransport:'jito',
          snipeCount,buyerWallets,
          buyerFundingInsideCreate:true,noManualWsolRequired:true,
          budget:{ownerNativeRequiredLamports:String(signed.ownerNativeRequiredLamports),
            protocolFeeLamports:String(signed.protocolFeeLamports),
            poolAccountRentLamports:String(signed.poolAccountRentLamports),
            createNetworkFeeLamports:String(signed.ownerCreateNetworkFeeLamports),
            separateTransferNetworkFeeLamports:String(signed.ownerSeparateTransferNetworkFeeLamports)},
          platformFeeStatus,platformFeeSignature:createSig,note,
        }
      },{status:fullyAccepted?200:202})
    }

    // ── pump.fun launch ───────────────────────────────────────────────────────
    // Raydium LaunchLab standard bonding curve (InitializeV2).
    // The original signed transaction creates a new mint, its curve,
    // optionally buys tokens for the creator and pays ONE platform fee.
    // No Jito bundle needed: all requested actions fit in the same tx.
    if(mode==='launchlab'){
      const amount=Math.floor((body.devBuySol||0)*LAMPORTS_PER_SOL)
      const feeLamports=launchPlatformFeeLamports('launchlab')
      if(!Number.isSafeInteger(amount)||!Number.isSafeInteger(feeLamports))
        throw Error('LAUNCHLAB_INVALID_CREATOR_BUY_OR_PLATFORM_FEE')
      const funding=body.startTrading?
        BigInt(Math.floor((body.tradingSolToDistribute??1)*LAMPORTS_PER_SOL)):0n
      const fundingFee=funding*150n/10000n
      // Verified local mainnet-BPF LaunchLab create+buy spent 0.0326996 SOL
      // outside the creator buy and platform fee. Keep a modest 0.04 SOL
      // rent/network cushion, then require a signed simulation before relay.
      // The former 0.12 SOL gate rejected wallets that could actually launch.
      const minimum=BigInt(amount+feeLamports)+40_000_000n+
        funding+fundingFee+(body.startTrading?20_000_000n:0n)
      const balance=await connection.getBalance(adminKeypair.publicKey,'confirmed')
      if(BigInt(balance)<minimum)
        return NextResponse.json({ok:false,
          error:'Insufficient SOL for LaunchLab creator buy, token+curve rent, and platform fee.',
          details:{balanceSol:balance/LAMPORTS_PER_SOL,
            requiredSol:Number(minimum)/LAMPORTS_PER_SOL}
        },{status:400})
      const feeRecipient=new PublicKey(
        process.env.PLATFORM_FEE_WALLET||
        '5bVGpohGj5YPq783rV21eQrN43VHPUYiBB2A5898uX1s')
      try{
        reserveLaunchAttempt(launchUserId,launchRecoveryId,
          adminKeypair.publicKey.toBase58(),'launchlab-standard')
        attemptReserved=true
      }catch(error:any){
        if(error instanceof LaunchAttemptConflict)
          return NextResponse.json({ok:false,
            error:'Existing LaunchLab token creation must be reconciled before another launch.',
            recoveryId:error.existingRequestId,state:error.state,retryBlocked:true
          },{status:409})
        return NextResponse.json({ok:false,
          error:'LaunchLab request registry unavailable: '+String(error?.message||error).slice(0,160)
        },{status:503})
      }
      // Generate mint and durably back up its private signer BEFORE signing
      // the first irreversible create transaction. Never return this key in
      // an API response or treat a mint signer as a user trading wallet.
      const mint=Keypair.generate()
      const mintAddress=mint.publicKey.toBase58()
      backupLaunchKeys(launchUserId,launchRecoveryId,mintAddress,[mint],'mint')
      updateLaunchAttempt(launchUserId,launchRecoveryId,{
        state:'prepared',mintAddress,snipeCount:0
      })
      // Allow a customer-supplied HTTPS metadata JSON URI. Otherwise use
      // the existing Pinata pipeline. Upload is done before any chain send.
      const metadataUri=body.metadataUri?.trim()||
        await uploadToIPFS({
          name:name.trim(),symbol:symbol.trim().toUpperCase(),
          description:body.description||name.trim(),
          imageUri:body.imageUri!,
          twitter:body.twitter,telegram:body.telegram,website:body.website
        })
      const built=await buildLaunchLabInitializeV2WithAtomicFee({
        owner:adminKeypair,mint,connection,
        metadata:{name:name.trim(),symbol:symbol.trim().toUpperCase(),
          uri:metadataUri},
        decimals:6,creatorBuyLamports:amount,
        fee:{recipient:feeRecipient,lamports:feeLamports}
      })
      verifySignedVersionedTransaction(built.transaction)
      if(built.feeAmountLamports!==feeLamports||
        built.feeRecipient!==feeRecipient.toBase58())
        throw Error('LAUNCHLAB_ATOMIC_FEE_VERIFICATION_FAILED')
      const poolId=built.poolId.toBase58()
      const signature=bs58.encode(Buffer.from(built.transaction.signatures[0]))
      updateLaunchAttempt(launchUserId,launchRecoveryId,{
        state:'possible_submission',mintAddress,poolId,metadataUri,
        platformFeeMode:'atomic-create',platformFeeSignature:signature,
        platformFeeRecipient:feeRecipient.toBase58(),platformFeeLamports:feeLamports,
        platformFeeStatus:'needs_review',
        note:'LaunchLab InitializeV2 signed with creator buy and atomic platform fee; original receipt pending'
      })
      possibleOnChainActivity=true
      const outcome=await submitVerifiedDirectPoolOnly(
        built.transaction,connection,launchRecoveryId,45000,'simulate-before-relay')
      let finalized=outcome.status==='landed'
      if(finalized){
        const [mintInfo,poolInfo]=await Promise.all([
          connection.getAccountInfo(mint.publicKey,'finalized'),
          connection.getAccountInfo(built.poolId,'finalized')
        ])
        if(!mintInfo?.owner.equals(TOKEN_PROGRAM_ID)||
          !poolInfo?.owner.equals(new PublicKey(VERIFIED_LAUNCHLAB_MAINNET_PROGRAM)))
          throw Error('LAUNCHLAB_FINALIZED_MINT_OR_CURVE_PROGRAM_MISMATCH')
        if(amount>0){
          const account=getAssociatedTokenAddressSync(
            mint.publicKey,adminKeypair.publicKey)
          const tokenAmount=await connection.getTokenAccountBalance(account,'finalized')
          if(BigInt(tokenAmount.value.amount)<=0n)
            throw Error('LAUNCHLAB_CREATOR_BUY_NOT_DELIVERED')
        }
      }
      let feeProven=false
      if(finalized){
        try{
          const fee=await verifyFinalizedAtomicLaunchFee(
            connection,signature,adminKeypair.publicKey.toBase58(),
            feeRecipient.toBase58(),feeLamports)
          feeProven=fee.proven
        }catch{/* original receipt remains needs_review */}
      }
      updateLaunchAttempt(launchUserId,launchRecoveryId,{
        state:finalized?'confirmed':'needs_review',
        mintAddress,poolId,bundleId:outcome.bundleId,metadataUri,
        platformFeeStatus:feeProven?'confirmed':'needs_review',
        platformFeeSignature:signature,
        note:finalized
          ?'LaunchLab standard curve and creator buy finalized; atomic fee '+(feeProven?'confirmed':'needs review')
          :'LaunchLab outcome unresolved; reconcile original signature, never retry',
      })
      let tradingSession:{sessionId:string;status:'created'|'starting';error?:string}|undefined
      let tradingNote:string|undefined
      if(body.startTrading){
        if(!finalized||!feeProven){
          tradingNote='Automatic trading not started until the original signed launch and platform fee receipts are finalized.'
        }else{
          try{
            tradingSession=await startVerifiedLaunchedTradingSession({
              userId:launchUserId,name:name.trim(),symbol:symbol.trim().toUpperCase(),
              tokenAddress:mintAddress,poolId,poolType:'LaunchLab',
              admin:adminKeypair,connection,launchRecoveryId,
              walletCount:body.tradingWalletCount??20,
              totalSol:body.tradingSolToDistribute??1,
              strategy:body.tradingStrategy||'INCREASE_MAKERS_VOLUME',
            })
            if(tradingSession.error)tradingNote=tradingSession.error
          }catch(error:any){
            tradingNote='Launch confirmed; trading session requires retry/review: '+
              String(error?.message||error).slice(0,180)
          }
        }
      }
      if(finalized){
        recordConfirmedLaunchOutcome(launchUserId,launchRecoveryId,{
          tradingSessionId:tradingSession?.sessionId,
          note:tradingNote,
          platformFeeStatus:feeProven?'confirmed':'needs_review',
          platformFeeSignature:signature,
        })
      }
      return NextResponse.json({
        ok:finalized,
        ...(finalized?{}:{
          pending:true,retryBlocked:true,
          error:'LaunchLab curve creation has not finalized. Reconcile the original signed transaction.'
        }),
        data:{
          adminWallet:adminKeypair.publicKey.toBase58(),
          mintAddress,poolId,metadataUri,recoveryId:launchRecoveryId,
          bundleId:outcome.bundleId,bundleStatus:finalized?'landed':outcome.status,
          submissionTransport:'rpc-direct',snipeCount:0,
          creatorBuyLamports:amount,
          tradingSession,tradingNote,
          platformFeeStatus:feeProven?'confirmed':'needs_review',
          platformFeeSignature:signature,
          note:'Standard LaunchLab bonding curve, configured for Raydium CPMM graduation. Automatic migration not certified by this test.'
        }
      },{status:finalized?200:202})
    }

    // PumpSwap DIRECT pool on a token already owned by this SPL wallet.
    // No initial buys, no Jito tip, no separate prepaid WSOL transfer.
    if(mode==='pumpswap'){
      const mint=new PublicKey(body.existingMintAddress!.trim())
      const token=await getMint(connection,mint,'confirmed',TOKEN_PROGRAM_ID)
      const amount=body.initialLiquiditySol!,pct=body.liquidityTokenPct!
      const liquidity=exactCpmmPoolAmounts(
        BigInt(token.supply.toString()),pct,amount)
      const feeLamports=launchPlatformFeeLamports('pumpswap')
      if(!Number.isSafeInteger(feeLamports)||feeLamports<1)
        throw Error('PUMPSWAP_INVALID_ATOMIC_PLATFORM_FEE')
      const recipient=new PublicKey(
        process.env.PLATFORM_FEE_WALLET||
        '5bVGpohGj5YPq783rV21eQrN43VHPUYiBB2A5898uX1s')
      const balance=await connection.getBalance(adminKeypair.publicKey,'confirmed')
      // Do not require an invented reserve. Check only unavoidable funding
      // (native WSOL top-up, live rent, the configured fee, and network fee),
      // then use an actual signed BPF simulation to prove the pool's CPI rent
      // and instruction costs before reserving a launch or sending any SOL.
      const ownerWsolAta=getAssociatedTokenAddressSync(
        NATIVE_MINT,adminKeypair.publicKey)
      const currentWsol=await connection.getAccountInfo(ownerWsolAta,'confirmed')
      const wrappedLamports=currentWsol
        ?(await getAccount(connection,ownerWsolAta,'confirmed')).amount:0n
      const nativeTopUp=liquidity.solLamports>wrappedLamports
        ?liquidity.solLamports-wrappedLamports:0n
      const rentAta=currentWsol?0n:
        BigInt(await connection.getMinimumBalanceForRentExemption(165,'confirmed'))
      const systemReserve=BigInt(await connection.getMinimumBalanceForRentExemption(0,'confirmed'))
      const funding=body.startTrading?
        BigInt(Math.floor((body.tradingSolToDistribute??1)*LAMPORTS_PER_SOL)):0n
      const fundingFee=funding*150n/10000n
      const needed=nativeTopUp+rentAta+systemReserve+BigInt(feeLamports)+5_000n+
        funding+fundingFee+(body.startTrading?20_000_000n:0n)
      if(BigInt(balance)<needed)
        return NextResponse.json({ok:false,
          error:'Insufficient SOL for PumpSwap liquidity, actual WSOL rent, platform fee, and requested trading funds.',
          details:{balanceSol:balance/LAMPORTS_PER_SOL,
            requiredSol:Number(needed)/LAMPORTS_PER_SOL}
        },{status:400})
      const built=await buildVerifiedPumpSwapDirectPool({
        connection,owner:adminKeypair,baseMint:mint,
        baseUnits:liquidity.tokenUnits,solLamports:liquidity.solLamports,
        poolIndex:body.poolIndex,fee:{recipient,lamports:feeLamports}
      })
      verifySignedVersionedTransaction(built.transaction)
      if(built.feeAmountLamports!==feeLamports||
        built.feeRecipient!==recipient.toBase58())
        throw Error('PUMPSWAP_ATOMIC_SIGNED_PLATFORM_FEE_MISMATCH')
      const signedFee=await connection.getFeeForMessage(
        built.transaction.message,'confirmed')
      if(signedFee.value===null||!Number.isSafeInteger(signedFee.value))
        return NextResponse.json({ok:false,
          error:'PumpSwap signed transaction network fee unavailable; nothing submitted.'
        },{status:503})
      const checked=await connection.simulateTransaction(built.transaction,{
        sigVerify:true,commitment:'confirmed'
      })
      if(checked.value.err)
        return NextResponse.json({ok:false,
          error:'PumpSwap pool creation cannot execute with the current wallet state; no SOL sent.',
          details:{simulationError:checked.value.err,
            balanceSol:balance/LAMPORTS_PER_SOL,
            requiredNativeFloorSol:Number(needed)/LAMPORTS_PER_SOL,
            transactionFeeLamports:signedFee.value,
          }
        },{status:400})
      try{
        reserveLaunchAttempt(launchUserId,launchRecoveryId,
          adminKeypair.publicKey.toBase58(),'pumpswap-pool')
        attemptReserved=true
        updateLaunchAttempt(launchUserId,launchRecoveryId,{
          state:'prepared',mintAddress:mint.toBase58(),snipeCount:0
        })
      }catch(error:any){
        if(error instanceof LaunchAttemptConflict)
          return NextResponse.json({ok:false,
            error:'Existing PumpSwap launch must be reconciled before another pool.',
            recoveryId:error.existingRequestId,state:error.state,retryBlocked:true
          },{status:409})
        return NextResponse.json({ok:false,
          error:'PumpSwap request registry unavailable: '+String(error?.message||error).slice(0,160)
        },{status:503})
      }
      const signature=bs58.encode(Buffer.from(built.transaction.signatures[0]))
      const poolId=built.poolId.toBase58()
      updateLaunchAttempt(launchUserId,launchRecoveryId,{
        state:'possible_submission',mintAddress:mint.toBase58(),poolId,
        platformFeeMode:'atomic-create',platformFeeSignature:signature,
        platformFeeRecipient:recipient.toBase58(),platformFeeLamports:feeLamports,
        platformFeeStatus:'needs_review',
        note:'Signed PumpSwap pool, atomic WSOL wrap and fee; original RPC receipt pending'
      })
      possibleOnChainActivity=true
      const outcome=await submitVerifiedDirectPoolOnly(
        built.transaction,connection,launchRecoveryId)
      const finalized=outcome.status==='landed'
      if(finalized){
        const pool=await connection.getAccountInfo(built.poolId,'finalized')
        if(!pool?.owner.equals(PUMPSWAP_PROGRAM_ID))
          throw Error('PUMPSWAP_FINALIZED_POOL_PROGRAM_MISMATCH')
      }
      let feeProven=false
      if(finalized){
        try{
          const receipt=await verifyFinalizedAtomicLaunchFee(
            connection,signature,adminKeypair.publicKey.toBase58(),
            recipient.toBase58(),feeLamports)
          feeProven=receipt.proven
        }catch{/* original fee remains needs_review without a second send */}
      }
      updateLaunchAttempt(launchUserId,launchRecoveryId,{
        state:finalized?'confirmed':'needs_review',
        mintAddress:mint.toBase58(),poolId,bundleId:outcome.bundleId,
        platformFeeStatus:feeProven?'confirmed':'needs_review',
        platformFeeSignature:signature,
        note:finalized
          ?'PumpSwap direct pool finalized; platform fee '+(feeProven?'confirmed':'needs review')
          :'Original direct PumpSwap pool outcome unresolved; do not retry',
      })
      // Only receipts from the original confirmed pool/fee authorize later
      // independent owner-signed mint/freeze changes. Fee cannot double-charge.
      const authorityChanges=await settleConfirmedPoolAuthorityChanges({
        mintRequested:body.revokeMint===true,
        freezeRequested:body.revokeFreeze===true,
        poolFinalized:finalized,platformFeeConfirmed:feeProven,
        revoke:kind=>revokeAuthority(adminKeypair,mint.toBase58(),
          kind==='mint'?AuthorityType.MintTokens:AuthorityType.FreezeAccount,
          connection,launchRecoveryId),
      })
      const postLaunchTxs=authorityChanges.signatures
      const postLaunchErrors=authorityChanges.errors
      let tradingSession:{sessionId:string;status:'created'|'starting';error?:string}|undefined
      let tradingNote:string|undefined
      if(body.startTrading){
        if(!finalized||!feeProven)
          tradingNote='Automatic trading not started until original signed pool and fee are finalized.'
        else{
          try{
            const mintName=name?.trim()||'Token '+mint.toBase58().slice(0,8)
            const mintSymbol=symbol?.trim()?.toUpperCase()||mint.toBase58().slice(0,6)
            tradingSession=await startVerifiedLaunchedTradingSession({
              userId:launchUserId,name:mintName,symbol:mintSymbol,
              tokenAddress:mint.toBase58(),poolId,poolType:'PumpSwap',
              admin:adminKeypair,connection,launchRecoveryId,
              walletCount:body.tradingWalletCount??20,
              totalSol:body.tradingSolToDistribute??1,
              strategy:body.tradingStrategy||'INCREASE_MAKERS_VOLUME',
            })
            if(tradingSession.error)tradingNote=tradingSession.error
          }catch(error:any){
            tradingNote='PumpSwap pool confirmed; trading session requires retry/review: '+
              String(error?.message||error).slice(0,180)
          }
        }
      }
      if(finalized){
        recordConfirmedLaunchOutcome(launchUserId,launchRecoveryId,{
          tradingSessionId:tradingSession?.sessionId,
          note:[tradingNote,...postLaunchErrors].filter(Boolean).join(' ')||undefined,
          postLaunchTxs,postLaunchErrors,
          platformFeeStatus:feeProven?'confirmed':'needs_review',
          platformFeeSignature:signature,
        })
      }
      return NextResponse.json({
        ok:finalized,
        ...(finalized?{}:{
          pending:true,retryBlocked:true,
          error:'PumpSwap pool creation not finalized; reconcile the original signed transaction.'
        }),
        data:{
          adminWallet:adminKeypair.publicKey.toBase58(),
          mintAddress:mint.toBase58(),poolId,recoveryId:launchRecoveryId,
          bundleId:outcome.bundleId,bundleStatus:finalized?'landed':outcome.status,
          submissionTransport:'rpc-direct',
          platformFeeStatus:feeProven?'confirmed':'needs_review',
          platformFeeSignature:signature,
          wrappedSolLamports:built.wsolTopUpLamports.toString(),
          snipeCount:0,tradingSession,tradingNote,postLaunchTxs,postLaunchErrors,
          note:'PumpSwap direct pool created for existing SPL token.'
        }
      },{status:finalized?200:202})
    }

    if (mode === 'pumpfun') {
      // A previously uploaded HTTPS JSON URI is valid for native CreateV2.
      // Old PumpPortal launches retain their existing image upload contract.
      const useNativePumpCurve=snipeCount===0&&!body.startTrading&&
        !body.revokeMint&&!body.revokeFreeze&&
        body.tokenStandard!=='spl'&&!body.token2022TransferFee
      const directMetadata=useNativePumpCurve&&
        typeof body.metadataUri==='string'?body.metadataUri.trim():''
      if(directMetadata&&(!/^https:\/\//i.test(directMetadata)||
        directMetadata.length>200))
        return NextResponse.json({ok:false,
          error:'Native Pump metadata URI must be valid HTTPS JSON, at most 200 characters'
        },{status:400})
      if (!body.imageUri && !directMetadata) {
        return NextResponse.json({ ok: false, error: 'imageUri or native metadataUri required for pump.fun launch' }, { status: 400 })
      }

      let launchBudget: ReturnType<typeof calculatePumpLaunchBudget>
      try {
        launchBudget=calculatePumpLaunchBudget({
          devBuySol:body.devBuySol,
          snipeCount:body.snipeCount,
          snipeSolPerWallet:body.snipeSolPerWallet,
          jitoTipLamports:body.jitoTipLamports,
        })
      } catch(e:any) {
        return NextResponse.json({ok:false,error:e?.message || 'Invalid Pump.fun launch configuration'},{status:400})
      }
      // Important: cost gate precedes IPFS upload, platform fee, funding and
      // ANY signed mainnet submission. Never charge an underfunded launch.
      const ownerBalanceLamports=await connection.getBalance(adminKeypair.publicKey,'confirmed')
      if(ownerBalanceLamports<launchBudget.requiredLamports){
        return NextResponse.json({ok:false,error:'Insufficient SOL for Pump.fun launch; no funds sent.',
          details:{
            balanceSol:ownerBalanceLamports/LAMPORTS_PER_SOL,
            requiredSol:launchBudget.requiredLamports/LAMPORTS_PER_SOL,
            platformFeeSol:launchBudget.platformFeeLamports/LAMPORTS_PER_SOL,
            devBuySol:launchBudget.devBuyLamports/LAMPORTS_PER_SOL,
            snipeFundingSol:launchBudget.snipeFundingLamports/LAMPORTS_PER_SOL,
            jitoTipSol:launchBudget.jitoTipLamports/LAMPORTS_PER_SOL,
            rentAndGasReserveSol:launchBudget.estimatedRentAndGasReserveLamports/LAMPORTS_PER_SOL,
          }},{status:400})
      }

      // Durable single-flight fence: a replay cannot generate a second mint.
      // Reserve only after validation and funding, and before any upload or send.
      if(!body.requestId){
        return NextResponse.json({ok:false,error:'Launch request ID is required. Refresh the dashboard before sending real SOL.'},{status:400})
      }
      try{
        reserveLaunchAttempt(launchUserId,body.requestId,adminKeypair.publicKey.toBase58(),'pumpfun')
        attemptReserved=true
        updateLaunchAttempt(launchUserId,launchRecoveryId,{state:'reserved',snipeCount})
      }catch(error:any){
        if(error instanceof LaunchAttemptConflict){
          return NextResponse.json({ok:false,
            error:'A launch attempt already exists. Inspect its recovery reference before any retry.',
            recoveryId:error.existingRequestId,state:error.state,retryBlocked:true,
          },{status:409})
        }
        return NextResponse.json({ok:false,error:error?.message||'Unable to reserve launch request'},{status:400})
      }
      // Encrypted wallet recovery is saved after reservation and before trading.
      backupLaunchKeys(launchUserId,launchRecoveryId,'pending-launch',[adminKeypair],'admin')
      registerLaunchScope()

      // 1. Upload metadata
      const metadataUri = directMetadata || await uploadToIPFS({
        name, symbol,
        description: body.description || `${name} on Solana`,
        imageUri: body.imageUri!,
        twitter: body.twitter,
        telegram: body.telegram,
        website: body.website,
      })

      // 2. Generate mint keypair + build create tx
      const mintKeypair = Keypair.generate()
      const mintAddress = mintKeypair.publicKey.toBase58()
      // The mint signer is required for deterministic restart/recovery.
      // It is saved encrypted before either the native or legacy builder can
      // construct any transaction. Never include it in public API responses.
      backupLaunchKeys(launchUserId,launchRecoveryId,mintAddress,[mintKeypair],'mint')
      updateLaunchAttempt(launchUserId,launchRecoveryId,{state:'prepared',mintAddress})

      // Native Pump.fun CreateV2 path, scoped to a curve-only launch or a
      // creator-first purchase. Other existing customer choices retain their
      // older working route until each variant passes real-program acceptance.
      // NEVER silently disregard requested authority or trading actions.
      if(useNativePumpCurve){
        const feeLamports=launchBudget.platformFeeLamports
        const recipient=new PublicKey(process.env.PLATFORM_FEE_WALLET ||
          '5bVGpohGj5YPq783rV21eQrN43VHPUYiBB2A5898uX1s')
        const devBuyLamports=launchBudget.devBuyLamports
        const metadata={name:name.trim(),symbol:symbol.trim().toUpperCase(),uri:metadataUri}
        const curve=verifiedPumpCurveAddress(mintKeypair.publicKey)
        const built=devBuyLamports>0
          ?await buildPumpFunCreateV2AndCreatorBuyBundleWithAtomicFee({
             owner:adminKeypair,mint:mintKeypair,connection,metadata,
             creatorBuyLamports:devBuyLamports,
             fee:{recipient,lamports:feeLamports}
           })
          :await buildPumpFunCreateV2WithAtomicFee({
             owner:adminKeypair,mint:mintKeypair,connection,metadata,
             fee:{recipient,lamports:feeLamports}
           })
        verifySignedVersionedTransaction(built.transaction)
        if(built.feeAmountLamports!==feeLamports||
           built.feeRecipient!==recipient.toBase58())
          throw Error('PUMP_NATIVE_ATOMIC_LAUNCH_FEE_SIGNATURE_MISMATCH')
        const createSignature=bs58.encode(Buffer.from(built.transaction.signatures[0]))
        const poolId=curve.toBase58()
        updateLaunchAttempt(launchUserId,launchRecoveryId,{
          state:'possible_submission',mintAddress,poolId,metadataUri,
          snipeCount:0,nativePumpCreatorBuy:devBuyLamports>0,
          platformFeeMode:'atomic-create',
          platformFeeLamports:feeLamports,
          platformFeeRecipient:recipient.toBase58(),
          platformFeeSignature:createSignature,platformFeeStatus:'needs_review',
          note:'Native Pump CreateV2 with one atomic fee and optional first creator buy signed; original receipt pending'
        })
        // A timeout/unknown receipt is not permission to retry creation.
        possibleOnChainActivity=true
        let transport:'jito'|'rpc-direct'
        let bundleId:string
        let landed=false
        if(devBuyLamports>0){
          const creatorBuyTransaction=(built as {
            creatorBuyTransaction?:VersionedTransaction
          }).creatorBuyTransaction
          if(!creatorBuyTransaction)
            throw Error('PUMP_NATIVE_CREATOR_BUY_TRANSACTION_MISSING')
          verifySignedVersionedTransaction(creatorBuyTransaction)
          transport='jito'
          let outcome:Awaited<ReturnType<typeof sendJitoBundle>>
          try{
            outcome=await sendJitoBundle(
              [built.transaction,creatorBuyTransaction],connection,
              adminKeypair,jitoTip,launchRecoveryId,{
                venue:'pumpfun-creator-buy',mint:mintKeypair.publicKey,
                platformFee:{recipient,lamports:feeLamports}
              })
          }catch(error){
            // This exception can only originate BEFORE the Jito journal
            // or transport. Do not hold funds behind an unsubmitted launch.
            if(error instanceof JitoLaunchPreSubmissionError)
              possibleOnChainActivity=false
            throw error
          }
          bundleId=outcome.bundleId
          landed=outcome.status==='landed'
        }else{
          transport='rpc-direct'
          const outcome=await submitVerifiedDirectPoolOnly(
            built.transaction,connection,launchRecoveryId)
          bundleId=outcome.bundleId
          landed=outcome.status==='landed'
        }
        let actualMintAndCurve=false
        let creatorTokensVerified=devBuyLamports===0
        if(landed){
          const [mintInfo,curveInfo]=await Promise.all([
            connection.getAccountInfo(mintKeypair.publicKey,'finalized'),
            connection.getAccountInfo(curve,'finalized')
          ])
          actualMintAndCurve=!!mintInfo?.owner.equals(TOKEN_2022_PROGRAM_ID)&&
            !!curveInfo?.owner.equals(new PublicKey(VERIFIED_PUMP_MAINNET_PROGRAM))
          if(devBuyLamports>0){
            try{
              const tokenAccount=getAssociatedTokenAddressSync(
                mintKeypair.publicKey,adminKeypair.publicKey,false,TOKEN_2022_PROGRAM_ID)
              const delivered=await getAccount(
                connection,tokenAccount,'finalized',TOKEN_2022_PROGRAM_ID)
              creatorTokensVerified=delivered.amount>0n&&
                delivered.mint.equals(mintKeypair.publicKey)&&
                delivered.owner.equals(adminKeypair.publicKey)
            }catch{creatorTokensVerified=false}
          }
        }
        let feeProven=false
        if(landed&&actualMintAndCurve&&creatorTokensVerified){
          try{
            const checked=await verifyFinalizedAtomicLaunchFee(
              connection,createSignature,adminKeypair.publicKey.toBase58(),
              recipient.toBase58(),feeLamports)
            feeProven=checked.proven
          }catch{/* Check the original fee receipt again during read-only recovery. */}
        }
        const complete=landed&&actualMintAndCurve&&creatorTokensVerified&&feeProven
        updateLaunchAttempt(launchUserId,launchRecoveryId,{
          state:complete?'confirmed':'needs_review',
          mintAddress,poolId,bundleId,metadataUri,
          platformFeeStatus:feeProven?'confirmed':'needs_review',
          platformFeeSignature:createSignature,
          note:complete?'Native Pump CreateV2 and requested creator buy finalized with exact atomic launch fee':
            'Original Pump CreateV2 receipt under verification; no repeat payment or launch'
        })
        return NextResponse.json({
          ok:complete,
          ...(complete?{}:{pending:true,retryBlocked:true,
            error:'Your original Pump.fun launch is being verified. No second launch will be sent.'}),
          data:{
            recoveryId:launchRecoveryId,mintAddress,poolId,metadataUri,
            tokenStandard:'token2022',snipeCount:0,
            creatorBuySol:devBuyLamports/LAMPORTS_PER_SOL,
            bundleId,bundleStatus:complete?'landed':'pending',
            submissionTransport:transport,
            platformFeeStatus:feeProven?'confirmed':'needs_review',
            platformFeeSignature:createSignature,
          }
        },{status:complete?200:202})
      }

      // Build the real create transaction before any platform charge.
      // PumpPortal errors must not collect a fee or fund snipe wallets.
      const createTx = await buildPumpfunCreateTx(
        adminKeypair, mintKeypair, metadataUri,
        body.devBuySol ?? 0,
        name, symbol,
        5, 0.0001,
      )

      // 3. Generate snipe keypairs, fund them from admin, then build buy txs.
      // Snipe keypairs are fresh (0 SOL) so they MUST be funded before the bundle —
      // Jito simulates each tx against the post-prior-tx state, but the create tx
      // doesn't transfer SOL to snipe wallets, so they'd fail simulation unfunded.
      const snipeKeypairs: Keypair[] = []
      const snipeTxs: VersionedTransaction[] = []
      if (snipeCount > 0) {
        // Fund all snipe wallets in a single batched transaction before the bundle
        const snipeLamports = Math.floor((body.snipeSolPerWallet ?? 0.1) * LAMPORTS_PER_SOL)
        const { blockhash: fundBlockhash } = await connection.getLatestBlockhash('confirmed')
        const fundTx = new Transaction()
        fundTx.recentBlockhash = fundBlockhash
        fundTx.feePayer = adminKeypair.publicKey
        for (let i = 0; i < snipeCount; i++) {
          const kp = Keypair.generate()
          snipeKeypairs.push(kp)
          if (snipeLamports > 0) {
            fundTx.add(SystemProgram.transfer({
              fromPubkey: adminKeypair.publicKey,
              toPubkey: kp.publicKey,
              lamports: snipeLamports,
            }))
          }
        }
        if (fundTx.instructions.length > 0) {
          backupLaunchKeys(launchUserId,launchRecoveryId,mintAddress,snipeKeypairs,'trading')
          possibleOnChainActivity=true
          await submitCustodyTransfer(connection, fundTx, adminKeypair, [], {sessionId:launchRecoveryId})
        }

        for (const kp of snipeKeypairs) {
          const tx = await buildPumpfunSnipeTx(
            kp, mintAddress,
            body.snipeSolPerWallet ?? 0.1,
            5, 0.0001,
          )
          snipeTxs.push(tx)
        }
      }

      // 4. Build tip + send bundle (max 4 user txs + 1 tip = 5)
      // Shared signed-bundle transport verifies every trade and tip receipt.
      // The first network submission may become ambiguous even on an HTTP
      // timeout. Persist that possibility before Jito can receive any bytes.
      possibleOnChainActivity=true
      updateLaunchAttempt(launchUserId,launchRecoveryId,{state:'possible_submission',mintAddress})
      const launched = await sendJitoBundle([createTx,...snipeTxs],connection,adminKeypair,jitoTip,launchRecoveryId)
      const bundleId = launched.bundleId
      const bundleStatus = launched.status
      updateLaunchAttempt(launchUserId,launchRecoveryId,{
        state:bundleStatus==='landed'?'confirmed':'needs_review',mintAddress,bundleId,
        platformFeeStatus:bundleStatus==='landed'&&launchBudget.platformFeeLamports>0?
          'needs_review':'not-charged',
        note:bundleStatus==='landed'?'Verified same-slot Jito receipts':'Bundle not proven final; do not retry',
      })

      // Only charge the platform launch fee AFTER the entire submitted bundle
      // is verified landed by Jito and on-chain signatures. Never charge an
      // unconfirmed/failed token launch. A fee failure must never provoke a
      // duplicate token creation.
      let feeNote: string | undefined
      let pumpPlatformFeeStatus:'confirmed'|'needs_review'|'not-charged'='not-charged'
      let pumpPlatformFeeSignature:string|undefined
      if(bundleStatus==='landed' && launchBudget.platformFeeLamports>0){
        try{
          const recipient=process.env.PLATFORM_FEE_WALLET || '5bVGpohGj5YPq783rV21eQrN43VHPUYiBB2A5898uX1s'
          const feeTx=new Transaction().add(SystemProgram.transfer({
            fromPubkey:adminKeypair.publicKey,
            toPubkey:new PublicKey(recipient),
            lamports:launchBudget.platformFeeLamports,
          }))
          pumpPlatformFeeSignature=await submitCustodyTransfer(
            connection,feeTx,adminKeypair,[],{sessionId:launchRecoveryId,purpose:'launch-fee'},
          )
          pumpPlatformFeeStatus='confirmed'
        }catch(error:any){
          // The token is still launched. The fee journal must be reconciled
          // before attempting payment; do not repeat the launch.
          pumpPlatformFeeStatus='needs_review'
          feeNote='Token launch confirmed, but platform fee status requires journal reconciliation; do not retry token creation.'
        }
      }

      // A Jito timeout is UNKNOWN, not proof no signed transaction executed.
      // Never race a potential late landing with a refund. Keys are encrypted.
      const failedSnipeWallets: Array<{ publicKey: string; privateKey: string }> = []
      if (bundleStatus !== 'landed') {
        failedSnipeWallets.push(...snipeKeypairs.map(kp => ({
          publicKey: kp.publicKey.toBase58(),
          privateKey: bs58.encode(kp.secretKey),
        })))
      }

      // 5. Post-launch authority revocations. Report real outcomes to
      // callers and preserve them for launch-status recovery.
      const postLaunchTxs: string[] = []
      const postLaunchErrors: string[] = []
      if (bundleStatus === 'landed') {
        if (body.revokeMint) {
          try {
            const sig=await revokeAuthority(adminKeypair,mintAddress,AuthorityType.MintTokens,connection,launchRecoveryId)
            if(sig)postLaunchTxs.push(sig)
          }catch(error:any){
            postLaunchErrors.push('Mint authority revocation incomplete: '+String(error?.message||error).slice(0,180))
          }
        }
        if (body.revokeFreeze) {
          try {
            const sig=await revokeAuthority(adminKeypair,mintAddress,AuthorityType.FreezeAccount,connection,launchRecoveryId)
            if(sig)postLaunchTxs.push(sig)
          }catch(error:any){
            postLaunchErrors.push('Freeze authority revocation incomplete: '+String(error?.message||error).slice(0,180))
          }
        }
      }

      // ── Auto-trade after pumpfun launch ─────────────────────────────────
      let tradingSession: { sessionId: string; status: 'created' | 'starting' } | undefined
      let note: string | undefined = feeNote
      if (body.startTrading && bundleStatus === 'landed') {
        try {
          const userId = (await import('@/lib/user')).getUserId(req)!
          const mgr = (await import('@/lib/session-manager')).getSessionManager()
          const result = await mgr.createSession({
            tokenAddress: mintAddress,
            tokenName: name,
            tokenSymbol: symbol,
            strategy: body.tradingStrategy || 'INCREASE_MAKERS_VOLUME',
            walletCount: Math.min(body.tradingWalletCount ?? 20, 100),
            adminKeyMode: 'import',
            adminPrivateKey: bs58.encode(adminKeypair.secretKey),
            solToDistribute: body.tradingSolToDistribute ?? 1,
            temporaryRecoveryAccepted:body.temporaryRecoveryAccepted===true,
            residualCustodyAccepted:body.temporaryRecoveryAccepted===true,
            userId,
            // A new Pump.fun token has no confirmed PumpSwap pool yet.
            // The worker independently discovers and prepares a real market route.
            poolInfo: null,
          })
          // Preserve the created session even if funding or startup fails.
          tradingSession = { sessionId: result.sessionId, status: 'created' }
          // Distribute admin SOL to trading wallets before starting — wallets start at 0 SOL
          await distributeToTradingWallets(adminKeypair, result.wallets, body.tradingSolToDistribute ?? 1, connection, launchRecoveryId)
          if (!(await mgr.startSession(result.sessionId)))
            throw Error('TRADING_SESSION_START_NOT_ACCEPTED')
          // A 202/start acknowledgement is not proof the worker is running.
          tradingSession = { sessionId: result.sessionId, status: 'starting' }
        } catch (err: any) {
          note = [note,`Token launched, but auto-trading did not start: ${err?.message || 'unknown funding/start error'}`].filter(Boolean).join(' ')
        }
      } else if (body.startTrading) {
        note = [note,`Token launch not verified; auto-trading was skipped because bundle status was ${bundleStatus}.`].filter(Boolean).join(' ')
      }

      if (failedSnipeWallets.length > 0) {
        const refundNote = `${failedSnipeWallets.length} pre-funded snipe wallet(s) were not automatically refunded because the bundle outcome is ambiguous. Their encrypted recovery keys are retained; save the keys below and sweep them manually.`
        note = note ? `${note} ${refundNote}` : refundNote
      }
      if(postLaunchErrors.length)
        note=[note,...postLaunchErrors].filter(Boolean).join(' ')
      if(bundleStatus==='landed'){
        try {
          recordConfirmedLaunchOutcome(launchUserId,launchRecoveryId,{
            note,postLaunchTxs,postLaunchErrors,snipeCount,
            platformFeeStatus:pumpPlatformFeeStatus,
            platformFeeSignature:pumpPlatformFeeSignature,
            tradingSessionId:tradingSession?.sessionId,
          })
        }catch(error:any){
          note=[note,'Could not save launch follow-up status: '+String(error?.message||error).slice(0,160)].filter(Boolean).join(' ')
        }
      }

      // Pump.fun launch has the same Jito atomicity requirement as Raydium.
      // Do not claim a successful launch from mere bundle acceptance.
      const pumpLaunchFinalized=bundleStatus==='landed'
      return NextResponse.json({
        ok:pumpLaunchFinalized,
        ...(pumpLaunchFinalized?{}:{
          pending:true,retryBlocked:true,
          error:'Pump.fun launch bundle has not finalized. Reconcile its original creation and purchase signatures before retrying.',
        }),
        data: {
          adminWallet: adminKeypair.publicKey.toBase58(),
          generatedPrivateKey: adminPrivateKey ? undefined : bs58.encode(adminKeypair.secretKey),
          mintAddress,
          bundleId,
          bundleStatus,
          recoveryId:launchRecoveryId,
          platformFeeStatus:pumpPlatformFeeStatus,
          platformFeeSignature:pumpPlatformFeeSignature,
          snipeCount,
          metadataUri,
          postLaunchTxs,
          postLaunchErrors,
          tradingSession,
          note,
          failedSnipeWallets: failedSnipeWallets.length > 0 ? failedSnipeWallets : undefined,
        },
      },{status:pumpLaunchFinalized?200:202})
    }

    // ── Raydium CPMM launch ───────────────────────────────────────────────────
    if (mode === 'raydium') {
      const shouldCreatePool = body.createPool !== false
      const totalSupply = body.totalSupply ?? 1_000_000_000
      const decimals = body.decimals ?? 9
      const initialLiquiditySol = body.initialLiquiditySol ?? 5
      const liquidityTokenPct = body.liquidityTokenPct ?? 20
      const mintOnlyFeeLamports = mintOnlyPlatformFeeLamports(body.tokenStandard==='token2022'?'token2022':'spl')

      // Hard preflight: ensure admin wallet has enough SOL before attempting any tx.
      // This prevents opaque simulation failures like "Attempt to debit an account...".
      // For mint-only (createPool: false) we only need fee + rent + buffer, NOT pool liquidity.
      {
        const adminBalanceLamports = await connection.getBalance(adminKeypair.publicKey, 'confirmed')
        const liquidityForCheck = shouldCreatePool ? initialLiquiditySol : 0
        const launchFeeLamports = shouldCreatePool ? launchPlatformFeeLamports('raydium-cpmm') : mintOnlyFeeLamports
        const mintRentLamports = body.existingMintAddress ? 0 : await getMinimumBalanceForRentExemptMint(connection)
        // Extra conservative PDA rent, before charging any platform fee.
        const metadataRentReserveLamports=body.existingMintAddress ? 0 : await connection.getMinimumBalanceForRentExemption(1000)
        const safetyBufferLamports = Math.floor(0.03 * LAMPORTS_PER_SOL)
        // Current Raydium route is CPMM pool-only over direct RPC.
        // It has no Jito tip transaction. Snipe routes fail closed before
        // preflight until their atomic source adapter is fully integrated.
        const jitoTipLamports = 0
        const snipeFundingLamports = shouldCreatePool && snipeCount > 0
          ? Math.floor((body.snipeSolPerWallet ?? 0.1) * LAMPORTS_PER_SOL) * snipeCount
          : 0
        const snipeFeeBufferLamports = shouldCreatePool && snipeCount > 0
          ? Math.floor(0.005 * LAMPORTS_PER_SOL) * snipeCount
          : 0
        // Raydium mainnet CPMM charges 0.15 SOL to create a pool,
        // IN ADDITION TO liquidity, account rents, launch fees and gas.
        // Previous preflight omitted the 0.15 SOL and ~0.04 SOL pool rent,
        // so an underfunded wallet could pay our platform fee before failing.
        // Conservative pool rent reserve is reconciled by the real SDK build.
        const cpmmCreateFeeLamports = shouldCreatePool ? 150_000_000 : 0
        const cpmmRentReserveLamports = shouldCreatePool ? 50_000_000 : 0
        const requiredLamports =
          Math.floor(liquidityForCheck * LAMPORTS_PER_SOL) +
          cpmmCreateFeeLamports +
          cpmmRentReserveLamports +
          launchFeeLamports +
          jitoTipLamports +
          snipeFundingLamports +
          snipeFeeBufferLamports +
          mintRentLamports +
          metadataRentReserveLamports +
          safetyBufferLamports

        if (adminBalanceLamports < requiredLamports) {
          return NextResponse.json(
            {
              ok: false,
              error: shouldCreatePool
                ? 'Insufficient SOL in admin wallet for Raydium launch.'
                : 'Insufficient SOL in admin wallet to mint token. Fund the wallet with at least ' +
                  (requiredLamports / LAMPORTS_PER_SOL).toFixed(4) + ' SOL.',
              details: {
                balanceSol: adminBalanceLamports / LAMPORTS_PER_SOL,
                requiredSol: requiredLamports / LAMPORTS_PER_SOL,
                initialLiquiditySol: liquidityForCheck,
                launchFeeSol: launchFeeLamports / LAMPORTS_PER_SOL,
                jitoTipSol: jitoTipLamports / LAMPORTS_PER_SOL,
                snipeFundingSol: snipeFundingLamports / LAMPORTS_PER_SOL,
                snipeFeeBufferSol: snipeFeeBufferLamports / LAMPORTS_PER_SOL,
                mintRentSol: mintRentLamports / LAMPORTS_PER_SOL,
                metadataRentReserveSol: metadataRentReserveLamports / LAMPORTS_PER_SOL,
                cpmmCreationFeeSol: cpmmCreateFeeLamports / LAMPORTS_PER_SOL,
                cpmmPoolRentReserveSol: cpmmRentReserveLamports / LAMPORTS_PER_SOL,
                bufferSol: safetyBufferLamports / LAMPORTS_PER_SOL,
              },
            },
            { status: 400 },
          )
        }
      }

      // Both minting and pool creation are irreversible paid operations.
      // The UI supplies one UUID for this exact request, and retrying that
      // UUID must never launch a second token or pool.
      if(!body.requestId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.requestId))
        return NextResponse.json({ok:false,
          error:'Stable UUID launch ID is required for Raydium mint/pool creation.',
        },{status:400})
      try {
        reserveLaunchAttempt(launchUserId,launchRecoveryId,adminKeypair.publicKey.toBase58(),newMintOnly?'mint-only':'raydium-pool')
        attemptReserved=true
        // Persist requested wallet count before any paid mint or pool transaction.
        updateLaunchAttempt(launchUserId,launchRecoveryId,{state:'reserved',snipeCount:shouldCreatePool?snipeCount:0})
      } catch(error:any) {
        if(error instanceof LaunchAttemptConflict)
          return NextResponse.json({ok:false,
            error:'Existing Raydium attempt must be recovered; a duplicate mint or pool is blocked.',
            recoveryId:error.existingRequestId,state:error.state,retryBlocked:true,
          },{status:409})
        return NextResponse.json({ok:false,
          error:String(error?.message||'Raydium request registry unavailable'),
        },{status:503})
      }
      // First upload image and JSON. Only after a valid public URI is available
      // do we build one atomic SPL/Token-2022 mint + metadata transaction.
      let mintAddress=body.existingMintAddress?.trim() || ''
      let metadataUri: string | undefined
      let metadataAccount: string | undefined
      let mintSignature: string | undefined
      if(!mintAddress){
        metadataUri=await uploadToIPFS({
          name:name.trim(),symbol:symbol.trim().toUpperCase(),
          description:body.description || name.trim()+' SPL token',
          imageUri:body.imageUri!,
          twitter:body.twitter,telegram:body.telegram,website:body.website,
        })
        const metadata={name:name.trim(),symbol:symbol.trim().toUpperCase(),uri:metadataUri}
        validateFungibleMetadata(metadata)
        // Pre-record the exact new mint before the first possible send.
        const preparedMint=Keypair.generate()
        if(preparedMint){
          updateLaunchAttempt(launchUserId,launchRecoveryId,{
            state:'prepared',mintAddress:preparedMint.publicKey.toBase58(),
          })
          // The constructor includes a one-shot broadcast. Mark possible
          // submission BEFORE calling; exceptions are not proof of no send.
          possibleOnChainActivity=true
          updateLaunchAttempt(launchUserId,launchRecoveryId,{
            state:'possible_submission',mintAddress:preparedMint.publicKey.toBase58(),
          })
        }
        const created=body.tokenStandard==='token2022'
          ? await createToken2022WithOnMintMetadata(
              adminKeypair,connection,totalSupply,decimals,metadata,launchRecoveryId,
              body.token2022TransferFee,preparedMint,
            )
          : await createSPLTokenWithMetadata(
              adminKeypair,connection,totalSupply,decimals,metadata,launchRecoveryId,
              preparedMint,
            )
        mintAddress=created.mintAddress
        metadataAccount=created.metadataAccount
        mintSignature=created.mintSignature
      }

      // Existing-mint pool creation must be recoverable too: persist
      // the selected mint before the first fee or pool transaction.
      if(body.existingMintAddress) {
        updateLaunchAttempt(launchUserId,launchRecoveryId,{
          state:'prepared',mintAddress,
        })
      }
      // An existing mint has NOT initiated any spend at this point.
      // Only the new-mint constructor above marked possible onchain activity.
      // Keep existing-mint pool SDK/preflight failures retryable; the first
      // possible pool broadcast is explicitly fenced immediately before Jito.
      // Mint-only: preserve the confirmed mint result even if an independent,
      // irreversible post-mint authority instruction later fails.
      if (!shouldCreatePool) {
        // The independent mint has already settled. Save its identity before
        // collecting a fee or changing authorities; neither step can undo it.
        if(newMintOnly){
          updateLaunchAttempt(launchUserId,launchRecoveryId,{
            state:'confirmed',mintAddress,mintSignature,metadataUri,
            tokenStandard:body.tokenStandard==='token2022'?'token2022':'spl',
            platformFeeStatus:'needs_review',
            note:'Mint confirmed; independent fee and authority steps pending',
          })
        }
        let mintPlatformFeeStatus:'confirmed'|'needs_review'|'not-charged'='not-charged'
        let mintPlatformFeeSignature:string|undefined
        let mintPlatformFeeNote:string|undefined
        if(mintOnlyFeeLamports>0){
          try{
            const feeWallet=new PublicKey(process.env.PLATFORM_FEE_WALLET||
              '5bVGpohGj5YPq783rV21eQrN43VHPUYiBB2A5898uX1s')
            const feeTx=new Transaction().add(SystemProgram.transfer({
              fromPubkey:adminKeypair.publicKey,toPubkey:feeWallet,
              lamports:mintOnlyFeeLamports,
            }))
            mintPlatformFeeSignature=await submitCustodyTransfer(
              connection,feeTx,adminKeypair,[],{sessionId:launchRecoveryId,purpose:'launch-fee'},
            )
            mintPlatformFeeStatus='confirmed'
          }catch(error:any){
            mintPlatformFeeStatus='needs_review'
            mintPlatformFeeNote='Mint confirmed; fee receipt needs reconciliation. '+
              String(error?.message||error).replace(/https?:\/\/[^\s"'<>]+/gi,'[RPC URL hidden]').slice(0,140)
          }
        }
        const postLaunchTxs: string[] = []
        const authorityErrors:string[]=[]
        for(const [enabled,kind] of [
          [body.revokeMint,AuthorityType.MintTokens],
          [body.revokeFreeze,AuthorityType.FreezeAccount],
        ] as Array<[boolean|undefined,AuthorityType]>){
          if(!enabled)continue
          try {
            const sig=await revokeAuthority(adminKeypair,mintAddress,kind,connection,launchRecoveryId)
            if(sig)postLaunchTxs.push(sig)
          }catch(error:any){
            authorityErrors.push(String(error?.message||'Authority change unresolved').slice(0,250))
          }
        }
        if(body.tokenStandard==='token2022'&&body.revokeMetadataUpdate){
          try{
            const mint=new PublicKey(mintAddress)
            const tx=token2022RevokeMetadataAuthorityTx(mint,adminKeypair.publicKey)
            const sig=await submitCustodyTransfer(
              connection,tx,adminKeypair,[],{sessionId:launchRecoveryId},
            )
            const meta=await getTokenMetadata(
              connection,mint,'confirmed',TOKEN_2022_PROGRAM_ID,
            )
            if(meta?.updateAuthority&&
               !meta.updateAuthority.equals(SystemProgram.programId))
              throw Error('TOKEN2022_METADATA_REVOKE_RECEIPT_UNCERTAIN')
            postLaunchTxs.push(sig)
          }catch(error:any){
            authorityErrors.push(String(error?.message||'Metadata authority revoke unresolved').slice(0,250))
          }
        }

        if(newMintOnly){
          // Mint was saved as confirmed before any fee collection. Subsequent
          // receipts update that terminal record without creating a new mint.
          recordConfirmedLaunchOutcome(launchUserId,launchRecoveryId,{
            mintAddress,
            mintSignature,
            metadataUri,
            tokenStandard:body.tokenStandard==='token2022'?'token2022':'spl',
            postLaunchTxs,
            authorityErrors,
            platformFeeStatus:mintPlatformFeeStatus,
            platformFeeSignature:mintPlatformFeeSignature,
            note:[mintPlatformFeeNote,authorityErrors.length?
              'Requested authority changes need follow-up':
              'Mint and requested post-mint operations confirmed'].filter(Boolean).join(' '),
          })
        }
        return NextResponse.json({
          ok: true,
          data: {
            adminWallet: adminKeypair.publicKey.toBase58(),
            generatedPrivateKey: adminPrivateKey ? undefined : bs58.encode(adminKeypair.secretKey),
            mintAddress,
            recoveryId:newMintOnly?launchRecoveryId:undefined,
            mintOnly: true,
            tokenStandard:body.tokenStandard||'spl',
            token2022TransferFee:body.token2022TransferFee,
            metadataUri,
            metadataAccount,
            mintSignature,
            postLaunchTxs,
            authorityErrors,
            platformFeeStatus:mintPlatformFeeStatus,
            platformFeeSignature:mintPlatformFeeSignature,
            authorityRevocationComplete:authorityErrors.length===0,
            note:[mintPlatformFeeNote,authorityErrors.length?
              'Token minted, but one or more authority operations require receipt reconciliation. Do not create a second token.':
              undefined].filter(Boolean).join(' ') || undefined,
          },
        })
      }

      // Read the mint's actual program and extensions, including fresh mints.
      // Never infer SPL vs Token-2022 from the browser form.
      const cpmmMint=await readCpmmMint(connection,new PublicKey(mintAddress))
      const poolTokenDecimals=cpmmMint.decimals
      const poolTokenSupplyUnits=cpmmMint.supply

      // Phase 2: Use the SAME signed CPMM adapter verified against Raydium's
      // actual program in Stance. The user-facing dashboard fee is calculated
      // from the approved fixed service fee (independent of liquidity).
      // The fee instruction is INSIDE the pool-create transaction, so there
      // must never be a second post-launch service-fee transfer.
      const poolAmounts=exactCpmmPoolAmounts(
        poolTokenSupplyUnits,liquidityTokenPct,initialLiquiditySol)
      const dashboardPoolFeeLamports=launchPlatformFeeLamports('raydium-cpmm')
      if(!Number.isSafeInteger(dashboardPoolFeeLamports)||dashboardPoolFeeLamports<0)
        throw Error('CPMM_DASHBOARD_INVALID_ATOMIC_FEE_LAMPORTS')
      const dashboardPoolFeeWallet=new PublicKey(
        process.env.PLATFORM_FEE_WALLET||
        '5bVGpohGj5YPq783rV21eQrN43VHPUYiBB2A5898uX1s')
      const verifiedPool=await buildVerifiedCpmmPoolOnly({
        owner:adminKeypair,connection,mint:new PublicKey(mintAddress),
        mintDecimals:poolTokenDecimals,
        tokenUnits:poolAmounts.tokenUnits,solLamports:poolAmounts.solLamports,
        fee:{recipient:dashboardPoolFeeWallet,lamports:dashboardPoolFeeLamports},
      })
      const poolId=verifiedPool.poolId.toBase58()
      const lpMint=verifiedPool.lpMint.toBase58()
      const poolTx=verifiedPool.transaction
      // app/ and src/ can load different copies of @solana/web3.js from
      // their immutable npm locks. Do not compare cross-package constructors.
      // Validate the actual Solana v0 message, payer and Ed25519 signatures.
      if(!poolTx || typeof poolTx.serialize!=='function' ||
        !poolTx.message?.staticAccountKeys?.[0]?.equals(adminKeypair.publicKey))
        throw Error('CPMM_DASHBOARD_SIGNED_POOL_TRANSACTION_INVALID')
      verifySignedVersionedTransaction(poolTx)
      if(verifiedPool.feeAmountLamports!==dashboardPoolFeeLamports ||
        verifiedPool.feeRecipient!==dashboardPoolFeeWallet.toBase58())
        throw Error('CPMM_DASHBOARD_ATOMIC_FEE_INSTRUCTION_MISMATCH')
      if(poolTx.signatures.some(sig=>sig.every(byte=>byte===0)))
        throw Error('CPMM_DASHBOARD_MISSING_REQUIRED_SIGNATURE')

      // PRE-SUBMISSION: durably bind the intended exact fee to this ORIGINAL
      // signed pool-creation signature. After an HTTP timeout recovery must
      // inspect these bytes, not create a second platform payment.
      const poolCreateSignature=bs58.encode(Buffer.from(poolTx.signatures[0]))
      updateLaunchAttempt(launchUserId,launchRecoveryId,{
        state:'possible_submission',mintAddress,poolId,
        platformFeeMode:'atomic-create',
        platformFeeLamports:dashboardPoolFeeLamports,
        platformFeeRecipient:dashboardPoolFeeWallet.toBase58(),
        platformFeeSignature:poolCreateSignature,
        platformFeeStatus:'needs_review',
        note:'Raydium CPMM direct pool create and atomic fee signed; awaiting original RPC receipt',
      })
      // From this exact point the RPC may receive the original signed
      // create+fee packet. Never unlock or retry on an ambiguous outcome.
      possibleOnChainActivity=true
      // CPMM pool-only is ONE atomic on-chain operation: pool init and fee.
      // No buyer transactions exist, so use signed direct RPC settlement and
      // do NOT spend a Jito tip or fabricate a "landed bundle" receipt.
      const launched=await submitVerifiedCpmmPoolOnly(
        poolTx,connection,launchRecoveryId)
      const bundleId=launched.bundleId
      const bundleStatus=launched.status
      const poolSubmissionTransport=launched.transport
      if(bundleStatus==='landed' && launched.signatures?.[0]!==poolCreateSignature)
        throw Error('CPMM_ATOMIC_FEE_ORIGINAL_BUNDLE_SIGNATURE_MISMATCH')
      // A finalized same-slot bundle plus the exact successful onchain
      // fee instruction is required before calling this platform fee paid.
      // Receipt temporarily unavailable? The POOL can still be confirmed,
      // but fee status remains needs_review and no transfer is retried.
      let verifiedFee=false
      let platformFeeNote:string|undefined
      if(bundleStatus==='landed'){
        try{
          const receipt=await verifyFinalizedAtomicLaunchFee(
            connection,poolCreateSignature,adminKeypair.publicKey.toBase58(),
            dashboardPoolFeeWallet.toBase58(),dashboardPoolFeeLamports)
          verifiedFee=receipt.proven
          if(!receipt.proven)platformFeeNote=
            'Pool confirmed; original atomic platform-fee receipt requires reconciliation: '+receipt.reason
        }catch{
          platformFeeNote=
            'Pool confirmed; atomic fee receipt RPC unavailable. Reconcile original signature; do not resend.'
        }
      }
      const platformFeeStatus:'confirmed'|'needs_review'|'not-charged'=
        bundleStatus==='landed'&&verifiedFee?'confirmed':'needs_review'
      const platformFeeSignature=poolCreateSignature
      updateLaunchAttempt(launchUserId,launchRecoveryId,{
        state:bundleStatus==='landed'?'confirmed':'needs_review',
        mintAddress,poolId,bundleId,
        platformFeeStatus,platformFeeSignature,
        note:bundleStatus==='landed'
          ?(platformFeeNote||'Raydium CPMM direct RPC pool and atomic fee finalized from original onchain receipt')
          :'Pool outcome unresolved; original pool signature and exact expected fee require reconciliation',
      })

      // Optional Raydium launch snipe: run immediately after pool bundle lands.
      // We cannot safely build CPMM swap txs until the pool account is visible from RPC.
      let snipeBundleId: string | undefined
      let snipeBundleStatus: 'landed' | 'failed' | 'invalid' | 'timeout' | 'not-requested' | 'skipped' | undefined
      const failedSnipeWallets: Array<{ publicKey: string; privateKey: string }> = []
      if (snipeCount > 0) {
        if (bundleStatus !== 'landed' || poolId === 'unknown') {
          snipeBundleStatus = 'skipped'
        } else {
          const snipeLamports = Math.floor((body.snipeSolPerWallet ?? 0.1) * LAMPORTS_PER_SOL)
          const fundPerWalletLamports = snipeLamports + Math.floor(0.005 * LAMPORTS_PER_SOL)
          const snipeKeypairs: Keypair[] = []

          const { blockhash: fundBlockhash } = await connection.getLatestBlockhash('confirmed')
          const fundTx = new Transaction()
          fundTx.recentBlockhash = fundBlockhash
          fundTx.feePayer = adminKeypair.publicKey
          for (let i = 0; i < snipeCount; i++) {
            const kp = Keypair.generate()
            snipeKeypairs.push(kp)
            if (fundPerWalletLamports > 0) {
              fundTx.add(SystemProgram.transfer({
                fromPubkey: adminKeypair.publicKey,
                toPubkey: kp.publicKey,
                lamports: fundPerWalletLamports,
              }))
            }
          }
          if (fundTx.instructions.length > 0) {
            backupLaunchKeys(launchUserId,launchRecoveryId,mintAddress,snipeKeypairs,'trading')
            await submitCustodyTransfer(connection, fundTx, adminKeypair, [], {sessionId:launchRecoveryId})
          }

          let snipeTxs: VersionedTransaction[] = []
          try {
            if (snipeLamports > 0) {
              snipeTxs = await Promise.all(
                snipeKeypairs.map((kp) =>
                  buildRaydiumCpmmSnipeTxWithRetry(
                    kp,
                    mintAddress,
                    poolId,
                    body.snipeSolPerWallet ?? 0.1,
                    connection,
                  )
                )
              )
            }
          } catch {
            snipeBundleStatus = 'failed'
          }

          if (!snipeBundleStatus && snipeTxs.length > 0) {
            const sniped = await sendJitoBundle(snipeTxs,connection,adminKeypair,jitoTip,launchRecoveryId)
            snipeBundleId = sniped.bundleId
            snipeBundleStatus = sniped.status
          } else if (!snipeBundleStatus) {
            snipeBundleStatus = 'skipped'
          }

          // Never refund a pre-funded wallet on an ambiguous Jito outcome.
          // All keys have already been verified in encrypted recovery storage.
          if (snipeBundleStatus !== 'landed') {
            failedSnipeWallets.push(...snipeKeypairs.map(kp => ({
              publicKey:kp.publicKey.toBase58(),
              privateKey:bs58.encode(kp.secretKey),
            })))
          }
        }
      } else {
        snipeBundleStatus = 'not-requested'
      }

      // Phase 4: execute requested on-chain post-launch operations. Return the
      // actual receipts or failures instead of silently swallowing LP burn errors.
      const postLaunchTxs: string[] = []
      const postLaunchErrors: string[] = []
      let lpBurnStatus:'not-requested'|'burned'|'no-lp-balance'|'failed'|'skipped' =
        body.burnLp ? 'skipped' : 'not-requested'
      let lpBurnSignature:string|undefined
      if (bundleStatus === 'landed') {
        if (body.burnLp) {
          if (lpMint === 'unknown') {
            lpBurnStatus='failed'
            postLaunchErrors.push('LP burn requested but Raydium did not return the LP mint')
          } else {
            try {
              const lpMintPubkey=new PublicKey(lpMint)
              const lpMintInfo=await getMint(connection,lpMintPubkey)
              const adminLpAta=getAssociatedTokenAddressSync(lpMintPubkey,adminKeypair.publicKey)
              const lpBal=await connection.getTokenAccountBalance(adminLpAta)
              const lpAmount=BigInt(lpBal.value.amount)
              if (lpAmount>0n) {
                const tx=new Transaction().add(
                  createBurnCheckedInstruction(
                    adminLpAta,lpMintPubkey,adminKeypair.publicKey,lpAmount,lpMintInfo.decimals,
                  ),
                )
                lpBurnSignature=await submitCustodyTransfer(connection,tx,adminKeypair,[],{sessionId:launchRecoveryId})
                postLaunchTxs.push(lpBurnSignature)
                lpBurnStatus='burned'
              } else {
                lpBurnStatus='no-lp-balance'
                postLaunchErrors.push('LP burn requested but admin wallet holds no LP tokens')
              }
            } catch(error:any) {
              lpBurnStatus='failed'
              postLaunchErrors.push('LP burn incomplete: '+String(error?.message||error).slice(0,180))
            }
          }
        }
        if(body.revokeMint){
          try {
            const sig=await revokeAuthority(adminKeypair,mintAddress,AuthorityType.MintTokens,connection,launchRecoveryId)
            if(sig)postLaunchTxs.push(sig)
          }catch(error:any){
            postLaunchErrors.push('Mint authority revocation incomplete: '+String(error?.message||error).slice(0,180))
          }
        }
        if(body.revokeFreeze){
          try {
            const sig=await revokeAuthority(adminKeypair,mintAddress,AuthorityType.FreezeAccount,connection,launchRecoveryId)
            if(sig)postLaunchTxs.push(sig)
          }catch(error:any){
            postLaunchErrors.push('Freeze authority revocation incomplete: '+String(error?.message||error).slice(0,180))
          }
        }
      }

      // ── Auto-trade after raydium launch ────────────────────────────────
      let tradingSession: { sessionId: string; status: 'created' | 'starting' } | undefined
      let note: string | undefined = platformFeeNote
      if (body.startTrading && bundleStatus === 'landed') {
        try {
          const userId = (await import('@/lib/user')).getUserId(req)!
          const mgr = (await import('@/lib/session-manager')).getSessionManager()
          const result = await mgr.createSession({
            tokenAddress: mintAddress,
            tokenName: name,
            tokenSymbol: symbol,
            strategy: body.tradingStrategy || 'INCREASE_MAKERS_VOLUME',
            walletCount: Math.min(body.tradingWalletCount ?? 20, 100),
            adminKeyMode: 'import',
            adminPrivateKey: bs58.encode(adminKeypair.secretKey),
            solToDistribute: body.tradingSolToDistribute ?? 1,
            temporaryRecoveryAccepted:body.temporaryRecoveryAccepted===true,
            residualCustodyAccepted:body.temporaryRecoveryAccepted===true,
            userId,
            poolInfo: {
              poolId: poolId !== 'unknown' ? poolId : '',
              poolType: 'CPMM',
              baseMint: mintAddress,
              quoteMint: 'So11111111111111111111111111111111111111112',
            },
          })
          // Preserve the created session even if funding or startup fails.
          tradingSession = { sessionId: result.sessionId, status: 'created' }
          // Distribute admin SOL to trading wallets before starting — wallets start at 0 SOL
          await distributeToTradingWallets(adminKeypair, result.wallets, body.tradingSolToDistribute ?? 1, connection, launchRecoveryId)
          if (!(await mgr.startSession(result.sessionId)))
            throw Error('TRADING_SESSION_START_NOT_ACCEPTED')
          // A 202/start acknowledgement is not proof the worker is running.
          tradingSession = { sessionId: result.sessionId, status: 'starting' }
        } catch (err: any) {
          note = `Pool launched, but auto-trading did not start: ${err?.message || 'unknown funding/start error'}`
        }
      } else if (body.startTrading) {
        note = `Pool launched, but auto-trading was skipped because bundle status was ${bundleStatus}.`
      }

      if (snipeCount > 0 && snipeBundleStatus && snipeBundleStatus !== 'landed' && snipeBundleStatus !== 'not-requested') {
        const snipeNote = snipeBundleStatus === 'skipped'
          ? 'Pool launch landed, but Raydium snipe was skipped because pool launch did not provide a usable pool id.'
          : `Pool launch landed, but Raydium snipe bundle status was ${snipeBundleStatus}.`
        note = note ? `${note} ${snipeNote}` : snipeNote
      }

      if (failedSnipeWallets.length > 0) {
        const refundNote = `${failedSnipeWallets.length} Raydium snipe wallet(s) were not automatically refunded after an unconfirmed bundle. Recovery keys have been durably saved.`
        note = note ? `${note} ${refundNote}` : refundNote
      }
      if(postLaunchErrors.length>0)
        note=[note,...postLaunchErrors].filter(Boolean).join(' ')
      if(bundleStatus==='landed'){
        try{
          recordConfirmedLaunchOutcome(launchUserId,launchRecoveryId,{
            note:note || 'Raydium CPMM pool confirmed',
            lpBurnStatus,lpBurnSignature,postLaunchTxs,postLaunchErrors,
            platformFeeStatus,platformFeeSignature,
            snipeCount,snipeBundleId,snipeBundleStatus,tradingSessionId:tradingSession?.sessionId,
          })
        }catch(error:any){
          note=[note,'Could not save pool follow-up status: '+String(error?.message||error).slice(0,160)].filter(Boolean).join(' ')
        }
      }

      // A Jito acceptance ID or timeout is not a completed pool.
      // Unknown/partial bundle outcomes must NOT be represented as success.
      // Keep the original request locked and direct the owner to read-only
      // reconciliation of the persisted pool+fee signature.
      const launchFinalized=bundleStatus==='landed'
      return NextResponse.json({
        ok:launchFinalized,
        ...(launchFinalized?{}:{
          pending:true,retryBlocked:true,
          error:'Raydium pool launch is not finalized. Original signed transaction receipts require reconciliation. Do not retry or pay another platform fee.',
        }),
        data: {
          adminWallet: adminKeypair.publicKey.toBase58(),
          generatedPrivateKey: adminPrivateKey ? undefined : bs58.encode(adminKeypair.secretKey),
          mintAddress,
          poolId,
          lpMint,
          usedExistingMint: Boolean(body.existingMintAddress),
          recoveryId:launchRecoveryId,
          bundleId,
          bundleStatus,
          submissionTransport:poolSubmissionTransport,
          platformFeeStatus,
          platformFeeSignature,
          snipeCount,
          snipeBundleId,
          snipeBundleStatus,
          postLaunchTxs,
          lpBurnStatus,
          lpBurnSignature,
          postLaunchErrors,
          tradingSession,
          note,
          failedSnipeWallets: failedSnipeWallets.length > 0 ? failedSnipeWallets : undefined,
        },
      },{status:launchFinalized?200:202})
    }

    return NextResponse.json({ ok: false, error: 'Unknown mode' }, { status: 400 })
  } catch (err: any) {
    // Never unlock after any potential funding or bundle submission.
    // A transport error is not proof a transaction was never received.
    if(attemptReserved){
      try{
        updateLaunchAttempt(launchUserId,launchRecoveryId,{
          state:possibleOnChainActivity?'needs_review':'rejected_before_submission',
          note:possibleOnChainActivity?'Possible chain activity; reconcile signature journals first':'Failed before any possible chain submission',
        })
      }catch{/* Preserve prior terminal result and original error. */}
    }
    // For AMM v4, a lost Jito acknowledgement is a recovery event, not an
    // instruction to ask the customer to launch again. Recheck ORIGINAL
    // finalized receipts once without signing, sending, or charging anything.
    // A later authenticated GET can continue the same read-only recovery.
    if(mode==='raydium'&&(body.snipeCount??0)>0&&
       attemptReserved&&possibleOnChainActivity){
      let original=findLaunchAttempt(launchUserId,launchRecoveryId)
      try {
        if(original&&connection)
          await reconcileSavedLaunchAttempt(connection,launchUserId,original)
        original=findLaunchAttempt(launchUserId,launchRecoveryId)||original
      }catch{/* Preserve original attempt and signature journals. */}
      const recovered=original?.state==='confirmed'&&
        original.platformFeeStatus==='confirmed'&&
        !!original.poolId&&!!original.mintAddress
      return NextResponse.json({
        ok:recovered,
        ...(recovered?{}:{
          pending:true,retryBlocked:true,
          error:'Your pool and initial purchases are being verified automatically.',
        }),
        data:{
          recoveryId:launchRecoveryId,
          mintAddress:original?.mintAddress,
          poolId:original?.poolId,
          bundleId:original?.bundleId,
          snipeCount:original?.snipeCount,
          bundleStatus:recovered?'landed':'pending',
          platformFeeStatus:original?.platformFeeStatus,
          platformFeeSignature:original?.platformFeeSignature,
          submissionTransport:'jito',
        },
      },{status:recovered?200:202})
    }
    if(mode==='pumpfun'&&attemptReserved&&possibleOnChainActivity){
      let original=findLaunchAttempt(launchUserId,launchRecoveryId)
      if(original?.platformFeeMode==='atomic-create'){
        try{
          if(connection)
            await reconcileSavedLaunchAttempt(connection,launchUserId,original)
          original=findLaunchAttempt(launchUserId,launchRecoveryId)||original
        }catch{/* Original signed receipts remain durable. */}
        const complete=original?.state==='confirmed'&&
          original.platformFeeStatus==='confirmed'&&
          !!original.mintAddress&&!!original.poolId
        return NextResponse.json({
          ok:complete,
          ...(complete?{}:{pending:true,retryBlocked:true,
            error:'Your original Pump.fun token and first purchase are being verified.'}),
          data:{
            recoveryId:launchRecoveryId,mintAddress:original?.mintAddress,
            poolId:original?.poolId,bundleId:original?.bundleId,
            bundleStatus:complete?'landed':'pending',
            submissionTransport:original?.nativePumpCreatorBuy?'jito':'rpc-direct',
            platformFeeStatus:original?.platformFeeStatus,
            platformFeeSignature:original?.platformFeeSignature,
          }
        },{status:complete?200:202})
      }
    }
    if(err instanceof JitoLaunchPreSubmissionError&&!possibleOnChainActivity){
      return NextResponse.json({
        ok:false,retryBlocked:false,
        recoveryId:attemptReserved?launchRecoveryId:undefined,
        error:'Pool preparation paused safely before submission. No transaction or launch fee was sent.',
      },{status:503})
    }
    if(err instanceof AmmV4NativeBudgetError&&!possibleOnChainActivity){
      return NextResponse.json({ok:false,error:'AMMV4_INSUFFICIENT_OWNER_SOL_FOR_POOL_AND_ATOMIC_BUYER_FUNDING',
        details:{balanceLamports:String(err.availableLamports),
          requiredLamports:String(err.requiredLamports),
          balanceSol:Number(err.availableLamports)/LAMPORTS_PER_SOL,
          requiredSol:Number(err.requiredLamports)/LAMPORTS_PER_SOL,
          includesNativeBuyerFunding:true,noManualWsolRequired:true},
        recoveryId:attemptReserved?launchRecoveryId:undefined,retryBlocked:false,
      },{status:400})
    }
    if (err instanceof SendTransactionError || typeof err?.getLogs === 'function') {
      let logs: string[] = Array.isArray(err?.logs) ? err.logs : []
      try {
        if (!logs.length && connection && typeof err?.getLogs === 'function') {
          logs = await err.getLogs(connection)
        }
      } catch {
        // best-effort log retrieval
      }

      const rawMessage = String(err?.message || 'Transaction preflight validation failed before broadcast')
      const joinedLogs = logs.join('\n')
      const combined = `${rawMessage}\n${joinedLogs}`

      if (/Attempt to debit an account but found no record of a prior credit/i.test(combined)) {
        return NextResponse.json(
          {
            ok: false,
            error:
              'Mainnet launch blocked before broadcast: admin wallet has insufficient SOL for this Raydium launch path (mint rent, liquidity, fee, and tx costs). Fund the admin wallet and retry.',
            details: {
              hint: 'Required SOL must cover initial liquidity plus launch overhead and network fees.',
              logs,
            },
          },
          { status: 400 },
        )
      }

      return NextResponse.json(
        {
          ok: false,
          error: `Mainnet preflight validation failed before broadcast: ${rawMessage}`,
          details: { logs },
        },
        { status: 500 },
      )
    }

    return NextResponse.json({
      ok:false,error:err?.message || 'Unknown launch error',
      recoveryId:attemptReserved?launchRecoveryId:undefined,
      retryBlocked:attemptReserved&&possibleOnChainActivity,
    },{status:500})
  }
}

/**
 * Read-only recovery. Never resubmits any signature or discloses wallet keys.
 * Owner lookup is scoped to the same authenticated identity as launch.
 */
export async function GET(req: NextRequest) {
  const authErr=(await import('@/lib/auth')).requireAuth(req)
  if(authErr)return authErr
  // Preflight availability is read-only and uses the exact same release and
  // persistence checks as the POST route. Do not expose secret values.
  if(req.nextUrl.searchParams.get('capabilities')==='1'){
    const persistenceReady=!liveLaunchPersistenceIssue()
    return NextResponse.json({ok:true,data:{
      ammV4PoolAndBuysReady:persistenceReady&&!liveAmmV4ReleaseIssue(),
      cpmmPoolOnlyReady:persistenceReady,
      token2022CpmmPoolReady:false,
      token2022PoolAndBuysReady:false,
    }},{headers:{'Cache-Control':'private, no-store, max-age=0'}})
  }
  const userId=getUserId(req)
  const requestId=req.nextUrl.searchParams.get('requestId') || ''
  if(!userId || !requestId)return NextResponse.json({ok:false,error:'Recovery reference required'},{status:400})
  try{
    let attempt=findLaunchAttempt(userId,requestId)
    if(!attempt)return NextResponse.json({ok:false,error:'Launch recovery reference not found'},{status:404})
    // A status refresh checks the ORIGINAL recorded signatures, not a new
    // send. This allows a landed launch to recover after an HTTP timeout.
    let chainCheck:Awaited<ReturnType<typeof reconcileSavedLaunchAttempt>>|undefined
    if(req.nextUrl.searchParams.get('refresh')==='1'){
      chainCheck=await reconcileSavedLaunchAttempt(getConnection(),userId,attempt)
      attempt=findLaunchAttempt(userId,requestId)||attempt
    }
    const receipts=listTradeJournal(requestId).map(entry=>({
      signature:entry.signature,state:entry.state,slot:entry.slot,
      bundleKey:entry.bundleKey,source:'trade',
    }))
    // Mint-only transfers, platform fees and authority operations use the
    // separate durable custody journal. Read it WITHOUT resubmitting anything.
    const custody=listCustodyJournal(requestId).map(entry=>({
      signature:entry.signature,state:entry.state,
      source:'custody',
    }))
    // Graduation is purely an RPC read: Raydium's protocol-designated
    // migration crank is NOT an owner action and pump curve completion is
    // NOT itself proof of a PumpSwap pool. Never broadcast from status GET.
    let graduation:Awaited<ReturnType<typeof readLaunchLabGraduation>>|undefined
    let graduationNote:string|undefined
    if(req.nextUrl.searchParams.get('refresh')==='1'&&attempt.mintAddress&&
      (attempt.operation==='pumpfun'||attempt.operation==='launchlab-standard')){
      try{
        const mint=new PublicKey(attempt.mintAddress)
        if(attempt.operation==='pumpfun')
          graduation=await readPumpfunGraduation(getConnection(),mint)
        else if(attempt.poolId)
          graduation=await readLaunchLabGraduation(
            getConnection(),mint,new PublicKey(attempt.poolId))
        else graduationNote='Original LaunchLab curve address not yet known'
      }catch{
        graduationNote='Graduation state unavailable; no migration or tradable pool can be inferred'
      }
    }
    return NextResponse.json({ok:true,data:{
      recoveryId:attempt.requestId,
      operation:attempt.operation,
      state:attempt.state,
      adminWallet:attempt.ownerWallet,
      mintAddress:attempt.mintAddress,
      mintSignature:attempt.mintSignature,
      tokenStandard:attempt.tokenStandard,
      metadataUri:attempt.metadataUri,
      authorityErrors:attempt.authorityErrors,
      poolId:attempt.poolId,
      bundleId:attempt.bundleId,
      lpBurnStatus:attempt.lpBurnStatus,
      lpBurnSignature:attempt.lpBurnSignature,
      platformFeeStatus:attempt.platformFeeStatus,
      platformFeeMode:attempt.platformFeeMode,
      platformFeeSignature:attempt.platformFeeSignature,
      postLaunchTxs:attempt.postLaunchTxs,
      postLaunchErrors:attempt.postLaunchErrors,
      snipeCount:attempt.snipeCount,
      snipeBundleId:attempt.snipeBundleId,
      snipeBundleStatus:attempt.snipeBundleStatus,
      tradingSessionId:attempt.tradingSessionId,
      note:attempt.note,
      chainCheck,
      graduation,graduationNote,
      signatures:[...receipts,...custody],
      retryBlocked:attempt.state!=='confirmed' && attempt.state!=='rejected_before_submission',
    }})
  }catch{
    return NextResponse.json({ok:false,error:'Recovery reference invalid or unavailable'},{status:400})
  }
}

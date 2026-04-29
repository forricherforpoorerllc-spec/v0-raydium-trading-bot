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
  ASSOCIATED_TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountInstruction,
  getAssociatedTokenAddressSync,
  getMint,
  getMinimumBalanceForRentExemptMint,
  MINT_SIZE,
} from '@solana/spl-token'
import bs58 from 'bs58'

// ── Constants ──────────────────────────────────────────────────────────────────
const PUMPPORTAL_URL = process.env.PUMPPORTAL_URL || 'https://pumpportal.fun/api/trade-local'
const JITO_URL = process.env.JITO_BLOCK_ENGINE_URL || 'https://ny.mainnet.block-engine.jito.wtf'
const JITO_BUNDLE_URL = `${JITO_URL}/api/v1/bundles`

const JITO_TIP_ACCOUNTS = [
  '96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5',
  'HFqU5x63VTqvQss8hp11i4wVV8bD44PvwucfZ2bU7gRe',
  'Cw8CFyM9FkoMi7K7Crf6HNQqf4uEMzpKw6QNghXLvLkY',
  'ADaUMid9yfUytqMBgopwjb2DTLSokTSzL1uw1nbn3M4B',
  'DfXygSm4jCyNCybVYYK6DwvWqjKee8pbDmJGcLWNDXjh',
]

import { getConnection } from '@/lib/rpc'

function randomTipAccount(): PublicKey {
  return new PublicKey(JITO_TIP_ACCOUNTS[Math.floor(Math.random() * JITO_TIP_ACCOUNTS.length)]!)
}

// ── Jito bundle helpers ───────────────────────────────────────────────────────

async function buildTipTx(payer: Keypair, tipLamports: number, connection: Connection): Promise<VersionedTransaction> {
  const { blockhash } = await connection.getLatestBlockhash('confirmed')
  const msg = new TransactionMessage({
    payerKey: payer.publicKey,
    recentBlockhash: blockhash,
    instructions: [
      SystemProgram.transfer({
        fromPubkey: payer.publicKey,
        toPubkey: randomTipAccount(),
        lamports: tipLamports,
      }),
    ],
  }).compileToV0Message()
  const tx = new VersionedTransaction(msg)
  tx.sign([payer])
  return tx
}

async function sendBundle(bundle: VersionedTransaction[]): Promise<string> {
  const serialized = bundle.map((tx) => bs58.encode(tx.serialize()))
  const res = await fetch(JITO_BUNDLE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'sendBundle', params: [serialized] }),
  })
  if (!res.ok) throw new Error(`Jito HTTP ${res.status}: ${await res.text().catch(() => '')}`)
  const json = await res.json() as { result?: string; error?: { message?: string } }
  if (json.error) throw new Error(`Jito error: ${json.error.message}`)
  if (!json.result) throw new Error('Jito returned no bundle ID')
  return json.result
}

async function pollBundle(bundleId: string): Promise<'landed' | 'failed' | 'invalid' | 'timeout'> {
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 600))
    try {
      const res = await fetch(JITO_BUNDLE_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getBundleStatuses', params: [[bundleId]] }),
      })
      const json = await res.json() as any
      const entry = json?.result?.value?.[0]
      if (!entry) continue
      if (entry.err) return 'failed'
      const conf = entry.confirmation_status as string | undefined
      if (conf === 'confirmed' || conf === 'finalized') return 'landed'
      if (entry.status === 'Invalid') return 'invalid'
    } catch { /* retry */ }
  }
  return 'timeout'
}

// ── Distribute SOL from admin wallet to trading wallets ───────────────────────
// Called before startSession so wallets have SOL on lap 1.
// Non-fatal: wrapped in try/catch by callers. Max 20 wallets per tx (Solana size limit).
async function distributeToTradingWallets(
  adminKeypair: Keypair,
  wallets: Array<{ address: string }>,
  totalSolToDistribute: number,
  connection: Connection,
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

  const afterFee = requestedLamports
  const perWalletBase = Math.floor(afterFee / wallets.length)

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
    await sendAndConfirmTransaction(connection, feeTx, [adminKeypair])
  }

  // Jitter wallet balances slightly, but normalize back to the exact requested total.
  const walletAmountList = wallets.map((wallet) => {
    const jitter = 1 + (Math.random() * 0.2 - 0.1) // ±10% per wallet
    return { wallet, lamports: Math.floor(perWalletBase * jitter) }
  })
  const rawTotal = walletAmountList.reduce((sum, entry) => sum + entry.lamports, 0)
  const scale = rawTotal > afterFee && rawTotal > 0 ? afterFee / rawTotal : 1
  if (scale < 1) {
    walletAmountList.forEach((entry) => { entry.lamports = Math.floor(entry.lamports * scale) })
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
      await sendAndConfirmTransaction(connection, distTx, [adminKeypair])
    }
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

  // Build multipart form — use node-compatible FormData approach
  const boundary = `----FormBoundary${Date.now().toString(16)}`
  const parts: Uint8Array[] = []

  function addField(name: string, value: string) {
    parts.push(new TextEncoder().encode(
      `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`
    ))
  }

  function addFile(name: string, filename: string, contentType: string, data: Uint8Array) {
    parts.push(new TextEncoder().encode(
      `--${boundary}\r\nContent-Disposition: form-data; name="${name}"; filename="${filename}"\r\nContent-Type: ${contentType}\r\n\r\n`
    ))
    parts.push(data)
    parts.push(new TextEncoder().encode('\r\n'))
  }

  const imgExt = imgMime.split('/')[1] || 'png'
  addFile('file', `token.${imgExt}`, imgMime, new Uint8Array(imgBuf))
  addField('name', params.name)
  addField('symbol', params.symbol)
  addField('description', params.description || `${params.name} on Solana`)
  if (params.twitter)  addField('twitter', params.twitter)
  if (params.telegram) addField('telegram', params.telegram)
  if (params.website)  addField('website', params.website)
  addField('showName', 'true')
  parts.push(new TextEncoder().encode(`--${boundary}--\r\n`))

  const body = new Uint8Array(Buffer.concat(parts))
  const res = await fetch('https://pump.fun/api/ipfs', {
    method: 'POST',
    headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
    body,
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '(no body)')
    throw new Error(`IPFS upload failed (${res.status}): ${text.slice(0, 300)}`)
  }
  const data = await res.json() as { metadataUri?: string }
  if (!data.metadataUri) throw new Error('IPFS upload returned no metadataUri')
  return data.metadataUri
}

async function buildPumpfunCreateTx(
  adminKeypair: Keypair,
  mintKeypair: Keypair,
  metadataUri: string,
  devBuySol: number,
  slippage = 5,
  priorityFee = 0.0001,
): Promise<VersionedTransaction> {
  const body = {
    publicKey: adminKeypair.publicKey.toBase58(),
    action: 'create',
    tokenMetadata: JSON.stringify({
      name: '', // filled by pumpportal from metadataUri
      symbol: '',
      uri: metadataUri,
    }),
    mint: mintKeypair.publicKey.toBase58(),
    denominatedInSol: 'true',
    amount: String(devBuySol),
    slippage,
    priorityFee,
    pool: 'pump',
  }
  const res = await fetch(PUMPPORTAL_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`PumpPortal create API ${res.status}: ${(await res.text()).slice(0, 300)}`)
  const bytes = new Uint8Array(await res.arrayBuffer())
  const tx = VersionedTransaction.deserialize(bytes)
  tx.sign([adminKeypair, mintKeypair])
  return tx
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

// ── Raydium SPL token creation (Phase 1 only — CPMM pool needs SDK) ───────────

async function createSPLToken(
  adminKeypair: Keypair,
  connection: Connection,
  totalSupply: number,
  decimals: number,
): Promise<{ mintAddress: string; mintKeypair: Keypair }> {
  const mintKeypair = Keypair.generate()
  const lamports = await getMinimumBalanceForRentExemptMint(connection)
  const adminAta = getAssociatedTokenAddressSync(mintKeypair.publicKey, adminKeypair.publicKey)
  const supplyRaw = BigInt(Math.floor(totalSupply * Math.pow(10, decimals)))

  const tx = new Transaction().add(
    SystemProgram.createAccount({
      fromPubkey: adminKeypair.publicKey,
      newAccountPubkey: mintKeypair.publicKey,
      space: MINT_SIZE,
      lamports,
      programId: TOKEN_PROGRAM_ID,
    }),
    createInitializeMintInstruction(mintKeypair.publicKey, decimals, adminKeypair.publicKey, adminKeypair.publicKey),
    createAssociatedTokenAccountInstruction(adminKeypair.publicKey, adminAta, adminKeypair.publicKey, mintKeypair.publicKey),
    createMintToInstruction(mintKeypair.publicKey, adminAta, adminKeypair.publicKey, supplyRaw),
  )

  await sendAndConfirmTransaction(connection, tx, [adminKeypair, mintKeypair])
  return { mintAddress: mintKeypair.publicKey.toBase58(), mintKeypair }
}

async function revokeAuthority(
  adminKeypair: Keypair,
  mintAddress: string,
  authorityType: AuthorityType,
  connection: Connection,
): Promise<string | null> {
  const mint = new PublicKey(mintAddress)
  const mintInfo = await connection.getParsedAccountInfo(mint)
  const info = (mintInfo.value?.data as any)?.parsed?.info
  const field = authorityType === AuthorityType.MintTokens ? 'mintAuthority' : 'freezeAuthority'
  if (!info?.[field]) return null

  const tx = new Transaction().add(
    createSetAuthorityInstruction(mint, adminKeypair.publicKey, authorityType, null, [], TOKEN_PROGRAM_ID),
  )
  const { blockhash } = await connection.getLatestBlockhash('confirmed')
  tx.recentBlockhash = blockhash
  tx.feePayer = adminKeypair.publicKey
  return sendAndConfirmTransaction(connection, tx, [adminKeypair])
}

// ── Main handler ──────────────────────────────────────────────────────────────

interface LaunchBody {
  mode: 'pumpfun' | 'raydium'
  adminPrivateKey?: string
  name: string
  symbol: string
  description: string
  imageUri?: string
  twitter?: string
  telegram?: string
  website?: string
  // pump.fun
  devBuySol?: number
  snipeCount?: number
  snipeSolPerWallet?: number
  // Raydium
  initialLiquiditySol?: number
  liquidityTokenPct?: number
  totalSupply?: number
  decimals?: number
  burnLp?: boolean
  createPool?: boolean
  existingMintAddress?: string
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

  const { mode, adminPrivateKey, name, symbol, dryRun = false } = body

  if (!mode || !name || !symbol) {
    return NextResponse.json({ ok: false, error: 'mode, name, and symbol are required' }, { status: 400 })
  }

  // Validate trading wallet count up-front so users don't silently get fewer wallets than requested
  if (body.tradingWalletCount !== undefined) {
    if (!Number.isFinite(body.tradingWalletCount) || body.tradingWalletCount < 1 || body.tradingWalletCount > 100) {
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

    // Simulate auto-trade session creation in dry run
    let tradingSession: { sessionId: string } | undefined
    let note: string | undefined
    if (body.startTrading) {
      try {
        const userId = (await import('@/lib/user')).getUserId(req)!
        const mgr = (await import('@/lib/session-manager')).getSessionManager()
        const result = await mgr.createSession({
          tokenAddress: fakeMint,
          tokenName: name,
          tokenSymbol: symbol,
          strategy: body.tradingStrategy || 'INCREASE_MAKERS_VOLUME',
          walletCount: Math.min(body.tradingWalletCount ?? 20, 100),
          adminKeyMode: 'import',
          adminPrivateKey: adminPrivateKey || bs58.encode(adminKeypair.secretKey),
          solToDistribute: body.tradingSolToDistribute ?? 1,
          userId,
          poolInfo: {
            poolId: shouldCreatePool ? `POOL_${fakeMint.slice(0, 8)}` : '',
            poolType: mode === 'pumpfun' ? 'PumpSwap' : 'CPMM',
            baseMint: fakeMint,
            quoteMint: 'So11111111111111111111111111111111111111112',
          },
        })
        await mgr.startSession(result.sessionId)
        tradingSession = { sessionId: result.sessionId }
      } catch (err: any) {
        note = `Dry run launch succeeded, but auto-trading did not start: ${err?.message || 'unknown funding/start error'}`
      }
    }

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

  let connection: Connection | undefined
  try {
    connection = getConnection()
    const jitoTip = body.jitoTipLamports ?? 100_000
    const snipeCount = Math.min(body.snipeCount ?? 0, 3) // Jito max 5 slots: 1 create + 3 snipes + 1 tip

    // ── pump.fun launch ───────────────────────────────────────────────────────
    if (mode === 'pumpfun') {
      if (!body.imageUri) {
        return NextResponse.json({ ok: false, error: 'imageUri is required for pump.fun launch' }, { status: 400 })
      }

      // 1. Upload metadata
      const metadataUri = await uploadToIPFS({
        name, symbol,
        description: body.description || `${name} on Solana`,
        imageUri: body.imageUri,
        twitter: body.twitter,
        telegram: body.telegram,
        website: body.website,
      })

      // 2. Generate mint keypair + build create tx
      const mintKeypair = Keypair.generate()
      const mintAddress = mintKeypair.publicKey.toBase58()

      // Launch fee — 1% of devBuySol, minimum 0.01 SOL
      {
        const PLATFORM_FEE_WALLET = process.env.PLATFORM_FEE_WALLET || '5bVGpohGj5YPq783rV21eQrN43VHPUYiBB2A5898uX1s'
        const devBuySol = body.devBuySol ?? 0
        const LAUNCH_FEE_LAMPORTS = Math.floor(Math.max(0.01, devBuySol * 0.01) * LAMPORTS_PER_SOL)
        if (LAUNCH_FEE_LAMPORTS > 0) {
          const feeTx = new Transaction().add(
            SystemProgram.transfer({
              fromPubkey: adminKeypair.publicKey,
              toPubkey: new PublicKey(PLATFORM_FEE_WALLET),
              lamports: LAUNCH_FEE_LAMPORTS,
            }),
          )
          await sendAndConfirmTransaction(connection, feeTx, [adminKeypair])
        }
      }

      const createTx = await buildPumpfunCreateTx(
        adminKeypair, mintKeypair, metadataUri,
        body.devBuySol ?? 0,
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
          await sendAndConfirmTransaction(connection, fundTx, [adminKeypair])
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
      const tipTx = await buildTipTx(adminKeypair, jitoTip, connection)
      const bundleId = await sendBundle([createTx, ...snipeTxs, tipTx])
      const bundleStatus = await pollBundle(bundleId)

      // Sweep snipe wallet SOL back to admin if bundle did not land.
      // If any refund fails, return those wallet keys to the user so funds
      // remain manually recoverable instead of being silently stranded.
      const failedSnipeWallets: Array<{ publicKey: string; privateKey: string }> = []
      if (bundleStatus !== 'landed' && snipeKeypairs.length > 0) {
        for (const kp of snipeKeypairs) {
          try {
            const bal = await connection.getBalance(kp.publicKey)
            const sweep = bal - 10_000
            if (sweep > 0) {
              const sweepTx = new Transaction().add(SystemProgram.transfer({
                fromPubkey: kp.publicKey,
                toPubkey: adminKeypair.publicKey,
                lamports: sweep,
              }))
              await sendAndConfirmTransaction(connection, sweepTx, [kp])
            }
          } catch {
            failedSnipeWallets.push({
              publicKey: kp.publicKey.toBase58(),
              privateKey: bs58.encode(kp.secretKey),
            })
          }
        }
      }

      // 5. Post-launch authority revocations (best-effort, after bundle lands)
      const postLaunchTxs: string[] = []
      if (bundleStatus === 'landed') {
        if (body.revokeMint) {
          const sig = await revokeAuthority(adminKeypair, mintAddress, AuthorityType.MintTokens, connection).catch(() => null)
          if (sig) postLaunchTxs.push(sig)
        }
        if (body.revokeFreeze) {
          const sig = await revokeAuthority(adminKeypair, mintAddress, AuthorityType.FreezeAccount, connection).catch(() => null)
          if (sig) postLaunchTxs.push(sig)
        }
      }

      // ── Auto-trade after pumpfun launch ─────────────────────────────────
      let tradingSession: { sessionId: string } | undefined
      let note: string | undefined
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
            userId,
            poolInfo: {
              poolId: '',
              poolType: 'PumpSwap',
              baseMint: mintAddress,
              quoteMint: 'So11111111111111111111111111111111111111112',
            },
          })
          // Distribute admin SOL to trading wallets before starting — wallets start at 0 SOL
          await distributeToTradingWallets(adminKeypair, result.wallets, body.tradingSolToDistribute ?? 1, connection)
          await mgr.startSession(result.sessionId)
          tradingSession = { sessionId: result.sessionId }
        } catch (err: any) {
          note = `Token launched, but auto-trading did not start: ${err?.message || 'unknown funding/start error'}`
        }
      } else if (body.startTrading) {
        note = `Token launched, but auto-trading was skipped because bundle status was ${bundleStatus}.`
      }

      if (failedSnipeWallets.length > 0) {
        const refundNote = `${failedSnipeWallets.length} pre-funded snipe wallet(s) could not be auto-refunded after the bundle result. Save the recovery keys below and sweep them manually.`
        note = note ? `${note} ${refundNote}` : refundNote
      }

      return NextResponse.json({
        ok: true,
        data: {
          adminWallet: adminKeypair.publicKey.toBase58(),
          generatedPrivateKey: adminPrivateKey ? undefined : bs58.encode(adminKeypair.secretKey),
          mintAddress,
          bundleId,
          bundleStatus,
          snipeCount,
          metadataUri,
          postLaunchTxs,
          tradingSession,
          note,
          failedSnipeWallets: failedSnipeWallets.length > 0 ? failedSnipeWallets : undefined,
        },
      })
    }

    // ── Raydium CPMM launch ───────────────────────────────────────────────────
    if (mode === 'raydium') {
      const shouldCreatePool = body.createPool !== false
      const totalSupply = body.totalSupply ?? 1_000_000_000
      const decimals = body.decimals ?? 9
      const initialLiquiditySol = body.initialLiquiditySol ?? 5
      const liquidityTokenPct = body.liquidityTokenPct ?? 20

      // Hard preflight: ensure admin wallet has enough SOL before attempting any tx.
      // This prevents opaque simulation failures like "Attempt to debit an account...".
      // For mint-only (createPool: false) we only need fee + rent + buffer, NOT pool liquidity.
      {
        const adminBalanceLamports = await connection.getBalance(adminKeypair.publicKey, 'confirmed')
        const liquidityForCheck = shouldCreatePool ? initialLiquiditySol : 0
        const launchFeeLamports = Math.floor(Math.max(0.01, liquidityForCheck * 0.01) * LAMPORTS_PER_SOL)
        const mintRentLamports = body.existingMintAddress ? 0 : await getMinimumBalanceForRentExemptMint(connection)
        const safetyBufferLamports = Math.floor(0.03 * LAMPORTS_PER_SOL)
        const jitoTipLamports = shouldCreatePool ? (body.jitoTipLamports ?? 100_000) : 0
        const snipeFundingLamports = shouldCreatePool && snipeCount > 0
          ? Math.floor((body.snipeSolPerWallet ?? 0.1) * LAMPORTS_PER_SOL) * snipeCount
          : 0
        const snipeFeeBufferLamports = shouldCreatePool && snipeCount > 0
          ? Math.floor(0.005 * LAMPORTS_PER_SOL) * snipeCount
          : 0
        const requiredLamports =
          Math.floor(liquidityForCheck * LAMPORTS_PER_SOL) +
          launchFeeLamports +
          jitoTipLamports +
          snipeFundingLamports +
          snipeFeeBufferLamports +
          mintRentLamports +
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
                bufferSol: safetyBufferLamports / LAMPORTS_PER_SOL,
              },
            },
            { status: 400 },
          )
        }
      }

      // Phase 1: Mint token when needed.
      let mintAddress = body.existingMintAddress?.trim() || ''
      if (!mintAddress) {
        const created = await createSPLToken(adminKeypair, connection, totalSupply, decimals)
        mintAddress = created.mintAddress
      }

      // Launch fee — 1% of initialLiquiditySol, minimum 0.01 SOL
      {
        const PLATFORM_FEE_WALLET = process.env.PLATFORM_FEE_WALLET || '5bVGpohGj5YPq783rV21eQrN43VHPUYiBB2A5898uX1s'
        const liquiditySol = body.initialLiquiditySol ?? 0
        const LAUNCH_FEE_LAMPORTS = Math.floor(Math.max(0.01, liquiditySol * 0.01) * LAMPORTS_PER_SOL)
        if (LAUNCH_FEE_LAMPORTS > 0) {
          const feeTx = new Transaction().add(
            SystemProgram.transfer({
              fromPubkey: adminKeypair.publicKey,
              toPubkey: new PublicKey(PLATFORM_FEE_WALLET),
              lamports: LAUNCH_FEE_LAMPORTS,
            }),
          )
          await sendAndConfirmTransaction(connection, feeTx, [adminKeypair])
        }
      }

      // Mint-only flow used by Phase 5 token creation wizard.
      if (!shouldCreatePool) {
        const postLaunchTxs: string[] = []
        if (body.revokeMint) {
          const sig = await revokeAuthority(adminKeypair, mintAddress, AuthorityType.MintTokens, connection).catch(() => null)
          if (sig) postLaunchTxs.push(sig)
        }
        if (body.revokeFreeze) {
          const sig = await revokeAuthority(adminKeypair, mintAddress, AuthorityType.FreezeAccount, connection).catch(() => null)
          if (sig) postLaunchTxs.push(sig)
        }

        return NextResponse.json({
          ok: true,
          data: {
            adminWallet: adminKeypair.publicKey.toBase58(),
            generatedPrivateKey: adminPrivateKey ? undefined : bs58.encode(adminKeypair.secretKey),
            mintAddress,
            mintOnly: true,
            postLaunchTxs,
          },
        })
      }

      let poolTokenDecimals = decimals
      let poolTokenSupply = totalSupply
      if (body.existingMintAddress) {
        const mintInfo = await getMint(connection, new PublicKey(mintAddress))
        poolTokenDecimals = mintInfo.decimals
        poolTokenSupply = Number(mintInfo.supply) / Math.pow(10, mintInfo.decimals)
      }

      // Phase 2: Build CPMM pool creation tx via raydium-sdk-v2
      // @ts-ignore — types resolve after npm install (raydium-sdk-v2 + bn.js)
      const { Raydium, TxVersion } = await import('@raydium-io/raydium-sdk-v2') as { Raydium: any; TxVersion: any }
      // @ts-ignore
      const { default: BN } = await import('bn.js') as { default: new (...args: any[]) => any }

      const WSOL = new PublicKey('So11111111111111111111111111111111111111112')
      const CPMM_PROGRAM  = new PublicKey('CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C')
      const CPMM_FEE_RECV = new PublicKey('DNXgeM9EiQDMFv7TWGP3mo2NaBrq3fRRAJhRXW5qWbQ9')

      const raydium = await Raydium.load({
        owner: adminKeypair,
        connection,
        cluster: 'mainnet',
        disableFeatureCheck: true,
        disableLoadToken: true,
        blockhashCommitment: 'confirmed',
      })

      const cpmmConfigs = await raydium.api.getCpmmConfigs()
      if (!cpmmConfigs.length) throw new Error('No CPMM configs returned from Raydium API')
      const feeConfig = cpmmConfigs.reduce((best: any, c: any) =>
        c.tradeFeeRate < best.tradeFeeRate ? c : best,
      )

      const tokenForPool = poolTokenSupply * (liquidityTokenPct / 100)
      const mintAAmount = new BN(Math.floor(tokenForPool * Math.pow(10, poolTokenDecimals)).toString())
      const mintBAmount = new BN(Math.floor(initialLiquiditySol * LAMPORTS_PER_SOL).toString())

      const poolCreateResult = await raydium.cpmm.createPool({
        programId: CPMM_PROGRAM,
        poolFeeAccount: CPMM_FEE_RECV,
        mintA: { address: mintAddress, decimals: poolTokenDecimals, programId: TOKEN_PROGRAM_ID.toBase58() },
        mintB: { address: WSOL.toBase58(), decimals: 9, programId: TOKEN_PROGRAM_ID.toBase58() },
        mintAAmount,
        mintBAmount,
        startTime: new BN(0),
        feeConfig,
        associatedOnly: true,
        ownerInfo: { useSOLBalance: true },
        txVersion: TxVersion.V0,
        computeBudgetConfig: { units: 600_000, microLamports: 50_000 },
      })

      const poolId =
        (poolCreateResult as any).extInfo?.address?.poolId?.toBase58?.() ||
        (poolCreateResult as any).address?.poolId?.toBase58?.() ||
        'unknown'
      const lpMint =
        (poolCreateResult as any).extInfo?.address?.lpMint?.toBase58?.() ||
        (poolCreateResult as any).address?.lpMint?.toBase58?.() ||
        'unknown'

      const poolTx = (poolCreateResult as any).transaction as VersionedTransaction
      if (!poolTx) throw new Error('Raydium SDK did not return a transaction from createPool — ensure raydium-sdk-v2 >= 0.2.39-alpha')

      // Phase 3: Jito bundle [poolCreateTx, tipTx]
      const tipTx = await buildTipTx(adminKeypair, jitoTip, connection)
      const bundleId = await sendBundle([poolTx, tipTx])
      const bundleStatus = await pollBundle(bundleId)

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
            await sendAndConfirmTransaction(connection, fundTx, [adminKeypair])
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
            const snipeTipTx = await buildTipTx(adminKeypair, jitoTip, connection)
            snipeBundleId = await sendBundle([...snipeTxs, snipeTipTx])
            snipeBundleStatus = await pollBundle(snipeBundleId)
          } else if (!snipeBundleStatus) {
            snipeBundleStatus = 'skipped'
          }

          if (snipeBundleStatus !== 'landed') {
            for (const kp of snipeKeypairs) {
              try {
                const bal = await connection.getBalance(kp.publicKey)
                const sweep = bal - 10_000
                if (sweep > 0) {
                  const sweepTx = new Transaction().add(SystemProgram.transfer({
                    fromPubkey: kp.publicKey,
                    toPubkey: adminKeypair.publicKey,
                    lamports: sweep,
                  }))
                  await sendAndConfirmTransaction(connection, sweepTx, [kp])
                }
              } catch {
                failedSnipeWallets.push({
                  publicKey: kp.publicKey.toBase58(),
                  privateKey: bs58.encode(kp.secretKey),
                })
              }
            }
          }
        }
      } else {
        snipeBundleStatus = 'not-requested'
      }

      // Phase 4: Post-launch (burn LP, revoke authorities)
      const postLaunchTxs: string[] = []
      if (bundleStatus === 'landed') {
        if (body.burnLp && lpMint !== 'unknown') {
          try {
            const lpMintPubkey = new PublicKey(lpMint)
            const adminLpAta = getAssociatedTokenAddressSync(lpMintPubkey, adminKeypair.publicKey)
            const lpBal = await connection.getTokenAccountBalance(adminLpAta)
            const lpAmount = BigInt(lpBal.value.amount)
            if (lpAmount > BigInt(0)) {
              const burnTx = new Transaction().add(
                createBurnCheckedInstruction(adminLpAta, lpMintPubkey, adminKeypair.publicKey, lpAmount, 9),
              )
              const { blockhash } = await connection.getLatestBlockhash('confirmed')
              burnTx.recentBlockhash = blockhash
              burnTx.feePayer = adminKeypair.publicKey
              const sig = await sendAndConfirmTransaction(connection, burnTx, [adminKeypair])
              postLaunchTxs.push(sig)
            }
          } catch { /* best-effort */ }
        }
        if (body.revokeMint) {
          const sig = await revokeAuthority(adminKeypair, mintAddress, AuthorityType.MintTokens, connection).catch(() => null)
          if (sig) postLaunchTxs.push(sig)
        }
        if (body.revokeFreeze) {
          const sig = await revokeAuthority(adminKeypair, mintAddress, AuthorityType.FreezeAccount, connection).catch(() => null)
          if (sig) postLaunchTxs.push(sig)
        }
      }

      // ── Auto-trade after raydium launch ────────────────────────────────
      let tradingSession: { sessionId: string } | undefined
      let note: string | undefined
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
            userId,
            poolInfo: {
              poolId: poolId !== 'unknown' ? poolId : '',
              poolType: 'CPMM',
              baseMint: mintAddress,
              quoteMint: 'So11111111111111111111111111111111111111112',
            },
          })
          // Distribute admin SOL to trading wallets before starting — wallets start at 0 SOL
          await distributeToTradingWallets(adminKeypair, result.wallets, body.tradingSolToDistribute ?? 1, connection)
          await mgr.startSession(result.sessionId)
          tradingSession = { sessionId: result.sessionId }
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
        const refundNote = `${failedSnipeWallets.length} Raydium snipe wallet(s) could not be auto-refunded. Save the recovery keys below and sweep manually.`
        note = note ? `${note} ${refundNote}` : refundNote
      }

      return NextResponse.json({
        ok: true,
        data: {
          adminWallet: adminKeypair.publicKey.toBase58(),
          generatedPrivateKey: adminPrivateKey ? undefined : bs58.encode(adminKeypair.secretKey),
          mintAddress,
          poolId,
          lpMint,
          usedExistingMint: Boolean(body.existingMintAddress),
          bundleId,
          bundleStatus,
          snipeCount,
          snipeBundleId,
          snipeBundleStatus,
          postLaunchTxs,
          tradingSession,
          note,
          failedSnipeWallets: failedSnipeWallets.length > 0 ? failedSnipeWallets : undefined,
        },
      })
    }

    return NextResponse.json({ ok: false, error: 'Unknown mode' }, { status: 400 })
  } catch (err: any) {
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

    return NextResponse.json({ ok: false, error: err?.message || 'Unknown launch error' }, { status: 500 })
  }
}

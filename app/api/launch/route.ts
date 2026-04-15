import { NextRequest, NextResponse } from 'next/server'
import {
  type Connection,
  Keypair,
  PublicKey,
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

// ── pump.fun helpers ──────────────────────────────────────────────────────────

async function uploadToIPFS(params: {
  name: string; symbol: string; description: string; imageUri: string
  twitter?: string; telegram?: string; website?: string
}): Promise<string> {
  // Fetch the remote image
  const imgRes = await fetch(params.imageUri)
  if (!imgRes.ok) throw new Error(`Failed to fetch image: ${imgRes.status}`)
  const imgBuf = Buffer.from(await imgRes.arrayBuffer())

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

  addFile('file', 'token.png', 'image/png', new Uint8Array(imgBuf))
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
  tradingStrategy?: 'INCREASE_MAKERS_VOLUME' | 'INCREASE_VOLUME_ONLY'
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
    if (body.startTrading) {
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
      },
    })
  }

  try {
    const connection = getConnection()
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

      // Launch fee (non-fatal)
      try {
        const PLATFORM_FEE_WALLET = process.env.PLATFORM_FEE_WALLET || '3GTGuLuYLdKApqdSDFMKm5xJqbXFzHEZsjBtYf1avXQQ'
        const LAUNCH_FEE_LAMPORTS = Math.floor(parseFloat(process.env.LAUNCH_PLATFORM_FEE_SOL || '0.05') * LAMPORTS_PER_SOL)
        if (LAUNCH_FEE_LAMPORTS > 0) {
          const feeTx = new Transaction().add(
            SystemProgram.transfer({
              fromPubkey: adminKeypair.publicKey,
              toPubkey: new PublicKey(PLATFORM_FEE_WALLET),
              lamports: LAUNCH_FEE_LAMPORTS,
            }),
          )
          await sendAndConfirmTransaction(connection, feeTx, [adminKeypair]).catch(() => {})
        }
      } catch { /* non-fatal */ }

      const createTx = await buildPumpfunCreateTx(
        adminKeypair, mintKeypair, metadataUri,
        body.devBuySol ?? 0,
        5, 0.0001,
      )

      // 3. Build snipe buy txs (up to 3)
      const snipeTxs: VersionedTransaction[] = []
      for (let i = 0; i < snipeCount; i++) {
        const snipeKeypair = Keypair.generate()
        const tx = await buildPumpfunSnipeTx(
          snipeKeypair, mintAddress,
          body.snipeSolPerWallet ?? 0.1,
          5, 0.0001,
        )
        snipeTxs.push(tx)
      }

      // 4. Build tip + send bundle (max 4 user txs + 1 tip = 5)
      const tipTx = await buildTipTx(adminKeypair, jitoTip, connection)
      const bundleId = await sendBundle([createTx, ...snipeTxs, tipTx])
      const bundleStatus = await pollBundle(bundleId)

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
      if (body.startTrading && (bundleStatus === 'landed' || bundleStatus === 'timeout')) {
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
          await mgr.startSession(result.sessionId)
          tradingSession = { sessionId: result.sessionId }
        } catch { /* auto-trade failure is non-fatal — launch itself succeeded */ }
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

      // Phase 1: Mint token when needed.
      let mintAddress = body.existingMintAddress?.trim() || ''
      if (!mintAddress) {
        const created = await createSPLToken(adminKeypair, connection, totalSupply, decimals)
        mintAddress = created.mintAddress
      }

      // Launch fee (non-fatal)
      try {
        const PLATFORM_FEE_WALLET = process.env.PLATFORM_FEE_WALLET || '3GTGuLuYLdKApqdSDFMKm5xJqbXFzHEZsjBtYf1avXQQ'
        const LAUNCH_FEE_LAMPORTS = Math.floor(parseFloat(process.env.LAUNCH_PLATFORM_FEE_SOL || '0.05') * LAMPORTS_PER_SOL)
        if (LAUNCH_FEE_LAMPORTS > 0) {
          const feeTx = new Transaction().add(
            SystemProgram.transfer({
              fromPubkey: adminKeypair.publicKey,
              toPubkey: new PublicKey(PLATFORM_FEE_WALLET),
              lamports: LAUNCH_FEE_LAMPORTS,
            }),
          )
          await sendAndConfirmTransaction(connection, feeTx, [adminKeypair]).catch(() => {})
        }
      } catch { /* non-fatal */ }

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
      if (body.startTrading && (bundleStatus === 'landed' || bundleStatus === 'timeout')) {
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
          await mgr.startSession(result.sessionId)
          tradingSession = { sessionId: result.sessionId }
        } catch { /* auto-trade failure is non-fatal */ }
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
          postLaunchTxs,
          tradingSession,
        },
      })
    }

    return NextResponse.json({ ok: false, error: 'Unknown mode' }, { status: 400 })
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 })
  }
}

import { NextRequest, NextResponse } from 'next/server'
import {
  Keypair, PublicKey, Transaction, sendAndConfirmTransaction, LAMPORTS_PER_SOL,
} from '@solana/web3.js'
import {
  getAssociatedTokenAddress, getAccount, createBurnCheckedInstruction,
  getMint, TOKEN_PROGRAM_ID,
} from '@solana/spl-token'
import bs58 from 'bs58'
import { requireAuth } from '@/lib/auth'
import { getConnectionWithFallback } from '@/lib/rpc'

/**
 * POST /api/burn
 *
 * Burns a specified amount of SPL tokens from the admin wallet's ATA.
 *
 * Body:
 *   mint:            string  — Token mint address
 *   adminPrivateKey: string  — Base58 secret key of the token holder
 *   amount:          number  — Human-readable amount to burn (e.g. 1000000)
 *   burnAll:         boolean — If true, burn entire balance (ignores amount)
 */
export async function POST(req: NextRequest) {
  const authErr = requireAuth(req)
  if (authErr) return authErr

  let body: {
    mint?: string
    adminPrivateKey?: string
    amount?: number
    burnAll?: boolean
  }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 })
  }

  const { mint, adminPrivateKey, amount, burnAll } = body

  // ── Validation ────────────────────────────────────────────────────────────
  if (!mint || typeof mint !== 'string') {
    return NextResponse.json({ ok: false, error: 'mint is required' }, { status: 400 })
  }
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) {
    return NextResponse.json({ ok: false, error: 'Invalid mint address format' }, { status: 400 })
  }
  if (!adminPrivateKey || typeof adminPrivateKey !== 'string') {
    return NextResponse.json({ ok: false, error: 'adminPrivateKey is required' }, { status: 400 })
  }
  if (!burnAll && (amount === undefined || amount === null || amount <= 0)) {
    return NextResponse.json({ ok: false, error: 'amount must be > 0 (or set burnAll: true)' }, { status: 400 })
  }

  let keypair: Keypair
  try {
    keypair = Keypair.fromSecretKey(bs58.decode(adminPrivateKey.trim()))
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid private key' }, { status: 400 })
  }

  const mintPubkey = new PublicKey(mint)

  // ── DRY_RUN mode ──────────────────────────────────────────────────────────
  if (process.env.DRY_RUN === 'true') {
    const simAmount = burnAll ? 1_000_000_000 : (amount ?? 0)
    return NextResponse.json({
      ok: true,
      data: {
        dryRun: true,
        burned: simAmount,
        mint,
        wallet: keypair.publicKey.toBase58(),
        tx: `DRY_BURN_${Date.now()}`,
      },
    })
  }

  try {
    const connection = await getConnectionWithFallback()

    // Fetch mint info for decimals
    const mintInfo = await getMint(connection, mintPubkey)
    const decimals = mintInfo.decimals

    // Get the admin's ATA
    const ata = await getAssociatedTokenAddress(mintPubkey, keypair.publicKey)
    const tokenAccount = await getAccount(connection, ata).catch(() => null)

    if (!tokenAccount) {
      return NextResponse.json({ ok: false, error: 'No token account found for this wallet' }, { status: 404 })
    }

    if (tokenAccount.amount === BigInt(0)) {
      return NextResponse.json({ ok: false, error: 'Token balance is 0' }, { status: 400 })
    }

    // Determine burn amount in raw units
    let burnAmount: bigint
    if (burnAll) {
      burnAmount = tokenAccount.amount
    } else {
      burnAmount = BigInt(Math.floor((amount ?? 0) * Math.pow(10, decimals)))
      if (burnAmount > tokenAccount.amount) {
        return NextResponse.json({
          ok: false,
          error: `Burn amount exceeds balance. Have: ${Number(tokenAccount.amount) / Math.pow(10, decimals)}, requested: ${amount}`,
        }, { status: 400 })
      }
    }

    // Build and send burn transaction
    const tx = new Transaction().add(
      createBurnCheckedInstruction(
        ata,          // token account
        mintPubkey,   // mint
        keypair.publicKey, // owner
        burnAmount,   // amount
        decimals,     // decimals
      ),
    )

    const sig = await sendAndConfirmTransaction(connection, tx, [keypair])

    const humanBurned = Number(burnAmount) / Math.pow(10, decimals)

    return NextResponse.json({
      ok: true,
      data: {
        burned: parseFloat(humanBurned.toFixed(decimals)),
        mint,
        wallet: keypair.publicKey.toBase58(),
        tx: sig,
        remainingBalance: parseFloat(
          (Number(tokenAccount.amount - burnAmount) / Math.pow(10, decimals)).toFixed(decimals),
        ),
      },
    })
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err.message || 'Burn failed' }, { status: 500 })
  }
}

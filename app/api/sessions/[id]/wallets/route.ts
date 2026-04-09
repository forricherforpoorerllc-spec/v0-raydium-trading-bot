import { NextRequest, NextResponse } from 'next/server'
import * as fs from 'fs'
import * as path from 'path'
import {
  Connection, Keypair, PublicKey, Transaction, SystemProgram,
  sendAndConfirmTransaction, LAMPORTS_PER_SOL,
} from '@solana/web3.js'
import { getAssociatedTokenAddress, getAccount, closeAccount, TOKEN_PROGRAM_ID } from '@solana/spl-token'
import bs58 from 'bs58'
import { getSessionManager } from '@/lib/session-manager'

const PLATFORM_FEE_WALLET = '3GTGuLuYLdKApqdSDFMKm5xJqbXFzHEZsjBtYf1avXQQ'
const PLATFORM_FEE_BPS = 150 // 1.5%
const TX_FEE_BUFFER = 10_000 // lamports
const DIST_JITTER_PERCENT = 25

function getConnection(): Connection {
  const url = process.env.RPC_URL || ''
  if (!url) throw new Error('RPC_URL not configured')
  return new Connection(url, 'confirmed')
}

function getSessionDir(): string {
  return process.env.SESSION_DIR || path.join(process.cwd(), 'sessions')
}

function loadSessionFile(id: string): any {
  const dir = getSessionDir()
  const fileName = id.endsWith('_session.json') ? id : `${id}_session.json`
  const filePath = path.join(dir, fileName)
  if (!fs.existsSync(filePath)) throw new Error('Session not found')
  return JSON.parse(fs.readFileSync(filePath, 'utf-8'))
}

// GET /api/sessions/:id/wallets — get wallet balances for a session
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  const mgr = getSessionManager()
  const balances = await mgr.getWalletBalances(id)

  if (!balances.length) {
    return NextResponse.json({ ok: false, error: 'Session not found' }, { status: 404 })
  }

  return NextResponse.json({ ok: true, data: balances })
}

// POST /api/sessions/:id/wallets — distribute SOL to wallets or collect back
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  let body: { action?: string; solAmount?: number }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 })
  }

  const { action } = body
  if (action !== 'distribute' && action !== 'collect') {
    return NextResponse.json({ ok: false, error: 'Invalid action' }, { status: 400 })
  }

  try {
    const session = loadSessionFile(id)
    const connection = getConnection()
    const adminKeypair = Keypair.fromSecretKey(bs58.decode(session.admin.privateKey))
    const wallets: any[] = session.wallets || []

    if (wallets.length === 0) {
      return NextResponse.json({ ok: false, error: 'No trading wallets in session' }, { status: 400 })
    }

    if (action === 'distribute') {
      // ── Distribute SOL from admin to trading wallets ──────────────────────
      const adminBalance = await connection.getBalance(adminKeypair.publicKey)
      const feeLamports = Math.floor(adminBalance * PLATFORM_FEE_BPS / 10000)
      const distributableLamports = adminBalance - feeLamports - TX_FEE_BUFFER * (wallets.length + 1)

      if (distributableLamports <= 0) {
        return NextResponse.json({ ok: false, error: 'Insufficient admin balance for distribution' }, { status: 400 })
      }

      const baseLamportsPerWallet = Math.floor(distributableLamports / wallets.length)
      const txs: string[] = []

      // Platform fee transfer
      if (feeLamports > 0) {
        const feeTx = new Transaction().add(
          SystemProgram.transfer({
            fromPubkey: adminKeypair.publicKey,
            toPubkey: new PublicKey(PLATFORM_FEE_WALLET),
            lamports: feeLamports,
          }),
        )
        const feeSig = await sendAndConfirmTransaction(connection, feeTx, [adminKeypair])
        txs.push(feeSig)
      }

      // Distribute to each wallet with jitter
      for (const w of wallets) {
        if (!w.privateKey) continue
        const jitter = 1 + ((Math.random() * 2 - 1) * DIST_JITTER_PERCENT / 100)
        const lamports = Math.floor(baseLamportsPerWallet * jitter)
        if (lamports <= 0) continue

        try {
          let recipientPubkey: PublicKey
          try {
            recipientPubkey = Keypair.fromSecretKey(bs58.decode(w.privateKey)).publicKey
          } catch {
            recipientPubkey = new PublicKey(w.address)
          }

          const tx = new Transaction().add(
            SystemProgram.transfer({
              fromPubkey: adminKeypair.publicKey,
              toPubkey: recipientPubkey,
              lamports,
            }),
          )
          const sig = await sendAndConfirmTransaction(connection, tx, [adminKeypair])
          txs.push(sig)
        } catch { /* skip failed wallet */ }
      }

      return NextResponse.json({
        ok: true,
        data: {
          action: 'distribute',
          distributed: parseFloat((distributableLamports / LAMPORTS_PER_SOL).toFixed(6)),
          feePaid: parseFloat((feeLamports / LAMPORTS_PER_SOL).toFixed(6)),
          txCount: txs.length,
          txs: txs.slice(0, 20),
        },
      })
    }

    // ── Collect SOL + tokens from trading wallets back to admin ────────────
    const mintPubkey = session.tokenAddress ? new PublicKey(session.tokenAddress) : null
    let totalCollectedLamports = 0
    let totalTokensCollected = 0
    const txs: string[] = []

    for (const w of wallets) {
      if (!w.privateKey) continue
      let walletKeypair: Keypair
      try {
        walletKeypair = Keypair.fromSecretKey(bs58.decode(w.privateKey))
      } catch { continue }

      // Collect tokens (transfer to admin ATA, then close wallet's ATA)
      if (mintPubkey) {
        try {
          const walletAta = await getAssociatedTokenAddress(mintPubkey, walletKeypair.publicKey)
          const tokenAccount = await getAccount(connection, walletAta).catch(() => null)

          if (tokenAccount && tokenAccount.amount > BigInt(0)) {
            // Transfer tokens to admin
            const { createTransferInstruction } = await import('@solana/spl-token')
            const adminAta = await getAssociatedTokenAddress(mintPubkey, adminKeypair.publicKey)

            // Ensure admin ATA exists
            const { createAssociatedTokenAccountInstruction } = await import('@solana/spl-token')
            const adminAtaInfo = await connection.getAccountInfo(adminAta)
            const transferTx = new Transaction()
            if (!adminAtaInfo) {
              transferTx.add(
                createAssociatedTokenAccountInstruction(
                  adminKeypair.publicKey, adminAta, adminKeypair.publicKey, mintPubkey,
                ),
              )
            }
            transferTx.add(
              createTransferInstruction(
                walletAta, adminAta, walletKeypair.publicKey, tokenAccount.amount,
              ),
            )
            const sig = await sendAndConfirmTransaction(connection, transferTx, [adminKeypair, walletKeypair])
            totalTokensCollected += Number(tokenAccount.amount)
            txs.push(sig)
          }

          // Close the wallet's ATA (rent goes to admin)
          if (tokenAccount) {
            try {
              const closeSig = await closeAccount(
                connection, adminKeypair, walletAta, adminKeypair.publicKey, walletKeypair,
              )
              txs.push(closeSig)
            } catch { /* may already be closed */ }
          }
        } catch { /* no ATA */ }
      }

      // Collect SOL
      try {
        const lamports = await connection.getBalance(walletKeypair.publicKey)
        const sendLamports = lamports - TX_FEE_BUFFER
        if (sendLamports > 0) {
          const tx = new Transaction().add(
            SystemProgram.transfer({
              fromPubkey: walletKeypair.publicKey,
              toPubkey: adminKeypair.publicKey,
              lamports: sendLamports,
            }),
          )
          const sig = await sendAndConfirmTransaction(connection, tx, [walletKeypair])
          totalCollectedLamports += sendLamports
          txs.push(sig)
        }
      } catch { /* wallet empty */ }
    }

    return NextResponse.json({
      ok: true,
      data: {
        action: 'collect',
        solCollected: parseFloat((totalCollectedLamports / LAMPORTS_PER_SOL).toFixed(6)),
        tokensCollected: totalTokensCollected,
        txCount: txs.length,
        txs: txs.slice(0, 20),
      },
    })
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 })
  }
}

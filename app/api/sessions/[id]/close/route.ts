import { NextRequest, NextResponse } from 'next/server'
import * as fs from 'fs'
import * as path from 'path'
import {
  Connection, Keypair, PublicKey, Transaction, SystemProgram,
  sendAndConfirmTransaction, LAMPORTS_PER_SOL,
} from '@solana/web3.js'
import {
  getAssociatedTokenAddress, getAccount, burnChecked, closeAccount,
  TOKEN_PROGRAM_ID,
} from '@solana/spl-token'
import bs58 from 'bs58'

const TX_FEE_BUFFER = 10_000 // lamports — keep reserve for fees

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

// POST /api/sessions/:id/close
// Burns all token balances, closes SPL accounts, sweeps SOL back to admin
export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params

  try {
    const session = loadSessionFile(id)
    const connection = getConnection()

    const adminKeypair = Keypair.fromSecretKey(bs58.decode(session.admin.privateKey))
    const mintPubkey = session.tokenAddress ? new PublicKey(session.tokenAddress) : null

    const wallets: any[] = session.wallets || []
    let tokensBurned = 0
    let accountsClosed = 0
    let solRecoveredLamports = 0
    const txs: string[] = []

    // Fetch token decimals once if we have a mint
    let tokenDecimals = 9
    if (mintPubkey) {
      try {
        const mintInfo = await connection.getParsedAccountInfo(mintPubkey)
        const data = (mintInfo.value?.data as any)?.parsed?.info
        if (data?.decimals !== undefined) tokenDecimals = data.decimals
      } catch { /* default to 9 */ }
    }

    for (const w of wallets) {
      if (!w.privateKey) continue
      let walletKeypair: Keypair
      try {
        walletKeypair = Keypair.fromSecretKey(bs58.decode(w.privateKey))
      } catch { continue }

      // Burn tokens and close ATA if mint is known
      if (mintPubkey) {
        try {
          const ata = await getAssociatedTokenAddress(mintPubkey, walletKeypair.publicKey)
          const tokenAccount = await getAccount(connection, ata).catch(() => null)
          if (tokenAccount && tokenAccount.amount > BigInt(0)) {
            const burnTx = await burnChecked(
              connection,
              adminKeypair,            // fee payer
              ata,                     // token account
              mintPubkey,              // mint
              walletKeypair,           // owner
              tokenAccount.amount,     // amount
              tokenDecimals,
            )
            tokensBurned += Number(tokenAccount.amount) / Math.pow(10, tokenDecimals)
            txs.push(burnTx)
          }
          if (tokenAccount) {
            const closeTx = await closeAccount(
              connection,
              adminKeypair,                  // fee payer
              ata,                           // account to close
              adminKeypair.publicKey,        // destination
              walletKeypair,                 // owner
            )
            accountsClosed++
            txs.push(closeTx)
          }
        } catch { /* ATA may not exist — skip */ }
      }

      // Sweep SOL back to admin
      try {
        const lamports = await connection.getBalance(walletKeypair.publicKey)
        const sendLamports = lamports - TX_FEE_BUFFER
        if (sendLamports > 0) {
          const sweepTx = new Transaction().add(
            SystemProgram.transfer({
              fromPubkey: walletKeypair.publicKey,
              toPubkey: adminKeypair.publicKey,
              lamports: sendLamports,
            }),
          )
          const sig = await sendAndConfirmTransaction(connection, sweepTx, [walletKeypair])
          solRecoveredLamports += sendLamports
          txs.push(sig)
        }
      } catch { /* wallet may be empty */ }
    }

    return NextResponse.json({
      ok: true,
      data: {
        tokensBurned: parseFloat(tokensBurned.toFixed(4)),
        accountsClosed,
        solRecovered: parseFloat((solRecoveredLamports / LAMPORTS_PER_SOL).toFixed(6)),
        txCount: txs.length,
        txs: txs.slice(0, 20), // cap response size
      },
    })
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 })
  }
}

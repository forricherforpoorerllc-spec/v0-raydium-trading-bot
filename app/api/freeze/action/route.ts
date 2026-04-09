import { NextRequest, NextResponse } from 'next/server'
import {
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  sendAndConfirmTransaction,
} from '@solana/web3.js'
import {
  createFreezeAccountInstruction,
  createThawAccountInstruction,
  TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  AccountLayout,
  MintLayout,
} from '@solana/spl-token'
import bs58 from 'bs58'

function getConnection(): Connection {
  const url = process.env.RPC_URL || ''
  if (!url) throw new Error('RPC_URL not configured in .env')
  return new Connection(url, 'confirmed')
}

type Action = 'freeze' | 'thaw' | 'freeze_all' | 'thaw_all' | 'freeze_whales'

interface ActionBody {
  action: Action
  mint: string
  adminPrivateKey: string
  // For single freeze/thaw
  tokenAccount?: string
  // For freeze_whales
  thresholdBalance?: string // raw token units as string
  // Owner addresses to exclude from batch freeze
  excludeOwners?: string[]
}

async function getHolders(mint: PublicKey, connection: Connection) {
  const filters = [
    { dataSize: AccountLayout.span },
    { memcmp: { offset: 0, bytes: mint.toBase58() } },
  ]
  try {
    const [legacy, token2022] = await Promise.all([
      connection.getProgramAccounts(TOKEN_PROGRAM_ID, { filters }),
      connection.getProgramAccounts(TOKEN_2022_PROGRAM_ID, { filters }).catch(() => []),
    ])
    return [...legacy, ...token2022]
  } catch {
    return connection.getProgramAccounts(TOKEN_PROGRAM_ID, { filters })
  }
}

// POST /api/freeze/action
export async function POST(req: NextRequest) {
  let body: ActionBody
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 })
  }

  const { action, mint, adminPrivateKey, tokenAccount, thresholdBalance, excludeOwners = [] } = body

  // Validate required fields
  if (!action || !mint || !adminPrivateKey) {
    return NextResponse.json({ ok: false, error: 'action, mint, and adminPrivateKey are required' }, { status: 400 })
  }

  const validActions: Action[] = ['freeze', 'thaw', 'freeze_all', 'thaw_all', 'freeze_whales']
  if (!validActions.includes(action)) {
    return NextResponse.json({ ok: false, error: 'Invalid action' }, { status: 400 })
  }

  let mintPubkey: PublicKey
  let adminKeypair: Keypair
  try {
    mintPubkey = new PublicKey(mint)
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid mint address' }, { status: 400 })
  }
  try {
    adminKeypair = Keypair.fromSecretKey(bs58.decode(adminPrivateKey))
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid adminPrivateKey' }, { status: 400 })
  }

  // Single freeze/thaw requires tokenAccount
  if ((action === 'freeze' || action === 'thaw') && !tokenAccount) {
    return NextResponse.json({ ok: false, error: 'tokenAccount required for freeze/thaw' }, { status: 400 })
  }

  try {
    const connection = getConnection()

    // ── Validate freeze authority before any operation ─────────────────────────
    try {
      const mintInfo = await connection.getAccountInfo(mintPubkey)
      if (!mintInfo) {
        return NextResponse.json({ ok: false, error: 'Mint account not found on-chain' }, { status: 404 })
      }
      const mintData = MintLayout.decode(new Uint8Array(mintInfo.data))
      if (mintData.freezeAuthorityOption === 0) {
        return NextResponse.json({ ok: false, error: 'Freeze authority has been revoked on this token. Freeze/thaw actions are permanently disabled.' }, { status: 400 })
      }
      const onChainAuthority = new PublicKey(mintData.freezeAuthority).toBase58()
      if (onChainAuthority !== adminKeypair.publicKey.toBase58()) {
        return NextResponse.json({ ok: false, error: `The provided key is not the freeze authority for this token. Expected: ${onChainAuthority.slice(0, 8)}…${onChainAuthority.slice(-4)}` }, { status: 403 })
      }
    } catch (mintErr: any) {
      if (mintErr instanceof Response || mintErr?.status) throw mintErr
      // If we can't read mint info, let the tx attempt proceed and fail naturally
    }

    // ── Single freeze ─────────────────────────────────────────────────────────
    if (action === 'freeze') {
      const tx = new Transaction().add(
        createFreezeAccountInstruction(
          new PublicKey(tokenAccount!),
          mintPubkey,
          adminKeypair.publicKey,
        ),
      )
      const sig = await sendAndConfirmTransaction(connection, tx, [adminKeypair])
      return NextResponse.json({ ok: true, data: { sig, frozen: [tokenAccount] } })
    }

    // ── Single thaw ───────────────────────────────────────────────────────────
    if (action === 'thaw') {
      const tx = new Transaction().add(
        createThawAccountInstruction(
          new PublicKey(tokenAccount!),
          mintPubkey,
          adminKeypair.publicKey,
        ),
      )
      const sig = await sendAndConfirmTransaction(connection, tx, [adminKeypair])
      return NextResponse.json({ ok: true, data: { sig, thawed: [tokenAccount] } })
    }

    // ── Batch operations ──────────────────────────────────────────────────────
    const accounts = await getHolders(mintPubkey, connection)
    const excludeSet = new Set([...excludeOwners, adminKeypair.publicKey.toBase58()])

    const frozen: string[] = []
    const thawed: string[] = []
    const skipped: string[] = []
    const failed: string[] = []

    for (const { pubkey, account } of accounts) {
      const decoded = AccountLayout.decode(account.data)
      const owner = new PublicKey(decoded.owner).toBase58()
      const balance = decoded.amount
      const isFrozen = decoded.state === 2

      // Skip excluded owners and zero-balance accounts
      if (excludeSet.has(owner) || balance === BigInt(0)) {
        skipped.push(pubkey.toBase58())
        continue
      }

      // freeze_whales: skip if below threshold
      if (action === 'freeze_whales' && thresholdBalance) {
        if (balance < BigInt(thresholdBalance)) {
          skipped.push(pubkey.toBase58())
          continue
        }
      }

      // For freeze_all / freeze_whales: only freeze non-frozen accounts
      if ((action === 'freeze_all' || action === 'freeze_whales') && isFrozen) {
        skipped.push(pubkey.toBase58())
        continue
      }

      // For thaw_all: only thaw frozen accounts
      if (action === 'thaw_all' && !isFrozen) {
        skipped.push(pubkey.toBase58())
        continue
      }

      try {
        const instruction =
          action === 'thaw_all'
            ? createThawAccountInstruction(pubkey, mintPubkey, adminKeypair.publicKey)
            : createFreezeAccountInstruction(pubkey, mintPubkey, adminKeypair.publicKey)

        const tx = new Transaction().add(instruction)
        await sendAndConfirmTransaction(connection, tx, [adminKeypair])

        if (action === 'thaw_all') {
          thawed.push(pubkey.toBase58())
        } else {
          frozen.push(pubkey.toBase58())
        }
      } catch (e: any) {
        failed.push(pubkey.toBase58())
      }
    }

    return NextResponse.json({ ok: true, data: { frozen, thawed, skipped, failed } })
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 })
  }
}

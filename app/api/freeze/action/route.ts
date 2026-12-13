import { NextRequest, NextResponse } from 'next/server'
import {
  type Connection,
  Keypair,
  PublicKey,
  Transaction,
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
import { requireAuth } from '@/lib/auth'
import {submitCustodyTransfer} from '@/src/custodySettlement'
import { getConnectionWithFallback } from '@/lib/rpc'
import {
  readFreezeMintState,requireFreezeAuthority,readFreezeHolderAccounts,
  inspectFreezeTokenAccount,
} from '@/src/launch/freezeProgramSafety'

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



// POST /api/freeze/action
export async function POST(req: NextRequest) {
  const authErr = requireAuth(req)
  if (authErr) return authErr
  let body: ActionBody
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 })
  }

  if (!body || typeof body !== 'object' || Array.isArray(body))
    return NextResponse.json({ok:false,error:'Invalid freeze request'},{status:400})
  if(process.env.DRY_RUN==='true')
    return NextResponse.json({
      ok:false,error:'DRY_RUN_FREEZE_BROADCAST_DISABLED',
    },{status:409})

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
    const connection = await getConnectionWithFallback()

    // No RPC / mint parsing failure may authorize freeze or thaw.
    const mintState=await readFreezeMintState(connection,mintPubkey)
    requireFreezeAuthority(mintState,adminKeypair.publicKey)
    const journalSession='freeze_'+mintPubkey.toBase58()
    if(action==='freeze_whales'&&(!thresholdBalance||!/^[1-9][0-9]*$/.test(thresholdBalance)))
      return NextResponse.json({ok:false,error:'Positive raw-unit threshold is required'},{status:400})

    // ── Single freeze ─────────────────────────────────────────────────────────
    if (action === 'freeze') {
      const address=new PublicKey(tokenAccount!)
      const current=await inspectFreezeTokenAccount(connection,address,mintPubkey,mintState)
      if(current.isFrozen)
        return NextResponse.json({ok:false,error:'Account is already frozen'},{status:409})
      const tx = new Transaction().add(
        createFreezeAccountInstruction(
          address,mintPubkey,adminKeypair.publicKey,[],mintState.programId,
        ),
      )
      const sig = await submitCustodyTransfer(connection,tx,adminKeypair,[],{sessionId:journalSession})
      return NextResponse.json({ ok: true, data: { sig, frozen: [tokenAccount] } })
    }

    // ── Single thaw ───────────────────────────────────────────────────────────
    if (action === 'thaw') {
      const address=new PublicKey(tokenAccount!)
      const current=await inspectFreezeTokenAccount(connection,address,mintPubkey,mintState)
      if(!current.isFrozen)
        return NextResponse.json({ok:false,error:'Account is not frozen'},{status:409})
      const tx = new Transaction().add(
        createThawAccountInstruction(
          address,mintPubkey,adminKeypair.publicKey,[],mintState.programId,
        ),
      )
      const sig = await submitCustodyTransfer(connection,tx,adminKeypair,[],{sessionId:journalSession})
      return NextResponse.json({ ok: true, data: { sig, thawed: [tokenAccount] } })
    }

    // ── Batch operations ──────────────────────────────────────────────────────
    const accounts = await readFreezeHolderAccounts(connection,mintPubkey,mintState)
    const excludeSet = new Set([...excludeOwners, adminKeypair.publicKey.toBase58()])

    const frozen: string[] = []
    const thawed: string[] = []
    const skipped: string[] = []
    const failed: string[] = []
    const receipts:Array<{tokenAccount:string;signature:string;action:string}>=[]

    for (const record of accounts) {
      const pubkey=record.address
      const owner=record.owner.toBase58()
      const balance=record.amount
      const isFrozen=record.isFrozen

      // Do not exclude zero-balance frozen ATAs from thaw_all.
      if (excludeSet.has(owner) ||
          (action !== 'thaw_all' && balance===0n)) {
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
            ? createThawAccountInstruction(pubkey,mintPubkey,adminKeypair.publicKey,[],mintState.programId)
            : createFreezeAccountInstruction(pubkey,mintPubkey,adminKeypair.publicKey,[],mintState.programId)

        const tx = new Transaction().add(instruction)
        const signature=await submitCustodyTransfer(connection,tx,adminKeypair,[],{sessionId:journalSession})
        receipts.push({tokenAccount:pubkey.toBase58(),signature,action})

        if (action === 'thaw_all') {
          thawed.push(pubkey.toBase58())
        } else {
          frozen.push(pubkey.toBase58())
        }
      } catch (e: any) {
        failed.push(pubkey.toBase58())
      }
    }

    return NextResponse.json({ ok: failed.length===0,
      ...(failed.length>0?{error:'Some freeze/thaw operations failed; reconcile original signatures before retrying'}:{}),
      data: { frozen, thawed, skipped, failed,receipts,
        partial:failed.length>0,receiptSession:journalSession },
    },{status:failed.length>0?409:200})
  } catch {
    // RPC/provider diagnostics may contain endpoint URLs with secret query
    // parameters. Never echo those internals to a browser or dashboard.
    return NextResponse.json({
      ok:false,error:'Freeze/thaw operation could not be verified. Check original custody signatures before retrying.',
    },{status:503,headers:{'Cache-Control':'no-store'}})
  }
}

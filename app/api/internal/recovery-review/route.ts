import { NextRequest, NextResponse } from 'next/server'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { timingSafeEqual } from 'node:crypto'
import { PublicKey } from '@solana/web3.js'
import { TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } from '@solana/spl-token'
import { readPublicRecoveryInventory } from '@/lib/wallet-recovery'
import { assessOwnerRecoveryReview } from '@/lib/owner-recovery-review'
import { assessTemporaryWalletScope } from '@/lib/temporary-wallet-inventory'
import { getConnectionWithFallback } from '@/lib/rpc'
import { getEligibleSweepDestination } from '@/lib/auto-sweep-guards'
import { reconcileDueInterruptedSessions } from '@/lib/reconcile-interrupted-session'

export const runtime = 'nodejs'
export const maxDuration = 300

// Read-only inventory. No keys returned, signed transactions, or payments.
export async function POST(req: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim()
  if (!secret) return NextResponse.json({ ok: false, error: 'Recovery review is not configured' }, { status: 503 })
  const expected = Buffer.from('Bearer ' + secret)
  const actual = Buffer.from(req.headers.get('authorization') || '')
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 })
  }
  const now = Date.now()
  const counts = { due: 0, authorizedDue: 0, authorizedFunded: 0, checked: 0, funded: 0, empty: 0, unknown: 0, interruptionsReconciled: 0, interruptionsBlocked: 0 }
  try {
    let connection: Awaited<ReturnType<typeof getConnectionWithFallback>> | undefined
    const directory=process.env.SESSION_DIR || path.join(process.cwd(),'sessions')
    // Try safely resolving completed interrupted sessions without signing
    // transactions. Only then include the eligible wallets in the inventory.
    const interruptions=fs.readdirSync(directory).some(name=>name.endsWith('.interrupted'))
    if(interruptions){
      connection=await getConnectionWithFallback()
      const summary=await reconcileDueInterruptedSessions(connection,directory)
      counts.interruptionsReconciled=summary.reconciled
      counts.interruptionsBlocked=summary.blocked
    }
    const due = new Set<string>()
    const authorized = new Set<string>()
    for (const record of readPublicRecoveryInventory()) {
      if (assessOwnerRecoveryReview(record, now).reviewDue ||
          assessTemporaryWalletScope(record,now,directory).recoveryCandidate) {
        due.add(record.publicKey)
        if (getEligibleSweepDestination({ ...record, createdAt: '' })) authorized.add(record.publicKey)
      }
    }
    counts.due = due.size
    counts.authorizedDue = authorized.size
    if (due.size > 0) {
      connection ||= await getConnectionWithFallback()
      const addresses = [...due]
      for (let i = 0; i < addresses.length; i += 4) {
        if (Date.now() - now > 240_000) {
          counts.unknown += addresses.length - i
          break
        }
        await Promise.all(addresses.slice(i, i + 4).map(async address => {
          try {
            const owner = new PublicKey(address)
            const [sol, classic, token2022] = await Promise.all([
              connection.getBalance(owner, 'confirmed'),
              connection.getParsedTokenAccountsByOwner(owner, { programId: TOKEN_PROGRAM_ID }, 'confirmed'),
              connection.getParsedTokenAccountsByOwner(owner, { programId: TOKEN_2022_PROGRAM_ID }, 'confirmed'),
            ])
            // Even zero-token accounts may contain recoverable rent.
            if (sol > 0 || classic.value.length > 0 || token2022.value.length > 0) {
              counts.funded++
              if (authorized.has(address)) counts.authorizedFunded++
            } else counts.empty++
            counts.checked++
          } catch { counts.unknown++ }
        }))
      }
    }
    const ok = counts.unknown === 0 && counts.checked === counts.due
    return NextResponse.json({ ok, checkedAt: new Date(now).toISOString(), ...counts, transfers: 0 }, { status: ok ? 200 : 503 })
  } catch {
    return NextResponse.json({ ok: false, error: 'Recovery inventory incomplete', ...counts, transfers: 0 }, { status: 503 })
  }
}

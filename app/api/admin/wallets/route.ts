import { NextRequest, NextResponse } from 'next/server'
import { requireAdminToken } from '@/lib/admin-auth'
import { readRecoveryFile } from '@/lib/wallet-recovery'
import { getConnectionWithFallback } from '@/lib/rpc'
import { PublicKey, LAMPORTS_PER_SOL } from '@solana/web3.js'

// GET /api/admin/wallets?userId=<safeId>[&sessionId=<sessionId>]
// Returns all wallet records for a user with live SOL balances fetched in parallel.
// ?sessionId filters to a single session.
export async function GET(req: NextRequest) {
  const authErr = requireAdminToken(req)
  if (authErr) return authErr

  const { searchParams } = new URL(req.url)
  const safeId = searchParams.get('userId')
  const sessionFilter = searchParams.get('sessionId') || null

  if (!safeId) {
    return NextResponse.json({ ok: false, error: 'userId required' }, { status: 400 })
  }

  // Validate safeId — must be alphanumeric/dash/underscore only (it's used as a filename)
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(safeId)) {
    return NextResponse.json({ ok: false, error: 'Invalid userId' }, { status: 400 })
  }

  try {
    let records = readRecoveryFile(safeId)
    if (sessionFilter) {
      records = records.filter(r => r.sessionId === sessionFilter)
    }

    if (records.length === 0) {
      return NextResponse.json({ ok: true, data: [] })
    }

    const connection = await getConnectionWithFallback()

    // Fetch all balances in parallel — private keys are NOT returned to the client here
    const withBalances = await Promise.all(
      records.map(async r => {
        let solBalance = 0
        try {
          const lamports = await connection.getBalance(new PublicKey(r.publicKey))
          solBalance = lamports / LAMPORTS_PER_SOL
        } catch { /* leave as 0 */ }

        return {
          sessionId: r.sessionId,
          userId: r.userId,
          lap: r.lap,
          role: r.role,
          publicKey: r.publicKey,
          tokenAddress: r.tokenAddress,
          createdAt: r.createdAt,
          solBalance,
          // privateKey intentionally withheld — the sweep route handles on-chain ops server-side
        }
      })
    )

    return NextResponse.json({ ok: true, data: withBalances })
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 })
  }
}

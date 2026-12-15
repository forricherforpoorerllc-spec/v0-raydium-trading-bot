import { NextRequest, NextResponse } from 'next/server'
import { requireAdminToken } from '@/lib/admin-auth'
import { readRecoveryFile } from '@/lib/wallet-recovery'
import { getConnectionWithFallback } from '@/lib/rpc'
import { assessOwnerRecoveryReview } from '@/lib/owner-recovery-review'
import { assessTemporaryWalletScope } from '@/lib/temporary-wallet-inventory'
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

    // Fetch verified balances. UNKNOWN is never represented as zero:
    // the admin must see RPC failures rather than falsely empty wallets.
    const withBalances = await Promise.all(
      records.map(async r => {
        const owner = new PublicKey(r.publicKey)
        const lamports = await connection.getBalance(owner, 'confirmed')
        if (!Number.isSafeInteger(lamports) || lamports < 0) {
          throw new Error('Unverified admin wallet SOL balance for ' + r.publicKey)
        }
        let tokenUnits = BigInt(0)
        let decimals: number | null = null
        if (r.tokenAddress) {
          const mint = new PublicKey(r.tokenAddress)
          const accounts = await connection.getTokenAccountsByOwner(owner, { mint }, 'confirmed')
          for (const account of accounts.value) {
            const result = await connection.getTokenAccountBalance(account.pubkey, 'confirmed')
            const value = result.value
            if (!Number.isInteger(value.decimals) || value.decimals < 0 || value.decimals > 18) {
              throw new Error('Invalid token decimals for account ' + account.pubkey.toBase58())
            }
            if (decimals !== null && value.decimals !== decimals) {
              throw new Error('Token decimals disagree across wallet accounts')
            }
            decimals = value.decimals
            tokenUnits += BigInt(value.amount)
          }
        }
        const tokenBalance = decimals === null ? 0 : Number(tokenUnits) / 10 ** decimals
        if (!Number.isFinite(tokenBalance)) throw new Error('Token display balance is not finite')
        return {
          sessionId: r.sessionId,
          userId: r.userId,
          lap: r.lap,
          role: r.role,
          publicKey: r.publicKey,
          tokenAddress: r.tokenAddress,
          createdAt: r.createdAt,
          solBalance: lamports / LAMPORTS_PER_SOL,
          tokenBalance,
          tokenBaseUnits: tokenUnits.toString(),
          balanceVerified: true,
          // Each retired wallet is reviewed 12 hours after archival, not
          // when originally generated. Eligibility alone does not authorize transfer.
          ownerRecoveryReview: assessOwnerRecoveryReview(r),
          // All generated session wallets are inventoried for 12-hour
          // expiration, including funding and retained holder wallets. This
          // field grants no authority to transfer funds without agreed terms.
          temporaryRecovery: assessTemporaryWalletScope(r),
          // No private keys or recovery secrets are returned in this API.
        }
      }),
    )

    return NextResponse.json({ ok: true, data: withBalances },{headers:{'Cache-Control':'no-store'}})
  } catch {
    return NextResponse.json({
      ok:false,error:'Owner wallet inventory could not be verified. Check the original account and RPC records.',
    },{status:503,headers:{'Cache-Control':'no-store'}})
  }
}

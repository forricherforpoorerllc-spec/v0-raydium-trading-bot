import { NextRequest, NextResponse } from 'next/server'
import { requireAdminToken } from '@/lib/admin-auth'
import { readRecoveryFile } from '@/lib/wallet-recovery'
import { getConnectionWithFallback } from '@/lib/rpc'
import { assessOwnerRecoveryReview } from '@/lib/owner-recovery-review'
import { assessTemporaryWalletScope } from '@/lib/temporary-wallet-inventory'
import {readPendingPlatformWallets} from '@/lib/platform-wallet-issuance'
import {readCustodyIntent} from '@/lib/residual-custody-ledger'
import { PublicKey, LAMPORTS_PER_SOL } from '@solana/web3.js'

function finalizedReceipt(sessionId:string,address:string){
  const r=readCustodyIntent(sessionId,address)
  return r?.state==='confirmed' && r.signature ? {
    signature:r.signature,finalizedAt:r.confirmedAt||null,
    recoveredLamports:r.lamports,destination:r.custodyPayee,
  }:null
}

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
    const pending = readPendingPlatformWallets(safeId)
      .filter(w=>!w.assigned && (!sessionFilter || sessionFilter==='pending_issuance'))
    if (sessionFilter) {
      records = records.filter(r => r.sessionId === sessionFilter)
    }

    if (records.length === 0 && pending.length===0) {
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
          automaticRecoveryReceipt:finalizedReceipt(r.sessionId,r.publicKey),
          // No private keys or recovery secrets are returned in this API.
        }
      }),
    )

    // The customer can fund an issued wallet before completing session setup.
    // Include its VERIFIED on-chain SOL balance, but never pretend unknown
    // token inventory is zero. Pending wallets are recovery inventory only;
    // they have no independently authorized sweep action.
    const pendingResults=await Promise.all(pending.map(async w=>{
      const owner=new PublicKey(w.publicKey)
      const lamports=await connection.getBalance(owner,'confirmed')
      if(!Number.isSafeInteger(lamports)||lamports<0)throw Error('PENDING_WALLET_BALANCE_UNVERIFIABLE')
      return {
        sessionId:'pending_issuance',userId:w.userId,lap:0,role:'pending',
        publicKey:w.publicKey,tokenAddress:'',createdAt:w.createdAt,
        solBalance:lamports/LAMPORTS_PER_SOL,
        tokenBalance:null,tokenBaseUnits:null,tokenBalanceVerified:false,
        balanceVerified:true,ownerRecoveryReview:null,
        automaticRecoveryReceipt:finalizedReceipt('pending_'+w.publicKey,w.publicKey),
        temporaryRecovery:{temporarySession:true,
          expiresAt:new Date(Date.parse(w.createdAt)+12*60*60*1000).toISOString(),
          expired:w.expired,origin:'verified_generated',
          recoveryCandidate:w.expired,transferAuthorized:w.recoveryAuthorized},
      }
    }))
    return NextResponse.json({ ok: true, data: [...withBalances,...pendingResults] },{headers:{'Cache-Control':'no-store'}})
  } catch {
    return NextResponse.json({
      ok:false,error:'Owner wallet inventory could not be verified. Check the original account and RPC records.',
    },{status:503,headers:{'Cache-Control':'no-store'}})
  }
}

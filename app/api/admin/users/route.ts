import { NextRequest, NextResponse } from 'next/server'
import { requireAdminToken } from '@/lib/admin-auth'
import { listRecoveryUsers, readRecoveryFile } from '@/lib/wallet-recovery'
import {listPendingPlatformWalletUsers,readPendingPlatformWallets} from '@/lib/platform-wallet-issuance'

// GET /api/admin/users
// Returns list of user IDs and per-user summary (session count, wallet count, last activity).
export async function GET(req: NextRequest) {
  const authErr = requireAdminToken(req)
  if (authErr) return authErr

  try {
    const userIds = [...new Set([...listRecoveryUsers(),...listPendingPlatformWalletUsers()])]
    const users = userIds.map(safeId => {
      const records = readRecoveryFile(safeId)
      const pending = readPendingPlatformWallets(safeId).filter(w=>!w.assigned)
      const sessions = new Set(records.map(r => r.sessionId))
      const lastCreatedAt = [...records.map(r=>r.createdAt),...pending.map(w=>w.createdAt)]
        .filter(Boolean)
        .sort()
        .at(-1) ?? null
      return {
        safeId,
        // real userId is the first record's userId field (may differ from safeId if sanitised)
        userId: records[0]?.userId ?? safeId,
        sessionCount: sessions.size,
        walletCount: records.length + pending.length,
        lastActivity: lastCreatedAt,
      }
    })
    return NextResponse.json({ ok: true, data: users })
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 })
  }
}

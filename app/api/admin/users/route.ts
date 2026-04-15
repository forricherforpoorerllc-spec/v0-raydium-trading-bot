import { NextRequest, NextResponse } from 'next/server'
import { requireAdminToken } from '@/lib/admin-auth'
import { listRecoveryUsers, readRecoveryFile } from '@/lib/wallet-recovery'

// GET /api/admin/users
// Returns list of user IDs and per-user summary (session count, wallet count, last activity).
export async function GET(req: NextRequest) {
  const authErr = requireAdminToken(req)
  if (authErr) return authErr

  try {
    const userIds = listRecoveryUsers()
    const users = userIds.map(safeId => {
      const records = readRecoveryFile(safeId)
      const sessions = new Set(records.map(r => r.sessionId))
      const lastCreatedAt = records
        .map(r => r.createdAt)
        .filter(Boolean)
        .sort()
        .at(-1) ?? null
      return {
        safeId,
        // real userId is the first record's userId field (may differ from safeId if sanitised)
        userId: records[0]?.userId ?? safeId,
        sessionCount: sessions.size,
        walletCount: records.length,
        lastActivity: lastCreatedAt,
      }
    })
    return NextResponse.json({ ok: true, data: users })
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 })
  }
}

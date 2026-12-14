import { NextResponse } from 'next/server'
import * as fs from 'fs'
import * as path from 'path'
import { getSessionManager } from '@/lib/session-manager'

// GET /api/health — public liveness + capacity probe.
// Used by systemd / Render healthcheck / uptime monitor.
// Liveness must remain 200 during normal capacity saturation.
// An admission limit is not a failed process and must not trigger a restart.
export async function GET() {
  try {
    const mgr = getSessionManager()
    const counts = mgr.getActiveCounts()
    const max = Math.max(1, parseInt(process.env.MAX_ACTIVE_SESSIONS_GLOBAL || '10', 10))
    const mem = process.memoryUsage()
    const sessionDir = process.env.SESSION_DIR || path.join(process.cwd(), 'sessions')

    let diskFreeMb: number | null = null
    try {
      // statfs is Node 18.15+; fall back silently
      // @ts-ignore - statfs typings are partial in older @types/node
      const s = await fs.promises.statfs?.(sessionDir)
      if (s) diskFreeMb = Math.round((s.bavail * s.bsize) / 1024 / 1024)
    } catch { /* statfs unavailable */ }

    return NextResponse.json({
      ok: true,
      capacityAvailable: counts.global < max,
      uptimeSec: Math.round(process.uptime()),
      activeSessions: counts.global,
      maxSessions: max,
      memoryMb: {
        rss: Math.round(mem.rss / 1024 / 1024),
        heap: Math.round(mem.heapUsed / 1024 / 1024),
      },
      diskFreeMb,
      ts: Date.now(),
    }, { status: 200, headers: { 'Cache-Control': 'no-store' } })
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || 'health check failed' }, { status: 500 })
  }
}

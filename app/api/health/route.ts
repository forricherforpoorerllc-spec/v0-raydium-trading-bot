import { NextResponse } from 'next/server'
import * as fs from 'fs'
import * as path from 'path'
import { getSessionManager } from '@/lib/session-manager'

// GET /api/health — public liveness + capacity probe.
// Used by systemd / Render healthcheck / uptime monitor.
// Returns 200 OK with basic stats; 503 if active sessions == capacity.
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

    const status = counts.global >= max ? 503 : 200
    return NextResponse.json({
      ok: status === 200,
      uptimeSec: Math.round(process.uptime()),
      activeSessions: counts.global,
      maxSessions: max,
      memoryMb: {
        rss: Math.round(mem.rss / 1024 / 1024),
        heap: Math.round(mem.heapUsed / 1024 / 1024),
      },
      diskFreeMb,
      ts: Date.now(),
    }, { status })
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || 'health check failed' }, { status: 500 })
  }
}

import { NextRequest, NextResponse } from 'next/server'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { requireAdminToken } from '@/lib/admin-auth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const headers = { 'Cache-Control': 'no-store' }
export async function GET(req: NextRequest) {
  const authError = requireAdminToken(req)
  if (authError) return authError
  const enabled = process.env.RECOVERY_MONITOR_ENABLED === 'true'
  const configured = !!process.env.CRON_SECRET && !!process.env.SESSION_DIR && path.isAbsolute(process.env.SESSION_DIR)
  // Review scheduling and authorized custody transfers are two distinct
  // controls. Owner console must not display a running review scheduler as
  // proof that automatic transfers are active.
  const autoSweepEnabled = process.env.AUTO_SWEEP_ENABLED === 'true'
  const custodyTransfersEnabled = process.env.RECOVERY_CUSTODY_TRANSFERS_ENABLED === 'true'
  const transfersActive = enabled && configured && autoSweepEnabled &&
    custodyTransfersEnabled && process.env.DRY_RUN !== 'true'
  const controls = {enabled,configured,autoSweepEnabled,custodyTransfersEnabled,transfersActive}
  if (!configured) return NextResponse.json({ ok: true, ...controls, status: null }, { headers })
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(process.env.SESSION_DIR!, '.recovery-monitor', 'status.json'), 'utf8'))
    const countKeys = ['due', 'authorizedDue', 'authorizedFunded', 'checked', 'funded', 'empty', 'unknown', 'interruptionsReconciled', 'interruptionsBlocked']
    const report = raw.report && countKeys.every(k => Number.isSafeInteger(raw.report[k]) && raw.report[k] >= 0)
      ? Object.fromEntries(countKeys.map(k => [k, raw.report[k]])) : null
    const stamp = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null
    const lastSuccessAt = stamp(raw.lastSuccessAt)
    const state = ['running', 'complete', 'incomplete', 'failed'].includes(raw.state) ? raw.state : 'unknown'
    return NextResponse.json({ ok: true, ...controls, status: {
      state, startedAt: stamp(raw.startedAt), finishedAt: stamp(raw.finishedAt), lastSuccessAt,
      stale: !lastSuccessAt || Date.now() - Date.parse(lastSuccessAt) > 40 * 60 * 1000,
      report,
      sweep: raw.sweep && ['walletsSwept','walletsFailed','txCount','totalSweptSol'].every(k=>Number.isFinite(raw.sweep[k]) && raw.sweep[k]>=0)
        ? {walletsSwept:raw.sweep.walletsSwept,walletsFailed:raw.sweep.walletsFailed,
           txCount:raw.sweep.txCount,totalSweptSol:raw.sweep.totalSweptSol} : null,
    } }, { headers })
  } catch (error: any) {
    if (error.code === 'ENOENT') return NextResponse.json({ ok: true, ...controls, status: null }, { headers })
    return NextResponse.json({ ok: false, error: 'Recovery monitor status unavailable' }, { status: 503, headers })
  }
}

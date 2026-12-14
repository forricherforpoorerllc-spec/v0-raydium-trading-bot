/**
 * lib/analytics.ts
 *
 * Server-side analytics store. Records fee collection events and session
 * volume events to a single JSON file on disk. All data is for operator
 * visibility only — never surfaced to end-users.
 *
 * Storage: sessions/_analytics.json  (created automatically)
 */

import * as fs from 'fs'
import * as path from 'path'

const LAMPORTS_PER_SOL = 1_000_000_000

// ─── Types ────────────────────────────────────────────────────────────────────

export interface FeeEvent {
  type: 'fee'
  ts: number                // unix ms
  sessionId: string
  adminBalanceSol: number   // balance before fee deduction
  feeSol: number            // SOL collected as platform fee
  walletCount: number       // trading wallets in that session
  txHash: string            // fee transfer signature
}

export interface VolumeEvent {
  type: 'volume'
  ts: number
  sessionId: string
  swapType: 'buy' | 'sell'
  amountSol: number
}

export type AnalyticsEvent = FeeEvent | VolumeEvent

export interface DailyBucket {
  date: string   // ISO date YYYY-MM-DD
  feeSol: number
  volumeSol: number
  sessions: number
}

export interface AnalyticsStore {
  events: AnalyticsEvent[]
  lastUpdated: number
}

export interface AnalyticsSummary {
  totalFeeSol: number
  totalVolumeSol: number
  totalSessions: number          // unique sessionIds that triggered a fee
  avgFeePerSessionSol: number
  projectedMonthlyFeeSol: number // based on last 7-day run rate
  projectedDailyFeeSol: number
  last30Days: DailyBucket[]
  allTime: {
    feeSol: number
    volumeSol: number
    sessions: number
    firstEventTs: number | null
    lastEventTs: number | null
  }
}

// ─── File path ────────────────────────────────────────────────────────────────

function getStorePath(): string {
  const dir = process.env.SESSION_DIR || path.join(process.cwd(), 'sessions')
  return path.join(dir, '_analytics.json')
}

// ─── Persistence ──────────────────────────────────────────────────────────────

function readStore(): AnalyticsStore {
  const p = getStorePath()
  if (!fs.existsSync(p)) return { events: [], lastUpdated: 0 }
  try {
    return JSON.parse(fs.readFileSync(p, 'utf-8')) as AnalyticsStore
  } catch {
    return { events: [], lastUpdated: 0 }
  }
}

function writeStore(store: AnalyticsStore): void {
  const p = getStorePath()
  const dir = path.dirname(p)
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  const tmp = p + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2))
  fs.renameSync(tmp, p)
}

// ─── Write helpers ────────────────────────────────────────────────────────────

/** Called by the wallet distribute route after the fee TX confirms. */
export function recordFeeCollection(params: {
  sessionId: string
  adminBalanceLamports: number
  feeLamports: number
  walletCount: number
  txHash: string
}): void {
  try {
    const store = readStore()
    const event: FeeEvent = {
      type: 'fee',
      ts: Date.now(),
      sessionId: params.sessionId,
      adminBalanceSol: params.adminBalanceLamports / LAMPORTS_PER_SOL,
      feeSol: params.feeLamports / LAMPORTS_PER_SOL,
      walletCount: params.walletCount,
      txHash: params.txHash,
    }
    store.events.push(event)
    store.lastUpdated = Date.now()
    // Cap events at 10 000 to prevent unbounded growth
    if (store.events.length > 10_000) {
      store.events = store.events.slice(store.events.length - 10_000)
    }
    writeStore(store)
  } catch {
    // Non-fatal — never break fee collection on analytics write failure
  }
}

/** Called by the session runner on each swap (volume tracking). */
export function recordVolumeEvent(params: {
  sessionId: string
  swapType: 'buy' | 'sell'
  amountSol: number
}): void {
  try {
    const store = readStore()
    store.events.push({
      type: 'volume',
      ts: Date.now(),
      sessionId: params.sessionId,
      swapType: params.swapType,
      amountSol: params.amountSol,
    })
    store.lastUpdated = Date.now()
    if (store.events.length > 10_000) {
      store.events = store.events.slice(store.events.length - 10_000)
    }
    writeStore(store)
  } catch {
    // Non-fatal
  }
}

/** Derive actual new lap fees from the authoritative signed payout journals.
 * Paid payouts are not copied to the mutable analytics file (avoids duplicates).
 * A malformed ledger fails visibly instead of inventing fee revenue.
 */
function readVerifiedLapFeeEvents(): FeeEvent[] {
  const folder=process.env.LAP_TRADE_FEE_JOURNAL_DIR ||
    path.join(process.env.SESSION_DIR||path.join(process.cwd(),'sessions'),'.lap-trade-fees')
  let names:string[]
  try{names=fs.readdirSync(folder)}
  catch(error:any){if(error.code==='ENOENT')return [];throw error}
  const entries:FeeEvent[]=[]
  for(const name of names){
    if(!/^payout_[0-9a-f]{64}\.json$/.test(name))continue
    const x=JSON.parse(fs.readFileSync(path.join(folder,name),'utf8'))
    if(x?.version!==1 || !['prepared','paid'].includes(x.state) ||
       typeof x.sessionId!=='string')throw Error('ANALYTICS_LAP_FEE_LEDGER_INVALID')
    if(x.state!=='paid')continue
    if(typeof x.signature!=='string'||!/^\d+$/.test(x.feeLamports)||
       !/^\d+$/.test(x.recoverableLamports)||!Number.isFinite(Date.parse(x.paidAt)))
      throw Error('ANALYTICS_VERIFIED_LAP_FEE_INVALID')
    const fee=BigInt(x.feeLamports),total=BigInt(x.recoverableLamports)
    if(fee<=0n||fee>=total||fee>BigInt(Number.MAX_SAFE_INTEGER) ||
       total>BigInt(Number.MAX_SAFE_INTEGER))
      throw Error('ANALYTICS_LAP_FEE_AMOUNT_INVALID')
    entries.push({
      type:'fee',ts:Date.parse(x.paidAt),sessionId:x.sessionId,
      adminBalanceSol:Number(total)/LAMPORTS_PER_SOL,
      feeSol:Number(fee)/LAMPORTS_PER_SOL,walletCount:1,txHash:x.signature,
    })
  }
  return entries
}

// ─── Read / aggregate ─────────────────────────────────────────────────────────

function isoDate(ts: number): string {
  return new Date(ts).toISOString().slice(0, 10)
}

export function getAnalyticsSummary(): AnalyticsSummary {
  const store = readStore()
  const now = Date.now()

  const historicalFees=store.events.filter((e):e is FeeEvent=>e.type==='fee')
  const feeBySignature=new Map<string,FeeEvent>()
  for(const event of [...historicalFees,...readVerifiedLapFeeEvents()]){
    if(event.txHash)feeBySignature.set(event.txHash,event)
  }
  const feeEvents=[...feeBySignature.values()]
  const volEvents = store.events.filter((e): e is VolumeEvent => e.type === 'volume')

  // All-time totals
  const totalFeeSol = feeEvents.reduce((a, e) => a + e.feeSol, 0)
  const totalVolumeSol = volEvents.reduce((a, e) => a + e.amountSol, 0)
  const uniqueSessions = new Set(feeEvents.map(e => e.sessionId))
  const totalSessions = uniqueSessions.size
  const avgFeePerSessionSol = totalSessions > 0 ? totalFeeSol / totalSessions : 0

  // 7-day run rate for projections
  const sevenDaysAgo = now - 7 * 24 * 60 * 60 * 1000
  const last7dayFee = feeEvents.filter(e => e.ts >= sevenDaysAgo).reduce((a, e) => a + e.feeSol, 0)
  const projectedDailyFeeSol = last7dayFee / 7
  const projectedMonthlyFeeSol = projectedDailyFeeSol * 30

  // Last 30 days daily buckets
  const thirtyDaysAgo = now - 30 * 24 * 60 * 60 * 1000
  const bucketMap: Record<string, DailyBucket> = {}
  for (let d = 0; d < 30; d++) {
    const date = isoDate(now - d * 24 * 60 * 60 * 1000)
    bucketMap[date] = { date, feeSol: 0, volumeSol: 0, sessions: 0 }
  }
  for (const e of feeEvents.filter(e => e.ts >= thirtyDaysAgo)) {
    const date = isoDate(e.ts)
    if (bucketMap[date]) {
      bucketMap[date].feeSol += e.feeSol
      bucketMap[date].sessions += 1
    }
  }
  for (const e of volEvents.filter(e => e.ts >= thirtyDaysAgo)) {
    const date = isoDate(e.ts)
    if (bucketMap[date]) {
      bucketMap[date].volumeSol += e.amountSol
    }
  }
  const last30Days = Object.values(bucketMap).sort((a, b) => a.date.localeCompare(b.date))

  const firstTs = feeEvents.length > 0 ? Math.min(...feeEvents.map(e => e.ts)) : null
  const lastTs  = feeEvents.length > 0 ? Math.max(...feeEvents.map(e => e.ts)) : null

  return {
    totalFeeSol,
    totalVolumeSol,
    totalSessions,
    avgFeePerSessionSol,
    projectedDailyFeeSol,
    projectedMonthlyFeeSol,
    last30Days,
    allTime: {
      feeSol: totalFeeSol,
      volumeSol: totalVolumeSol,
      sessions: totalSessions,
      firstEventTs: firstTs,
      lastEventTs: lastTs,
    },
  }
}

/** Returns projected earnings for a given solPerSession and sessionsPerDay */
export function projectEarnings(solPerSession: number, sessionsPerDay: number): {
  dailySol: number
  weeklySol: number
  monthlySol: number
  annualSol: number
} {
  const FEE_RATE = 0.005 // 0.5% on executed trade notional; not wallet funding
  const dailySol = solPerSession * sessionsPerDay * FEE_RATE
  return {
    dailySol,
    weeklySol: dailySol * 7,
    monthlySol: dailySol * 30,
    annualSol: dailySol * 365,
  }
}

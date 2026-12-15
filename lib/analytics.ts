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
import {createHash,randomUUID} from 'crypto'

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
  signature?: string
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

/** Every event is immutable and independently durable. Multiple workers never share a
 * read-modify-write JSON file or a fixed temporary filename. Old _analytics.json
 * events remain readable without migration or re-counting. */
function eventDirectory(): string {
  return path.join(path.dirname(getStorePath()),'.analytics-events')
}
function persistEvent(event:AnalyticsEvent):void {
  const dir=eventDirectory()
  fs.mkdirSync(dir,{recursive:true,mode:0o700})
  const id=event.type==='fee' && event.txHash
    ?'fee_'+createHash('sha256').update(event.txHash).digest('hex')
    :event.type==='volume' && event.signature
      ?'volume_'+createHash('sha256').update(event.signature).digest('hex')
      :randomUUID()
  const filename=path.join(dir,id+'.json')
  const tmp=path.join(dir,'.'+id+'-'+process.pid+'-'+randomUUID()+'.tmp')
  const fd=fs.openSync(tmp,'wx',0o600)
  try {fs.writeFileSync(fd,JSON.stringify(event)+'\\n');fs.fsyncSync(fd)}
  finally {fs.closeSync(fd)}
  try {
    // Idempotent by verified transaction signature; never add a second event.
    if(!fs.existsSync(filename))fs.renameSync(tmp,filename)
    else fs.unlinkSync(tmp)
    const dfd=fs.openSync(dir,'r')
    try{fs.fsyncSync(dfd)}finally{fs.closeSync(dfd)}
  }finally{try{fs.unlinkSync(tmp)}catch{}}
}
function readStore(): AnalyticsStore {
  const p=getStorePath()
  let legacy:AnalyticsStore={events:[],lastUpdated:0}
  if(fs.existsSync(p)){
    // A damaged legacy store is a visible accounting error, not zero revenue.
    const parsed:unknown=JSON.parse(fs.readFileSync(p,'utf8'))
    if(!parsed || typeof parsed!=='object' ||
       !Array.isArray((parsed as AnalyticsStore).events))
      throw Error('ANALYTICS_LEGACY_STORE_INVALID')
    legacy=parsed as AnalyticsStore
  }
  let names:string[]=[]
  try{names=fs.readdirSync(eventDirectory())}
  catch(error:any){if(error.code!=='ENOENT')throw error}
  const events=[...legacy.events]
  let newest=legacy.lastUpdated
  for(const name of names.sort()){
    if(!/^(?:fee_[0-9a-f]{64}|volume_[0-9a-f]{64}|[0-9a-f-]{36})\\.json$/.test(name))continue
    const raw=JSON.parse(fs.readFileSync(path.join(eventDirectory(),name),'utf8'))
    if(!raw || !['fee','volume'].includes(raw.type) ||
       !Number.isFinite(raw.ts) || !Number.isFinite(raw.feeSol??raw.amountSol))
      throw Error('ANALYTICS_DURABLE_EVENT_INVALID')
    events.push(raw as AnalyticsEvent)
    newest=Math.max(newest,raw.ts)
  }
  return {events,lastUpdated:newest}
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
    const event: FeeEvent={
      type:'fee',ts:Date.now(),sessionId:params.sessionId,
      adminBalanceSol:params.adminBalanceLamports/LAMPORTS_PER_SOL,
      feeSol:params.feeLamports/LAMPORTS_PER_SOL,
      walletCount:params.walletCount,txHash:params.txHash,
    }
    persistEvent(event)
  }catch(error){
    console.error('[owner-analytics] Fee display event unavailable',error instanceof Error?error.message:'unknown')
  }
}

/** Called by the session runner on each swap (volume tracking). */
export function recordVolumeEvent(params: {
  sessionId: string
  swapType: 'buy' | 'sell'
  amountSol: number
  signature?: string
}): void {
  try {
    if(!Number.isFinite(params.amountSol)||params.amountSol<0)
      throw Error('ANALYTICS_INVALID_VOLUME')
    persistEvent({
      type:'volume',ts:Date.now(),sessionId:params.sessionId,
      swapType:params.swapType,amountSol:params.amountSol,
      ...(params.signature?{signature:params.signature}:{}),
    })
  }catch(error){
    console.error('[owner-analytics] Volume display event unavailable',error instanceof Error?error.message:'unknown')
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

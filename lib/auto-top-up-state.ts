/**
 * Durable, per-session Auto Top-Up settings and custody reservations.
 * Only the owning API changes settings; only the single trading worker changes
 * reservations. Never retry a transfer with an unknown outcome.
 */
import * as fs from 'fs'
import * as path from 'path'
import { randomBytes } from 'crypto'

export type AutoTopUpNoticeKind = 'refilled' | 'admin_low' | 'limit' | 'verifying'
export interface AutoTopUpNotice {
  kind: AutoTopUpNoticeKind
  wallet: number
  amountSol?: number
  signature?: string
  message: string
  ts: number
}
export interface AutoTopUpSettings {
  enabled: boolean
  maxSessionSol: number
  // Optional for existing sessions: defaults retain the previously funded-tested behavior.
  refillBelowSol?: number // wallet's fee-net available buy budget
  refillToSol?: number // target wallet spendable SOL, excluding outstanding trade fees
}
interface Reservation {
  id: string
  wallet: number
  address: string
  lamports: number // gross funding allocation, includes existing distribution charge
  creditedLamports?: number
  journalPurpose?: string
  state: 'pending' | 'confirmed' | 'unknown' | 'failed'
  ts: number
  signature?: string
}
interface Ledger {
  reservedLamports: number
  confirmedLamports: number
  reservations: Reservation[]
  lastSuccess: AutoTopUpNotice | null
  lastIssue: AutoTopUpNotice | null
}
const DEFAULT_SETTINGS: AutoTopUpSettings = { enabled: false, maxSessionSol: 0.5 }
const EMPTY_LEDGER = (): Ledger => ({
  reservedLamports: 0, confirmedLamports: 0, reservations: [], lastSuccess: null, lastIssue: null,
})
const ROOT = () => process.env.SESSION_DIR || path.join(process.cwd(), 'sessions')
function safeId(id: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,190}$/.test(id) || id.endsWith('_session.json'))
    throw new Error('Invalid Auto Top-Up session ID')
  return id
}
function filename(id: string, suffix: string): string {
  return path.join(ROOT(), safeId(id) + suffix)
}
function durableJson(file: string, value: unknown): void {
  const dir = path.dirname(file)
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const temp = file + '.' + process.pid + '.' + randomBytes(6).toString('hex') + '.tmp'
  try {
    fs.writeFileSync(temp, JSON.stringify(value, null, 2), { mode: 0o600 })
    const fd = fs.openSync(temp, 'r')
    try { fs.fsyncSync(fd) } finally { fs.closeSync(fd) }
    fs.renameSync(temp, file)
    const dd = fs.openSync(dir, 'r')
    try { fs.fsyncSync(dd) } finally { fs.closeSync(dd) }
  } finally {
    if (fs.existsSync(temp)) fs.unlinkSync(temp)
  }
}
function readJson(file: string): any | null {
  if (!fs.existsSync(file)) return null
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}
/** Refills preserve 0.016 SOL for swap/rent costs, as in the funded-tested worker. */
function defaultRefillBelowSol(targetSol: number): number {
  return Math.max(0.00002, Math.max(0, targetSol - 0.016) * 0.3)
}
function validCustomRefill(settings: AutoTopUpSettings): boolean {
  const below = settings.refillBelowSol
  const target = settings.refillToSol
  if (below === undefined && target === undefined) return true
  // Both fields must be set together. The threshold is spendable BUY budget,
  // not an unreserved balance that could pay previously accrued trade fees.
  return typeof below === 'number' && typeof target === 'number' &&
    Number.isFinite(below) && Number.isFinite(target) &&
    below >= 0.00002 && target >= 0.03 && target <= 1000 &&
    below < target - 0.016 &&
    Number.isSafeInteger(Math.round(below * 1e9)) &&
    Number.isSafeInteger(Math.round(target * 1e9))
}
export function getAutoTopUpSettings(id: string): AutoTopUpSettings {
  const raw = readJson(filename(id, '_auto_topup_config.json'))
  if (raw === null) return { ...DEFAULT_SETTINGS }
  if (typeof raw.enabled !== 'boolean' || typeof raw.maxSessionSol !== 'number' ||
      !Number.isFinite(raw.maxSessionSol) || raw.maxSessionSol <= 0 || raw.maxSessionSol > 1000 ||
      !validCustomRefill(raw))
    throw new Error('Invalid persisted Auto Top-Up settings')
  return {
    enabled: raw.enabled, maxSessionSol: raw.maxSessionSol,
    ...(raw.refillBelowSol !== undefined ? { refillBelowSol: raw.refillBelowSol } : {}),
    ...(raw.refillToSol !== undefined ? { refillToSol: raw.refillToSol } : {}),
  }
}
export function setAutoTopUpSettings(id: string, settings: AutoTopUpSettings): AutoTopUpSettings {
  if (typeof settings.enabled !== 'boolean' || typeof settings.maxSessionSol !== 'number' ||
      !Number.isFinite(settings.maxSessionSol) || settings.maxSessionSol <= 0 ||
      settings.maxSessionSol > 1000 || Math.round(settings.maxSessionSol * 1e9) < 1)
    throw new Error('Auto Top-Up requires a positive session limit of at most 1000 SOL')
  if (!validCustomRefill(settings))
    throw new Error('Auto Top-Up refill threshold and target must be valid SOL values')
  const saved: AutoTopUpSettings = {
    enabled: settings.enabled, maxSessionSol: settings.maxSessionSol,
    ...(settings.refillBelowSol !== undefined ? { refillBelowSol: settings.refillBelowSol } : {}),
    ...(settings.refillToSol !== undefined ? { refillToSol: settings.refillToSol } : {}),
  }
  durableJson(filename(id, '_auto_topup_config.json'), saved)
  return saved
}
function getLedger(id: string): Ledger {
  const raw = readJson(filename(id, '_auto_topup_ledger.json'))
  if (raw === null) return EMPTY_LEDGER()
  if (!Number.isSafeInteger(raw.reservedLamports) || raw.reservedLamports < 0 ||
      !Array.isArray(raw.reservations))
    throw new Error('Invalid persisted Auto Top-Up funding ledger')
  if (!Number.isSafeInteger(raw.confirmedLamports) || raw.confirmedLamports < 0)
    raw.confirmedLamports = raw.reservations.filter((r: Reservation) => r.state === 'confirmed')
      .reduce((sum: number, r: Reservation) => sum + (r.creditedLamports ?? r.lamports), 0)
  return raw as Ledger
}
function saveLedger(id: string, ledger: Ledger): void {
  // The lifetime amount survives bounded history. Unknown transfers never
  // disappear from the ledger until explicitly reconciled.
  ledger.reservations = [
    ...ledger.reservations.filter(r => r.state !== 'confirmed'),
    ...ledger.reservations.filter(r => r.state === 'confirmed').slice(-40),
  ]
  durableJson(filename(id, '_auto_topup_ledger.json'), ledger)
}
export function getAutoTopUpTargetSol(id: string): number {
  const raw = readJson(filename(id, '_session.json'))
  if (!raw || !Number.isFinite(raw.solToDistribute) || !Array.isArray(raw.wallets) ||
      raw.wallets.length < 1) throw new Error('Missing session funding allocation')
  // Average original working allocation after the existing 1.5% distribution
  // charge, with a minimum sufficient for the current 0.016 SOL buy margin.
  return Math.max(0.03, raw.solToDistribute * 0.985 / raw.wallets.length)
}
export function getAutoTopUpPlan(id: string): { refillBelowSol: number; refillToSol: number } {
  const settings = getAutoTopUpSettings(id)
  // Check the original allocation even with custom fields; do not permit
  // a fabricated session to bypass the existing funding allocation gate.
  const originalTarget = getAutoTopUpTargetSol(id)
  const refillToSol = settings.refillToSol ?? originalTarget
  const refillBelowSol = settings.refillBelowSol ?? defaultRefillBelowSol(refillToSol)
  return { refillBelowSol, refillToSol }
}
export function getAutoTopUpView(id: string) {
  const settings = getAutoTopUpSettings(id)
  const ledger = getLedger(id)
  // Legacy sessions may not contain a usable distribution amount. Keep the
  // session readable, but do not invent a target for automatic refills.
  let refillBelowSol = 0, refillToSol = 0
  try { ({ refillBelowSol, refillToSol } = getAutoTopUpPlan(id)) }
  catch { /* the settings endpoint rejects enabling without a funding target */ }
  return {
    ...settings,
    targetWalletSol: refillToSol, refillToSol, refillBelowSol,
    fundedSol: ledger.confirmedLamports / 1e9,
    reservedSol: ledger.reservedLamports / 1e9,
    unresolvedCount: ledger.reservations.filter(r => r.state === 'pending' || r.state === 'unknown').length,
    lastSuccess: ledger.lastSuccess,
    lastIssue: ledger.lastIssue,
  }
}
/** Gross amount debited from admin for one existing-fee wallet distribution. */
export function grossTopUpLamports(netLamports: number, feeBps: number): number {
  if (!Number.isSafeInteger(netLamports) || netLamports <= 0 ||
      !Number.isSafeInteger(feeBps) || feeBps < 0 || feeBps >= 10000)
    throw Error('TOP_UP_INVALID_FUNDING_PLAN')
  let gross = Math.ceil(netLamports * 10000 / (10000 - feeBps))
  if (gross - Math.floor(gross * feeBps / 10000) < netLamports) gross++
  if (!Number.isSafeInteger(gross)) throw Error('TOP_UP_GROSS_EXCEEDS_SAFE_LAMPORTS')
  return gross
}

export function planAutoTopUp(
  spendableSol: number, buyBudgetSol: number, targetSol: number,
  refillBelowSol: number = defaultRefillBelowSol(targetSol),
): number {
  if (![spendableSol, buyBudgetSol, targetSol, refillBelowSol].every(Number.isFinite) ||
      spendableSol < 0 || buyBudgetSol < 0 || targetSol <= 0 || refillBelowSol <= 0 ||
      refillBelowSol >= targetSol - 0.016)
    throw new Error('Invalid wallet balance for Auto Top-Up')
  if (buyBudgetSol >= refillBelowSol) return 0
  const refill = Math.max(0, Math.round(targetSol * 1e9) - Math.round(spendableSol * 1e9))
  return refill >= 2_000_000 ? refill : 0 // preserve original 0.002 SOL distribution minimum
}
export function reserveAutoTopUp(id: string, wallet: number, address: string, lamports: number, creditedLamports = lamports):
  { id: string } | { reason: 'pending' | 'limit' } {
  const ledger = getLedger(id)
  const settings = getAutoTopUpSettings(id)
  if (!settings.enabled) return { reason: 'limit' }
  if (!Number.isSafeInteger(lamports) || lamports <= 0 ||
      !Number.isSafeInteger(creditedLamports) || creditedLamports <= 0 || creditedLamports > lamports ||
      !Number.isSafeInteger(wallet) || wallet <= 0 || !address)
    throw new Error('Invalid Auto Top-Up reservation')
  if (ledger.reservations.some(r => r.address === address && (r.state === 'pending' || r.state === 'unknown')))
    return { reason: 'pending' }
  if (ledger.reservedLamports + lamports > Math.floor(settings.maxSessionSol * 1e9))
    return { reason: 'limit' }
  const entry: Reservation = {
    id: randomBytes(12).toString('hex'), wallet, address,
    lamports, creditedLamports, state: 'pending', ts: Date.now(),
  }
  entry.journalPurpose = 'autotopup_' + entry.id
  ledger.reservedLamports += lamports
  ledger.reservations.push(entry)
  saveLedger(id, ledger)
  return { id: entry.id }
}
export function settleAutoTopUp(id: string, reservationId: string,
  state: 'confirmed' | 'unknown' | 'failed', signature?: string): AutoTopUpNotice {
  const ledger = getLedger(id)
  const item = ledger.reservations.find(r => r.id === reservationId)
  if (!item || (item.state !== 'pending' && !(item.state === 'unknown' && state !== 'unknown')))
    throw new Error('Auto Top-Up reservation missing or previously settled')
  item.state = state
  if (signature) item.signature = signature
  if (state === 'confirmed') ledger.confirmedLamports += item.creditedLamports ?? item.lamports
  if (state === 'failed') ledger.reservedLamports -= item.lamports
  const notice: AutoTopUpNotice = {
    kind: state === 'confirmed' ? 'refilled' : 'verifying',
    wallet: item.wallet, amountSol: (item.creditedLamports ?? item.lamports) / 1e9,
    ...(signature ? { signature } : {}),
    message: state === 'confirmed'
      ? 'Wallet ' + item.wallet + ' refilled with ' + ((item.creditedLamports ?? item.lamports) / 1e9).toFixed(4) + ' SOL'
      : state === 'failed'
      ? 'Wallet ' + item.wallet + ' refill did not send; it can safely retry'
      : 'Wallet ' + item.wallet + ' funding requires verification; no duplicate transfer will be sent',
    ts: Date.now(),
  }
  if (state === 'confirmed') { ledger.lastSuccess = notice; ledger.lastIssue = null }
  else if (state === 'unknown') ledger.lastIssue = notice
  saveLedger(id, ledger)
  return notice
}
export function getPendingAutoTopUp(id: string, address: string):
  { id: string; state: 'pending' | 'unknown'; lamports: number; creditedLamports: number; journalPurpose?: string } | null {
  const ledger = getLedger(id)
  const item = ledger.reservations.find(r => r.address === address &&
    (r.state === 'pending' || r.state === 'unknown'))
  return item ? {
    id: item.id, state: item.state as 'pending' | 'unknown', lamports: item.lamports,
    creditedLamports: item.creditedLamports ?? item.lamports,
    journalPurpose: item.journalPurpose,
  } : null
}

export function noticeAutoTopUpIssue(id: string, kind: 'admin_low' | 'limit',
  wallet: number, message: string): AutoTopUpNotice | null {
  const ledger = getLedger(id)
  // Show one actionable warning per minute, not one for each wallet attempt.
  if (ledger.lastIssue?.kind === kind && Date.now() - ledger.lastIssue.ts < 60_000)
    return null
  const notice: AutoTopUpNotice = { kind, wallet, message, ts: Date.now() }
  ledger.lastIssue = notice
  saveLedger(id, ledger)
  return notice
}

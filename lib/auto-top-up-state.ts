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
}
interface Reservation {
  id: string
  wallet: number
  address: string
  lamports: number
  state: 'pending' | 'confirmed' | 'unknown'
  ts: number
  signature?: string
}
interface Ledger {
  reservedLamports: number
  reservations: Reservation[]
  lastSuccess: AutoTopUpNotice | null
  lastIssue: AutoTopUpNotice | null
}
const DEFAULT_SETTINGS: AutoTopUpSettings = { enabled: false, maxSessionSol: 0.5 }
const EMPTY_LEDGER = (): Ledger => ({
  reservedLamports: 0, reservations: [], lastSuccess: null, lastIssue: null,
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
export function getAutoTopUpSettings(id: string): AutoTopUpSettings {
  const raw = readJson(filename(id, '_auto_topup_config.json'))
  if (raw === null) return { ...DEFAULT_SETTINGS }
  if (typeof raw.enabled !== 'boolean' || typeof raw.maxSessionSol !== 'number' ||
      !Number.isFinite(raw.maxSessionSol) || raw.maxSessionSol <= 0 || raw.maxSessionSol > 1000)
    throw new Error('Invalid persisted Auto Top-Up settings')
  return { enabled: raw.enabled, maxSessionSol: raw.maxSessionSol }
}
export function setAutoTopUpSettings(id: string, settings: AutoTopUpSettings): AutoTopUpSettings {
  if (typeof settings.enabled !== 'boolean' || typeof settings.maxSessionSol !== 'number' ||
      !Number.isFinite(settings.maxSessionSol) || settings.maxSessionSol <= 0 ||
      settings.maxSessionSol > 1000 || Math.round(settings.maxSessionSol * 1e9) < 1)
    throw new Error('Auto Top-Up requires a positive session limit of at most 1000 SOL')
  const saved = { enabled: settings.enabled, maxSessionSol: settings.maxSessionSol }
  durableJson(filename(id, '_auto_topup_config.json'), saved)
  return saved
}
function getLedger(id: string): Ledger {
  const raw = readJson(filename(id, '_auto_topup_ledger.json'))
  if (raw === null) return EMPTY_LEDGER()
  if (!Number.isSafeInteger(raw.reservedLamports) || raw.reservedLamports < 0 ||
      !Array.isArray(raw.reservations))
    throw new Error('Invalid persisted Auto Top-Up funding ledger')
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
export function getAutoTopUpView(id: string) {
  const settings = getAutoTopUpSettings(id)
  const ledger = getLedger(id)
  return {
    ...settings,
    targetWalletSol: getAutoTopUpTargetSol(id),
    fundedSol: ledger.reservations.filter(r => r.state === 'confirmed')
      .reduce((s, r) => s + r.lamports, 0) / 1e9,
    reservedSol: ledger.reservedLamports / 1e9,
    unresolvedCount: ledger.reservations.filter(r => r.state !== 'confirmed').length,
    lastSuccess: ledger.lastSuccess,
    lastIssue: ledger.lastIssue,
  }
}
export function planAutoTopUp(spendableSol: number, buyBudgetSol: number, targetSol: number): number {
  if (![spendableSol, buyBudgetSol, targetSol].every(Number.isFinite) ||
      spendableSol < 0 || buyBudgetSol < 0 || targetSol <= 0)
    throw new Error('Invalid wallet balance for Auto Top-Up')
  // Derived from the original wallet allocation, not a fixed balance trigger.
  const floor = Math.max(0.00002, Math.max(0, targetSol - 0.016) * 0.3)
  if (buyBudgetSol >= floor) return 0
  const refill = Math.ceil(Math.max(0, targetSol - spendableSol) * 1e9)
  return refill >= 100_000 ? refill : 0 // no dust-sized repeated transfers
}
export function reserveAutoTopUp(id: string, wallet: number, address: string, lamports: number):
  { id: string } | { reason: 'pending' | 'limit' } {
  const ledger = getLedger(id)
  const settings = getAutoTopUpSettings(id)
  if (!settings.enabled) return { reason: 'limit' }
  if (!Number.isSafeInteger(lamports) || lamports <= 0 ||
      !Number.isSafeInteger(wallet) || wallet <= 0 || !address)
    throw new Error('Invalid Auto Top-Up reservation')
  if (ledger.reservations.some(r => r.address === address && r.state !== 'confirmed'))
    return { reason: 'pending' }
  if (ledger.reservedLamports + lamports > Math.floor(settings.maxSessionSol * 1e9))
    return { reason: 'limit' }
  const entry: Reservation = {
    id: randomBytes(12).toString('hex'), wallet, address,
    lamports, state: 'pending', ts: Date.now(),
  }
  ledger.reservedLamports += lamports
  ledger.reservations.push(entry)
  saveLedger(id, ledger)
  return { id: entry.id }
}
export function settleAutoTopUp(id: string, reservationId: string,
  state: 'confirmed' | 'unknown', signature?: string): AutoTopUpNotice {
  const ledger = getLedger(id)
  const item = ledger.reservations.find(r => r.id === reservationId)
  if (!item || item.state !== 'pending')
    throw new Error('Auto Top-Up reservation missing or previously settled')
  item.state = state
  if (signature) item.signature = signature
  const notice: AutoTopUpNotice = {
    kind: state === 'confirmed' ? 'refilled' : 'verifying',
    wallet: item.wallet, amountSol: item.lamports / 1e9,
    ...(signature ? { signature } : {}),
    message: state === 'confirmed'
      ? 'Wallet ' + item.wallet + ' refilled with ' + (item.lamports / 1e9).toFixed(4) + ' SOL'
      : 'Wallet ' + item.wallet + ' funding requires verification; no duplicate transfer will be sent',
    ts: Date.now(),
  }
  if (state === 'confirmed') { ledger.lastSuccess = notice; ledger.lastIssue = null }
  else ledger.lastIssue = notice
  saveLedger(id, ledger)
  return notice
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

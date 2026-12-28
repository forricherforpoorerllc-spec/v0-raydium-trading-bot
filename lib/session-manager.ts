// ─── Session Manager Singleton ─────────────────────────────────────────────
// In-memory process that tracks all active/paused trading sessions,
// emits events for SSE, and bridges the CLI bot logic to API routes.

import * as fs from 'fs'
import * as path from 'path'
import { spawn, ChildProcess } from 'child_process'
import { Keypair, PublicKey, LAMPORTS_PER_SOL } from '@solana/web3.js'
import bs58 from 'bs58'
import type {
  SessionStatus, SessionSummary, SessionDetail, SessionEvent,
  SwapEvent, Strategy, WalletInfo, PoolInfo, BotSettings,
} from './types'
import { buildSubprocessEnv } from './user-settings'
import { getConnectionWithFallback } from './rpc'
import { backupWalletsVerified } from './wallet-recovery'
import {lapWalletDisplaySol} from '../src/lapFeeBalance'
import { getSessionUiView, setSessionUiClockRunning, updateSessionUiProgress, completeSessionUiLap } from './session-ui-state'
import { getAutoTopUpView } from './auto-top-up-state'
import {sumOutstandingLapFees} from '../src/lapTradeFeeLedger'
import {listTradeJournal} from '../src/tradeJournal'
import {confirmedSessionTransactionCounts} from './wallet-transaction-count'
import {getSessionTradeCounters} from './analytics'
import { clearUserRecoveryCompleted } from './recovery-window'
import { assertRecoveryPersistentMount } from './recovery-storage'
import { issueCustodyConsent } from './residual-custody-policy'
import {issueTemporaryCustodyAuthorization} from './temporary-custody-authorization'
import {claimPlatformWalletProof} from './platform-wallet-issuance'
import {createTemporaryLease, readTemporaryLease, isTemporaryLeaseExpired, assertTemporarySessionAccess, touchTemporaryLease} from './temporary-session-lease'

// ─── Event emitter (simple) ───────────────────────────────────────────────
type Listener = (event: SessionEvent) => void

class EventBus {
  private listeners: Map<string, Set<Listener>> = new Map()

  on(sessionId: string, fn: Listener) {
    if (!this.listeners.has(sessionId)) this.listeners.set(sessionId, new Set())
    this.listeners.get(sessionId)!.add(fn)
    return () => { this.listeners.get(sessionId)?.delete(fn) }
  }

  onAll(fn: Listener) { return this.on('__all__', fn) }

  emit(sessionId: string, event: SessionEvent) {
    this.listeners.get(sessionId)?.forEach(fn => fn(event))
    this.listeners.get('__all__')?.forEach(fn => fn(event))
  }
}

// ─── Tracked session state ────────────────────────────────────────────────
interface LiveSession {
  id: string
  fileName: string
  userId: string
  status: SessionStatus
  strategy: Strategy
  token: string
  symbol: string
  tokenAddress: string
  adminWallet: string
  wallets: WalletInfo[]
  poolInfo: PoolInfo | null
  lap: number
  buys: number
  sells: number
  totalVolumeSol: number
  startedAt: string
  timestamp: string
  tradingFlag: { value: boolean }
  pauseFlag: { value: boolean }
}

// ─── Config loader ─────────────────────────────────────────────────────────
function getSessionDir(): string {
  return process.env.SESSION_DIR || path.join(process.cwd(), 'sessions')
}

/** Restart uses the original strategy stored in the session file. */
function persistedStrategy(value: unknown): Strategy {
  return value === 'INCREASE_VOLUME_ONLY' || value === 'INCREASE_HOLDERS' ||
    value === 'INCREASE_MAKERS_VOLUME' ? value : 'INCREASE_MAKERS_VOLUME'
}

// ── Per-session key encryption (AES-256-GCM, mirrors src/sessionEncryption.ts) ──
// Encrypts private keys in session files when SESSION_ENCRYPTION_KEY is set.
// Returns the value unchanged if no encryption key is configured.
function encryptKey(plaintext: string): string {
  const hex = process.env.SESSION_ENCRYPTION_KEY
  if (!hex || hex.length !== 64 || !/^[0-9a-fA-F]{64}$/.test(hex)) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('SESSION_ENCRYPTION_KEY must be a valid 64-character hex value before creating a funded session')
    }
    return plaintext
  }
  const { createCipheriv, randomBytes } = require('crypto') as typeof import('crypto')
  const key = new Uint8Array(Buffer.from(hex, 'hex'))
  const iv  = randomBytes(16)
  const cipher = createCipheriv('aes-256-gcm', key, new Uint8Array(iv))
  let enc = cipher.update(plaintext, 'utf8', 'hex')
  enc += cipher.final('hex')
  const tag = cipher.getAuthTag().toString('hex')
  return `${iv.toString('hex')}:${tag}:${enc}`
}

// ─── Concurrency caps (free-tier protection) ──────────────────────────────
// Each ts-node child loads the Raydium SDK (~150MB resident). Without caps a
// single user can spawn enough sessions to OOM the box. Tune via env.
const MAX_ACTIVE_SESSIONS_PER_USER = Math.max(1, parseInt(process.env.MAX_ACTIVE_SESSIONS_PER_USER || '2', 10))
const MAX_ACTIVE_SESSIONS_GLOBAL  = Math.max(1, parseInt(process.env.MAX_ACTIVE_SESSIONS_GLOBAL  || '10', 10))

export class SessionLimitError extends Error {
  constructor(public readonly scope: 'user' | 'global', public readonly limit: number) {
    super(scope === 'user'
      ? `You already have ${limit} active sessions. Stop one before starting another.`
      : `Server is at capacity (${limit} active sessions). Try again in a few minutes.`)
    this.name = 'SessionLimitError'
  }
}

// ─── Session Manager ──────────────────────────────────────────────────────
class SessionManager {
  private sessions: Map<string, LiveSession> = new Map()
  private processes: Map<string, ChildProcess> = new Map()
  private sessionLocks: Map<string, Promise<void>> = new Map()
  private interruptedSessionIds: Set<string> = new Set()
  readonly events = new EventBus()

  constructor() {
    // Reap any orphan ts-node children left behind by a previous parent process.
    // Each spawn writes its pid to <SESSION_DIR>/<id>.pid — on startup we kill
    // any pid whose process is still alive but whose parent (us) just died.
    this.reapOrphanProcesses()
    // Mark any session that was 'running' as interrupted so the user knows
    // it needs to be resumed manually.
    this.markInterruptedSessions()
  }

  /** Public: counts of currently-running children. Used by /api/health. */
  getActiveCounts(): { global: number; perUser: Record<string, number> } {
    const perUser: Record<string, number> = {}
    let global = 0
    for (const live of this.sessions.values()) {
      if (live.status === 'starting' || live.status === 'running' || live.status === 'paused' || live.status === 'stopping') {
        global++
        perUser[live.userId] = (perUser[live.userId] || 0) + 1
      }
    }
    return { global, perUser }
  }

  private countActive(userId?: string): number {
    let n = 0
    for (const live of this.sessions.values()) {
      if (live.status !== 'starting' && live.status !== 'running' && live.status !== 'paused' && live.status !== 'stopping') continue
      if (userId && live.userId !== userId) continue
      n++
    }
    return n
  }

  /** Persist this before releasing any restart or recovery fence. */
  private markInterrupted(sessionId: string): void {
    if (!/^[A-Za-z0-9_.-]{1,128}$/.test(sessionId)) throw Error('Invalid interrupted session identifier')
    const dir=getSessionDir()
    fs.mkdirSync(dir,{recursive:true,mode:0o700})
    const file=path.join(dir,sessionId+'.interrupted')
    const fd=fs.openSync(file,'a',0o600)
    try {
      fs.writeSync(fd,JSON.stringify({sessionId,interruptedAt:new Date().toISOString()})+'\n')
      fs.fsyncSync(fd)
    } finally { fs.closeSync(fd) }
    const dfd=fs.openSync(dir,'r')
    try { fs.fsyncSync(dfd) } finally { fs.closeSync(dfd) }
    this.interruptedSessionIds.add(sessionId)
    try { setSessionUiClockRunning(sessionId, dir, false) }
    catch (error) { console.warn('SESSION_UI_CLOCK_INTERRUPTED '+String(error)) }
  }

  private reapOrphanProcesses(): void {
    const dir=getSessionDir()
    if (!fs.existsSync(dir)) return
    // Persisted interruption flags survive multiple application restarts.
    for (const f of fs.readdirSync(dir).filter(name=>name.endsWith('.interrupted'))) {
      const sessionId=f.slice(0,-'.interrupted'.length)
      if (/^[A-Za-z0-9_.-]{1,128}$/.test(sessionId)) this.interruptedSessionIds.add(sessionId)
    }
    for (const f of fs.readdirSync(dir).filter(name=>name.endsWith('.pid'))) {
      const sessionId=f.slice(0,-'.pid'.length)
      if (!/^[A-Za-z0-9_.-]{1,128}$/.test(sessionId)) continue
      // On a crash, a PID can refer to an unrelated process after reuse.
      // An interruption marker must be durable BEFORE inspecting the PID.
      this.markInterrupted(sessionId)
      const pidPath=path.join(dir,f)
      const pid=Number(fs.readFileSync(pidPath,'utf8').trim())
      if (!Number.isSafeInteger(pid) || pid<=1) continue
      try { process.kill(pid,0) } catch (error:any) {
        if (error?.code==='ESRCH') fs.unlinkSync(pidPath)
        continue
      }
      if (process.platform!=='linux') continue
      let command:string[]
      try { command=fs.readFileSync('/proc/'+pid+'/cmdline','utf8').split('\0').filter(Boolean) }
      catch { continue }
      const i=command.indexOf('--session-file')
      if (i<0 || command[i+1]!==sessionId+'_session.json' ||
          !command.some(arg=>arg.endsWith('sessionRunner.ts'))) continue
      try { process.kill(pid,'SIGTERM') } catch { /* marker + pid remain fenced */ }
      // Do not remove a live process PID file until an observed process exit.
    }
  }

  private markInterruptedSessions(): void {
    // Sessions with stale pid files are marked as interrupted (error) so the
    // dashboard can distinguish crashes/restarts from clean completion.
    if (this.interruptedSessionIds.size === 0) return
    for (const sessionId of this.interruptedSessionIds) {
      this.events.emit(sessionId, {
        kind: 'status',
        data: { status: 'error', sessionId },
        ts: Date.now(),
      })
    }
  }

  private writePidFile(fileName: string, pid: number): void {
    if (!Number.isSafeInteger(pid) || pid < 2) throw Error('SESSION_INVALID_CHILD_PID')
    const dir=getSessionDir()
    const id=fileName.replace(/_session\.json$/,'')
    fs.mkdirSync(dir,{recursive:true,mode:0o700})
    // wx refuses to replace an old PID fence, even across server restarts.
    const fd=fs.openSync(path.join(dir,id+'.pid'),'wx',0o600)
    try { fs.writeSync(fd,String(pid));fs.fsyncSync(fd) }
    finally { fs.closeSync(fd) }
    const dirFd=fs.openSync(dir,'r')
    try { fs.fsyncSync(dirFd) } finally { fs.closeSync(dirFd) }
  }

  private removePidFile(fileName: string, expectedPid: number | undefined): void {
    // A different process might own a stale PID sentinel after a restart.
    // Do not remove its fence when this newly spawned child fails to start.
    if (!expectedPid || !Number.isSafeInteger(expectedPid)) return
    const sessionId=fileName.replace(/_session\.json$/,'')
    const file=path.join(getSessionDir(),sessionId+'.pid')
    try {
      if (Number(fs.readFileSync(file,'utf8').trim())===expectedPid) {
        fs.unlinkSync(file)
      }
    } catch { /* missing file stays absent, other PID stays untouched */ }
  }

  private async withSessionLock<T>(fileName: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.sessionLocks.get(fileName) || Promise.resolve()
    let release: () => void = () => {}
    const current = new Promise<void>((resolve) => { release = resolve })
    const queued = prev.then(() => current)
    this.sessionLocks.set(fileName, queued)

    await prev
    try {
      return await fn()
    } finally {
      release()
      if (this.sessionLocks.get(fileName) === queued) {
        this.sessionLocks.delete(fileName)
      }
    }
  }

  // The first launch marker must be durable before an OS child is spawned.
  // Never rewrite live wallet identities in-place: a crash during truncation
  // would destroy recovery data. Replace the saved file atomically instead.
  private persistFirstStart(fileName: string): void {
    const dir=getSessionDir()
    const target=path.join(dir,fileName)
    const raw=JSON.parse(fs.readFileSync(target,'utf8'))
    if(raw.everStarted!==false)return // legacy or previously attempted session
    raw.everStarted=true
    const entropy=require('crypto').randomBytes(4).toString('hex')
    const temp=path.join(dir,'.'+fileName+'.first-start-'+entropy+'.tmp')
    let renamed=false
    try {
      const fd=fs.openSync(temp,'wx',0o600)
      try {fs.writeFileSync(fd,JSON.stringify(raw,null,2));fs.fsyncSync(fd)}
      finally {fs.closeSync(fd)}
      fs.renameSync(temp,target)
      renamed=true
      const dfd=fs.openSync(dir,'r')
      try {fs.fsyncSync(dfd)}finally{fs.closeSync(dfd)}
    } finally {
      if(!renamed){try{fs.unlinkSync(temp)}catch{/* not created */}}
    }
  }

  // Load all session files from disk, filtered by userId
  async listSessions(userId?: string): Promise<SessionSummary[]> {
    const dir = getSessionDir()
    if (!fs.existsSync(dir)) return []

    // Pending Sell All requests survive parent crashes for recovery review.
    const files = fs.readdirSync(dir).filter(f => f.endsWith('_session.json'))
    const summaries: SessionSummary[] = []

    for (const file of files) {
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf-8'))
        // Filter by userId if provided
        const fileUserId = raw.userId || ''
        if (userId && fileUserId !== userId) continue
        const lease=readTemporaryLease(file.replace('_session.json',''),dir)
        if (userId && lease && isTemporaryLeaseExpired(lease)) continue

        const live = this.sessions.get(file)
        const historical=getSessionTradeCounters(file.replace('_session.json',''))
        summaries.push({
          id: file.replace('_session.json', ''),
          fileName: file,
          token: raw.tokenName || file.split('_')[0],
          symbol: raw.tokenSymbol || (raw.tokenName || '').toUpperCase().slice(0, 6),
          tokenAddress: raw.tokenAddress || '',
          strategy: live?.strategy || persistedStrategy(raw.strategy),
          status: live?.status || (this.interruptedSessionIds.has(file.replace('_session.json', ''))
            ? 'error' : raw.everStarted===false ? 'idle' : 'completed'),
          walletCount: raw.wallets?.length || 0,
          lap: Math.max(live?.lap || 0, historical.lap),
          buys: Math.max(live?.buys || 0, historical.buys),
          sells: Math.max(live?.sells || 0, historical.sells),
          totalVolumeSol: Math.max(live?.totalVolumeSol || 0, historical.totalVolumeSol),
          adminWallet: raw.admin?.address || '',
          startedAt: raw.timestamp || '',
          timestamp: raw.timestamp || '',
        })
      } catch (error:any) {
        // A malformed or unavailable sidecar must never fail invisibly.
        // Retain per-file isolation and log the reason without wallet keys.
        console.warn('SESSION_LIST_RECORD_OMITTED '+JSON.stringify({
          file,error:String(error?.message||error).slice(0,160)
        }))
      }
    }

    return summaries.sort((a, b) => b.startedAt.localeCompare(a.startedAt))
  }

  // Get single session details
  async getSession(sessionId: string): Promise<SessionDetail | null> {
    const dir = getSessionDir()
    // sessionId might or might not have the _session.json suffix
    const fileName = sessionId.endsWith('_session.json') ? sessionId : `${sessionId}_session.json`
    const filePath = path.join(dir, fileName)
    if (!fs.existsSync(filePath)) return null

    try {
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8'))
      const lease=readTemporaryLease(fileName.replace('_session.json',''),dir)
      if(lease && isTemporaryLeaseExpired(lease)) return null
      const live = this.sessions.get(fileName)
      const historical=getSessionTradeCounters(fileName.replace('_session.json',''))

      // The funded custody checks cover every wallet generation, not only
      // the latest trading-wallet array. Expose the complete recoverable
      // inventory to balance and recovery screens, without any private keys.
      // A holder can also appear in archivedWallets; show it once with
      // its more useful holder role, while preserving active-wallet priority.
      const known=new Set<string>()
      const wallets:WalletInfo[]=[]
      const add=(records:unknown,role:WalletInfo['role'])=>{
        if(!Array.isArray(records))return
        for(const item of records){
          if(!item||typeof item.address!=='string'||!item.address)
            throw Error('Malformed saved wallet inventory: missing address')
          const key=new PublicKey(item.address).toBase58()
          if(known.has(key))continue
          known.add(key)
          wallets.push({
            number:Number.isInteger(item.number)?item.number:0,
            address:key,role,
            generationTimestamp:item.generationTimestamp||item.retiredAt||item.archivedAt,
          })
        }
      }
      if(raw.admin)add([raw.admin],'admin')
      add(raw.wallets,'trading')
      add(raw.holderWallets,'holder')
      add(raw.archivedWallets,'archived')

      return {
        id: sessionId,
        fileName,
        token: raw.tokenName || '',
        symbol: raw.tokenSymbol || (raw.tokenName || '').toUpperCase().slice(0, 6),
        tokenAddress: raw.tokenAddress || '',
        strategy: live?.strategy || persistedStrategy(raw.strategy),
        status: live?.status || (this.interruptedSessionIds.has(sessionId)
          ? 'error' : raw.everStarted===false ? 'idle' : 'completed'),
        walletCount: (raw.wallets || []).length,
        lap: Math.max(live?.lap || 0, historical.lap),
        buys: Math.max(live?.buys || 0, historical.buys),
        sells: Math.max(live?.sells || 0, historical.sells),
        totalVolumeSol: Math.max(live?.totalVolumeSol || 0, historical.totalVolumeSol),
        adminWallet: raw.admin?.address || '',
        startedAt: raw.timestamp || '',
        timestamp: raw.timestamp || '',
        poolInfo: raw.poolKeys ? {
          poolId: raw.poolKeys.poolId || raw.poolKeys.id || '',
          poolType: raw.poolKeys.poolType || 'AMM',
          pumpStage: raw.poolKeys.pumpStage,
          baseMint: raw.poolKeys.baseMint || '',
          quoteMint: raw.poolKeys.quoteMint || '',
          lpMint: raw.poolKeys.lpMint,
        } : null,
        wallets,
        ...getSessionUiView(fileName.replace('_session.json', ''), dir),
        autoTopUp: getAutoTopUpView(fileName.replace('_session.json', '')),
      }
    } catch {
      return null
    }
  }

  // Create a new session
  async createSession(params: {
    tokenAddress: string
    tokenName: string
    tokenSymbol: string
    strategy: Strategy
    walletCount: number
    adminKeyMode: 'generate' | 'import'
    adminPrivateKey?: string
    tradingWallets?: Array<{ number: number; address: string; privateKey: string; generationTimestamp?: string; platformProof?:string }>
    solToDistribute: number
    residualCustodyAccepted?: boolean
    temporaryRecoveryAccepted?: boolean
    adminWalletGeneratedForSession?: boolean
    adminWalletProof?: string
    poolInfo: PoolInfo | null
    userId: string
  }): Promise<{ sessionId: string; adminWallet: string; wallets: WalletInfo[] }> {
    // Reject unencrypted private-key storage before generating or importing wallets.
    if (process.env.NODE_ENV === 'production' &&
        !/^[a-fA-F0-9]{64}$/.test(process.env.SESSION_ENCRYPTION_KEY || '')) {
      throw new Error('SESSION_ENCRYPTION_KEY must be configured for secure wallet sessions')
    }
    const dir = getSessionDir()
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 })

    // Session keys must survive a worker restart before any wallet is funded.
    if (process.env.NODE_ENV === 'production') assertRecoveryPersistentMount()

    // Admin wallet
    let adminKeypair: Keypair
    if (params.adminKeyMode === 'import' && params.adminPrivateKey) {
      try {
        const decoded = bs58.decode(params.adminPrivateKey)
        if (decoded.length !== 64) {
          throw new Error('adminPrivateKey must decode to 64 bytes')
        }
        adminKeypair = Keypair.fromSecretKey(decoded)
      } catch (e: any) {
        throw new Error(e.message?.includes('64 bytes') ? e.message : 'Invalid adminPrivateKey format')
      }
    } else {
      adminKeypair = Keypair.generate()
    }

    // Trading wallets — use pre-generated keys from client if provided, otherwise generate fresh
    const wallets: WalletInfo[] = []
    if (params.tradingWallets && params.tradingWallets.length > 0) {
      const seen = new Set<string>()
      for (const w of params.tradingWallets) {
        let actual: Keypair
        try {
          actual = Keypair.fromSecretKey(bs58.decode(w.privateKey))
        } catch {
          throw new Error('Invalid imported trading wallet private key')
        }
        if (actual.publicKey.toBase58() !== w.address || seen.has(w.address)) {
          throw new Error('Imported trading wallet address/key mismatch or duplicate address')
        }
        seen.add(w.address)
        wallets.push({
          number: w.number,
          address: w.address,
          privateKey: w.privateKey,
          role: 'trading',
          generationTimestamp: w.generationTimestamp || new Date().toISOString(),
        })
      }
    } else {
      for (let i = 0; i < params.walletCount; i++) {
        const kp = Keypair.generate()
        wallets.push({
          number: i + 1,
          address: kp.publicKey.toBase58(),
          privateKey: bs58.encode(kp.secretKey),
          role: 'trading',
          generationTimestamp: new Date().toISOString(),
        })
      }
    }

    const now = new Date()
    const timestamp = formatTimestamp(now)
    const safeName = params.tokenName.replace(/[^a-zA-Z0-9]/g, '')
    // Append 4 random hex chars so two users creating a session for the same
    // token within the same second never collide on the same filename.
    const entropy = require('crypto').randomBytes(2).toString('hex')
    const fileName = `${safeName}_${timestamp}_${entropy}_session.json`
    const sessionId = fileName.replace('_session.json', '')
    // A client cannot turn an imported external wallet into a platform wallet
    // by setting the historical generatedForSession boolean. It must present
    // a server-issued signature tied to this user's cookie and public key.
    const adminIssued=!!params.adminWalletProof
    if(adminIssued){
      claimPlatformWalletProof(params.userId,'admin',adminKeypair.publicKey.toBase58(),
        params.adminWalletProof,sessionId,dir)
    }
    for(const wallet of params.tradingWallets||[]){
      if(wallet.platformProof){
        claimPlatformWalletProof(params.userId,'trading',wallet.address,
          wallet.platformProof,sessionId,dir)
      }
    }

    const recoveryCustodyConsent = params.residualCustodyAccepted
      ? issueCustodyConsent(true, now)
      : null
    const sessionData = {
      userId: params.userId,
      recoveryCustodyConsent,
      temporaryRecoveryConsent:params.temporaryRecoveryAccepted?
        issueTemporaryCustodyAuthorization(true,now):null,
      admin: {
        number: 0,
        generatedForSession: params.adminKeyMode === 'generate' || params.adminWalletGeneratedForSession === true,
        // Client-supplied keys, even when generated inside our browser UI,
        // need issuance evidence before any unattended custodial transfer.
        keyOrigin: params.adminKeyMode === 'generate' || adminIssued ? 'server_generated' :
          params.adminWalletGeneratedForSession ? 'browser_reported_generated' : 'imported',
        address: adminKeypair.publicKey.toBase58(),
        privateKey: encryptKey(bs58.encode(adminKeypair.secretKey)),
      },
      solToDistribute: params.solToDistribute,
      // Explicitly distinguish "created but never started" from a previously
      // completed worker when a later request rehydrates from disk.
      everStarted: false,
      wallets: wallets.map(w => ({
        number: w.number,
        address: w.address,
        privateKey: encryptKey(w.privateKey!),
        generationTimestamp: w.generationTimestamp,
        keyOrigin: params.tradingWallets?.length
          ? (params.tradingWallets.find(item=>item.address===w.address)?.platformProof
            ? 'server_generated' : 'browser_submitted')
          : 'server_generated',
      })),
      tokenAddress: params.tokenAddress,
      poolKeys: params.poolInfo,
      tokenName: params.tokenName,
      tokenSymbol: params.tokenSymbol,
      strategy: params.strategy,
      timestamp,
    }

    const sessionPath = path.join(dir, fileName)
    // The temporary access clock is durable and independent of rotating
    // money-bearing session files. Older sessions remain on legacy rules.
    createTemporaryLease(sessionId,dir,now.getTime())
    // The FIRST wallet record must also survive a hard process kill.
    const fd=fs.openSync(sessionPath,'wx',0o600)
    try { fs.writeFileSync(fd,JSON.stringify(sessionData,null,2));fs.fsyncSync(fd) }
    finally { fs.closeSync(fd) }
    const dfd=fs.openSync(dir,'r')
    try { fs.fsyncSync(dfd) } finally { fs.closeSync(dfd) }

    // Back up admin + initial trading wallets (lap 0) so we can recover funds
    // even if the session file is lost or corrupted.
    const createdAt = now.toISOString()
    backupWalletsVerified([
      {
        sessionId,
        userId: params.userId,
        lap: 0,
        role: 'admin',
        publicKey: adminKeypair.publicKey.toBase58(),
        privateKey: bs58.encode(adminKeypair.secretKey),
        tokenAddress: params.tokenAddress,
        createdAt,
      },
      ...wallets.map(w => ({
        sessionId,
        userId: params.userId,
        lap: 0,
        role: 'trading' as const,
        publicKey: w.address,
        privateKey: w.privateKey!,
        tokenAddress: params.tokenAddress,
        createdAt: w.generationTimestamp || createdAt,
      })),
    ])

    // Register in memory
    const live: LiveSession = {
      id: sessionId,
      fileName,
      userId: params.userId,
      status: 'idle',
      strategy: params.strategy,
      token: params.tokenName,
      symbol: params.tokenSymbol,
      tokenAddress: params.tokenAddress,
      adminWallet: adminKeypair.publicKey.toBase58(),
      wallets,
      poolInfo: params.poolInfo,
      lap: 0,
      buys: 0,
      sells: 0,
      totalVolumeSol: 0,
      startedAt: now.toISOString(),
      timestamp,
      tradingFlag: { value: false },
      pauseFlag: { value: false },
    }
    this.sessions.set(fileName, live)

    this.events.emit(sessionId, {
      kind: 'status',
      data: { status: 'idle', sessionId },
      ts: Date.now(),
    })

    // Strip private keys from returned wallets
    return {
      sessionId,
      adminWallet: adminKeypair.publicKey.toBase58(),
      wallets: wallets.map(({ privateKey, ...rest }) => rest),
    }
  }

  /** Serialize wallet mutations with Start/Pause/Stop for this session.
   * A paused or stopping child still owns funds; neither permits recovery.
   * The PID file is checked as a second process-existence fence.
   */
  async withCustodyLock<T>(sessionId: string, fn: () => Promise<T>): Promise<T> {
    const live = this.ensureLive(sessionId)
    if (!live) throw new Error('Session not found')
    return this.withSessionLock(live.fileName, async () => {
      const child = this.processes.get(live.fileName)
      const pidPath = path.join(getSessionDir(), live.id + '.pid')
      if (['starting', 'running', 'paused', 'stopping'].includes(live.status) ||
          Boolean(child?.pid) || fs.existsSync(pidPath)) {
        throw new Error('CUSTODY_SESSION_ACTIVE: stop trading and verify the child has exited before moving funds')
      }
      return fn()
    })
  }

  /** Retire only after every wallet has been verified empty and its encrypted
   * session record has been durably archived. No process may still own it. */
  retireClosedSession(sessionId: string): void {
    const live = this.findLive(sessionId)
    if (!live) return
    const proc = this.processes.get(live.fileName)
    if (proc?.pid || ['starting','running','paused','stopping'].includes(live.status)) {
      throw new Error('CUSTODY_SESSION_ACTIVE: cannot retire an active session')
    }
    this.sessions.delete(live.fileName)
    this.interruptedSessionIds.delete(live.id)
    const marker=path.join(getSessionDir(),live.id+'.interrupted')
    if (fs.existsSync(marker)) fs.unlinkSync(marker)
  }

  // Start trading for a session
  async startSession(sessionId: string, checkpoint?: number): Promise<boolean> {
    const live = this.ensureLive(sessionId)
    if (!live) return false
    return this.withSessionLock(live.fileName, async () => {
      assertTemporarySessionAccess(live.id,getSessionDir())
      if (this.interruptedSessionIds.has(live.id) ||
          fs.existsSync(path.join(getSessionDir(),live.id+'.interrupted'))) {
        throw new Error('SESSION_INTERRUPTED_REQUIRES_RECONCILIATION: previous child exited without verified custody/trade settlement')
      }
      if (live.status === 'error') {
        throw new Error('SESSION_RESTART_REQUIRES_RECONCILIATION: previous trading outcome was not proven safe; reconcile signatures and balances before restarting')
      }
      if (live.status === 'running' || live.status === 'starting') return true
      if (this.processes.get(live.fileName)?.pid ||
          fs.existsSync(path.join(getSessionDir(),live.id+'.pid'))) {
        throw Error('SESSION_EXISTING_CHILD_NOT_RECONCILED')
      }

      // ── Concurrency caps (cheap free-tier protection) ──
      if (this.countActive() >= MAX_ACTIVE_SESSIONS_GLOBAL) {
        throw new SessionLimitError('global', MAX_ACTIVE_SESSIONS_GLOBAL)
      }
      if (live.userId && this.countActive(live.userId) >= MAX_ACTIVE_SESSIONS_PER_USER) {
        throw new SessionLimitError('user', MAX_ACTIVE_SESSIONS_PER_USER)
      }

      if (Number.isFinite(checkpoint) && (checkpoint as number) > 0) {
        live.lap = Math.floor(checkpoint as number)
      }

      this.persistFirstStart(live.fileName)
      touchTemporaryLease(live.id,getSessionDir())
      clearUserRecoveryCompleted(live.id, getSessionDir())
      this.interruptedSessionIds.delete(live.id)
      live.status = 'starting'
      live.tradingFlag.value = true
      live.pauseFlag.value = false

      this.events.emit(sessionId, {
        kind: 'status',
        data: { status: 'starting', sessionId },
        ts: Date.now(),
      })

      // Spawn the real trading subprocess
      try { this.spawnTrading(live) } catch(error) {
        live.status='error'
        live.tradingFlag.value=false
        this.events.emit(sessionId,{kind:'status',data:{status:'error',sessionId},ts:Date.now()})
        throw error
      }
      return true
    })
  }

  // Pause is an acknowledgement of a real signal to a live child, not
  // merely an in-memory status update.
  async pauseSession(sessionId: string): Promise<boolean> {
    const live=this.ensureLive(sessionId)
    if(!live)return false
    return this.withSessionLock(live.fileName,async()=>{
      assertTemporarySessionAccess(live.id,getSessionDir())
      if(live.status==='starting')
        throw Error('SESSION_STARTING_NOT_READY: wait for child readiness')
      const proc=this.processes.get(live.fileName)
      if(live.status==='paused'&&proc?.pid)return true
      if(live.status!=='running'||!proc?.pid){
        if(live.status==='running'||live.status==='paused'){
          this.markInterrupted(live.id)
          live.status='error'
        }
        throw Error('SESSION_PAUSE_REQUIRES_LIVE_CHILD')
      }
      try{process.kill(proc.pid,'SIGUSR1')}
      catch{
        this.markInterrupted(live.id)
        live.status='error'
        live.tradingFlag.value=false
        throw Error('SESSION_PAUSE_SIGNAL_FAILED')
      }
      live.status='paused'
      live.pauseFlag.value=true
      try { setSessionUiClockRunning(live.id,getSessionDir(),false) }
      catch (error) { console.warn('SESSION_UI_CLOCK_PAUSE '+String(error)) }
      touchTemporaryLease(live.id,getSessionDir())
      this.events.emit(sessionId,{
        kind:'status',data:{status:'paused',sessionId},ts:Date.now(),
      })
      return true
    })
  }

  // Resume only the same verified live child. Never spawn a new subprocess
  // under a resume request; restarting custody requires an explicit start
  // after settlement reconciliation.
  async resumeSession(sessionId: string):Promise<boolean>{
    const live=this.ensureLive(sessionId)
    if(!live)return false
    return this.withSessionLock(live.fileName,async()=>{
      assertTemporarySessionAccess(live.id,getSessionDir())
      if(this.interruptedSessionIds.has(live.id)||
         fs.existsSync(path.join(getSessionDir(),live.id+'.interrupted')))
        throw Error('SESSION_INTERRUPTED_REQUIRES_RECONCILIATION')
      if(live.status==='error')
        throw Error('SESSION_RESTART_REQUIRES_RECONCILIATION')
      const proc=this.processes.get(live.fileName)
      if(live.status==='starting'||live.status==='running'){
        if(proc?.pid)return true
        this.markInterrupted(live.id)
        live.status='error'
        throw Error('SESSION_LIVE_CHILD_MISSING')
      }
      if(live.status==='stopping')return false
      if(live.status!=='paused')throw Error('SESSION_RESUME_REQUIRES_PAUSED_CHILD')
      if(!proc?.pid){
        this.markInterrupted(live.id)
        live.status='error'
        throw Error('SESSION_RESUME_CHILD_MISSING')
      }
      try{process.kill(proc.pid,'SIGUSR2')}
      catch{
        this.markInterrupted(live.id)
        live.status='error'
        live.tradingFlag.value=false
        throw Error('SESSION_RESUME_SIGNAL_FAILED')
      }
      // Child SIGUSR2 handler emits authoritative "running" shortly after.
      live.status='starting'
      live.pauseFlag.value=false
      live.tradingFlag.value=true
      touchTemporaryLease(live.id,getSessionDir())
      this.events.emit(sessionId,{
        kind:'status',data:{status:'starting',sessionId},ts:Date.now(),
      })
      return true
    })
  }

  // Stop trading and collect
  async stopSession(sessionId: string): Promise<boolean> {
    const live = this.ensureLive(sessionId)
    if (!live) return false

    return this.withSessionLock(live.fileName, async () => {
      live.tradingFlag.value = false
      live.pauseFlag.value = false

      // SIGTERM the subprocess — it will clean up and exit
      const proc = this.processes.get(live.fileName)
      if (live.status === 'completed' && !proc?.pid) {
        return true
      }

      if (proc?.pid) {
        live.status = 'stopping'
        this.events.emit(sessionId, { kind: 'status', data: { status: 'stopping', sessionId }, ts: Date.now() })
        try {
          process.kill(proc.pid, 'SIGTERM')
        } catch {
          this.markInterrupted(live.id)
          live.status = 'error'
          this.events.emit(sessionId, { kind: 'error', data: { message: 'Failed to signal bot; verify balances and recover wallets manually', sessionId }, ts: Date.now() })
          this.events.emit(sessionId, { kind: 'status', data: { status: 'error', sessionId }, ts: Date.now() })
          throw Error('SESSION_STOP_SIGNAL_FAILED')
        }
      } else {
        // An absent process does NOT prove funds were collected.
        live.status = 'error'
        this.events.emit(sessionId, {
          kind: 'error',
          data: { message: 'No active trading process to collect funds; inspect archived wallets and recover manually', sessionId },
          ts: Date.now(),
        })
        this.events.emit(sessionId, {
          kind: 'status',
          data: { status: 'error', sessionId },
          ts: Date.now(),
        })
        throw Error('SESSION_STOP_CHILD_MISSING')
      }
      // A successful customer stop is genuine session activity. The expiry
      // scheduler may also stop an already-expired worker; never renew it.
      const lease=readTemporaryLease(live.id,getSessionDir())
      if(lease && !isTemporaryLeaseExpired(lease))touchTemporaryLease(live.id,getSessionDir())
      return true
    })
  }

  // Sell All is an explicit asynchronous command to a live child. A request
  // acknowledgement must not be reported as an on-chain sale confirmation.
  async sellAllSession(sessionId: string): Promise<boolean> {
    const live=this.ensureLive(sessionId)
    if(!live)return false
    return this.withSessionLock(live.fileName,async()=>{
      const proc=this.processes.get(live.fileName)
      if(!proc?.pid || (live.status!=='running' && live.status!=='paused'))
        throw new Error('SELL_ALL_REQUIRES_ACTIVE_TRADING_PROCESS: no live child to execute this command')

      // The child reads this marker only AFTER safely stopping its trade
      // tasks and collecting funds. Fsync it before delivering SIGTERM.
      const dir=getSessionDir()
      const flag=path.join(dir,`${live.id}_sellall.flag`)
      let fd:number
      try {fd=fs.openSync(flag,'wx',0o600)}
      catch(error:any){
        if(error?.code==='EEXIST')
          throw new Error('SELL_ALL_ALREADY_REQUESTED: original child is still settling')
        throw error
      }
      try {fs.writeSync(fd,'SELL_ALL\\n');fs.fsyncSync(fd)}
      finally {fs.closeSync(fd)}
      const dirFd=fs.openSync(dir,'r')
      try{fs.fsyncSync(dirFd)}finally{fs.closeSync(dirFd)}

      live.tradingFlag.value=false
      live.pauseFlag.value=false
      try{process.kill(proc.pid,'SIGTERM')}
      catch(error:any){
        this.markInterrupted(live.id)
        live.status='error'
        this.events.emit(sessionId,{
          kind:'error',data:{message:'Sell All signal failed; original receipts and wallet balances need reconciliation',sessionId},ts:Date.now(),
        })
        throw new Error('SELL_ALL_SIGNAL_FAILED: '+String(error?.message||error))
      }
      live.status='stopping'
      this.events.emit(sessionId,{
        kind:'status',data:{status:'stopping',sessionId},ts:Date.now(),
      })
      touchTemporaryLease(live.id,getSessionDir())
      return true // Request accepted; success is emitted only by the child.
    })
  }

  // Get on-chain balances for a session's wallets
  async getWalletBalances(sessionId: string): Promise<{
    address: string; number: number; role: string; sol: number;
    tokens: number; tokenSymbol: string; txCount: number
  }[]> {
    const detail = await this.getSession(sessionId)
    if (!detail) return []

    // Fail closed on any RPC outage. Previously this endpoint claimed an
    // unverified zero balance and read only the first token account, which can
    // make recoverable wallet funds appear lost.
    const conn = await getConnectionWithFallback()
    if (!conn) throw new Error('Cannot verify wallet balances: no RPC connection')
    const mintPubkey = detail.tokenAddress ? new PublicKey(detail.tokenAddress) : null
    // The same durable finalized receipts used for trading recovery are
    // the source of the dashboard's per-wallet trade count. No synthetic
    // zero counts or additional wallet-history RPC traffic.
    const txCounts = confirmedSessionTransactionCounts(listTradeJournal(sessionId))

    const results = await Promise.all(
      detail.wallets.map(async w => {
        const owner = new PublicKey(w.address)
        const lamports = await conn.getBalance(owner, 'confirmed')
        if (!Number.isSafeInteger(lamports) || lamports < 0) {
          throw new Error('Unverifiable SOL balance for ' + w.address)
        }
        let tokens = 0
        if (mintPubkey) {
          const accounts = await conn.getTokenAccountsByOwner(owner, { mint: mintPubkey }, 'confirmed')
          for (const account of accounts.value) {
            const result = await conn.getTokenAccountBalance(account.pubkey, 'confirmed')
            const balance = Number(result.value.uiAmountString ?? result.value.uiAmount)
            if (!Number.isFinite(balance) || balance < 0) {
              throw new Error('Unverifiable token balance for ' + account.pubkey.toBase58())
            }
            tokens += balance
          }
        }
        return {
          address: w.address,
          number: w.number,
          role: w.role,
          // One dashboard balance, already net of the unpaid 0.5% trade
          // charges. No second balance, owed-fee badge, or new UI field.
          sol: process.env.DRY_RUN==='true'
            ? lamports / LAMPORTS_PER_SOL
            : lapWalletDisplaySol(
                lamports,sumOutstandingLapFees(sessionId,w.address)),

          tokens,
          tokenSymbol: detail.symbol,
          txCount: txCounts.get(w.address) ?? 0,
        }
      }),
    )
    return results
  }

  // Get session status for a specific session
  getStatus(sessionId: string): SessionStatus {
    const live = this.findLive(sessionId)
    return live?.status || 'completed'
  }

  // Helper: find live session by ID (handles with/without _session.json)
  private findLive(sessionId: string): LiveSession | undefined {
    const fileName = sessionId.endsWith('_session.json') ? sessionId : `${sessionId}_session.json`
    return this.sessions.get(fileName)
  }

  private ensureLive(sessionId: string): LiveSession | undefined {
    const existing = this.findLive(sessionId)
    if (existing) return existing

    const dir = getSessionDir()
    const fileName = sessionId.endsWith('_session.json') ? sessionId : `${sessionId}_session.json`
    const filePath = path.join(dir, fileName)
    if (!fs.existsSync(filePath)) return undefined

    try {
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8'))
      const live: LiveSession = {
        id: fileName.replace('_session.json', ''),
        fileName,
        userId: raw.userId || '',
        status: this.interruptedSessionIds.has(fileName.replace('_session.json',''))
          ? 'error' : raw.everStarted===false ? 'idle' : 'completed',
        strategy: persistedStrategy(raw.strategy),
        token: raw.tokenName || '',
        symbol: raw.tokenSymbol || (raw.tokenName || '').toUpperCase().slice(0, 6),
        tokenAddress: raw.tokenAddress || '',
        adminWallet: raw.admin?.address || '',
        wallets: (raw.wallets || []).map((wallet: any, index: number) => ({
          number: wallet.number ?? index + 1,
          address: wallet.address,
          role: 'trading' as const,
          generationTimestamp: wallet.generationTimestamp,
        })),
        poolInfo: raw.poolKeys ? {
          poolId: raw.poolKeys.poolId || raw.poolKeys.id || '',
          poolType: raw.poolKeys.poolType || 'AMM',
          pumpStage: raw.poolKeys.pumpStage,
          baseMint: raw.poolKeys.baseMint || '',
          quoteMint: raw.poolKeys.quoteMint || '',
          lpMint: raw.poolKeys.lpMint,
        } : null,
        lap: 0,
        buys: 0,
        sells: 0,
        totalVolumeSol: 0,
        startedAt: raw.timestamp || new Date().toISOString(),
        timestamp: raw.timestamp || '',
        tradingFlag: { value: false },
        pauseFlag: { value: false },
      }

      this.sessions.set(fileName, live)
      return live
    } catch {
      return undefined
    }
  }

  /** Check if a session belongs to a given userId. Reads from live state or disk. */
  checkOwnership(sessionId: string, userId: string | null | undefined): boolean {
    // All session API routes pass through this check before joining an
    // on-disk path. A request parameter must never contain a path separator,
    // traversal sequence, or non-canonical filename.
    if(typeof sessionId!=='string' || !/^[A-Za-z0-9_.-]{1,128}$/.test(sessionId) ||
       sessionId==='.' || sessionId==='..')return false
    if (!userId || typeof userId !== 'string' || userId.trim().length === 0) return false
    // A signed cookie can still exist; it cannot revive an expired temporary
    // trading session. Owner custody/recovery uses separate owner routes.
    try {
      const lease=readTemporaryLease(sessionId,getSessionDir())
      if(lease && isTemporaryLeaseExpired(lease))return false
    }catch{return false}
    const live = this.findLive(sessionId)
    if (live) return live.userId === userId
    // Fallback: read from disk
    const dir = getSessionDir()
    const fileName = sessionId.endsWith('_session.json') ? sessionId : `${sessionId}_session.json`
    const filePath = path.join(dir, fileName)
    if (!fs.existsSync(filePath)) return false
    try {
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8'))
      return raw.userId === userId
    } catch { return false }
  }

  // ─── Real trading subprocess ────────────────────────────────────────────
  private spawnTrading(live: LiveSession): void {
    // Never replace a live subprocess without proof its custody is settled.
    const existing=this.processes.get(live.fileName)
    if (existing?.pid || fs.existsSync(path.join(getSessionDir(),live.id+'.pid'))) {
      throw Error('SESSION_EXISTING_CHILD_NOT_RECONCILED')
    }

    const botDir = path.join(process.cwd(), 'src')
    // Locate ts-node: check src/node_modules first, then root node_modules (most common after npm install)
    const tsCandidates = [
      path.join(botDir, 'node_modules', '.bin', 'ts-node'),
      path.join(process.cwd(), 'node_modules', '.bin', 'ts-node'),
    ]
    const tsNodeBin = tsCandidates.find(p => fs.existsSync(p)) ?? tsCandidates[0]!
    const tsConfig  = path.join(botDir, 'tsconfig.json')
    const runner    = path.join(botDir, 'sessionRunner.ts')

    // Only transpile at runtime: the build/QA type checks run separately.
    // This preserves the trading engine, signals, journals and routing while
    // avoiding ts-node's per-session TypeScript type-checker memory footprint.
    const args = [
      '--transpile-only',
      '--project', tsConfig,
      runner,
      '--session-file', live.fileName,
      '--strategy', live.strategy,
    ]
    if (live.lap > 0) {
      args.push('--lap', String(live.lap))
    }

    const proc = spawn(tsNodeBin, args, {
      cwd: process.cwd(),
      env: {...buildSubprocessEnv(live.userId),BOT_START_GATE:'1'} as unknown as NodeJS.ProcessEnv,
      stdio: ['pipe', 'pipe', 'pipe'],
    })

    // Readiness is the child's post-reconciliation BOT_EVENT, not OS spawn.
    let childReady = false
    let readinessTimedOut = false
    const startupTimeout = setTimeout(() => {
      if (childReady) return
      readinessTimedOut = true
      this.events.emit(live.id, {
        kind: 'error',
        data: { message: 'SESSION_CHILD_READINESS_TIMEOUT: startup checks did not complete within 45 seconds', sessionId: live.id },
        ts: Date.now(),
      })
      try { proc.kill('SIGKILL') } catch { /* already exited */ }
    }, 45_000)
    proc.on('exit', () => clearTimeout(startupTimeout))

    // Prevent unhandled 'error' events (e.g. ENOENT when ts-node is missing)
    // from crashing the server process.
    proc.on('error', (err) => {
      clearTimeout(startupTimeout)
      this.markInterrupted(live.id)
      this.processes.delete(live.fileName)
      this.removePidFile(live.fileName,proc.pid)
      if (live.status === 'starting' || live.status === 'running' || live.status === 'paused') {
        const errMsg = err.message.includes('ENOENT')
          ? 'Trading engine not found — run: npm install (in root and src/ directories).'
          : `Failed to start trading process: ${err.message}`
        this.events.emit(live.id, {
          kind: 'error',
          data: { message: errMsg, sessionId: live.id },
          ts: Date.now(),
        })
        live.status = 'error'
        live.tradingFlag.value = false
        this.events.emit(live.id, {
          kind: 'status',
          data: { status: 'error', sessionId: live.id },
          ts: Date.now(),
        })
      }
      process.stderr.write(`[Session ${live.id}] Subprocess error: ${err.message}\n`)
    })

    this.processes.set(live.fileName, proc)
    try {
      if (!proc.pid || !proc.stdin) throw Error('SESSION_CHILD_START_FAILED')
      // Only release the child to network work AFTER PID file+directory fsync.
      this.writePidFile(live.fileName,proc.pid)
      proc.stdin.on('error',(error)=>{
        process.stderr.write('[Session '+live.id+'] startup gate error: '+error.message+'\n')
        try { this.markInterrupted(live.id) } catch { /* halt safely */ }
        try { proc.kill('SIGKILL') } catch { /* exited */ }
      })
      proc.stdin.end('START\n')
    } catch(error) {
      try { proc.kill('SIGKILL') } catch { /* exited */ }
      try { this.markInterrupted(live.id) } catch { /* halt safely */ }
      this.processes.delete(live.fileName)
      throw error
    }

    // Buffer for incomplete lines
    let lineBuffer = ''
    proc.stdout?.on('data', (chunk: Buffer) => {
      lineBuffer += chunk.toString()
      const lines = lineBuffer.split('\n')
      lineBuffer = lines.pop() ?? ''
      for (const line of lines) {
        if (!line.startsWith('BOT_EVENT:')) continue
        try {
          const ev = JSON.parse(line.slice('BOT_EVENT:'.length))
          if (ev.kind === 'status' && ev.data?.status === 'running') {
            childReady = true
            clearTimeout(startupTimeout)
          }
          this.applyBotEvent(live, ev)
        } catch (e) {
          process.stderr.write(`[Session ${live.id}] Malformed event: ${line.slice(0, 200)}\n`)
        }
      }
    })

    proc.stderr?.on('data', (chunk: Buffer) => {
      process.stderr.write(`[Session ${live.id}] ${chunk.toString()}`)
    })

    proc.on('exit', (code) => {
      this.processes.delete(live.fileName)
      this.removePidFile(live.fileName,proc.pid)
      if (live.status === 'starting' || live.status === 'running' || live.status === 'paused' || live.status === 'stopping') {
        if (code !== 0 || !childReady || readinessTimedOut) {
          this.markInterrupted(live.id)
          // A zero exit without the authoritative readiness acknowledgment
          // cannot be interpreted as a completed funded session.
          const reason = !childReady
            ? (readinessTimedOut ? 'Worker readiness timed out' : 'Worker exited before readiness confirmation')
            : `Trading process exited unexpectedly (code ${code})`
          this.events.emit(live.id, {
            kind: 'error',
            data: { message: reason + '. Reconcile session journals and balances before resuming.', sessionId: live.id },
            ts: Date.now(),
          })
          live.status = 'error'
          live.tradingFlag.value = false
          this.events.emit(live.id, {
            kind: 'status',
            data: { status: 'error', sessionId: live.id },
            ts: Date.now(),
          })
        } else {
          // The archived wallet's own timestamp starts its 12-hour window.
          // Completing a whole session does not start a second timer.
          live.status = 'completed'
          live.tradingFlag.value = false
          this.events.emit(live.id, {
            kind: 'status',
            data: { status: 'completed', sessionId: live.id },
            ts: Date.now(),
          })
        }
      }
    })
  }

  private applyBotEvent(live: LiveSession, ev: any): void {
    switch (ev.kind) {
      case 'status': {
        const s: string = ev.data?.status ?? ''
        if (s === 'paused') {
          live.status = 'paused'
          live.pauseFlag.value = true
        } else if (s === 'running' || s === 'selling') {
          live.status = 'running'
          live.pauseFlag.value = false
        } else if (s === 'stopping') {
          live.status = 'stopping'
          live.tradingFlag.value = false
        } else if (s === 'completed') {
          live.status = 'completed'
          live.tradingFlag.value = false
        } else if (s === 'error') {
          live.status = 'error'
          live.tradingFlag.value = false
        }
        // The clock follows actual worker readiness / pause / final settlement,
        // never the last buy or sell transaction.
        if (['running','selling','paused','completed','error'].includes(s)) {
          try { setSessionUiClockRunning(live.id,getSessionDir(),s==='running'||s==='selling') }
          catch (error) { console.warn('SESSION_UI_CLOCK_STATUS '+String(error)) }
        }
        this.events.emit(live.id, { kind: 'status', data: { status: s as SessionStatus, sessionId: live.id }, ts: ev.ts ?? Date.now() })
        break
      }
      case 'swap': {
        const swap = ev.data ?? {}
        if (swap.type === 'buy') {
          live.buys++
          live.totalVolumeSol += parseFloat(swap.amount) || 0
        } else {
          live.sells++
        }
        this.events.emit(live.id, { kind: 'swap', data: { ...swap, sessionId: live.id }, ts: ev.ts ?? Date.now() })
        break
      }
      case 'lap': {
        if (ev.data?.lap) live.lap = ev.data.lap
        if (Number.isSafeInteger(ev.data?.lap) && Number.isFinite(ev.data?.totalSolCollected) &&
            Number.isFinite(ev.data?.totalTokensCollected)) {
          try { completeSessionUiLap(live.id,getSessionDir(),{
            lap:ev.data.lap,totalSolCollected:ev.data.totalSolCollected,
            totalTokensCollected:ev.data.totalTokensCollected,ts:ev.ts??Date.now(),
          }) } catch(error) { console.warn('SESSION_UI_LAP '+String(error)) }
        }
        this.events.emit(live.id, { kind: 'lap', data: { ...ev.data, sessionId: live.id }, ts: ev.ts ?? Date.now() })
        break
      }
      case 'progress': {
        if (Number.isSafeInteger(ev.data?.lap) &&
            ['trading','collecting'].includes(ev.data?.stage)) {
          try { updateSessionUiProgress(live.id,getSessionDir(),{
            lap:ev.data.lap,stage:ev.data.stage,
          }) } catch(error) { console.warn('SESSION_UI_PROGRESS '+String(error)) }
          this.events.emit(live.id,{kind:'progress',
            data:{lap:ev.data.lap,stage:ev.data.stage,sessionId:live.id},ts:ev.ts??Date.now()})
        }
        break
      }
      case 'funding': {
        const data = ev.data
        if (data && ['refilled','admin_low','limit','verifying'].includes(data.kind) &&
            Number.isSafeInteger(data.wallet) && typeof data.message === 'string') {
          this.events.emit(live.id, {
            kind: 'funding', data: { ...data, sessionId: live.id }, ts: ev.ts ?? Date.now(),
          })
        }
        break
      }
      case 'error': {
        this.events.emit(live.id, { kind: 'error', data: { ...ev.data, sessionId: live.id }, ts: ev.ts ?? Date.now() })
        break
      }
      default: {
        // Unknown event kinds — log for debugging
        process.stderr.write(`[Session ${live.id}] Unknown bot event kind: ${ev.kind}\n`)
      }
    }
  }
}

// Timestamp formatter (matches bot's format)
function formatTimestamp(date: Date): string {
  const pad = (n: number) => n.toString().padStart(2, '0')
  const m = pad(date.getMonth() + 1)
  const d = pad(date.getDate())
  const y = date.getFullYear()
  const h = date.getHours() % 12 || 12
  const min = pad(date.getMinutes())
  const sec = pad(date.getSeconds())
  const ampm = date.getHours() >= 12 ? 'pm' : 'am'
  return `${m}.${d}.${y}_${pad(h)}.${min}.${sec}${ampm}`
}

// ─── Process-wide singleton ─────────────────────────────────────────────
// Next.js compiles route handlers into separate module bundles. A module-local
// singleton can construct two independent managers in ONE Node process:
// /api/sessions creates an idle session in one instance, while
// /api/sessions/:id reports it "completed" through the other. Worse, a second
// constructor may treat the first manager's live PID as an orphan.
// Sharing the same manager across bundles prevents that within this process.
// The existing durable PID/interruption fences still own restart safety.
const runtime = globalThis as typeof globalThis & {
  __solanaBotSessionManager?: SessionManager
}
export function getSessionManager(): SessionManager {
  if (!runtime.__solanaBotSessionManager) {
    runtime.__solanaBotSessionManager = new SessionManager()
  }
  return runtime.__solanaBotSessionManager
}

export type { SessionManager }

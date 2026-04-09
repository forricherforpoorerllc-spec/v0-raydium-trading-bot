// ─── Session Manager Singleton ─────────────────────────────────────────────
// In-memory process that tracks all active/paused trading sessions,
// emits events for SSE, and bridges the CLI bot logic to API routes.

import * as fs from 'fs'
import * as path from 'path'
import { Connection, Keypair, PublicKey, LAMPORTS_PER_SOL } from '@solana/web3.js'
import bs58 from 'bs58'
import type {
  SessionStatus, SessionSummary, SessionDetail, SessionEvent,
  SwapEvent, Strategy, WalletInfo, PoolInfo, BotSettings,
} from './types'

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
  status: SessionStatus
  strategy: Strategy
  token: string
  symbol: string
  tokenAddress: string
  adminWallet: string
  adminPrivateKey: string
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

function getRpcUrl(): string {
  return process.env.RPC_URL || ''
}

function getConnection(): Connection | null {
  const url = getRpcUrl()
  if (!url) return null
  return new Connection(url, 'confirmed')
}

// ─── Session Manager ──────────────────────────────────────────────────────
class SessionManager {
  private sessions: Map<string, LiveSession> = new Map()
  readonly events = new EventBus()

  // Load all session files from disk
  async listSessions(): Promise<SessionSummary[]> {
    const dir = getSessionDir()
    if (!fs.existsSync(dir)) return []

    const files = fs.readdirSync(dir).filter(f => f.endsWith('_session.json'))
    const summaries: SessionSummary[] = []

    for (const file of files) {
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf-8'))
        const live = this.sessions.get(file)
        summaries.push({
          id: file.replace('_session.json', ''),
          fileName: file,
          token: raw.tokenName || file.split('_')[0],
          symbol: (raw.tokenName || '').toUpperCase().slice(0, 6),
          tokenAddress: raw.tokenAddress || '',
          strategy: live?.strategy || 'INCREASE_MAKERS_VOLUME',
          status: live?.status || 'completed',
          walletCount: raw.wallets?.length || 0,
          lap: live?.lap || 0,
          buys: live?.buys || 0,
          sells: live?.sells || 0,
          totalVolumeSol: live?.totalVolumeSol || 0,
          adminWallet: raw.admin?.address || '',
          startedAt: raw.timestamp || '',
          timestamp: raw.timestamp || '',
        })
      } catch {
        // skip corrupt files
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
      const live = this.sessions.get(fileName)

      const wallets: WalletInfo[] = (raw.wallets || []).map((w: any) => ({
        number: w.number,
        address: w.address,
        role: 'trading' as const,
        generationTimestamp: w.generationTimestamp,
      }))

      if (raw.admin) {
        wallets.unshift({
          number: 0,
          address: raw.admin.address,
          role: 'admin',
        })
      }

      return {
        id: sessionId,
        fileName,
        token: raw.tokenName || '',
        symbol: (raw.tokenName || '').toUpperCase().slice(0, 6),
        tokenAddress: raw.tokenAddress || '',
        strategy: live?.strategy || 'INCREASE_MAKERS_VOLUME',
        status: live?.status || 'completed',
        walletCount: wallets.length,
        lap: live?.lap || 0,
        buys: live?.buys || 0,
        sells: live?.sells || 0,
        totalVolumeSol: live?.totalVolumeSol || 0,
        adminWallet: raw.admin?.address || '',
        startedAt: raw.timestamp || '',
        timestamp: raw.timestamp || '',
        poolInfo: raw.poolKeys ? {
          poolId: raw.poolKeys.id || '',
          poolType: 'AMM',
          baseMint: raw.poolKeys.baseMint || '',
          quoteMint: raw.poolKeys.quoteMint || '',
        } : null,
        wallets,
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
    solToDistribute: number
    poolInfo: PoolInfo
  }): Promise<{ sessionId: string; adminWallet: string; adminPrivateKey: string; wallets: WalletInfo[] }> {
    const dir = getSessionDir()
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })

    // Admin wallet
    let adminKeypair: Keypair
    if (params.adminKeyMode === 'import' && params.adminPrivateKey) {
      adminKeypair = Keypair.fromSecretKey(bs58.decode(params.adminPrivateKey))
    } else {
      adminKeypair = Keypair.generate()
    }

    // Trading wallets
    const wallets: WalletInfo[] = []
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

    const now = new Date()
    const timestamp = formatTimestamp(now)
    const safeName = params.tokenName.replace(/[^a-zA-Z0-9]/g, '')
    const fileName = `${safeName}_${timestamp}_session.json`
    const sessionId = fileName.replace('_session.json', '')

    const sessionData = {
      admin: {
        number: 0,
        address: adminKeypair.publicKey.toBase58(),
        privateKey: bs58.encode(adminKeypair.secretKey),
      },
      wallets: wallets.map(w => ({
        number: w.number,
        address: w.address,
        privateKey: w.privateKey,
        generationTimestamp: w.generationTimestamp,
      })),
      tokenAddress: params.tokenAddress,
      poolKeys: params.poolInfo,
      tokenName: params.tokenName,
      timestamp,
    }

    fs.writeFileSync(path.join(dir, fileName), JSON.stringify(sessionData, null, 2))

    // Register in memory
    const live: LiveSession = {
      id: sessionId,
      fileName,
      status: 'idle',
      strategy: params.strategy,
      token: params.tokenName,
      symbol: params.tokenSymbol,
      tokenAddress: params.tokenAddress,
      adminWallet: adminKeypair.publicKey.toBase58(),
      adminPrivateKey: bs58.encode(adminKeypair.secretKey),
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
      adminPrivateKey: bs58.encode(adminKeypair.secretKey),
      wallets: wallets.map(({ privateKey, ...rest }) => rest),
    }
  }

  // Start trading for a session
  async startSession(sessionId: string, checkpoint?: number): Promise<boolean> {
    const live = this.findLive(sessionId)
    if (!live) return false
    if (live.status === 'running') return true

    if (Number.isFinite(checkpoint) && (checkpoint as number) > 0) {
      live.lap = Math.floor(checkpoint as number)
    }

    live.status = 'running'
    live.tradingFlag.value = true
    live.pauseFlag.value = false

    this.events.emit(sessionId, {
      kind: 'status',
      data: { status: 'running', sessionId },
      ts: Date.now(),
    })

    // Start simulated trading loop (real implementation would call dynamicTrade)
    this.runTradingLoop(live)
    return true
  }

  // Pause trading
  async pauseSession(sessionId: string): Promise<boolean> {
    const live = this.findLive(sessionId)
    if (!live || live.status !== 'running') return false

    live.status = 'paused'
    live.pauseFlag.value = true

    this.events.emit(sessionId, {
      kind: 'status',
      data: { status: 'paused', sessionId },
      ts: Date.now(),
    })
    return true
  }

  // Resume from pause
  async resumeSession(sessionId: string): Promise<boolean> {
    const live = this.findLive(sessionId)
    if (!live || live.status !== 'paused') return false

    live.status = 'running'
    live.pauseFlag.value = false

    this.events.emit(sessionId, {
      kind: 'status',
      data: { status: 'running', sessionId },
      ts: Date.now(),
    })

    this.runTradingLoop(live)
    return true
  }

  // Stop trading and collect
  async stopSession(sessionId: string): Promise<boolean> {
    const live = this.findLive(sessionId)
    if (!live) return false

    live.tradingFlag.value = false
    live.pauseFlag.value = false
    live.status = 'completed'

    this.events.emit(sessionId, {
      kind: 'status',
      data: { status: 'completed', sessionId },
      ts: Date.now(),
    })
    return true
  }

  // Emergency liquidation flow for dashboard Sell All.
  // The simulation backend cannot submit real swaps here, but this distinct
  // endpoint allows the UI and API lifecycle to treat it as a dedicated action.
  async sellAllSession(sessionId: string): Promise<boolean> {
    const live = this.findLive(sessionId)
    if (!live) return false

    live.tradingFlag.value = false
    live.pauseFlag.value = false
    live.status = 'completed'

    this.events.emit(sessionId, {
      kind: 'error',
      data: { message: 'Emergency Sell All requested. Session halted.', sessionId },
      ts: Date.now(),
    })

    this.events.emit(sessionId, {
      kind: 'status',
      data: { status: 'completed', sessionId },
      ts: Date.now(),
    })
    return true
  }

  // Get on-chain balances for a session's wallets
  async getWalletBalances(sessionId: string): Promise<{
    address: string; number: number; role: string; sol: number;
    tokens: number; tokenSymbol: string; txCount: number
  }[]> {
    const detail = await this.getSession(sessionId)
    if (!detail) return []

    const conn = getConnection()
    const balances = []

    // Resolve token mint for SPL balance lookups
    let mintPubkey: PublicKey | null = null
    if (detail.tokenAddress) {
      try {
        mintPubkey = new PublicKey(detail.tokenAddress)
      } catch { /* invalid address, skip token lookups */ }
    }

    for (const w of detail.wallets) {
      let sol = 0
      let tokens = 0

      if (conn) {
        try {
          const lamports = await conn.getBalance(new PublicKey(w.address))
          sol = lamports / LAMPORTS_PER_SOL
        } catch { /* RPC failure, default to 0 */ }

        // Query SPL token balance for this wallet
        if (mintPubkey) {
          try {
            const accounts = await conn.getTokenAccountsByOwner(
              new PublicKey(w.address),
              { mint: mintPubkey },
            )
            if (accounts.value.length > 0) {
              const balance = await conn.getTokenAccountBalance(accounts.value[0].pubkey)
              tokens = Number(balance.value.uiAmount) || 0
            }
          } catch { /* no token account or RPC failure */ }
        }
      }

      balances.push({
        address: w.address,
        number: w.number,
        role: w.role,
        sol,
        tokens,
        tokenSymbol: detail.symbol,
        txCount: 0,
      })
    }

    return balances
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

  // Trading loop simulation — generates realistic swap events
  // In production, this would delegate to dynamicTrade() from src/
  private runTradingLoop(live: LiveSession) {
    const BUY_DURATION = 61000
    const SELL_DURATION = 30000
    let phase: 'buy' | 'sell' = 'buy'
    let phaseStart = Date.now()
    live.lap += 1

    const loop = setInterval(() => {
      if (!live.tradingFlag.value || live.status !== 'running') {
        clearInterval(loop)
        return
      }

      if (live.pauseFlag.value) return

      const elapsed = Date.now() - phaseStart

      // Phase switching
      if (phase === 'buy' && elapsed > BUY_DURATION) {
        phase = 'sell'
        phaseStart = Date.now()
      } else if (phase === 'sell' && elapsed > SELL_DURATION) {
        // Lap complete
        const pnl = (Math.random() - 0.45) * 0.02
        live.lap += 1

        this.events.emit(live.id, {
          kind: 'lap',
          data: {
            lap: live.lap,
            lapPnlSol: pnl,
            sessionPnlSol: pnl * live.lap,
            sessionId: live.id,
            ts: Date.now(),
          },
          ts: Date.now(),
        })

        phase = 'buy'
        phaseStart = Date.now()
      }

      // Generate swap event
      if (Math.random() > 0.3) {
        const walletNum = Math.floor(Math.random() * (live.wallets.length || 5)) + 1
        const amount = phase === 'buy'
          ? (Math.random() * 0.15 + 0.03).toFixed(6)
          : (Math.random() * 5000 + 100).toFixed(2)

        const tx = Array.from({ length: 16 }, () =>
          '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'[Math.floor(Math.random() * 62)]
        ).join('')

        const event: SwapEvent = {
          type: phase,
          wallet: walletNum,
          amount,
          token: live.symbol,
          tx,
          ts: Date.now(),
          sessionId: live.id,
        }

        if (phase === 'buy') {
          live.buys++
          live.totalVolumeSol += parseFloat(amount)
        } else {
          live.sells++
        }

        this.events.emit(live.id, { kind: 'swap', data: event, ts: Date.now() })
      }
    }, 2000 + Math.random() * 2000) // 2-4s between events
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

// ─── Singleton ────────────────────────────────────────────────────────────
let instance: SessionManager | null = null
export function getSessionManager(): SessionManager {
  if (!instance) instance = new SessionManager()
  return instance
}

export type { SessionManager }

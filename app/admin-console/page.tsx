'use client'

import {FreeToolsAnalyticsPanel} from "@/components/marketing/FreeToolsAnalyticsPanel"

import { useState, useEffect, useCallback, useRef } from 'react'

// ── Types ─────────────────────────────────────────────────────────────────────

interface UserRow {
  safeId: string
  userId: string
  sessionCount: number
  walletCount: number
  lastActivity: string | null
}

interface WalletRow {
  sessionId: string
  userId: string
  lap: number
  role: 'admin' | 'trading' | 'pending' // customer funding and pending issued keys are never platform-owner keys
  publicKey: string
  tokenAddress: string
  createdAt: string
  solBalance: number
  _selected?: boolean
  temporaryRecovery?: {
    temporarySession:boolean;expiresAt:string|null;expired:boolean;
    origin:string;recoveryCandidate:boolean;transferAuthorized:boolean
  }
  automaticRecoveryReceipt?:{signature:string;finalizedAt:string|null;recoveredLamports:number;destination:string}|null
  ownerRecoveryReview?: {
    status: 'not_applicable' | 'active_or_interrupted' | 'not_archived' |
      'archival_date_unverified' | 'under_12_hours' | 'review_due'
    archivedAt: string | null
    reviewDueAt: string | null
    reviewDue: boolean
    automaticPayeeTransferAuthorized: false
  }
}

// ── Auth gate ─────────────────────────────────────────────────────────────────

function useOwnerToken() {
  const [token, setToken] = useState<string | null>(null)
  useEffect(() => {
    const stored = sessionStorage.getItem('_adm')
    if (stored) setToken(stored)
  }, [])
  const save = (t: string) => { sessionStorage.setItem('_adm', t); setToken(t) }
  const clear = () => { sessionStorage.removeItem('_adm'); setToken(null) }
  return { token, save, clear }
}

function LoginForm({ onLogin }: { onLogin: (t: string) => void }) {
  const [input, setInput] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/admin/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: input }),
      })
      const json = await res.json()
      if (json.ok) {
        onLogin(input)
      } else {
        setError('Access denied.')
        setInput('')
      }
    } catch {
      setError('Network error.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-[#0a0b0e] flex items-center justify-center">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 p-8 bg-[#111318] border border-white/10 rounded-xl">
        <h1 className="text-white font-semibold text-lg tracking-tight">Owner Access</h1>
        <input
          type="password"
          autoFocus
          autoComplete="off"
          value={input}
          onChange={e => setInput(e.target.value)}
          placeholder="Access token"
          className="w-full bg-[#1a1c24] border border-white/10 rounded-lg px-4 py-2.5 text-white text-sm focus:outline-none focus:border-emerald-500/60"
        />
        {error && <p className="text-red-400 text-xs">{error}</p>}
        <button
          type="submit"
          disabled={loading || !input}
          className="w-full bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-black font-semibold text-sm py-2.5 rounded-lg transition-colors"
        >
          {loading ? 'Verifying…' : 'Enter'}
        </button>
      </form>
    </div>
  )
}

// ── Main console ──────────────────────────────────────────────────────────────

export default function OwnerConsolePage() {
  const { token, save, clear } = useOwnerToken()

  if (!token) return <LoginForm onLogin={save} />
  return <OwnerConsole token={token} onLogout={clear} />
}

function OwnerConsole({ token, onLogout }: { token: string; onLogout: () => void }) {
  const headers = { 'x-owner-token': token }

  const [monitor, setMonitor] = useState<null | {
    enabled: boolean; configured: boolean;
    autoSweepEnabled: boolean; custodyTransfersEnabled: boolean; transfersActive: boolean;
    status: null | { state: string; lastSuccessAt: string | null; stale: boolean; report: null | Record<string, number>; sweep: null | { walletsSwept: number; walletsFailed: number; txCount: number; totalSweptSol: number } }
  }>(null)
  const [monitorError, setMonitorError] = useState(false)
  useEffect(() => {
    let alive = true
    let timer: ReturnType<typeof setTimeout>
    let controller: AbortController
    const load = async () => {
      controller = new AbortController()
      try {
        const res = await fetch('/api/admin/recovery-status', {
          headers: { 'x-owner-token': token }, cache: 'no-store', signal: controller.signal,
        })
        if (res.status === 401) { if (alive) onLogout(); return }
        const json = await res.json()
        if (!res.ok || !json.ok) throw Error('Recovery monitor unavailable')
        if (alive) { setMonitor(json); setMonitorError(false) }
      } catch { if (alive) setMonitorError(true) }
      finally { if (alive) timer = setTimeout(load, 60000) }
    }
    void load()
    return () => { alive = false; clearTimeout(timer); controller?.abort() }
  }, [token])

  // ── Users list ────────────────────────────────────────────────────────────
  const [users, setUsers] = useState<UserRow[]>([])
  const [usersLoading, setUsersLoading] = useState(false)
  const [inventoryError, setInventoryError] = useState<string | null>(null)
  const [selectedUser, setSelectedUser] = useState<UserRow | null>(null)

  const loadUsers = useCallback(async () => {
    setUsersLoading(true)
    setInventoryError(null)
    try {
      const res = await fetch('/api/admin/users', { headers })
      if (res.status === 401) { onLogout(); return }
      const json = await res.json()
      if (json.ok) setUsers(json.data)
      else setInventoryError(json.error || 'Unable to verify owner inventory')
    } catch {
      setInventoryError('Owner inventory could not be loaded; retry the verified API.')
    } finally {
      setUsersLoading(false)
    }
  }, [token])

  useEffect(() => { loadUsers() }, [loadUsers])

  // ── Wallet list ───────────────────────────────────────────────────────────
  const [wallets, setWallets] = useState<WalletRow[]>([])
  const [walletsLoading, setWalletsLoading] = useState(false)
  const [sessionFilter, setSessionFilter] = useState<string>('all')
  const [availableSessions, setAvailableSessions] = useState<string[]>([])
  const walletRequestId = useRef(0)
  const [checkingBalances, setCheckingBalances] = useState(false)

  const loadWallets = useCallback(async (user: UserRow, session = 'all') => {
    const requestId = ++walletRequestId.current
    setWalletsLoading(true)
    setInventoryError(null)
    setWallets([])
    try {
      const qs = session !== 'all'
        ? `?userId=${user.safeId}&sessionId=${encodeURIComponent(session)}`
        : `?userId=${user.safeId}`
      const res = await fetch(`/api/admin/wallets${qs}`, { headers })
      if (res.status === 401) { onLogout(); return }
      const json = await res.json()
      if (requestId !== walletRequestId.current) return
      if (json.ok) {
        const verified = json.data as WalletRow[]
        setWallets(verified.map(w => ({ ...w, _selected: false })))
        if (session === 'all') setAvailableSessions([...new Set(verified.map(w => w.sessionId))])
      } else setInventoryError(json.error || 'Wallet balances could not be verified')
    } catch {
      if (requestId === walletRequestId.current)
        setInventoryError('Wallet RPC check failed; balances are unknown, not zero.')
    } finally {
      if (requestId === walletRequestId.current) setWalletsLoading(false)
    }
  }, [token])

  function selectUser(user: UserRow) {
    setSelectedUser(user)
    setSessionFilter('all')
    setAvailableSessions([])
    setDestination('')
    setSweepResult(null)
    loadWallets(user, 'all')
  }

  // ── Selection ─────────────────────────────────────────────────────────────
  // Session-admin keys are excluded from the owner trading-wallet sweep API.
  const selectableWallets = wallets.filter(w => w.role === 'trading')
  const allSelected = selectableWallets.length > 0 && selectableWallets.every(w => w._selected)
  const someSelected = selectableWallets.some(w => w._selected)

  function toggleAll() {
    setWallets(ws => ws.map(w => w.role === 'trading' ? ({ ...w, _selected: !allSelected }) : w))
  }
  function toggleWallet(pk: string) {
    setWallets(ws => ws.map(w => w.role === 'trading' && w.publicKey === pk ? { ...w, _selected: !w._selected } : w))
  }

  // ── Session filter list ───────────────────────────────────────────────────
  const sessions = ['all', ...availableSessions]

  function applySessionFilter(s: string) {
    setSessionFilter(s)
    if (selectedUser) loadWallets(selectedUser, s)
  }

  // ── Check balances (refresh) ──────────────────────────────────────────────
  async function refreshBalances() {
    if (!selectedUser) return
    setCheckingBalances(true)
    await loadWallets(selectedUser, sessionFilter)
    setCheckingBalances(false)
  }

  // ── Sweep ─────────────────────────────────────────────────────────────────
  const [destination, setDestination] = useState('')
  const [sweeping, setSweeping] = useState(false)
  const [sweepResult, setSweepResult] = useState<null | { ok: boolean; data?: any; error?: string }>(null)

  async function executeSweep() {
    if (!selectedUser || !destination) return
    const selected = selectableWallets.filter(w => w._selected)
    if (selected.length === 0) return
    // Backend enforces a single explicit stopped session per transfer.
    const selectedSessions = [...new Set(selected.map(w => w.sessionId))]
    if (selectedSessions.length !== 1 || !selectedSessions[0]) {
      setSweepResult({ok:false,error:'Choose wallets from one session at a time before sweeping.'})
      return
    }

    const confirmed = window.confirm(
      `Sweep ${selected.length} wallet${selected.length > 1 ? 's' : ''} → ${destination.slice(0, 12)}…?\n\nThis cannot be undone.`
    )
    if (!confirmed) return

    setSweeping(true)
    setSweepResult(null)
    try {
      const body: Record<string, any> = {
        userId: selectedUser.safeId,
        sessionId: selectedSessions[0],
        destination,
        publicKeys: selected.map(w => w.publicKey),
      }

      const res = await fetch('/api/admin/sweep', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (res.status === 401) { onLogout(); return }
      const json = await res.json()
      setSweepResult(json)
      if (json.ok) {
        await loadWallets(selectedUser, sessionFilter)
      }
    } catch (error: any) {
      setSweepResult({ok:false,error:error?.message || 'Unable to verify transfer. Check balances before retrying.'})
    } finally {
      setSweeping(false)
    }
  }

  // ── Non-zero balance totals ───────────────────────────────────────────────
  const totalSOL = wallets.reduce((s, w) => s + w.solBalance, 0)
  const nonEmpty = wallets.filter(w => w.solBalance > 0).length
  const reviewDueCount = wallets.filter(w => w.temporaryRecovery?.temporarySession
    ? w.temporaryRecovery.recoveryCandidate : w.ownerRecoveryReview?.reviewDue).length
  const selectedSOL = selectableWallets.filter(w => w._selected).reduce((s, w) => s + w.solBalance, 0)

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen bg-[#0a0b0e] text-white font-mono text-sm">
      {/* Header */}
      <div className="border-b border-white/10 px-6 py-3 flex items-center justify-between">
        <span className="text-emerald-400 font-semibold tracking-widest text-xs uppercase">Owner Console</span>
        <div className="flex items-center gap-3"><FreeToolsAnalyticsPanel token={token}/><button onClick={onLogout} className="text-white/30 hover:text-white/70 text-xs transition-colors">
          Sign out
        </button></div>
      </div>

      <div className="flex h-[calc(100vh-49px)]">
        {/* Users panel */}
        <aside className="w-72 border-r border-white/10 flex flex-col">
          <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
            <span className="text-white/50 text-xs uppercase tracking-wider">Recovery accounts</span>
            <button onClick={loadUsers} className="text-white/30 hover:text-emerald-400 text-xs transition-colors">
              {usersLoading ? '…' : '↻'}
            </button>
          </div>
          <div className="flex-1 overflow-y-auto">
            {usersLoading && (
              <p className="text-white/30 text-xs px-4 py-3">Loading…</p>
            )}
            {!usersLoading && users.length === 0 && (
              <p className="text-white/30 text-xs px-4 py-3">No recovery data found.</p>
            )}
            {users.map(u => (
              <button
                key={u.safeId}
                onClick={() => selectUser(u)}
                className={`w-full text-left px-4 py-3 border-b border-white/5 hover:bg-white/5 transition-colors ${selectedUser?.safeId === u.safeId ? 'bg-white/5 border-l-2 border-l-emerald-500' : ''}`}
              >
                <div className="text-white/80 text-xs truncate">{u.userId.slice(0, 20)}…</div>
                <div className="text-white/30 text-[10px] mt-0.5">
                  {u.sessionCount} session{u.sessionCount !== 1 ? 's' : ''} · {u.walletCount} wallets
                </div>
                {u.lastActivity && (
                  <div className="text-white/20 text-[10px]">{new Date(u.lastActivity).toLocaleDateString()}</div>
                )}
              </button>
            ))}
          </div>
        </aside>

        {/* Main panel */}
        <main className="flex-1 flex flex-col min-w-0">
          <div className="px-4 py-3 border-b border-white/10 text-xs space-y-1" aria-live="polite">
            <div className="font-semibold text-white/80">12-hour archived-wallet recovery</div>
            <div className={monitor?.transfersActive ? 'text-emerald-400' : 'text-amber-300'}>
              Archived-wallet automatic transfers: {monitorError ? 'unavailable' : !monitor ? 'checking…' : monitor.transfersActive ? 'enabled' : 'not active — check scheduled transfer configuration'}
            </div>
            {monitorError ? <div className="text-red-300">Status unavailable — check service logs.</div> :
              !monitor ? <div className="text-white/50">Loading status…</div> :
              !monitor.enabled || !monitor.configured ? <div className="text-amber-300">Scheduler not enabled or configured.</div> :
              !monitor.status ? <div className="text-white/50">Waiting for first completed inspection.</div> :
              <>
                <div className={monitor.status.stale || monitor.status.state === 'failed' || monitor.status.state === 'incomplete' ? 'text-amber-300' : 'text-emerald-400'}>
                  {monitor.status.state}{monitor.status.stale ? ' · inspection overdue' : ''}
                  {monitor.status.lastSuccessAt ? ' · last success: ' + new Date(monitor.status.lastSuccessAt).toLocaleString() : ''}
                </div>
                {monitor.status.report && <div className="text-white/60">
                  Due: {monitor.status.report.due} · Authorized: {monitor.status.report.authorizedDue} · Authorized funded: {monitor.status.report.authorizedFunded} · Checked: {monitor.status.report.checked} · Other assets: {monitor.status.report.funded} · Empty: {monitor.status.report.empty} · Unknown: {monitor.status.report.unknown} · Interrupted reconciled: {monitor.status.report.interruptionsReconciled} · Blocked: {monitor.status.report.interruptionsBlocked}
                </div>}
                {monitor.status.sweep && <div className="text-white/70">
                  Custody transfers: {monitor.status.sweep.walletsSwept} wallets · {monitor.status.sweep.totalSweptSol.toFixed(6)} SOL · {monitor.status.sweep.txCount} signatures · {monitor.status.sweep.walletsFailed} failures
                </div>}
              </>}
          </div>
          {!selectedUser ? (
            <div className="flex-1 flex items-center justify-center text-white/20 text-xs">
              Select a user to inspect owner recovery records
            </div>
          ) : (
            <>
              {/* Toolbar */}
              <div className="px-4 py-3 border-b border-white/10 flex flex-wrap items-center gap-3">
                {/* Session filter */}
                <select
                  value={sessionFilter}
                  onChange={e => applySessionFilter(e.target.value)}
                  className="bg-[#1a1c24] border border-white/10 rounded px-3 py-1.5 text-xs text-white focus:outline-none focus:border-emerald-500/60"
                >
                  {sessions.map(s => (
                    <option key={s} value={s}>{s === 'all' ? 'All sessions' : s.slice(0, 30)}</option>
                  ))}
                </select>

                {/* Refresh balances */}
                <button
                  onClick={refreshBalances}
                  disabled={checkingBalances || walletsLoading}
                  className="px-3 py-1.5 text-xs border border-white/10 rounded hover:border-emerald-500/40 hover:text-emerald-400 disabled:opacity-40 transition-colors"
                >
                  {checkingBalances ? 'Checking…' : '⟳ Check Balances'}
                </button>

                {/* Totals */}
                <span className="text-white/40 text-xs ml-auto">
                  {reviewDueCount} flagged for 12h archival recovery · {nonEmpty} non-empty · {totalSOL.toFixed(6)} SOL total
                </span>
              </div>

              {inventoryError && <div role="alert" className="px-4 py-2 text-xs text-red-300 bg-red-500/10 border-b border-red-500/20">{inventoryError}</div>}
              <div className="px-4 py-2 text-xs text-white/50 border-b border-white/10">
                Each customer's retired trading wallet becomes eligible 12 hours after archival. The automatic review checks every 15 minutes and transfers only authorized, eligible residuals to the separate recovery payee. Active, retained, and customer funding wallets are excluded.
              </div>
              {/* Wallet table */}
              <div className="flex-1 overflow-y-auto">
                {walletsLoading ? (
                  <p className="text-white/30 text-xs px-4 py-6">Loading wallets…</p>
                ) : wallets.length === 0 ? (
                  <p className="text-white/30 text-xs px-4 py-6">No wallets found.</p>
                ) : (
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-white/10 text-white/30 text-[10px] uppercase">
                        <th className="px-4 py-2 text-left w-8">
                          <input
                            type="checkbox"
                            checked={allSelected}
                            disabled={!selectableWallets.length}
                            onChange={toggleAll}
                            className="accent-emerald-500"
                          />
                        </th>
                        <th className="px-4 py-2 text-left">Role</th>
                        <th className="px-4 py-2 text-left">Public Key</th>
                        <th className="px-4 py-2 text-left">Session</th>
                        <th className="px-4 py-2 text-right">SOL Balance</th>
                        <th className="px-4 py-2 text-left">Owner recovery review</th>
                      </tr>
                    </thead>
                    <tbody>
                      {wallets.map(w => (
                        <tr
                          key={`${w.publicKey}-${w.lap}`}
                          className={`border-b border-white/5 hover:bg-white/3 transition-colors cursor-pointer ${w._selected ? 'bg-emerald-500/5' : ''}`}
                          onClick={() => toggleWallet(w.publicKey)}
                        >
                          <td className="px-4 py-2" onClick={e => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={!!w._selected}
                              disabled={w.role !== 'trading'}
                              title={w.role !== 'trading' ? 'Unassigned/funding wallet: available for temporary recovery review, not eligible for the old trading-only sweep' : 'Select trading wallet'}
                              onChange={() => toggleWallet(w.publicKey)}
                              className="accent-emerald-500"
                            />
                          </td>
                          <td className="px-4 py-2">
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${w.role !== 'trading' ? 'bg-amber-500/20 text-amber-400' : 'bg-blue-500/10 text-blue-400'}`}>
                              {w.role === 'admin' ? 'Customer funding wallet' : w.role === 'pending' ? 'Unassigned generated wallet' : 'Customer trading wallet'}
                            </span>
                          </td>
                          <td className="px-4 py-2">
                            <a
                              href={`https://solscan.io/account/${w.publicKey}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={e => e.stopPropagation()}
                              className="text-white/60 hover:text-emerald-400 transition-colors"
                            >
                              {w.publicKey.slice(0, 8)}…{w.publicKey.slice(-6)}
                            </a>
                          </td>
                          <td className="px-4 py-2 text-white/40 truncate max-w-[140px]">
                            {w.role==='pending' ? 'Pending session' : w.sessionId.slice(0, 18)+'…'}
                          </td>
                          <td className={`px-4 py-2 text-right font-mono ${w.solBalance > 0 ? 'text-emerald-400' : 'text-white/20'}`}>
                            {w.solBalance > 0 ? w.solBalance.toFixed(6) : '—'}
                          </td>
                          <td className="px-4 py-2 text-[11px]">
                            {w.automaticRecoveryReceipt ? (
                              <span className="text-emerald-400" title={w.automaticRecoveryReceipt.signature}>
                                Finalized recovery · {(w.automaticRecoveryReceipt.recoveredLamports/1e9).toFixed(6)} SOL · {w.automaticRecoveryReceipt.signature.slice(0,12)}…
                              </span>
                            ) : w.temporaryRecovery?.temporarySession ? (
                              <span className={w.temporaryRecovery.recoveryCandidate ? 'text-amber-400' : 'text-white/50'}>
                                {w.temporaryRecovery.recoveryCandidate
                                  ? w.temporaryRecovery.transferAuthorized
                                    ? '12h recovery eligible — automatic collection scheduled'
                                    : '12h review due — custody transfer not authorized'
                                  : w.temporaryRecovery.expired
                                    ? '12h expired — no platform-issued transfer authority'
                                    : '12h temporary use until '+(w.temporaryRecovery.expiresAt ? new Date(w.temporaryRecovery.expiresAt).toLocaleString() : 'unknown')}
                              </span>
                            ) : w.ownerRecoveryReview?.status === 'review_due' ? (
                              <span className="text-amber-400">12h archived wallet review due</span>
                            ) : w.ownerRecoveryReview?.status === 'under_12_hours' ? (
                              <span className="text-white/50">Review after {new Date(w.ownerRecoveryReview.reviewDueAt!).toLocaleString()}</span>
                            ) : w.ownerRecoveryReview?.status === 'archival_date_unverified' ? (
                              <span className="text-orange-300">Archive time unverified</span>
                            ) : w.ownerRecoveryReview?.status === 'active_or_interrupted' ? (
                              <span className="text-yellow-400">Active / interrupted — protected</span>
                            ) : w.ownerRecoveryReview?.status === 'not_applicable' ? (
                              <span className="text-white/30">Customer funding wallet — excluded</span>
                            ) : (
                              <span className="text-white/30">Not archived for review</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              {/* Existing explicit owner recovery action; separate from the 12h archived-wallet scheduler. */}
              {/* Sweep bar */}
              <div className="border-t border-white/10 px-4 py-3 space-y-3">
                <p className="text-xs text-white/40">Manual recovery transfer remains an owner action. The separate automated 12-hour archive workflow runs only for eligible retired trading wallets.</p>
                {sweepResult && (
                  <div className={`text-xs px-3 py-2 rounded ${sweepResult.ok ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'bg-red-500/10 text-red-400 border border-red-500/20'}`}>
                    {sweepResult.ok ? (
                      <>
                        ✓ Swept {sweepResult.data.totalSweptSol} SOL from {sweepResult.data.walletsSwept} wallets
                        {sweepResult.data.walletsSkipped > 0 && ` (${sweepResult.data.walletsSkipped} skipped)`}
                        {' · '}{sweepResult.data.txCount} tx{sweepResult.data.txCount !== 1 ? 's' : ''}
                      </>
                    ) : sweepResult.error}
                  </div>
                )}
                <div className="flex items-center gap-3">
                  <div className="flex-1 flex items-center gap-2">
                    <input
                      type="text"
                      value={destination}
                      onChange={e => setDestination(e.target.value)}
                      placeholder="Destination Solana address"
                      className="flex-1 bg-[#1a1c24] border border-white/10 rounded px-3 py-2 text-xs text-white placeholder-white/20 focus:outline-none focus:border-emerald-500/60 font-mono"
                    />
                  </div>
                  <span className="text-white/30 text-xs whitespace-nowrap">
                    {someSelected ? `${selectableWallets.filter(w => w._selected).length} wallets · ${selectedSOL.toFixed(6)} SOL` : 'none selected'}
                  </span>
                  <button
                    onClick={executeSweep}
                    disabled={sweeping || !someSelected || !destination}
                    className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-30 text-black font-semibold text-xs rounded transition-colors whitespace-nowrap"
                  >
                    {sweeping ? 'Sweeping…' : 'Sweep SOL'}
                  </button>
                </div>
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  )
}

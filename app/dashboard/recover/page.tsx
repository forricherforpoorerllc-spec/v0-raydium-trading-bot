"use client"

import { useState, useEffect } from "react"
import {
  RotateCcw, AlertTriangle, CheckCircle, Loader2, Info, Wallet,
  Flame, Trash2, ChevronRight, FileText, Download, XCircle, RefreshCw
} from "lucide-react"
import type { SessionSummary } from "@/lib/types"
import * as api from "@/lib/api-client"

// ─── Types ────────────────────────────────────────────────────────────────────
type RecoverAction = "close" | "resume" | "sweep"

const CHECKPOINTS = [
  { id: 1, label: "Token Discovery",    desc: "Resume from pool detection — re-scans Raydium/PumpSwap for pool keys" },
  { id: 2, label: "Admin Wallet Setup", desc: "Resume from admin wallet — skips token discovery, re-uses saved pool data" },
  { id: 3, label: "Wallet Generation",  desc: "Resume from wallet creation — admin and pool data already loaded" },
  { id: 4, label: "Wallet Funding",     desc: "Resume from SOL distribution — wallets exist but may not be funded" },
  { id: 5, label: "Token Distribution", desc: "Resume from token transfer — wallets are funded with SOL, need tokens" },
  { id: 6, label: "Close & Recover",    desc: "Burn tokens, close SPL accounts, sweep all SOL back to admin" },
]

function Section({ title, icon: Icon, sub, children }: {
  title: string; icon: React.ElementType; sub?: string; children: React.ReactNode
}) {
  return (
    <div className="rounded-lg border border-border bg-card overflow-hidden">
      <div className="px-4 py-3 border-b border-border bg-secondary/20 flex items-center gap-2">
        <Icon className="w-4 h-4 text-primary shrink-0" />
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</p>
          {sub && <p className="text-xs text-muted-foreground mt-0.5">{sub}</p>}
        </div>
      </div>
      <div className="p-4 flex flex-col gap-4">{children}</div>
    </div>
  )
}

export default function RecoverPage() {
  // Session list
  const [sessions, setSessions] = useState<SessionSummary[]>([])
  const [sessionsLoading, setSessionsLoading] = useState(true)
  const [selectedId, setSelectedId] = useState("")
  const [sessionData, setSessionData] = useState<SessionSummary | null>(null)
  const [loadError, setLoadError] = useState("")

  // Close & recover
  const [closing, setClosing] = useState(false)
  const [closeResult, setCloseResult] = useState<{
    tokensBurned: number; accountsClosed: number; solRecovered: number
  } | null>(null)
  const [closeError, setCloseError] = useState("")

  // Resume from checkpoint
  const [selectedCheckpoint, setSelectedCheckpoint] = useState(6)
  const [resumeLoading, setResumeLoading] = useState(false)
  const [resumeResult, setResumeResult] = useState<string | null>(null)

  // Sweep
  const [sweepTarget, setSweepTarget] = useState("")
  const [sweeping, setSweeping] = useState(false)
  const [sweepResult, setSweepResult] = useState<{ amount: number; txCount: number } | null>(null)
  const [sweepError, setSweepError] = useState("")

  // Load sessions list on mount
  useEffect(() => {
    api.listSessions()
      .then((res) => setSessions(res.data || []))
      .catch((e: any) => setLoadError(e.message || "Failed to load sessions"))
      .finally(() => setSessionsLoading(false))
  }, [])

  const handleSelectSession = (id: string) => {
    setSelectedId(id)
    const found = sessions.find((s) => s.id === id) || null
    setSessionData(found)
    setLoadError(found ? "" : "Session not found")
    setCloseResult(null)
    setResumeResult(null)
    setSweepResult(null)
    setCloseError("")
    setSweepError("")
  }

  const handleClose = async () => {
    if (!selectedId) return
    if (sessionData?.status === "running") {
      setCloseError("Stop the session before closing and recovering funds.")
      return
    }
    setClosing(true)
    setCloseError("")
    try {
      const res = await api.closeAndBurnSession(selectedId)
      setCloseResult(res.data)
    } catch (e: any) {
      setCloseError(e.message || "Unknown error")
    } finally {
      setClosing(false)
    }
  }

  const handleResume = async () => {
    if (!selectedId) return
    setResumeLoading(true)
    try {
      await api.startSession(selectedId, selectedCheckpoint)
      setResumeResult(`Checkpoint ${selectedCheckpoint} started: ${CHECKPOINTS[selectedCheckpoint - 1].label}.`)
    } catch (e: any) {
      setResumeResult(`Resume failed: ${e.message || "unknown error"}`)
    }
    setResumeLoading(false)
  }

  const handleSweep = async () => {
    if (!selectedId) return
    if (sessionData?.status === "running") {
      setSweepError("Stop the session before sweeping funds.")
      return
    }
    setSweeping(true)
    setSweepError("")
    try {
      const res = await api.sweepSession(selectedId, sweepTarget.trim() || undefined)
      setSweepResult({ amount: res.data.amount, txCount: res.data.txCount })
    } catch (e: any) {
      setSweepError(e.message || "Unknown error")
    } finally {
      setSweeping(false)
    }
  }

  return (
    <div className="p-4 sm:p-6 max-w-2xl flex flex-col gap-6">
      {/* Header */}
      <div>
        <h2 className="text-sm font-semibold">Recovery & Cleanup</h2>
        <p className="text-xs text-muted-foreground">
          Close sessions, burn leftover tokens, recover rent from SPL accounts, sweep SOL back to admin, or resume from a checkpoint.
        </p>
      </div>

      {/* Session selector */}
      <Section title="Select Session" icon={FileText} sub="Choose a session from disk to access recovery operations">
        <div className="flex gap-2">
          <select
            value={selectedId}
            onChange={(e) => handleSelectSession(e.target.value)}
            disabled={sessionsLoading}
            className="flex-1 bg-input border border-border rounded-md px-3 py-2.5 text-sm font-mono focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/30 transition-colors disabled:opacity-50"
          >
            <option value="">{sessionsLoading ? "Loading sessions..." : sessions.length === 0 ? "No sessions found" : "Select a session..."}</option>
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.token || s.id} — {s.walletCount} wallets — {s.status}
              </option>
            ))}
          </select>
          <button
            onClick={() => {
              setSessionsLoading(true)
                api.listSessions().then(res => setSessions(res.data || [])).catch((e: any) => setLoadError(e.message || "Failed to load sessions")).finally(() => setSessionsLoading(false))
            }}
            className="flex items-center gap-1.5 border border-border bg-card px-3 py-2.5 rounded-md text-sm text-muted-foreground hover:text-foreground hover:bg-secondary/40 transition-colors shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${sessionsLoading ? "animate-spin" : ""}`} />
          </button>
        </div>
        {loadError && (
          <div className="flex items-center gap-2 text-xs text-destructive">
            <XCircle className="w-3.5 h-3.5 shrink-0" />{loadError}
          </div>
        )}
      </Section>

      {/* Session loaded — show details + actions */}
      {sessionData && (
        <>
          {/* Session info card */}
          <div className="rounded-lg border border-primary/20 bg-primary/5 p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-primary" />
                <span className="text-sm font-semibold">{sessionData.token}</span>
                <span className="text-xs text-muted-foreground font-mono">{sessionData.symbol}</span>
              </div>
              <span className="text-xs px-1.5 py-0.5 rounded border border-border bg-card text-muted-foreground">
                {sessionData.status}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-3 text-center text-xs">
              <div className="p-2 rounded bg-background border border-border">
                <p className="font-mono font-semibold text-foreground">{sessionData.walletCount}</p>
                <p className="text-muted-foreground">Wallets</p>
              </div>
              <div className="p-2 rounded bg-background border border-border">
                <p className="font-mono font-semibold text-foreground truncate">{sessionData.adminWallet ? sessionData.adminWallet.slice(0,8)+"..." : "—"}</p>
                <p className="text-muted-foreground">Admin</p>
              </div>
              <div className="p-2 rounded bg-background border border-border">
                <p className="font-mono font-semibold text-foreground truncate">{sessionData.tokenAddress ? sessionData.tokenAddress.slice(0,8)+"..." : "—"}</p>
                <p className="text-muted-foreground">Token</p>
              </div>
            </div>
          </div>

          {/* Close & Recover */}
          <Section title="Close & Recover Funds" icon={Trash2}
            sub="burnTokens() → closeAccounts() → sweepSolToAdmin() — automated cleanup pipeline">
            <p className="text-xs text-muted-foreground">
              Burns all remaining tokens in trading wallets, closes the SPL token accounts (recovers ~0.002 SOL rent each), then sweeps all SOL back to the admin wallet.
            </p>
            {closeResult ? (
              <div className="rounded-md border border-buy/30 bg-buy/5 p-3 flex flex-col gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-buy">
                  <CheckCircle className="w-3.5 h-3.5" /> Recovery Complete
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="p-2 rounded bg-background border border-border text-center">
                    <p className="font-mono font-semibold">{closeResult.tokensBurned.toLocaleString(undefined, { maximumFractionDigits: 2 })}</p>
                    <p className="text-muted-foreground">Tokens Burned</p>
                  </div>
                  <div className="p-2 rounded bg-background border border-border text-center">
                    <p className="font-mono font-semibold">{closeResult.accountsClosed}</p>
                    <p className="text-muted-foreground">Accounts Closed</p>
                  </div>
                  <div className="p-2 rounded bg-background border border-border text-center">
                    <p className="font-mono font-semibold">{closeResult.solRecovered} SOL</p>
                    <p className="text-muted-foreground">Rent Recovered</p>
                  </div>
                </div>
              </div>
            ) : (
              <>
                {closeError && (
                  <div className="flex items-center gap-2 text-xs text-destructive">
                    <XCircle className="w-3.5 h-3.5 shrink-0" />{closeError}
                  </div>
                )}
                <button
                  onClick={handleClose}
                  disabled={closing || sessionData.status === "running"}
                  className="flex items-center gap-2 bg-destructive/10 text-destructive border border-destructive/30 px-4 py-2.5 rounded-md text-sm font-semibold hover:bg-destructive/20 transition-colors disabled:opacity-50 w-fit"
                >
                  {closing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Flame className="w-4 h-4" />}
                  {closing ? "Closing accounts..." : "Burn Tokens & Close Accounts"}
                </button>
              </>
            )}
          </Section>

          {/* Resume from Checkpoint */}
          <Section title="Resume from Checkpoint" icon={RotateCcw}
            sub="restartRunner() — pick a checkpoint to resume the session from">
            <div className="flex flex-col gap-1.5">
              {CHECKPOINTS.map((cp) => (
                <button
                  key={cp.id}
                  onClick={() => setSelectedCheckpoint(cp.id)}
                  className={`flex items-start gap-3 p-3 rounded-md border text-left transition-colors ${
                    selectedCheckpoint === cp.id
                      ? "border-primary bg-primary/5"
                      : "border-border bg-background hover:border-primary/20"
                  }`}
                >
                  <div className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 text-xs font-mono font-bold ${
                    selectedCheckpoint === cp.id ? "bg-primary/20 text-primary" : "bg-secondary text-muted-foreground"
                  }`}>
                    {cp.id}
                  </div>
                  <div>
                    <p className="text-xs font-semibold">{cp.label}</p>
                    <p className="text-xs text-muted-foreground">{cp.desc}</p>
                  </div>
                </button>
              ))}
            </div>

            {resumeResult ? (
              <div className="flex items-start gap-2 p-3 rounded-md border border-primary/20 bg-primary/5 text-xs text-muted-foreground font-mono">
                <CheckCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-buy" /> {resumeResult}
              </div>
            ) : (
              <button
                onClick={handleResume}
                disabled={resumeLoading}
                className="flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2.5 rounded-md text-sm font-semibold hover:bg-primary/90 transition-colors w-fit disabled:opacity-50"
              >
                {resumeLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
                {resumeLoading ? "Resuming..." : "Resume from Checkpoint"}
              </button>
            )}
          </Section>

          {/* Manual SOL Sweep */}
          <Section title="Sweep SOL to Address" icon={Wallet}
            sub="collectSolAndTokensFromTradingWallets() → transfer to custom address">
            <p className="text-xs text-muted-foreground">
              Collect all SOL from trading wallets back to admin, then optionally send to a different address.
            </p>
            <div className="flex gap-2">
              <input
                value={sweepTarget}
                onChange={(e) => setSweepTarget(e.target.value)}
                className="flex-1 bg-input border border-border rounded-md px-3 py-2 text-sm font-mono placeholder:text-muted-foreground focus:outline-none focus:border-primary transition-colors"
                placeholder="Target wallet address (or leave empty for admin)"
              />
              <button
                onClick={handleSweep}
                disabled={sweeping || sessionData.status === "running"}
                className="flex items-center gap-1.5 bg-primary text-primary-foreground px-4 py-2 rounded-md text-sm font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50 shrink-0"
              >
                {sweeping ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                Sweep
              </button>
            </div>

            {sweepError && (
              <div className="flex items-center gap-2 text-xs text-destructive">
                <XCircle className="w-3.5 h-3.5 shrink-0" />{sweepError}
              </div>
            )}
            {sweepResult && (
              <div className="flex items-center gap-2 p-3 rounded-md border border-buy/30 bg-buy/5 text-xs text-buy font-semibold">
                <CheckCircle className="w-3.5 h-3.5" />
                Swept {sweepResult.amount} SOL across {sweepResult.txCount} transactions
              </div>
            )}
          </Section>

          {/* Warning */}
          <div className="flex items-start gap-2 p-3 rounded-lg border border-amber/20 bg-amber/5 text-xs text-amber">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            Recovery operations send real transactions. Burning tokens is irreversible. Always verify the session file matches the correct token before proceeding.
          </div>

          {sessionData.status === "running" && (
            <div className="flex items-start gap-2 p-3 rounded-lg border border-primary/20 bg-primary/5 text-xs text-primary">
              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              This session is currently running. Pause or stop it before using Close or Sweep actions.
            </div>
          )}
        </>
      )}
    </div>
  )
}

"use client"

import { useState, useEffect } from "react"
import {
  RotateCcw, AlertTriangle, CheckCircle, Loader2, Info, Wallet,
  Flame, Trash2, ChevronRight, FileText, Download, XCircle, RefreshCw
} from "lucide-react"
import type { SessionSummary } from "@/lib/types"
import Link from "next/link"
import { HelpTooltip } from "@/lib/dashboard-help"
import * as api from "@/lib/api-client"

// ─── Types ────────────────────────────────────────────────────────────────────
type RecoverAction = "close" | "resume" | "sweep"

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

  // Actual session resume (there are no arbitrary funding-phase checkpoints).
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
      .then((res) => {
        const list: SessionSummary[] = res.data || []
        setSessions(list)
        // A session-linked recovery action opens the ORIGINAL session.
        const requested = new URLSearchParams(window.location.search).get("session")
        if (requested) {
          const found = list.find((session) => session.id === requested)
          if (found) {
            setSelectedId(found.id)
            setSessionData(found)
            setLoadError("")
          } else {
            setLoadError("Session not found")
          }
        }
      })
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
    if (["running","paused","stopping"].includes(sessionData?.status || "")) {
      setCloseError("Wait for session settlement before closing empty accounts.")
      return
    }
    setClosing(true)
    setCloseError("")
    try {
      const res = await api.closeAndBurnSession(selectedId)
      if (res.data?.dryRun || res.data?.noTransactionSubmitted) {
        setCloseResult(null)
        setCloseError('Preview only: no accounts were closed, no SOL was transferred, and the session is preserved.')
      } else setCloseResult(res.data)
    } catch (e: any) {
      setCloseError(e.message || "Unknown error")
    } finally {
      setClosing(false)
    }
  }

  const handleResume = async () => {
    if (!selectedId || !sessionData) return
    setResumeLoading(true)
    setResumeResult(null)
    try {
      if(sessionData.status==="paused"){
        await api.resumeSession(selectedId)
        setResumeResult("Resume requested. Verify the actual status in Sessions.")
      }else if(sessionData.status==="idle"||sessionData.status==="completed"){
        // Do not reinterpret a UI checkpoint as a lap number.
        await api.startSession(selectedId)
        setResumeResult("Saved session start requested with its original strategy and wallet inventory.")
      }else{
        throw Error("This session cannot be resumed until its original balances and receipts are reconciled.")
      }
      const refreshed=await api.getSession(selectedId)
      if(refreshed.data)setSessionData(refreshed.data)
    }catch(e:any){
      setResumeResult("Resume failed: "+(e?.message||"unknown error"))
    }finally{
      setResumeLoading(false)
    }
  }

  const handleSweep = async () => {
    if (!selectedId) return
    if (["running","paused","stopping"].includes(sessionData?.status || "")) {
      setSweepError("Wait for session settlement before sweeping SOL.")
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
        <h2 className="text-sm font-semibold flex items-center gap-1">Recovery & Cleanup <HelpTooltip label="Recovery and Cleanup" text="Check the original session and its outstanding transactions before closing or recovering platform-generated wallets. Never assume an unknown transaction failed." /></h2>
        <p className="text-xs text-muted-foreground">
          Resume saved sessions, close empty token accounts, recover rent and sweep SOL. Token burns are a separate explicit operation.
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
          <Section title="Close Empty Accounts & Recover SOL" icon={Trash2}
            sub="Recover rent from zero-balance token accounts and return remaining trading-wallet SOL">
            <p className="text-xs text-muted-foreground">
              The close operation requires all token balances to be empty. It closes empty
              token accounts and sweeps SOL; it does not burn tokens. Use Burn Tokens separately.
            </p>
            <Link href="/dashboard/burn" className="text-xs text-primary underline w-fit">
              Open Burn Tokens
            </Link>
            {closeResult ? (
              <div className="rounded-md border border-buy/30 bg-buy/5 p-3 flex flex-col gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-buy">
                  <CheckCircle className="w-3.5 h-3.5" /> Recovery Complete
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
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
                  disabled={closing || ["running","paused","stopping"].includes(sessionData.status)}
                  className="flex items-center gap-2 bg-destructive/10 text-destructive border border-destructive/30 px-4 py-2.5 rounded-md text-sm font-semibold hover:bg-destructive/20 transition-colors disabled:opacity-50 w-fit"
                >
                  {closing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                  {closing ? "Closing empty accounts..." : "Close Empty Accounts & Recover SOL"}
                </button>
              </>
            )}
          </Section>

          {/* Only the genuine saved-session controls are exposed. */}
          <Section title="Continue Saved Session" icon={RotateCcw}
            sub="Resume a paused child or restart a saved idle/completed session">
            <p className="text-xs text-muted-foreground">
              Reuse the session's original strategy and wallet keys. A crashed or interrupted
              session requires receipt and wallet reconciliation before restart.
            </p>
            <p className="text-xs text-muted-foreground">
              Saved lap: <span className="font-mono">{sessionData.lap || 0}</span>
              {" · "}Status: <span className="font-mono">{sessionData.status}</span>
            </p>
            {resumeResult && (
              <div role="status" className={`rounded-md border p-3 text-xs ${resumeResult.startsWith("Resume failed")?
                "border-destructive/20 text-destructive":"border-primary/20 text-muted-foreground"}`}>
                {resumeResult}
              </div>
            )}
            <button onClick={handleResume}
              disabled={resumeLoading || !["idle","completed","paused"].includes(sessionData.status)}
              className="flex items-center gap-2 bg-primary text-primary-foreground px-4 py-2.5 rounded-md text-sm font-semibold hover:bg-primary/90 transition-colors w-fit disabled:opacity-50">
              {resumeLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
              {resumeLoading?"Sending command...":sessionData.status==="paused"?"Resume Paused Session":"Start Saved Session"}
            </button>
          </Section>

          {/* Manual SOL Sweep */}
          <Section title="Sweep SOL to Address" icon={Wallet}
            sub="Recover SOL from trading wallets to admin or your selected destination">
            <p className="text-xs text-muted-foreground">
              Return wallet SOL to admin after token balances are settled; optionally forward it to another address.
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
                disabled={sweeping || ["running","paused","stopping"].includes(sessionData.status)}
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
            Closing empty accounts and sweeping SOL submit real transactions. Token burning remains a separate user-authorized operation.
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

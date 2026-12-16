"use client"

import { useState } from "react"
import {
  Copy, ExternalLink, RefreshCw, Wallet, ArrowDownToLine,
  ArrowUpFromLine, AlertTriangle, ShieldCheck, Users, Zap
} from "lucide-react"
import { useSessions, useWalletBalances } from "@/lib/hooks"
import { HelpTooltip } from "@/lib/dashboard-help"
import * as api from "@/lib/api-client"

type Wallet = {
  number: number; role: string; address: string; sol: number
  tokens: number; tokenSymbol: string; txCount: number; generationTimestamp?: string
}

function WalletRow({ w, onCopy, copied }: { w: Wallet; onCopy: (a: string) => void; copied: string | null }) {
  const isCopied = copied === w.address
  return (
    <tr className="border-b border-border last:border-0 hover:bg-secondary/20 transition-colors">
      {/* Role / number */}
      <td className="px-4 py-3 whitespace-nowrap">
        <div className="flex items-center gap-2">
          {w.role === "admin"
            ? <div className="w-5 h-5 rounded bg-primary/20 flex items-center justify-center"><ShieldCheck className="w-3 h-3 text-primary" /></div>
            : <div className="w-5 h-5 rounded bg-secondary flex items-center justify-center"><Zap className="w-3 h-3 text-muted-foreground" /></div>}
          <span className={`text-sm font-mono font-semibold ${w.role === "admin" ? "text-primary" : "text-muted-foreground"}`}>
            {w.role === "admin" ? "ADM" :
              w.role === "holder" ? "HOLDER" :
              w.role === "archived" ? "ARCH" : `W${w.number}`}
          </span>
        </div>
      </td>

      {/* Address */}
      <td className="px-4 py-3 whitespace-nowrap">
        <div className="flex items-center gap-1.5">
          <span className="text-sm font-mono">{w.address.slice(0, 8)}...{w.address.slice(-6)}</span>
          <button onClick={() => onCopy(w.address)} className="text-muted-foreground hover:text-primary transition-colors">
            <Copy className="w-3 h-3" />
          </button>
          {isCopied && <span className="text-xs text-buy">Copied</span>}
        </div>
      </td>

      {/* SOL balance — colour coded */}
      <td className="px-4 py-3 text-right whitespace-nowrap">
        <span className={`text-sm font-mono font-semibold ${
          w.sol > 0.5  ? "text-buy"
          : w.sol > 0.1 ? "text-foreground"
          : "text-muted-foreground"
        }`}>
          {w.sol.toFixed(4)}
        </span>
      </td>

      {/* Token balance */}
      <td className="px-4 py-3 text-right whitespace-nowrap hidden sm:table-cell">
        {w.tokens > 0 ? (
          <div className="flex flex-col items-end">
            <span className="text-sm font-mono text-foreground">{w.tokens.toLocaleString()}</span>
            <span className="text-sm text-muted-foreground">{w.tokenSymbol}</span>
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">—</span>
        )}
      </td>

      {/* Tx count */}
      <td className="px-4 py-3 text-right whitespace-nowrap hidden md:table-cell">
        <span className="text-sm font-mono text-muted-foreground">{w.txCount > 0 ? w.txCount : "—"}</span>
      </td>

      {/* Links */}
      <td className="px-4 py-3 text-right whitespace-nowrap">
        <a href={`https://solscan.io/account/${w.address}`} target="_blank" rel="noopener noreferrer"
          className="text-muted-foreground hover:text-primary transition-colors inline-flex">
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </td>
    </tr>
  )
}

export default function WalletsPage() {
  const { sessions, loading: sessionsLoading } = useSessions()
  const [copied, setCopied] = useState<string | null>(null)
  const [activeSession, setActiveSession] = useState<string | null>(null)
  const [distributeLoading, setDistributeLoading] = useState(false)
  const [collectLoading, setCollectLoading] = useState(false)
  const [actionMsg, setActionMsg] = useState("")
  const [actionErr, setActionErr] = useState("")

  // Auto-select first session
  const currentSessionId = activeSession || sessions[0]?.id || null
  const { balances, loading: balancesLoading, error: balancesError, refresh } = useWalletBalances(currentSessionId)

  const handleCopy = (address: string) => {
    navigator.clipboard.writeText(address)
    setCopied(address)
    setTimeout(() => setCopied(null), 1500)
  }

  const tradingWallets = balances.filter((w) => w.role === "trading")
  const adminWallet = balances.find((w) => w.role === "admin")

  const totalTradingSol = tradingWallets.reduce((a, w) => a + w.sol, 0)
  const totalTokens = tradingWallets.reduce((a, w) => a + w.tokens, 0)
  const totalTxns = tradingWallets.reduce((a, w) => a + w.txCount, 0)
  const tokenSymbol = tradingWallets[0]?.tokenSymbol ?? ""
  const currentSession = sessions.find(s => s.id === currentSessionId)

  const runWalletAction = async (action: "distribute" | "collect") => {
    if (!currentSessionId) return
    if (["starting", "running", "paused", "stopping"].includes(currentSession?.status || "")) {
      setActionErr("Stop the session and wait for wallet settlement before moving funds.")
      setActionMsg("")
      return
    }
    setActionErr("")
    setActionMsg("")
    if (action === "distribute") setDistributeLoading(true)
    if (action === "collect") setCollectLoading(true)
    try {
      await api.distributeCollect(currentSessionId, action)
      setActionMsg(action === "distribute" ? "Distribute triggered successfully." : "Collect triggered successfully.")
      refresh()
    } catch (e: any) {
      setActionErr(e.message || `${action} failed`)
    } finally {
      if (action === "distribute") setDistributeLoading(false)
      if (action === "collect") setCollectLoading(false)
    }
  }

  return (
    <div className="p-4 sm:p-6 flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-1">Wallets <HelpTooltip label="Wallets" text="See wallets assigned to each session, including roles, SOL, token balances and explorer links." /></h2>
          <p className="text-sm text-muted-foreground">Admin + trading wallets for each session</p>
        </div>
        <button onClick={refresh} className="flex items-center gap-1.5 text-xs text-muted-foreground border border-border rounded-md px-3 py-1.5 hover:bg-secondary transition-colors">
          <RefreshCw className={`w-3.5 h-3.5 ${balancesLoading ? 'animate-spin' : ''}`} /> Refresh balances
        </button>
      </div>

      {balancesError && (
        <p role="alert" className="text-sm text-destructive">
          {balancesError} — balances are not currently verified. Use Refresh balances to retry.
        </p>
      )}

      {/* Session selector */}
      <div className="flex gap-2 flex-wrap">
        {sessions.length === 0 && !sessionsLoading && (
          <p className="text-xs text-muted-foreground">No sessions found. Create a session first to view wallets.</p>
        )}
        {sessions.map((s) => (
          <button key={s.id} onClick={() => setActiveSession(s.id)}
            className={`px-3 py-1.5 rounded-md text-sm font-medium border transition-colors ${currentSessionId === s.id ? "bg-primary/10 border-primary text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}>
            {s.token}
          </button>
        ))}
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: "Admin SOL",       value: adminWallet ? adminWallet.sol.toFixed(4) : "—",     unit: "SOL",   icon: ShieldCheck },
          { label: "Trading SOL",     value: totalTradingSol.toFixed(4),                          unit: "SOL",   icon: Wallet      },
          { label: "Token Holdings",  value: totalTokens > 0 ? totalTokens.toLocaleString() : "0", unit: tokenSymbol, icon: Zap    },
          { label: "Total Swaps",     value: totalTxns.toString(),                                unit: "txns",  icon: Users       },
        ].map((item) => (
          <div key={item.label} className="p-3 rounded-lg border border-border bg-card flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">{item.label}</span>
              <item.icon className="w-3.5 h-3.5 text-muted-foreground" />
            </div>
            <div className="flex items-end gap-1">
              <span className="text-2xl font-bold font-mono">{item.value}</span>
              <span className="text-sm text-muted-foreground mb-0.5">{item.unit}</span>
            </div>
          </div>
        ))}
      </div>

      {/* Wallet table */}
      <div className="rounded-lg border border-border bg-card overflow-hidden">
        <div className="px-4 py-3 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold">Wallet Balances</span>
            <span className="text-sm text-muted-foreground">— {balances.length} wallets</span>
          </div>
          <span className="text-xs font-mono text-muted-foreground">{currentSession?.token || "—"}</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-border bg-secondary/30">
                <th className="text-left text-sm text-muted-foreground font-medium px-4 py-2.5">#</th>
                <th className="text-left text-sm text-muted-foreground font-medium px-4 py-2.5">Address</th>
                <th className="text-right text-sm text-muted-foreground font-medium px-4 py-2.5">SOL <HelpTooltip compact label="SOL balance" text="SOL balance reported for this wallet. Available buy funds may be smaller after reserves and owed fees." /></th>
                <th className="text-right text-sm text-muted-foreground font-medium px-4 py-2.5 hidden sm:table-cell">Tokens</th>
                <th className="text-right text-sm text-muted-foreground font-medium px-4 py-2.5 hidden md:table-cell">Txns <HelpTooltip compact label="Transactions" text="Recorded finalized transaction count for this wallet, excluding unconfirmed or failed attempts." /></th>
                <th className="text-right text-sm text-muted-foreground font-medium px-4 py-2.5">Solscan</th>
              </tr>
            </thead>
            <tbody>
              {balances.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-xs text-muted-foreground">
                    {balancesLoading ? "Loading wallet balances…" : balancesError ? "Wallet balances unavailable — retry the RPC check." : currentSessionId ? "No wallets found for this session." : "Select a session to view wallets."}
                  </td>
                </tr>
              ) : balances.map((w) => (
                <WalletRow key={w.address + w.number} w={w} onCopy={handleCopy} copied={copied} />
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Fund / Collect actions */}
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="p-4 rounded-lg border border-border bg-card flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <ArrowUpFromLine className="w-4 h-4 text-buy" />
            <span className="text-sm font-semibold">Distribute SOL</span>
          </div>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Sends the configured session SOL amount from admin wallet to all trading wallets, split with jitter to avoid detection. Fee is deducted before distribution.
          </p>
          <button
            onClick={() => runWalletAction("distribute")}
            disabled={!currentSessionId || distributeLoading || collectLoading || ["starting","running","paused","stopping"].includes(currentSession?.status || "")}
            className="flex items-center gap-1.5 text-sm bg-buy/10 text-buy border border-buy/20 rounded-md px-3 py-2 hover:bg-buy/20 transition-colors font-semibold w-fit disabled:opacity-50"
          >
            <ArrowUpFromLine className="w-3.5 h-3.5" /> {distributeLoading ? "Distributing..." : "Distribute SOL"}
          </button>
        </div>

        <div className="p-4 rounded-lg border border-border bg-card flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <ArrowDownToLine className="w-4 h-4 text-sell" />
            <span className="text-sm font-semibold">Collect All Funds</span>
          </div>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Runs <span className="font-mono text-foreground">collectSolAndTokensFromTradingWallets()</span> — transfers all tokens, then all SOL back to admin. Used at end of each lap automatically.
          </p>
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            Requires trading to be stopped and wallet settlement to finish.
          </div>
          <button
            onClick={() => runWalletAction("collect")}
            disabled={!currentSessionId || distributeLoading || collectLoading || ["starting","running","paused","stopping"].includes(currentSession?.status || "")}
            className="flex items-center gap-1.5 text-sm bg-sell/10 text-sell border border-sell/20 rounded-md px-3 py-2 hover:bg-sell/20 transition-colors font-semibold w-fit disabled:opacity-50"
          >
            <ArrowDownToLine className="w-3.5 h-3.5" /> {collectLoading ? "Collecting..." : "Collect Funds"}
          </button>
        </div>
      </div>

      {actionErr && (
        <p className="text-sm text-destructive">{actionErr}</p>
      )}
      {actionMsg && (
        <p className="text-sm text-buy">{actionMsg}</p>
      )}

      <p className="text-sm text-muted-foreground">
        Trading wallets are generated fresh for each lap via <span className="font-mono">new WalletWithNumber()</span> and recycled after each round. Balances shown are from last RPC fetch — use refresh to update.
      </p>
    </div>
  )
}

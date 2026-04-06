"use client"

import { useState } from "react"
import {
  Copy, ExternalLink, RefreshCw, Wallet, ArrowDownToLine,
  ArrowUpFromLine, AlertTriangle, ShieldCheck, Users, Zap
} from "lucide-react"

// Reflects actual wallet structure from utility.ts / wallet.ts
// Admin wallet (number 0) + trading wallets (number 1..N) per session
const WALLETS = [
  // GameSol session — currently running
  {
    sessionToken: "GameSol",
    sessionId: "GameSol_07.05.2024_09.00.00pm",
    wallets: [
      { number: 0, role: "admin", address: "EAJ8mmeaoHRX97db5GZ9d7rMLQgKC58kzbuzhmtxmXmB", sol: 1.8241, tokens: 0,       tokenSymbol: "GAMESOL", txCount: 0,  generationTimestamp: "2024-07-05T21:00:00Z" },
      { number: 1, role: "trading", address: "J5DQKPBtJcgEhVWWMDzGVhEeqyVy1KBoreYStqb8P6Tc", sol: 0.1923, tokens: 12840, tokenSymbol: "GAMESOL", txCount: 52, generationTimestamp: "2024-07-05T21:00:15Z" },
      { number: 2, role: "trading", address: "EAJ8mmeaoHRX97db5GZ9d7rMLQgKC58kzbuzhmtxmXmB", sol: 0.2101, tokens: 9420,  tokenSymbol: "GAMESOL", txCount: 48, generationTimestamp: "2024-07-05T21:00:15Z" },
      { number: 3, role: "trading", address: "Dq1SJtydaxXeLhTTm2CgeyPRfaV5WpjRJaGNtGDbZNuH", sol: 0.0982, tokens: 4210,  tokenSymbol: "GAMESOL", txCount: 41, generationTimestamp: "2024-07-05T21:00:15Z" },
      { number: 4, role: "trading", address: "9VqiQ6JGTxGrhmvtUzHbm5ovwBftgfuWS9fytTU79BtG", sol: 0.1750, tokens: 0,       tokenSymbol: "GAMESOL", txCount: 38, generationTimestamp: "2024-07-05T21:00:15Z" },
      { number: 5, role: "trading", address: "AYV6ZkP6MqdGPoVBZ79AQnDWHmTt5ieXcqCNW7XbDHYS", sol: 0.2284, tokens: 7620,  tokenSymbol: "GAMESOL", txCount: 61, generationTimestamp: "2024-07-05T21:00:15Z" },
      { number: 6, role: "trading", address: "GCR9vfZJyFKdxr5yPN6kFsKoZXetuqp9n6P9x4sy5Hme", sol: 0.1491, tokens: 3100,  tokenSymbol: "GAMESOL", txCount: 44, generationTimestamp: "2024-07-05T21:00:15Z" },
    ]
  },
  // BunnyOnSOL session — paused
  {
    sessionToken: "BunnyOnSOL",
    sessionId: "BunnyOnSOL_07.07.2024_04.51.23pm",
    wallets: [
      { number: 0, role: "admin",   address: "9VqiQ6JGTxGrhmvtUzHbm5ovwBftgfuWS9fytTU79BtG", sol: 3.4120, tokens: 0,       tokenSymbol: "BUNNY", txCount: 0,   generationTimestamp: "2024-07-07T16:51:00Z" },
      { number: 1, role: "trading", address: "3GTGuLuYLdKApqdSDFMKm5xJqbXFzHEZsjBtYf1avXQQ", sol: 0.3210, tokens: 24100, tokenSymbol: "BUNNY", txCount: 284, generationTimestamp: "2024-07-07T16:51:23Z" },
      { number: 2, role: "trading", address: "GCR9vfZJyFKdxr5yPN6kFsKoZXetuqp9n6P9x4sy5Hme", sol: 0.2980, tokens: 18200, tokenSymbol: "BUNNY", txCount: 271, generationTimestamp: "2024-07-07T16:51:23Z" },
    ]
  },
]

type Wallet = {
  number: number; role: string; address: string; sol: number
  tokens: number; tokenSymbol: string; txCount: number; generationTimestamp: string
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
          <span className={`text-xs font-mono font-semibold ${w.role === "admin" ? "text-primary" : "text-muted-foreground"}`}>
            {w.role === "admin" ? "ADM" : `W${w.number}`}
          </span>
        </div>
      </td>

      {/* Address */}
      <td className="px-4 py-3 whitespace-nowrap">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-mono">{w.address.slice(0, 8)}...{w.address.slice(-6)}</span>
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
            <span className="text-xs font-mono text-foreground">{w.tokens.toLocaleString()}</span>
            <span className="text-xs text-muted-foreground">{w.tokenSymbol}</span>
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">—</span>
        )}
      </td>

      {/* Tx count */}
      <td className="px-4 py-3 text-right whitespace-nowrap hidden md:table-cell">
        <span className="text-xs font-mono text-muted-foreground">{w.txCount > 0 ? w.txCount : "—"}</span>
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
  const [copied, setCopied] = useState<string | null>(null)
  const [activeSession, setActiveSession] = useState(WALLETS[0].sessionId)

  const handleCopy = (address: string) => {
    navigator.clipboard.writeText(address)
    setCopied(address)
    setTimeout(() => setCopied(null), 1500)
  }

  const sessionData = WALLETS.find((s) => s.sessionId === activeSession) ?? WALLETS[0]
  const tradingWallets = sessionData.wallets.filter((w) => w.role === "trading")
  const adminWallet = sessionData.wallets.find((w) => w.role === "admin")

  const totalTradingSol = tradingWallets.reduce((a, w) => a + w.sol, 0)
  const totalTokens = tradingWallets.reduce((a, w) => a + w.tokens, 0)
  const totalTxns = tradingWallets.reduce((a, w) => a + w.txCount, 0)
  const tokenSymbol = tradingWallets[0]?.tokenSymbol ?? ""

  return (
    <div className="p-4 sm:p-6 flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">Wallets</h2>
          <p className="text-xs text-muted-foreground">Admin + trading wallets for each session</p>
        </div>
        <button className="flex items-center gap-1.5 text-xs text-muted-foreground border border-border rounded-md px-3 py-1.5 hover:bg-secondary transition-colors">
          <RefreshCw className="w-3.5 h-3.5" /> Refresh balances
        </button>
      </div>

      {/* Session selector */}
      <div className="flex gap-2 flex-wrap">
        {WALLETS.map((s) => (
          <button key={s.sessionId} onClick={() => setActiveSession(s.sessionId)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${activeSession === s.sessionId ? "bg-primary/10 border-primary text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}>
            {s.sessionToken}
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
              <span className="text-xs text-muted-foreground">{item.label}</span>
              <item.icon className="w-3.5 h-3.5 text-muted-foreground" />
            </div>
            <div className="flex items-end gap-1">
              <span className="text-xl font-bold font-mono">{item.value}</span>
              <span className="text-xs text-muted-foreground mb-0.5">{item.unit}</span>
            </div>
          </div>
        ))}
      </div>

      {/* Wallet table */}
      <div className="rounded-lg border border-border bg-card overflow-hidden">
        <div className="px-4 py-3 border-b border-border flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold">Wallet Balances</span>
            <span className="text-xs text-muted-foreground">— {sessionData.wallets.length} wallets</span>
          </div>
          <span className="text-xs font-mono text-muted-foreground">{sessionData.sessionToken}</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-border bg-secondary/30">
                <th className="text-left text-xs text-muted-foreground font-medium px-4 py-2.5">#</th>
                <th className="text-left text-xs text-muted-foreground font-medium px-4 py-2.5">Address</th>
                <th className="text-right text-xs text-muted-foreground font-medium px-4 py-2.5">SOL</th>
                <th className="text-right text-xs text-muted-foreground font-medium px-4 py-2.5 hidden sm:table-cell">Tokens</th>
                <th className="text-right text-xs text-muted-foreground font-medium px-4 py-2.5 hidden md:table-cell">Txns</th>
                <th className="text-right text-xs text-muted-foreground font-medium px-4 py-2.5">Solscan</th>
              </tr>
            </thead>
            <tbody>
              {sessionData.wallets.map((w) => (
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
          <p className="text-xs text-muted-foreground leading-relaxed">
            Calls <span className="font-mono text-foreground">distributeSol(adminWallet, tradingWallets, amount)</span> — sends equal SOL to each trading wallet with 700ms stagger to avoid rate limits.
          </p>
          <div className="flex items-center gap-2">
            <input type="number" defaultValue={1.0} step={0.1} min={0.1}
              className="w-28 bg-input border border-border rounded-md px-3 py-2 text-sm font-mono focus:outline-none focus:border-primary transition-colors" />
            <span className="text-xs text-muted-foreground">SOL total</span>
          </div>
          <button className="flex items-center gap-1.5 text-xs bg-buy/10 text-buy border border-buy/20 rounded-md px-3 py-2 hover:bg-buy/20 transition-colors font-semibold w-fit">
            <ArrowUpFromLine className="w-3.5 h-3.5" /> Distribute SOL
          </button>
        </div>

        <div className="p-4 rounded-lg border border-border bg-card flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <ArrowDownToLine className="w-4 h-4 text-sell" />
            <span className="text-sm font-semibold">Collect All Funds</span>
          </div>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Runs <span className="font-mono text-foreground">collectSolAndTokensFromTradingWallets()</span> — transfers all tokens, then all SOL back to admin. Used at end of each lap automatically.
          </p>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            Requires session to be paused or stopped first.
          </div>
          <button className="flex items-center gap-1.5 text-xs bg-sell/10 text-sell border border-sell/20 rounded-md px-3 py-2 hover:bg-sell/20 transition-colors font-semibold w-fit">
            <ArrowDownToLine className="w-3.5 h-3.5" /> Collect Funds
          </button>
        </div>
      </div>

      <p className="text-xs text-muted-foreground">
        Trading wallets are generated fresh for each lap via <span className="font-mono">new WalletWithNumber()</span> and recycled after each round. Balances shown are from last RPC fetch — use refresh to update.
      </p>
    </div>
  )
}

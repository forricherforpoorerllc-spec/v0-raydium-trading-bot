"use client"

import { useState } from "react"
import { Copy, ExternalLink, TrendingUp, TrendingDown, RefreshCw, Wallet } from "lucide-react"

const MOCK_WALLETS = [
  {
    number: 0,
    label: "Admin",
    address: "3GTGuLuYLdKApqdSDFMKm5xJqbXFzHEZsjBtYf1avXQQ",
    sol: 2.4821,
    token: 0,
    tokenSymbol: "SimSol",
    session: "SimSol",
    role: "admin",
    txCount: 0,
  },
  {
    number: 1,
    label: "Wallet #1",
    address: "J5DQKPBtJcgEhVWWMDzGVhEeqyVy1KBoreYStqb8P6Tc",
    sol: 0.1923,
    token: 12840.22,
    tokenSymbol: "GameSol",
    session: "GameSol",
    role: "trading",
    txCount: 48,
  },
  {
    number: 2,
    label: "Wallet #2",
    address: "EAJ8mmeaoHRX97db5GZ9d7rMLQgKC58kzbuzhmtxmXmB",
    sol: 0.2101,
    token: 9420.50,
    tokenSymbol: "GameSol",
    session: "GameSol",
    role: "trading",
    txCount: 52,
  },
  {
    number: 3,
    label: "Wallet #3",
    address: "Dq1SJtydaxXeLhTTm2CgeyPRfaV5WpjRJaGNtGDbZNuH",
    sol: 0.0982,
    token: 4210.88,
    tokenSymbol: "GameSol",
    session: "GameSol",
    role: "trading",
    txCount: 41,
  },
  {
    number: 4,
    label: "Wallet #4",
    address: "9VqiQ6JGTxGrhmvtUzHbm5ovwBftgfuWS9fytTU79BtG",
    sol: 0.1750,
    token: 0,
    tokenSymbol: "GameSol",
    session: "GameSol",
    role: "trading",
    txCount: 38,
  },
  {
    number: 5,
    label: "Wallet #5",
    address: "AYV6ZkP6MqdGPoVBZ79AQnDWHmTt5ieXcqCNW7XbDHYS",
    sol: 0.2284,
    token: 7620.15,
    tokenSymbol: "GameSol",
    session: "GameSol",
    role: "trading",
    txCount: 61,
  },
  {
    number: 6,
    label: "Wallet #6",
    address: "GCR9vfZJyFKdxr5yPN6kFsKoZXetuqp9n6P9x4sy5Hme",
    sol: 0.1491,
    token: 3100.00,
    tokenSymbol: "GameSol",
    session: "GameSol",
    role: "trading",
    txCount: 44,
  },
]

export default function WalletsPage() {
  const [copied, setCopied] = useState<string | null>(null)
  const [sessionFilter, setSessionFilter] = useState("All")

  const handleCopy = (address: string) => {
    navigator.clipboard.writeText(address)
    setCopied(address)
    setTimeout(() => setCopied(null), 1500)
  }

  const totalSol = MOCK_WALLETS.filter((w) => w.role === "trading").reduce((s, w) => s + w.sol, 0)
  const adminSol = MOCK_WALLETS.find((w) => w.role === "admin")?.sol ?? 0
  const totalTxns = MOCK_WALLETS.filter((w) => w.role === "trading").reduce((s, w) => s + w.txCount, 0)

  return (
    <div className="p-4 sm:p-6 flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold">Wallets</h2>
          <p className="text-xs text-muted-foreground">{MOCK_WALLETS.length} wallets across active sessions</p>
        </div>
        <button className="flex items-center gap-1.5 text-xs text-muted-foreground border border-border rounded-md px-3 py-1.5 hover:bg-secondary transition-colors">
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh balances
        </button>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: "Admin SOL", value: adminSol.toFixed(4), unit: "SOL", icon: Wallet },
          { label: "Trading SOL", value: totalSol.toFixed(4), unit: "SOL", icon: TrendingUp },
          { label: "Trading Wallets", value: MOCK_WALLETS.filter((w) => w.role === "trading").length.toString(), unit: "wallets", icon: Wallet },
          { label: "Total Txns", value: totalTxns.toString(), unit: "swaps", icon: TrendingDown },
        ].map((item) => (
          <div key={item.label} className="p-3 rounded-lg border border-border bg-card flex flex-col gap-2">
            <span className="text-xs text-muted-foreground">{item.label}</span>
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
          <span className="text-xs font-semibold">Wallet Balances</span>
          <div className="flex gap-1">
            {["All", "GameSol", "SimSol"].map((f) => (
              <button
                key={f}
                onClick={() => setSessionFilter(f)}
                className={`text-xs px-2.5 py-1 rounded-md transition-colors ${sessionFilter === f ? "bg-primary/10 text-primary border border-primary/20" : "text-muted-foreground hover:text-foreground"}`}
              >
                {f}
              </button>
            ))}
          </div>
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
                <th className="text-right text-xs text-muted-foreground font-medium px-4 py-2.5 hidden lg:table-cell">Session</th>
                <th className="text-right text-xs text-muted-foreground font-medium px-4 py-2.5">Links</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {MOCK_WALLETS.map((wallet) => (
                <tr key={wallet.address} className="hover:bg-secondary/20 transition-colors">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <span className={`text-xs font-mono ${wallet.role === "admin" ? "text-primary" : "text-muted-foreground"}`}>
                        {wallet.role === "admin" ? "ADM" : `W${wallet.number}`}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-mono text-foreground">
                        {wallet.address.slice(0, 8)}...{wallet.address.slice(-6)}
                      </span>
                      <button onClick={() => handleCopy(wallet.address)} className="text-muted-foreground hover:text-primary transition-colors">
                        <Copy className="w-3 h-3" />
                      </button>
                      {copied === wallet.address && <span className="text-xs text-buy">Copied</span>}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <span className={`text-sm font-mono font-medium ${wallet.sol > 0.15 ? "text-buy" : wallet.sol > 0.05 ? "text-foreground" : "text-muted-foreground"}`}>
                      {wallet.sol.toFixed(4)}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right hidden sm:table-cell">
                    <span className="text-xs font-mono text-muted-foreground">
                      {wallet.token > 0 ? wallet.token.toLocaleString(undefined, { maximumFractionDigits: 0 }) : "—"}
                      {wallet.token > 0 && <span className="ml-1 text-muted-foreground">{wallet.tokenSymbol}</span>}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right hidden md:table-cell">
                    <span className="text-xs font-mono text-muted-foreground">{wallet.txCount}</span>
                  </td>
                  <td className="px-4 py-3 text-right hidden lg:table-cell">
                    <span className="text-xs text-muted-foreground">{wallet.session}</span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <a
                      href={"https://solscan.io/account/" + wallet.address}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-muted-foreground hover:text-primary transition-colors inline-flex items-center"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <p className="text-xs text-muted-foreground">
        Balances are fetched from the Solana RPC at session load time. Use the refresh button to update. Trading wallets are recycled after each lap and replaced with new addresses.
      </p>
    </div>
  )
}

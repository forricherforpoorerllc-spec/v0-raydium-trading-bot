"use client"

import { Suspense, useState, useEffect, useRef } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import {
  Lock, Unlock, Search, AlertCircle, CheckCircle, Loader2, Info,
  Users, ShieldCheck, Filter, AlertTriangle, Eye, ChevronDown, EyeOff,
  Copy, ExternalLink, Clock, X,
} from "lucide-react"
import { HelpTooltip } from "@/lib/dashboard-help"
import * as api from "@/lib/api-client"

// ─── Types ────────────────────────────────────────────────────────────────────
interface Holder {
  rank: number
  owner: string
  tokenAccount: string
  balanceRaw: string
  balance: number
  pct: number
  frozen: boolean
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
function fmtBal(n: number) {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(2)}K`
  return n.toFixed(4)
}

// ─── Sub-components ───────────────────────────────────────────────────────────
function StatusBadge({ frozen }: { frozen: boolean }) {
  return frozen ? (
    <span className="text-sm px-2 py-0.5 rounded border border-destructive/30 bg-destructive/10 text-destructive font-medium">Frozen</span>
  ) : (
    <span className="text-sm px-2 py-0.5 rounded border border-buy/20 bg-buy/5 text-buy font-medium">Active</span>
  )
}

function AddrCell({ address, type = "account" }: { address: string; type?: "account" | "token" }) {
  const [copied, setCopied] = useState(false)
  const href = type === "token"
    ? `https://solscan.io/token/${address}`
    : `https://solscan.io/account/${address}`
  const copy = () => {
    navigator.clipboard.writeText(address).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 1200)
  }
  return (
    <div className="flex items-center gap-1.5 min-w-0">
      <span className="font-mono text-sm">{address.slice(0, 6)}…{address.slice(-4)}</span>
      <button type="button" onClick={copy} className="shrink-0 text-muted-foreground hover:text-foreground transition-colors" title="Copy">
        {copied ? <CheckCircle className="w-3 h-3 text-buy" /> : <Copy className="w-3 h-3" />}
      </button>
      <a href={href} target="_blank" rel="noopener noreferrer" className="shrink-0 text-muted-foreground hover:text-primary transition-colors" title="Solscan">
        <ExternalLink className="w-3 h-3" />
      </a>
    </div>
  )
}

function ConfirmModal({
  title, body, confirmLabel, danger, onConfirm, onCancel,
}: {
  title: string; body: string; confirmLabel: string; danger?: boolean
  onConfirm: () => void; onCancel: () => void
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="w-full max-w-sm mx-4 rounded-xl border border-border bg-card p-5 shadow-2xl flex flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className={`w-4 h-4 shrink-0 ${danger ? "text-destructive" : "text-amber-400"}`} />
            <p className="text-sm font-semibold">{title}</p>
          </div>
          <button onClick={onCancel} className="text-muted-foreground hover:text-foreground shrink-0"><X className="w-4 h-4" /></button>
        </div>
        <p className="text-sm text-muted-foreground leading-relaxed">{body}</p>
        <div className="flex gap-3">
          <button onClick={onCancel} className="flex-1 px-4 py-2.5 rounded-lg border border-border text-sm text-muted-foreground hover:text-foreground transition-colors">Cancel</button>
          <button
            onClick={() => { onConfirm(); onCancel() }}
            className={`flex-1 px-4 py-2 rounded-lg text-sm font-semibold transition-colors ${danger ? "bg-destructive text-destructive-foreground hover:bg-destructive/90" : "bg-primary text-primary-foreground hover:bg-primary/90"}`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Main component ───────────────────────────────────────────────────────────
function FreezePageInner() {
  const searchParams = useSearchParams()
  const prefilledToken = searchParams.get("token") || ""

  const [mintAddress, setMintAddress] = useState(prefilledToken)
  const [loading, setLoading] = useState(false)
  const [holders, setHolders] = useState<Holder[]>([])
  const [error, setError] = useState("")
  const [adminKey, setAdminKey] = useState("")
  const [showKey, setShowKey] = useState(false)
  const [didAutoScan, setDidAutoScan] = useState(false)
  const [actionLoading, setActionLoading] = useState<string | null>(null)
  const [actionResult, setActionResult] = useState<string | null>(null)
  const [monitorMode, setMonitorMode] = useState(false)
  const [pollInterval, setPollInterval] = useState("30")

  // Resolved freeze authority address
  const [adminAddr, setAdminAddr] = useState("")
  const [adminAddrLoading, setAdminAddrLoading] = useState(false)
  const [adminAddrCopied, setAdminAddrCopied] = useState(false)

  // Token metadata
  const [tokenCard, setTokenCard] = useState<any | null>(null)
  const [isToken2022, setIsToken2022] = useState(false)
  const [freezeAuthority, setFreezeAuthority] = useState<string | null | undefined>(undefined) // undefined = not yet checked, null = revoked

  // Filters
  const [filterFrozen, setFilterFrozen] = useState<"all" | "active" | "frozen">("all")

  // Threshold panel
  const [showThresholdPanel, setShowThresholdPanel] = useState(false)
  const [thresholdMode, setThresholdMode] = useState<"tokens" | "pct">("tokens")
  const [whaleThreshold, setWhaleThreshold] = useState("")

  // Confirm modal
  const [confirmAction, setConfirmAction] = useState<null | "freeze_all" | "thaw_all">(null)
  const monitorKnownRef = useRef<Set<string>>(new Set())
  const monitorBusyRef = useRef(false)

  // ── Auto-fetch token metadata when a mint is pasted ───────────────────────
  useEffect(() => {
    const mint = mintAddress.trim()
    if (mint.length < 32) {
      setTokenCard(null)
      setIsToken2022(false)
      return
    }
    const t = setTimeout(async () => {
      try {
        const res = await api.lookupToken(mint)
        setTokenCard(res.data)
      } catch {
        setTokenCard(null)
      }
    }, 350)
    return () => clearTimeout(t)
  }, [mintAddress])

  // ── Auto-scan holders when arriving via ?token= ──────────────────────────
  useEffect(() => {
    if (prefilledToken && prefilledToken.length >= 32 && !didAutoScan && holders.length === 0 && !loading) {
      setDidAutoScan(true)
      loadHolders()
    }
  }, [prefilledToken, didAutoScan, holders.length, loading]) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Resolve freeze authority wallet address when key changes ─────────────
  useEffect(() => {
    const key = adminKey.trim()
    if (key.length < 32) { setAdminAddr(""); return }
    let cancelled = false
    setAdminAddrLoading(true)
    api.walletPreflight(key, 0)
      .then((res) => { if (!cancelled) setAdminAddr(res.data?.address || "") })
      .catch(() => { if (!cancelled) setAdminAddr("") })
      .finally(() => { if (!cancelled) setAdminAddrLoading(false) })
    return () => { cancelled = true }
  }, [adminKey])

  // ── Auto-monitor polling + auto-freeze new holders ───────────────────────
  useEffect(() => {
    if (!monitorMode || !mintAddress) return

    let cancelled = false

    const monitorCycle = async () => {
      if (monitorBusyRef.current || cancelled) return
      monitorBusyRef.current = true
      try {
        const latest = await loadHolders(true)
        if (!latest || cancelled) return

        const known = monitorKnownRef.current
        // Prime on first cycle so existing holders are baseline, not auto-frozen.
        if (known.size === 0) {
          latest.forEach((h) => known.add(h.tokenAccount))
          return
        }

        const newcomers = latest.filter((h) => !known.has(h.tokenAccount) && !h.frozen)
        latest.forEach((h) => known.add(h.tokenAccount))

        if (newcomers.length === 0 || !adminKey.trim()) return

        let froze = 0
        for (const h of newcomers) {
          try {
            await api.freezeAction({
              action: "freeze",
              mint: mintAddress,
              tokenAccount: h.tokenAccount,
              adminPrivateKey: adminKey,
            })
            froze++
          } catch {
            // keep monitoring other accounts
          }
        }

        if (froze > 0) {
          setActionResult(`Auto-monitor froze ${froze} new account${froze === 1 ? "" : "s"}.`)
          await loadHolders(true)
        }
      } finally {
        monitorBusyRef.current = false
      }
    }

    void monitorCycle()
    const ms = Math.max(10, Number(pollInterval) || 30) * 1000
    const t = setInterval(() => { void monitorCycle() }, ms)
    return () => {
      cancelled = true
      clearInterval(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monitorMode, pollInterval, mintAddress, adminKey])

  const loadHolders = async (silent = false): Promise<Holder[] | null> => {
    if (mintAddress.length < 32) {
      if (!silent) setError("Enter a valid Solana mint address.")
      return null
    }
    if (!silent) { setError(""); setLoading(true); setHolders([]); setActionResult(null) }
    try {
      const [holdersJson] = await Promise.all([
        api.getHolders(mintAddress),
        api.lookupToken(mintAddress).then((r) => setTokenCard(r.data)).catch(() => {}),
      ])
      const json = holdersJson
      setIsToken2022(!!json.isToken2022)
      setFreezeAuthority(json.freezeAuthority ?? null)
      const raw: { tokenAccount: string; owner: string; balance: string; isFrozen: boolean }[] = json.data
      const totalRaw = raw.reduce((acc, h) => acc + BigInt(h.balance), BigInt(0))
      const totalNum = Number(totalRaw)
      const next = raw.map((h, i) => ({
        rank: i + 1,
        owner: h.owner,
        tokenAccount: h.tokenAccount,
        balanceRaw: h.balance,
        balance: Number(BigInt(h.balance)) / 1e9,
        pct: totalNum > 0 ? (Number(BigInt(h.balance)) / totalNum) * 100 : 0,
        frozen: h.isFrozen,
      }))
      setHolders(next)
      return next
    } catch (e: any) {
      if (!silent) setError(e.message || "Unknown error fetching holders")
      return null
    } finally {
      if (!silent) setLoading(false)
    }
  }

  const callAction = async (action: string, loadingKey: string, extra: Record<string, string> = {}) => {
    if (!adminKey.trim()) { setError("Enter freeze authority private key first."); return }
    setActionLoading(loadingKey); setActionResult(null); setError("")
    try {
      const json = await api.freezeAction({ action, mint: mintAddress, adminPrivateKey: adminKey, ...extra })
      const d = json.data
      if (d.sig) {
        setActionResult(`TX: ${d.sig.slice(0, 16)}…`)
        setHolders((prev) => prev.map((h) => h.tokenAccount === extra.tokenAccount ? { ...h, frozen: action === "freeze" } : h))
      } else {
        setActionResult(`${d.partial?'Partially complete':'Complete'} — frozen: ${d.frozen?.length ?? 0}, thawed: ${d.thawed?.length ?? 0}, failed: ${d.failed?.length ?? 0}, confirmed receipts: ${d.receipts?.length ?? 0}`)
        await loadHolders(true)
      }
    } catch (e: any) {
      setError(e.message || "Unknown error")
    } finally {
      setActionLoading(null)
    }
  }

  const toggleFreeze = (h: Holder) => callAction(h.frozen ? "thaw" : "freeze", h.tokenAccount, { tokenAccount: h.tokenAccount })
  const freezeAll = () => callAction("freeze_all", "__all__")
  const thawAll = () => callAction("thaw_all", "__thaw_all__")

  const freezeWhales = () => {
    if (thresholdMode === "tokens") {
      const v = parseFloat(whaleThreshold)
      if (isNaN(v) || v <= 0) return
      callAction("freeze_whales", "__whales__", { thresholdBalance: BigInt(Math.floor(v * 1e9)).toString() })
        .then(() => setShowThresholdPanel(false))
    } else {
      const pctVal = parseFloat(whaleThreshold)
      if (isNaN(pctVal) || pctVal <= 0 || pctVal > 100) return
      const total = holders.reduce((acc, h) => acc + Number(BigInt(h.balanceRaw)), 0)
      callAction("freeze_whales", "__whales__", { thresholdBalance: Math.floor(total * (pctVal / 100)).toString() })
        .then(() => setShowThresholdPanel(false))
    }
  }

  const filtered = holders.filter((h) => {
    if (filterFrozen === "active") return !h.frozen
    if (filterFrozen === "frozen") return h.frozen
    return true
  })

  const frozenCount = holders.filter((h) => h.frozen).length
  const activeCount = holders.length - frozenCount

  return (
    <div className="p-4 sm:p-6 flex flex-col gap-6 max-w-4xl">
      {/* Confirm modal */}
      {confirmAction && (
        <ConfirmModal
          title={confirmAction === "freeze_all" ? "Freeze All Holders?" : "Thaw All Holders?"}
          body={confirmAction === "freeze_all"
            ? `This will freeze all ${holders.length} token accounts. Holders will be unable to transfer tokens.`
            : `This will thaw all ${frozenCount} frozen accounts, restoring transfer ability.`}
          confirmLabel={confirmAction === "freeze_all" ? "Freeze All" : "Thaw All"}
          danger={confirmAction === "freeze_all"}
          onConfirm={confirmAction === "freeze_all" ? freezeAll : thawAll}
          onCancel={() => setConfirmAction(null)}
        />
      )}

      {/* Header */}
      <div>
        <div className="flex items-center gap-2 mb-1">
          <ShieldCheck className="w-5 h-5 text-primary" />
          <h1 className="text-lg font-semibold flex items-center gap-1">Freeze Authority Manager <HelpTooltip label="Freeze Authority" text="This screen manages supported token-account freezes and thaws. The token must have a valid freeze authority." /></h1>
          {isToken2022 && (
            <span className="text-sm px-2 py-0.5 rounded border border-primary/30 bg-primary/10 text-primary font-semibold">Token-2022</span>
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          View token holders and freeze or thaw their accounts. You need the wallet that holds freeze authority on the token.
        </p>
      </div>

      {/* Step 1: Token Address */}
      <div className="rounded-lg border border-border bg-card p-4 flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-full bg-primary/15 flex items-center justify-center text-primary text-xs font-bold">1</div>
          <div className="flex items-center gap-1"><label className="text-sm font-semibold">Token Mint Address</label><HelpTooltip compact label="Token Mint Address" text="The token mint used to load holder accounts and check freeze authority." /></div>
        </div>
        <p className="text-sm text-muted-foreground -mt-1">Paste the Solana token address you want to manage.</p>
        <div className="flex gap-2">
          <input
            className="flex-1 bg-input border border-border rounded-md px-3 py-2.5 text-sm font-mono placeholder:text-muted-foreground focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/30 transition-colors"
            placeholder="Token mint address"
            value={mintAddress}
            onChange={(e) => {
              setMintAddress(e.target.value)
              setError("")
              monitorKnownRef.current.clear()
            }}
          />
          <button
            onClick={() => loadHolders()}
            disabled={loading}
            className="flex items-center gap-2 bg-primary text-primary-foreground px-5 py-2.5 rounded-md text-sm font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50 shrink-0"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            Scan Holders
          </button>
        </div>
      </div>

      {/* Step 2: Freeze Authority Key */}
      <div className="rounded-lg border border-border bg-card p-4 flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-full bg-primary/15 flex items-center justify-center text-primary text-xs font-bold">2</div>
          <div className="flex items-center gap-1"><label className="text-sm font-semibold">Freeze Authority Private Key</label><HelpTooltip compact label="Freeze Authority Private Key" text="The key for the account authorized to freeze or thaw token accounts. A revoked freeze authority cannot be restored." /></div>
        </div>
        <p className="text-sm text-muted-foreground -mt-1">
          The wallet that was set as freeze authority when this token was created. Required to freeze or thaw any holder.
        </p>
        <div className="relative">
          <input
            type={showKey ? "text" : "password"}
            className="w-full bg-input border border-border rounded-md px-3 py-2.5 text-sm font-mono placeholder:text-muted-foreground focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/30 transition-colors pr-10"
            placeholder="Base58 private key"
            value={adminKey}
            onChange={(e) => setAdminKey(e.target.value)}
          />
          <button
            type="button"
            onClick={() => setShowKey(!showKey)}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
            title={showKey ? "Hide key" : "Show key"}
          >
            {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>
        {/* Resolved wallet address */}
        {adminAddrLoading && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="w-3 h-3 animate-spin" /> Resolving wallet...
          </div>
        )}
        {!adminAddrLoading && adminAddr && (
          <div className="rounded-md border border-border bg-background p-2.5 flex items-center gap-2">
            <span className="text-xs font-mono text-foreground break-all flex-1">{adminAddr}</span>
            <button type="button" onClick={() => { navigator.clipboard.writeText(adminAddr); setAdminAddrCopied(true); setTimeout(() => setAdminAddrCopied(false), 2000) }}
              className="shrink-0 text-muted-foreground hover:text-primary transition-colors">
              {adminAddrCopied ? <CheckCircle className="w-3.5 h-3.5 text-buy" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
            <a href={`https://solscan.io/account/${adminAddr}`} target="_blank" rel="noopener noreferrer"
              className="shrink-0 text-muted-foreground hover:text-primary transition-colors">
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        )}
        <p className="text-xs text-muted-foreground flex items-center gap-1.5">
          <Lock className="w-3 h-3 shrink-0" />
          This action sends your key to the launch server over the authenticated connection for server-side transaction signing. Use a dedicated admin wallet.
        </p>

        {/* Where to find the key */}
        <details className="group">
          <summary className="cursor-pointer text-xs text-primary hover:text-primary/80 transition-colors list-none flex items-center gap-1.5">
            <Info className="w-3.5 h-3.5" />
            Where do I find this key?
          </summary>
          <div className="mt-3 p-3 rounded-lg border border-border bg-background flex flex-col gap-2.5">
            <div>
              <p className="text-xs font-semibold mb-1">If you launched this token with Solana Launch Tools:</p>
              <p className="text-xs text-muted-foreground">It&apos;s the <span className="font-semibold text-foreground">Admin Wallet</span> private key you saved at launch. The freeze authority address shown above should match the address of that wallet.</p>
            </div>
            <div className="border-t border-border pt-2.5">
              <p className="text-xs font-semibold mb-1">If you launched with Phantom / another tool:</p>
              <div className="flex flex-col gap-1 text-xs text-muted-foreground">
                <div className="flex items-start gap-2"><span className="text-primary font-bold shrink-0">1.</span> Open Phantom and click your wallet name at the top</div>
                <div className="flex items-start gap-2"><span className="text-primary font-bold shrink-0">2.</span> Click the <span className="font-mono text-foreground">⋮</span> menu next to the wallet that is the freeze authority</div>
                <div className="flex items-start gap-2"><span className="text-primary font-bold shrink-0">3.</span> Select <span className="font-semibold text-foreground">Show Private Key</span></div>
                <div className="flex items-start gap-2"><span className="text-primary font-bold shrink-0">4.</span> Enter your password and copy the base58 string</div>
              </div>
            </div>
            <p className="text-xs text-amber-500 font-medium">Not sure which wallet is the freeze authority? The address is shown in Step 1 after scanning the token.</p>
          </div>
        </details>
      </div>

      {/* Status messages */}
      <div className="flex flex-col gap-2">
        {error && <div className="flex items-center gap-2 text-sm text-destructive"><AlertCircle className="w-4 h-4 shrink-0" />{error}</div>}
        {actionResult && <div className="flex items-center gap-2 text-sm text-buy"><CheckCircle className="w-4 h-4 shrink-0" />{actionResult}</div>}

        {/* Freeze authority status banner */}
        {freezeAuthority === null && holders.length > 0 && (
          <div className="flex items-start gap-3 p-4 rounded-lg border border-destructive/30 bg-destructive/5">
            <AlertTriangle className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-destructive">Freeze authority revoked</p>
              <p className="text-sm text-muted-foreground mt-0.5">This token&apos;s freeze authority has been permanently revoked. Freeze and thaw actions are disabled and cannot be restored.</p>
            </div>
          </div>
        )}
        {freezeAuthority && holders.length > 0 && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <ShieldCheck className="w-4 h-4 text-buy shrink-0" />
            Freeze authority active: <span className="font-mono text-foreground">{freezeAuthority.slice(0, 8)}…{freezeAuthority.slice(-4)}</span>
          </div>
        )}
      </div>

      {/* Token card + DexScreener embed */}
      {tokenCard?.token && (
        <div className="rounded-lg border border-border bg-card overflow-hidden">
          <div className="p-3 flex items-center gap-3 border-b border-border">
            {tokenCard.token.logoUrl && (
              <img src={tokenCard.token.logoUrl} alt={tokenCard.token.symbol} className="w-9 h-9 rounded-full border border-border shrink-0" />
            )}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-base font-semibold">{tokenCard.token.name}</span>
                <span className="text-sm font-mono text-primary">${tokenCard.token.symbol}</span>
                {isToken2022 && (
                  <span className="text-sm px-2 py-0.5 rounded border border-primary/30 bg-primary/10 text-primary font-semibold">Token-2022</span>
                )}
              </div>
              <AddrCell address={mintAddress} type="token" />
            </div>
            <a href={`https://dexscreener.com/solana/${mintAddress}`} target="_blank" rel="noopener noreferrer"
              className="shrink-0 text-sm text-primary hover:underline flex items-center gap-1">
              DexScreener <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
          <iframe
            src={`https://dexscreener.com/solana/${mintAddress}?embed=1&theme=dark&trades=0&info=0`}
            className="w-full border-0"
            style={{ height: 280 }}
            title="DexScreener"
          />
        </div>
      )}

      {holders.length > 0 && (
        <>
          {/* Stats bar */}
          <div className="grid grid-cols-3 gap-3">
            <div className="p-4 rounded-lg border border-border bg-card text-center">
              <p className="text-2xl font-bold font-mono">{holders.length}</p>
              <p className="text-sm text-muted-foreground mt-0.5">Total Holders</p>
            </div>
            <div className="p-4 rounded-lg border border-buy/20 bg-buy/5 text-center">
              <p className="text-2xl font-bold font-mono text-buy">{activeCount}</p>
              <p className="text-sm text-muted-foreground mt-0.5">Active</p>
            </div>
            <div className="p-4 rounded-lg border border-destructive/20 bg-destructive/5 text-center">
              <p className="text-2xl font-bold font-mono text-destructive">{frozenCount}</p>
              <p className="text-sm text-muted-foreground mt-0.5">Frozen</p>
            </div>
          </div>

          {/* Action bar */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Filters */}
            <div className="flex gap-1 flex-1">
              {(["all", "active", "frozen"] as const).map((f) => (
                <button key={f} onClick={() => setFilterFrozen(f)}
                  className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors border ${filterFrozen === f ? "bg-primary/10 text-primary border-primary/20" : "text-muted-foreground border-transparent hover:text-foreground"}`}>
                  {f.charAt(0).toUpperCase() + f.slice(1)}
                  <span className="ml-1.5 text-muted-foreground">({f === "all" ? holders.length : f === "active" ? activeCount : frozenCount})</span>
                </button>
              ))}
            </div>

            {/* Batch controls */}
            <div className="flex gap-2 flex-wrap">
              <button onClick={() => setConfirmAction("freeze_all")} disabled={actionLoading !== null || freezeAuthority === null}
                className="flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold rounded-md border border-destructive/30 bg-destructive/10 text-destructive hover:bg-destructive/20 transition-colors disabled:opacity-50">
                {actionLoading === "__all__" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
                Freeze All
              </button>
              <button onClick={() => setConfirmAction("thaw_all")} disabled={actionLoading !== null || freezeAuthority === null}
                className="flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold rounded-md border border-buy/20 bg-buy/5 text-buy hover:bg-buy/10 transition-colors disabled:opacity-50">
                {actionLoading === "__thaw_all__" ? <Loader2 className="w-4 h-4 animate-spin" /> : <Unlock className="w-4 h-4" />}
                Thaw All
              </button>

              {/* Whale threshold */}
              <div className="relative">
                <button onClick={() => setShowThresholdPanel(!showThresholdPanel)}
                  className="flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold rounded-md border border-amber-500/20 bg-amber-500/5 text-amber-400 hover:bg-amber-500/10 transition-colors">
                  <Filter className="w-3.5 h-3.5" />
                  Freeze Whales
                  <ChevronDown className={`w-3 h-3 transition-transform ${showThresholdPanel ? "rotate-180" : ""}`} />
                </button>
                {showThresholdPanel && (
                  <div className="absolute right-0 top-full mt-1 w-80 p-4 rounded-lg border border-border bg-card shadow-xl z-20 flex flex-col gap-3">
                    <p className="text-sm font-semibold flex items-center gap-1">Freeze above threshold <HelpTooltip compact label="Freeze above threshold" text="Select token accounts exceeding the configured ownership threshold. Review the affected accounts before acting." /></p>
                    {/* Mode toggle */}
                    <div className="flex gap-1">
                      {(["tokens", "pct"] as const).map((m) => (
                        <button key={m} type="button" onClick={() => setThresholdMode(m)}
                          className={`flex-1 px-2 py-1.5 rounded text-sm font-medium border transition-colors ${thresholdMode === m ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}>
                          {m === "tokens" ? "X Tokens" : "X% of Supply"}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      <input type="number" value={whaleThreshold} onChange={(e) => setWhaleThreshold(e.target.value)}
                        placeholder={thresholdMode === "tokens" ? "e.g. 5" : "e.g. 2"} min={0}
                        step={thresholdMode === "tokens" ? 1 : 0.1}
                        className="flex-1 bg-input border border-border rounded-md px-2.5 py-2 text-sm font-mono focus:outline-none focus:border-primary transition-colors" />
                      <span className="text-sm text-muted-foreground shrink-0">{thresholdMode === "tokens" ? "M tokens" : "% of supply"}</span>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {thresholdMode === "tokens"
                        ? "Freeze all accounts holding more than this many million tokens."
                        : "Freeze all accounts holding more than this percentage of total supply."}
                    </p>
                    <button onClick={freezeWhales} disabled={actionLoading !== null}
                      className="flex items-center justify-center gap-1.5 px-3.5 py-2 text-sm font-semibold rounded-md bg-primary text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50">
                      {actionLoading === "__whales__" ? <Loader2 className="w-3 h-3 animate-spin" /> : <Lock className="w-3 h-3" />}
                      Apply Threshold
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Auto-monitor panel */}
          <div className="rounded-lg border border-border bg-card overflow-hidden">
            <div className="flex items-center justify-between p-3">
              <div className="flex items-center gap-3">
                <div className={`w-2 h-2 rounded-full shrink-0 ${monitorMode ? "bg-buy animate-pulse" : "bg-muted-foreground"}`} />
                <div>
                  <p className="text-sm font-semibold flex items-center gap-1">Auto-Monitor Mode <HelpTooltip compact label="Auto-Monitor Mode" text="Periodically refreshes account states to help you inspect changes; it does not grant new freeze authority." /></p>
                  <p className="text-sm text-muted-foreground">
                    Automatically freezes new holder accounts as they appear
                  </p>
                </div>
              </div>
              <button
                onClick={() => setMonitorMode(!monitorMode)}
                className={`w-10 h-5 rounded-full transition-colors relative shrink-0 ${monitorMode ? "bg-primary" : "bg-secondary border border-border"}`}
              >
                <div className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform ${monitorMode ? "translate-x-5" : "translate-x-0.5"}`} />
              </button>
            </div>
            {monitorMode && (
              <div className="border-t border-border bg-secondary/10 px-3 py-2.5 flex items-center gap-3">
                <Clock className="w-4 h-4 text-muted-foreground shrink-0" />
                <span className="text-sm text-muted-foreground">Poll every</span>
                <input type="number" min={10} step={5} value={pollInterval} onChange={(e) => setPollInterval(e.target.value)}
                  className="w-20 bg-input border border-border rounded-md px-2.5 py-1.5 text-sm font-mono focus:outline-none focus:border-primary transition-colors" />
                <span className="text-sm text-muted-foreground">seconds</span>
                <span className="ml-auto text-sm text-buy flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-buy animate-pulse inline-block" />Monitoring
                </span>
              </div>
            )}
          </div>

          {/* Holders table */}
          <div className="rounded-lg border border-border bg-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-secondary/20">
                    <th className="px-4 py-3 text-left font-medium text-muted-foreground w-8 sticky left-0 bg-secondary/20 z-10">#</th>
                    <th className="px-4 py-3 text-left font-medium text-muted-foreground">Owner</th>
                    <th className="px-4 py-3 text-left font-medium text-muted-foreground hidden lg:table-cell">Token Account</th>
                    <th className="px-4 py-3 text-right font-medium text-muted-foreground">Balance</th>
                    <th className="px-4 py-3 text-right font-medium text-muted-foreground">%</th>
                    <th className="px-4 py-3 text-center font-medium text-muted-foreground">Status</th>
                    <th className="px-4 py-3 text-center font-medium text-muted-foreground">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((h) => (
                    <tr key={h.tokenAccount} className="border-b border-border last:border-0 hover:bg-secondary/20 transition-colors">
                      <td className="px-4 py-3 text-muted-foreground font-mono sticky left-0 bg-card z-10">{h.rank}</td>
                      <td className="px-4 py-3"><AddrCell address={h.owner} type="account" /></td>
                      <td className="px-4 py-3 hidden lg:table-cell"><AddrCell address={h.tokenAccount} type="account" /></td>
                      <td className="px-4 py-3 text-right font-mono font-semibold">{fmtBal(h.balance)}</td>
                      <td className="px-4 py-3 text-right font-mono text-muted-foreground">{h.pct.toFixed(2)}%</td>
                      <td className="px-4 py-3 text-center"><StatusBadge frozen={h.frozen} /></td>
                      <td className="px-4 py-3 text-center">
                        <button
                          onClick={() => toggleFreeze(h)}
                          disabled={actionLoading !== null || freezeAuthority === null}
                          className={`flex items-center gap-1 mx-auto px-3 py-1.5 rounded text-sm font-semibold transition-colors disabled:opacity-40 ${h.frozen ? "border border-buy/20 text-buy hover:bg-buy/10" : "border border-destructive/30 text-destructive hover:bg-destructive/10"}`}
                        >
                          {actionLoading === h.tokenAccount ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : h.frozen ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                          {h.frozen ? "Thaw" : "Freeze"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Warning */}
          <div className="flex items-start gap-2 p-4 rounded-lg border border-amber-500/20 bg-amber-500/5 text-sm text-amber-400">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            Freeze/thaw requires freeze authority on the mint. If you revoked freeze authority during launch, actions will fail.
          </div>
        </>
      )}
    </div>
  )
}

export default function FreezePage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading...</div>}>
      <FreezePageInner />
    </Suspense>
  )
}
     
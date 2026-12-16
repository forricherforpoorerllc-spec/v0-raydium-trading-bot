"use client"

import { Suspense, useState, useEffect } from "react"
import { useSearchParams } from "next/navigation"
import {
  Flame, AlertCircle, CheckCircle, Loader2, Eye, EyeOff, Copy,
  ExternalLink, AlertTriangle, X, Info,
} from "lucide-react"
import { HelpTooltip } from "@/lib/dashboard-help"
import * as api from "@/lib/api-client"

// ── Helpers ───────────────────────────────────────────────────────────────────
function fmtBal(n: number | string) {
  if(typeof n==='string'){
    const [whole,decimal]=n.split('.')
    const grouped=whole.replace(/\B(?=(\d{3})+(?!\d))/g,',')
    return decimal?grouped+'.'+decimal:grouped
  }
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(2)}K`
  return n.toFixed(4)
}

function ConfirmModal({
  title, body, confirmLabel, onConfirm, onCancel,
}: {
  title: string; body: string; confirmLabel: string
  onConfirm: () => void; onCancel: () => void
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="w-full max-w-sm mx-4 rounded-xl border border-border bg-card p-5 shadow-2xl flex flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-destructive" />
            <p className="text-sm font-semibold">{title}</p>
          </div>
          <button onClick={onCancel} className="text-muted-foreground hover:text-foreground shrink-0"><X className="w-4 h-4" /></button>
        </div>
        <p className="text-sm text-muted-foreground leading-relaxed">{body}</p>
        <div className="flex gap-3">
          <button onClick={onCancel} className="flex-1 px-4 py-2.5 rounded-lg border border-border text-sm text-muted-foreground hover:text-foreground transition-colors">Cancel</button>
          <button
            onClick={() => { onConfirm(); onCancel() }}
            className="flex-1 px-4 py-2 rounded-lg text-sm font-semibold bg-destructive text-destructive-foreground hover:bg-destructive/90 transition-colors"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Main component ────────────────────────────────────────────────────────────
function BurnPageInner() {
  const searchParams = useSearchParams()
  const prefilledToken = searchParams.get("token") || ""

  const [mintAddress, setMintAddress] = useState(prefilledToken)
  const [adminKey, setAdminKey] = useState("")
  const [showKey, setShowKey] = useState(false)
  const [amount, setAmount] = useState("")
  const [burnAll, setBurnAll] = useState(false)
  const [closing,setClosing]=useState(false)
  const [closeReceipt,setCloseReceipt]=useState('')
  const [closeError,setCloseError]=useState('')

  // Resolved admin wallet address + balance
  const [adminAddr, setAdminAddr] = useState("")
  const [adminBal, setAdminBal] = useState<number | null>(null)
  const [adminAddrLoading, setAdminAddrLoading] = useState(false)
  const [adminAddrCopied, setAdminAddrCopied] = useState(false)

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [result, setResult] = useState<{
    burned: string | number; mint: string; wallet: string; tx: string
    remainingBalance?: string | number; dryRun?: boolean
    isToken2022?:boolean
  } | null>(null)

  const [tokenCard, setTokenCard] = useState<any | null>(null)
  const [showConfirm, setShowConfirm] = useState(false)

  // Resolve admin wallet address+balance when key changes
  useEffect(() => {
    const key = adminKey.trim()
    if (key.length < 32) { setAdminAddr(""); setAdminBal(null); return }
    let cancelled = false
    setAdminAddrLoading(true)
    api.walletPreflight(key, 0)
      .then((res) => {
        if (!cancelled) {
          setAdminAddr(res.data?.address || "")
          setAdminBal(res.data?.balanceSol ?? null)
        }
      })
      .catch(() => { if (!cancelled) { setAdminAddr(""); setAdminBal(null) } })
      .finally(() => { if (!cancelled) setAdminAddrLoading(false) })
    return () => { cancelled = true }
  }, [adminKey])

  // Auto-fetch token metadata
  useEffect(() => {
    const mint = mintAddress.trim()
    if (mint.length < 32) { setTokenCard(null); return }
    const t = setTimeout(async () => {
      try {
        const res = await api.lookupToken(mint)
        setTokenCard(res.data)
      } catch { setTokenCard(null) }
    }, 350)
    return () => clearTimeout(t)
  }, [mintAddress])

  const handleBurn = async () => {
    setError(""); setResult(null); setLoading(true)
    try {
      const res = await api.burnTokens({
        mint: mintAddress.trim(),
        adminPrivateKey: adminKey.trim(),
        ...(burnAll ? { burnAll: true } : { amount: amount.trim() }),
      })
      setResult(res.data)
    } catch (e: any) {
      setError(e.message || "Burn failed")
    } finally {
      setLoading(false)
    }
  }

  const closeEmptyAta = async()=>{
    if(closing || !result || String(result.remainingBalance)!=='0'||result.dryRun)return
    setCloseError('');setCloseReceipt('');setClosing(true)
    try{
      const response=await api.closeOwnedTokenAccount({
        mint:mintAddress.trim(),adminPrivateKey:adminKey.trim(),
      })
      setCloseReceipt(response.data?.signature||'Account closed')
    }catch(error:any){
      setCloseError((error?.message||'Account close outcome uncertain')+
        ' Do not repeat until the original receipt and account state are checked.')
    }finally{setClosing(false)}
  }

  const copyTx = () => {
    if (result?.tx) navigator.clipboard.writeText(result.tx).catch(() => {})
  }

  return (
    <div className="p-4 sm:p-6 flex flex-col gap-6 max-w-2xl">
      {/* Confirm modal */}
      {showConfirm && (
        <ConfirmModal
          title="Burn Tokens?"
          body={burnAll
            ? `This will permanently burn ALL tokens in your wallet for this mint. This action cannot be undone.`
            : `This will permanently burn ${parseFloat(amount).toLocaleString()} tokens. This action cannot be undone.`}
          confirmLabel="Burn Tokens"
          onConfirm={handleBurn}
          onCancel={() => setShowConfirm(false)}
        />
      )}

      {/* Header */}
      <div>
        <div className="flex items-center gap-2 mb-1">
          <Flame className="w-5 h-5 text-destructive" />
          <h1 className="text-lg font-semibold flex items-center gap-1">Burn Tokens <HelpTooltip label="Burn Tokens" text="A burn permanently reduces the token amount in the source account and the token supply. Review the exact amount before signing." /></h1>
        </div>
        <p className="text-sm text-muted-foreground">
          Permanently burn classic SPL or Token-2022 tokens from your wallet. Burned tokens cannot be recovered.
        </p>
      </div>

      {/* Step 1: Token Address */}
      <div className="rounded-lg border border-border bg-card p-4 flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-full bg-primary/15 flex items-center justify-center text-primary text-xs font-bold">1</div>
          <div className="flex items-center gap-1"><label className="text-sm font-semibold">Token Mint Address</label><HelpTooltip compact label="Token Mint Address" text="The token mint whose supply you want to reduce. Verify it before any burn." /></div>
        </div>
        <p className="text-sm text-muted-foreground -mt-1">Paste the Solana token address you want to burn.</p>
        <input
          className="w-full bg-input border border-border rounded-md px-3 py-2.5 text-sm font-mono placeholder:text-muted-foreground focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/30 transition-colors"
          placeholder="e.g. EPjFWdd5AufqSSqeM2qN1xz..."
          value={mintAddress}
          onChange={(e) => { setMintAddress(e.target.value); setError(""); setResult(null) }}
        />
      </div>

      {/* Token card */}
      {tokenCard?.token && (
        <div className="rounded-lg border border-border bg-card p-3 flex items-center gap-3">
          {tokenCard.token.logoUrl && (
            <img src={tokenCard.token.logoUrl} alt={tokenCard.token.symbol} className="w-9 h-9 rounded-full border border-border shrink-0" />
          )}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-base font-semibold">{tokenCard.token.name}</span>
              <span className="text-sm font-mono text-primary">${tokenCard.token.symbol}</span>
            </div>
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-mono text-sm text-muted-foreground">{mintAddress.slice(0, 8)}…{mintAddress.slice(-4)}</span>
              <a href={`https://solscan.io/token/${mintAddress}`} target="_blank" rel="noopener noreferrer" className="text-muted-foreground hover:text-primary transition-colors">
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Step 2: Private Key */}
      <div className="rounded-lg border border-border bg-card p-4 flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-full bg-primary/15 flex items-center justify-center text-primary text-xs font-bold">2</div>
          <div className="flex items-center gap-1"><label className="text-sm font-semibold">Wallet Private Key</label><HelpTooltip compact label="Wallet Private Key" text="The private key for the wallet holding the tokens. Keep this secret and confirm you are using the intended wallet." /></div>
        </div>
        <p className="text-sm text-muted-foreground -mt-1">
          The wallet holding the tokens you want to burn.
        </p>
        <div className="relative">
          <input
            type={showKey ? "text" : "password"}
            className="w-full bg-input border border-border rounded-md px-3 py-2.5 text-sm font-mono placeholder:text-muted-foreground focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/30 transition-colors pr-10"
            placeholder="Base58 private key"
            value={adminKey}
            onChange={(e) => setAdminKey(e.target.value)}
          />
          <button type="button" onClick={() => setShowKey(!showKey)}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors">
            {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>
        {/* Resolved wallet address + SOL balance */}
        {adminAddrLoading && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="w-3 h-3 animate-spin" /> Resolving wallet...
          </div>
        )}
        {!adminAddrLoading && adminAddr && (
          <div className="rounded-md border border-border bg-background p-2.5 flex flex-col gap-1.5">
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono text-foreground break-all flex-1">{adminAddr}</span>
              <button type="button" onClick={() => { navigator.clipboard.writeText(adminAddr); setAdminAddrCopied(true); setTimeout(() => setAdminAddrCopied(false), 2000) }}
                className="shrink-0 text-muted-foreground hover:text-primary transition-colors">
                {adminAddrCopied ? <CheckCircle className="w-3.5 h-3.5 text-buy" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
              <a href={`https://solscan.io/account/${adminAddr}`} target="_blank" rel="noopener noreferrer"
                className="shrink-0 text-muted-foreground hover:text-primary transition-colors">
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
            {adminBal !== null && (
              <span className={`text-xs font-mono ${adminBal > 0 ? "text-buy" : "text-muted-foreground"}`}>
                {adminBal.toFixed(4)} SOL
              </span>
            )}
          </div>
        )}
      </div>

      {/* Step 3: Amount */}
      <div className="rounded-lg border border-border bg-card p-4 flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-full bg-primary/15 flex items-center justify-center text-primary text-xs font-bold">3</div>
          <div className="flex items-center gap-1"><label className="text-sm font-semibold">Burn Amount</label><HelpTooltip compact label="Burn Amount" text="Number of tokens removed permanently. Check the balance and supply after accounting for token decimals." /></div>
        </div>

        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={burnAll}
              onChange={(e) => setBurnAll(e.target.checked)}
              className="w-4 h-4 rounded border-border accent-destructive"
            />
            <span className="text-sm font-medium">Burn entire balance</span>
          </label>
        </div>

        {!burnAll && (
          <input
            type="text"
            inputMode="decimal"
            className="w-full bg-input border border-border rounded-md px-3 py-2.5 text-sm font-mono placeholder:text-muted-foreground focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/30 transition-colors"
            placeholder="Amount to burn (human-readable, e.g. 1000000)"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        )}
      </div>

      {/* Warning */}
      <div className="flex items-start gap-2 p-4 rounded-lg border border-amber-500/20 bg-amber-500/5 text-sm text-amber-400">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
        <div>
          <p className="font-semibold">This action is irreversible</p>
          <p className="text-muted-foreground mt-0.5">Burned tokens are permanently removed from circulation. They cannot be recovered.</p>
        </div>
      </div>

      {/* Burn button */}
      <button
        onClick={() => setShowConfirm(true)}
        disabled={loading || !mintAddress.trim() || !adminKey.trim() || (!burnAll && (!amount || parseFloat(amount) <= 0))}
        className="flex items-center justify-center gap-2 py-3 rounded-lg bg-destructive text-destructive-foreground font-semibold text-sm hover:bg-destructive/90 transition-colors disabled:opacity-50"
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Flame className="w-4 h-4" />}
        {loading ? "Burning..." : "Burn Tokens"}
      </button>

      {/* Error */}
      {error && (
        <div className="flex items-center gap-2 text-sm text-destructive">
          <AlertCircle className="w-4 h-4 shrink-0" />{error}
        </div>
      )}

      {/* Result */}
      {result && (
        <div className="rounded-lg border border-buy/20 bg-buy/5 p-4 flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle className="w-5 h-5 text-buy" />
            <p className="text-sm font-semibold text-buy">
              {result.dryRun ? "Burn simulated (DRY_RUN)" : "Tokens burned successfully"}
            </p>
          </div>

          <div className="grid sm:grid-cols-2 gap-3 text-sm">
            <div>
              <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">Burned</p>
              <p className="font-mono font-semibold">{fmtBal(result.burned)} tokens</p>
            </div>
            {result.remainingBalance !== undefined && (
              <div>
                <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">Remaining</p>
                <p className="font-mono font-semibold">{fmtBal(result.remainingBalance)} tokens</p>
              </div>
            )}
          </div>

          <div>
            <p className="text-xs text-muted-foreground uppercase tracking-wide mb-1">Transaction</p>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-xs font-mono bg-input rounded px-2 py-1.5 text-foreground truncate">{result.tx}</code>
              <button onClick={copyTx} className="shrink-0 p-1.5 rounded border border-border hover:bg-secondary transition-colors">
                <Copy className="w-3.5 h-3.5" />
              </button>
              {!result.dryRun && (
                <a href={`https://solscan.io/tx/${result.tx}`} target="_blank" rel="noopener noreferrer"
                  className="shrink-0 p-1.5 rounded border border-border hover:bg-secondary transition-colors">
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>
          {!result.dryRun&&String(result.remainingBalance)==='0'&&(
            <div className="border-t border-border pt-3 flex flex-col gap-2">
              <p className="text-sm font-semibold">Reclaim empty token-account rent</p>
              <p className="text-xs text-muted-foreground">
                After the token balance is zero, close your owned associated token account
                and return its reclaimable rent to this same wallet. No other tokens will be burned.
              </p>
              <button onClick={closeEmptyAta} disabled={closing||!!closeReceipt}
                className="rounded-lg border border-border bg-card px-4 py-2.5 text-sm disabled:opacity-50">
                {closing?'Closing and verifying…':closeReceipt?'Account closure verified':'Close Empty Token Account'}
              </button>
              {closeReceipt&&<p className="text-xs font-mono break-all text-buy">{closeReceipt}</p>}
              {closeError&&<p role="alert" className="text-xs text-destructive">{closeError}</p>}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default function BurnPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading...</div>}>
      <BurnPageInner />
    </Suspense>
  )
}

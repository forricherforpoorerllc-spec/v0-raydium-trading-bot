"use client"

import { useEffect, useMemo, useState } from "react"
import { ArrowDown, ArrowLeftRight, ArrowRight, CheckCircle2, Clock3, Loader2, RefreshCcw, Route, ShieldCheck, Zap } from "lucide-react"

type Direction = "buy" | "sell"
type QuotePreview = {
  tokenMint: string
  direction: Direction
  amount: string
  estimatedOutput: string
  estimatedSymbol: "SOL" | "tokens"
  tokenDecimals: number
  tokenProgram: "SPL Token" | "Token-2022"
  route: { label: "Automatic"; engine: string; venues: string[] }
  feeBps: number | null
  fetchedAt: string
  expiresAt: string
  executionEnabled: false
  estimateOnly: true
}

const MINT_PATTERN = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/
const AMOUNT_PATTERN = /^(0|[1-9][0-9]*)(?:\.[0-9]+)?$/

function shortMint(mint:string) {
  return mint.slice(0, 5) + "…" + mint.slice(-5)
}

function displayAmount(exact:string):string {
  const [whole, decimal = ""] = exact.split(".")
  if (decimal.length <= 8) return exact
  return whole + "." + decimal.slice(0, 8).replace(/0+$/,"") + "…"
}

export default function StandaloneSpotPage() {
  const [tokenMint,setTokenMint] = useState("")
  const [direction,setDirection] = useState<Direction>("buy")
  const [amount,setAmount] = useState("0.001")
  const [quote,setQuote] = useState<QuotePreview|null>(null)
  const [pending,setPending] = useState(false)
  const [error,setError] = useState("")
  const [retryTick,setRetryTick] = useState(0)
  const [now,setNow] = useState(Date.now())

  useEffect(()=>{
    const fromUrl=new URLSearchParams(window.location.search).get("token")
    if (fromUrl && MINT_PATTERN.test(fromUrl)) setTokenMint(fromUrl)
  },[])

  useEffect(()=>{
    const timer=window.setInterval(()=>setNow(Date.now()),1000)
    return ()=>window.clearInterval(timer)
  },[])

  const inputReady = MINT_PATTERN.test(tokenMint.trim()) &&
    AMOUNT_PATTERN.test(amount.trim()) &&
    amount.trim().length>0 && amount.trim().length<=64 &&
    !/^0(?:\.0+)?$/.test(amount.trim())

  useEffect(()=>{
    setQuote(null)
    setError("")
    if(!inputReady){
      setPending(false)
      return
    }
    const controller=new AbortController()
    setPending(true)
    const timer=window.setTimeout(async()=>{
      const params=new URLSearchParams({
        tokenMint:tokenMint.trim(),direction,amount:amount.trim(),
      })
      try{
        const response=await fetch("/api/spot/quote?"+params.toString(),{
          method:"GET",credentials:"include",cache:"no-store",signal:controller.signal,
          headers:{Accept:"application/json"},
        })
        const json=await response.json()
        if(controller.signal.aborted)return
        if(!response.ok || !json.ok || !json.data){
          throw new Error(typeof json.error==="string"?json.error:"Quote unavailable.")
        }
        const preview=json.data as QuotePreview
        if(preview.executionEnabled!==false || preview.estimateOnly!==true ||
            preview.tokenMint!==tokenMint.trim() ||
            preview.direction!==direction || preview.amount!==amount.trim()){
          throw new Error("Quote validation failed. Refresh the estimate.")
        }
        setQuote(preview)
      }catch(err){
        if(controller.signal.aborted)return
        setError(err instanceof Error?err.message:"Unable to obtain an estimate.")
      }finally{
        if(!controller.signal.aborted)setPending(false)
      }
    },600)
    return ()=>{window.clearTimeout(timer);controller.abort()}
  },[tokenMint,direction,amount,retryTick,inputReady])

  const isExpired = !!quote && Date.parse(quote.expiresAt)<=now
  const secondsLeft = quote ? Math.max(0,Math.ceil((Date.parse(quote.expiresAt)-now)/1000)) : 0
  const shortToken=useMemo(()=>shortMint(tokenMint.trim()),[tokenMint])
  const inputLabel=direction==="buy"?"SOL":"Token amount"
  const outputLabel=direction==="buy"?"Tokens":"SOL"

  return (
    <div className="mx-auto max-w-5xl p-4 pb-24 sm:p-6 lg:p-10">
      <header className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-primary">
            <Zap className="h-4 w-4" /> Solana spot
          </div>
          <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">Swap with automatic routing</h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            Enter a token and an amount. The app finds a supported Solana route automatically.
            No exchange or liquidity-pool selection required.
          </p>
        </div>
        <span className="inline-flex w-fit items-center gap-2 rounded-full border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
          <ShieldCheck className="h-4 w-4 text-primary" /> Preview only · no funds move
        </span>
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(290px,0.85fr)]">
        <section aria-label="Swap details" className="rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-7">
          <div className="mb-6 flex rounded-xl border border-border bg-background p-1" role="group" aria-label="Trade direction">
            {(["buy","sell"] as Direction[]).map(value=>(
              <button key={value} type="button"
                aria-pressed={direction===value}
                onClick={()=>{setDirection(value);setAmount(value==="buy"?"0.001":"1")}}
                className={"flex-1 rounded-lg px-4 py-3 text-sm font-semibold transition-colors "+
                  (direction===value?"bg-primary text-primary-foreground shadow-sm":"text-muted-foreground hover:text-foreground")}>
                {value==="buy"?"Buy token":"Sell token"}
              </button>
            ))}
          </div>

          <label htmlFor="spot-mint" className="mb-2 block text-sm font-semibold">Token address</label>
          <input id="spot-mint" value={tokenMint} spellCheck={false}
            autoComplete="off" placeholder="Paste Solana token mint"
            onChange={event=>setTokenMint(event.target.value.replace(/\s/g,""))}
            className="w-full rounded-xl border border-border bg-background px-4 py-3.5 font-mono text-sm outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/15"
          />
          {MINT_PATTERN.test(tokenMint.trim()) && (
            <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
              <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
              Solana address format · {shortToken}
            </p>
          )}

          <div className="my-6 flex items-center justify-center">
            <span className="rounded-xl border border-border bg-background p-2.5 text-muted-foreground">
              <ArrowDown className="h-5 w-5" />
            </span>
          </div>

          <label htmlFor="spot-amount" className="mb-2 flex items-center justify-between text-sm font-semibold">
            <span>Amount to {direction==="buy"?"spend":"sell"}</span>
            <span className="font-normal text-muted-foreground">{inputLabel}</span>
          </label>
          <div className="relative">
            <input id="spot-amount" value={amount} type="text"
              inputMode="decimal" autoComplete="off" spellCheck={false}
              onChange={event=>setAmount(event.target.value.trim())}
              className="w-full rounded-xl border border-border bg-background px-4 py-4 pr-24 font-mono text-2xl font-semibold outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/15"
            />
            <span className="absolute right-4 top-1/2 -translate-y-1/2 text-sm font-semibold text-muted-foreground">{inputLabel}</span>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Exact amounts are validated using the token's on-chain decimals.
          </p>

          <div className="mt-7 rounded-xl border border-primary/20 bg-primary/5 p-4">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Route className="h-4 w-4 text-primary" /> Route selection: Automatic
            </div>
            <p className="mt-1.5 text-sm text-muted-foreground">
              The app checks live Solana liquidity. You don't need to know which DEX holds the token.
            </p>
          </div>

          {pending && (
            <div role="status" className="mt-5 flex items-center gap-2 rounded-lg border border-border p-3 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin text-primary" /> Finding a live route…
            </div>
          )}
          {error && !pending && (
            <div role="alert" className="mt-5 rounded-lg border border-red-500/30 bg-red-500/5 p-3 text-sm text-red-400">
              {error}
            </div>
          )}
          <button type="button" disabled={!inputReady || pending}
            onClick={()=>setRetryTick(value=>value+1)}
            className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-4 py-3 text-sm font-semibold text-primary transition-colors hover:bg-primary/15 disabled:cursor-not-allowed disabled:opacity-40">
            <RefreshCcw className={"h-4 w-4 "+(pending?"animate-spin":"")} />
            {pending?"Updating estimate…":"Refresh estimate"}
          </button>
        </section>

        <aside aria-label="Trade estimate" className="flex h-fit flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-7">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-lg font-semibold">Trade estimate</h3>
            <span className={"rounded-full border px-2.5 py-1 text-xs font-medium "+
              (quote && !isExpired?"border-primary/30 bg-primary/10 text-primary":"border-border text-muted-foreground")}>
              {pending?"Updating":quote && !isExpired?"Live":"Awaiting quote"}
            </span>
          </div>
          <div className="rounded-xl border border-border bg-background p-5">
            <p className="text-sm text-muted-foreground">Estimated {outputLabel.toLowerCase()} received</p>
            <div className="mt-2 flex min-h-12 items-center gap-2">
              {pending && !quote ? <Loader2 className="h-5 w-5 animate-spin text-primary" /> : null}
              <strong className="break-all text-2xl font-bold tracking-tight sm:text-3xl">
                {quote && !isExpired ? displayAmount(quote.estimatedOutput) : "—"}
              </strong>
              {quote && !isExpired ? <span className="text-sm text-muted-foreground">{quote.estimatedSymbol}</span> : null}
            </div>
            <div className="mt-4 border-t border-border pt-3 text-xs text-muted-foreground">
              {quote && !isExpired?"Market estimate, not a guaranteed execution price.":"Enter a token and amount to see an estimate."}
            </div>
          </div>

          <dl className="space-y-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted-foreground">Routing</dt>
              <dd className="font-semibold">{quote?"Automatic":"—"}</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted-foreground">Token program</dt>
              <dd>{quote?quote.tokenProgram:"—"}</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted-foreground">Quoted Jupiter fee</dt>
              <dd>{quote && quote.feeBps!==null?(quote.feeBps/100).toString()+"%":"—"}</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted-foreground">Quote refresh</dt>
              <dd className="flex items-center gap-1.5">
                <Clock3 className="h-3.5 w-3.5" /> {quote && !isExpired?secondsLeft+"s":"—"}
              </dd>
            </div>
          </dl>

          {quote && !isExpired && quote.route.venues.length>0 && (
            <div className="border-t border-border pt-4">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Automatically selected liquidity
              </p>
              <div className="flex flex-wrap gap-2">
                {quote.route.venues.map((venue,index)=>(
                  <span key={venue+"-"+index} className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground">
                    {venue}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="mt-2 rounded-xl border border-border bg-background p-4">
            <div className="mb-1.5 flex items-center gap-2 text-sm font-semibold">
              <ShieldCheck className="h-4 w-4 text-primary" /> Transaction verification
            </div>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Quote preview is working. Swap authorization and settlement remain disabled
              until the signing and execution path passes its acceptance tests.
            </p>
          </div>
          <button type="button" disabled aria-disabled="true"
            className="flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl bg-muted px-4 py-3.5 text-sm font-semibold text-muted-foreground opacity-70">
            Trading not enabled <ArrowRight className="h-4 w-4" />
          </button>
          <p className="text-center text-xs text-muted-foreground">
            No wallet key required for estimates. No transaction is sent.
          </p>
        </aside>
      </div>

      <footer className="mt-6 flex items-center gap-2 text-xs text-muted-foreground">
        <ArrowLeftRight className="h-4 w-4" />
        Solana only · Uses Jupiter for automatic multi-venue quote discovery
        while direct Raydium and Pump adapters remain available elsewhere in the bot.
      </footer>
    </div>
  )
}

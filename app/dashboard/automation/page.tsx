"use client"
import {useCallback,useEffect,useState} from 'react'

type Mode='copy'|'sniper'
type Session={id:string;mode:Mode;owner:string;source?:string;status:string;
  maxBuyLamports:string;maxTotalPrincipalLamports:string;maxBuys:number;
  holdMs:number;expiresAt:number;lastResult?:string}
function lamports(raw:string){
  if(!/^(0|[1-9][0-9]*)(\.[0-9]{1,9})?$/.test(raw))throw Error('Enter an exact SOL amount with up to nine decimals')
  const [whole,fraction='']=raw.split('.')
  const value=BigInt(whole)*1_000_000_000n+BigInt((fraction+'000000000').slice(0,9))
  if(value<10_000n||value>5_000_000_000n)throw Error('Amount must be 0.00001–5 SOL')
  return value.toString()
}
export default function AutomationPage(){
  const [mode,setMode]=useState<Mode>('copy')
  const [secret,setSecret]=useState(''),[source,setSource]=useState('')
  const [perBuy,setPerBuy]=useState('0.001'),[total,setTotal]=useState('0.01')
  const [maxBuys,setMaxBuys]=useState('10'),[hold,setHold]=useState('180')
  const [hours,setHours]=useState('1'),[consent,setConsent]=useState(false)
  const [enabled,setEnabled]=useState(false),[sessions,setSessions]=useState<Session[]>([])
  const [loading,setLoading]=useState(false),[message,setMessage]=useState('')
  const refresh=useCallback(async()=>{
    const res=await fetch('/api/automation',{cache:'no-store'})
    const data=await res.json()
    if(res.ok){setEnabled(data.enabled);setSessions(data.sessions)}
    else setMessage(data.error||'Unable to read sessions')
  },[])
  useEffect(()=>{void refresh();const timer=setInterval(()=>void refresh(),5000)
    return()=>clearInterval(timer)},[refresh])
  async function start(e:React.FormEvent){
    e.preventDefault();setMessage('')
    if(!consent){setMessage('Review and approve the fee and custody terms');return}
    setLoading(true)
    try{
      const input=lamports(perBuy),aggregate=mode==='sniper'?input:lamports(total)
      const duration=Number(hours)
      if(!Number.isInteger(duration)||duration<1||duration>24)throw Error('Duration must be 1–24 hours')
      const response=await fetch('/api/automation',{method:'POST',
        headers:{'Content-Type':'application/json'},body:JSON.stringify({
          mode,secretKey:secret,source:mode==='copy'?source:undefined,
          maxBuyLamports:input,maxTotalPrincipalLamports:aggregate,
          maxBuys:mode==='copy'?Number(maxBuys):1,
          holdMs:mode==='sniper'?Number(hold)*1000:0,
          expiresAt:Date.now()+duration*60*60*1000,
          ownerConsent:true,approvedFeeBps:50,
        })})
      const data=await response.json()
      if(!response.ok)throw Error(data.error||'Unable to start')
      setSecret('');setConsent(false);setMessage('Session saved. The worker will begin watching shortly.')
      await refresh()
    }catch(error){setMessage(error instanceof Error?error.message:'Unable to start')}
    finally{setLoading(false)}
  }
  async function stop(id:string){
    setLoading(true)
    try{const response=await fetch('/api/automation',{method:'DELETE',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({id})})
      const data=await response.json()
      if(!response.ok)throw Error(data.error||'Unable to stop')
      setMessage('Stop requested. An already submitted buy may still need its exit.')
      await refresh()
    }catch(error){setMessage(error instanceof Error?error.message:'Unable to stop')}
    finally{setLoading(false)}
  }
  return <div className="max-w-3xl mx-auto space-y-6 p-4">
    <div><h1 className="text-2xl font-bold">Copy Trader & Solana Sniper Bot</h1>
      <p className="text-sm text-muted-foreground mt-2">Copy finalized SOL/token swaps from one wallet, or buy a newly verified SOL-paired Raydium CPMM pool and exit after your hold period. Trades may lose money.</p></div>
    {!enabled&&<div className="rounded border border-amber-500/50 p-4 text-sm">Automated trading is disabled on this server. Sessions cannot start until deployment checks and funded pilot testing are complete.</div>}
    <form onSubmit={start} className="space-y-4 rounded border border-border p-5">
      <div className="flex gap-3"><button type="button" aria-pressed={mode==='copy'} onClick={()=>setMode('copy')} className="rounded border p-2 aria-pressed:bg-primary/20">Copy Trader</button>
        <button type="button" aria-pressed={mode==='sniper'} onClick={()=>setMode('sniper')} className="rounded border p-2 aria-pressed:bg-primary/20">Raydium Sniper</button></div>
      <label className="block text-sm">Trading wallet private key (base58)
        <input className="block w-full mt-1 rounded border bg-background p-2" type="password" autoComplete="off" value={secret} onChange={e=>setSecret(e.target.value)} required /></label>
      <p className="text-xs text-muted-foreground">Use a dedicated wallet with only the SOL you intend to risk. Its key is encrypted on the server’s persistent disk while the session runs. Save your recovery key yourself.</p>
      {mode==='copy'&&<label className="block text-sm">Wallet to copy
        <input className="block w-full mt-1 rounded border bg-background p-2" value={source} onChange={e=>setSource(e.target.value)} required /></label>}
      <label className="block text-sm">Maximum SOL principal per buy
        <input className="block w-full mt-1 rounded border bg-background p-2" value={perBuy} onChange={e=>setPerBuy(e.target.value)} inputMode="decimal" required /></label>
      {mode==='copy'?<><label className="block text-sm">Maximum total SOL buy principal this session
        <input className="block w-full mt-1 rounded border bg-background p-2" value={total} onChange={e=>setTotal(e.target.value)} inputMode="decimal" required /></label>
        <label className="block text-sm">Maximum buys
          <input className="block w-full mt-1 rounded border bg-background p-2" type="number" min="1" max="100" value={maxBuys} onChange={e=>setMaxBuys(e.target.value)} required /></label></>
        :<label className="block text-sm">Hold before one attempted exit (seconds, 0–180)
          <input className="block w-full mt-1 rounded border bg-background p-2" type="number" min="0" max="180" value={hold} onChange={e=>setHold(e.target.value)} required /></label>}
      <label className="block text-sm">Authorization expires after (hours, 1–24)
        <input className="block w-full mt-1 rounded border bg-background p-2" type="number" min="1" max="24" value={hours} onChange={e=>setHours(e.target.value)} required /></label>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)} />
        <span>I authorize the selected wallet’s automated buys and sells within these limits and the 0.5% platform fee per completed trade, plus network fees, token account rent and slippage. A sell or timed exit can fail; I will monitor the session and recover remaining tokens if needed.</span></label>
      <button type="submit" disabled={!enabled||loading||!consent} className="rounded bg-primary text-primary-foreground px-4 py-2 disabled:opacity-50">Start session</button>
      {message&&<p role="status" className="text-sm">{message}</p>}
    </form>
    <section><h2 className="font-semibold mb-3">Sessions</h2>
      <div className="space-y-3">{sessions.length===0?<p className="text-sm text-muted-foreground">No sessions yet.</p>:
        sessions.map(s=><div key={s.id} className="rounded border border-border p-4 text-sm space-y-1">
          <p className="font-semibold">{s.mode==='copy'?'Copy Trader':'Raydium Sniper'} · {s.status}</p>
          <p className="font-mono break-all">Wallet: {s.owner}</p>
          {s.source&&<p className="font-mono break-all">Watching: {s.source}</p>}
          <p>Per buy: {Number(s.maxBuyLamports)/1e9} SOL · Total principal: {Number(s.maxTotalPrincipalLamports)/1e9} SOL</p>
          {s.lastResult&&<p className="break-all">{s.lastResult}</p>}
          {['active','executing'].includes(s.status)&&<button type="button" disabled={loading} onClick={()=>void stop(s.id)} className="rounded border px-3 py-1">Stop watching</button>}
          {s.status==='blocked'&&<p className="text-amber-400">An uncertain trade or restart needs receipt and wallet reconciliation before reuse.</p>}
        </div>)}</div>
    </section>
  </div>
}

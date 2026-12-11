'use client'
import {useState} from 'react'
import {Keypair} from '@solana/web3.js'
import bs58 from 'bs58'
import * as api from '@/lib/api-client'

type Owned={address:string;amountBaseUnits:string;isFrozen:boolean}
type Quote={amountBaseUnits:string;feeBaseUnits:string;netBaseUnits:string}
export default function OwnedFeeTransfer({mint}:{mint:string}) {
 const [secret,setSecret]=useState('')
 const [accounts,setAccounts]=useState<Owned[]>([])
 const [source,setSource]=useState('')
 const [destination,setDestination]=useState('')
 const [amount,setAmount]=useState('')
 const [previewAmount,setPreviewAmount]=useState('')
 const [quote,setQuote]=useState<Quote|null>(null)
 const [decimals,setDecimals]=useState(0)
 const [authorized,setAuthorized]=useState(false)
 const [busy,setBusy]=useState(false)
 const [error,setError]=useState('')
 const [outcome,setOutcome]=useState('')
 function owner():string {
  return Keypair.fromSecretKey(bs58.decode(secret.trim())).publicKey.toBase58()
 }
 async function refresh(requestQuote:boolean){
  setError('');setBusy(true)
  try{
   const d=(await api.getToken2022OwnedTransferAccounts({
    mint:mint.trim(),authority:owner(),amount:requestQuote?amount:undefined,
   })).data
   setAccounts(d.accounts||[])
   setDecimals(d.decimals)
   if(requestQuote){
    setQuote(d.quote||null);setPreviewAmount(amount)
   }else{
    setQuote(null);setPreviewAmount('')
   }
  }catch(e:any){setError(e?.message||'Account lookup failed')}
  finally{setBusy(false)}
 }
 async function send(){
  if(busy)return
  if(!authorized||!quote||amount!==previewAmount||source===destination){
   setError('Review the exact fee, choose two different owned accounts, and authorize the transfer.')
   return
  }
  setError('');setOutcome('');setBusy(true)
  try{
   const d=(await api.transferToken2022OwnedFee({
    mint:mint.trim(),adminPrivateKey:secret.trim(),
    sourceTokenAccount:source,destinationTokenAccount:destination,
    amount,expectedFeeBaseUnits:quote.feeBaseUnits,
   })).data
   setOutcome(d.dryRun?
    'Dry-run preview only; no transaction was sent.':
    'Confirmed transfer: '+d.signature)
   setQuote(null);setPreviewAmount('');setSecret('')
  }catch(e:any){
   setError((e?.message||'Original transfer requires receipt review')+
    ' Do not send a duplicate until the original signature and balances are reconciled.')
  }finally{setBusy(false)}
 }
 const cls='w-full border border-border bg-input rounded-md px-3 py-2 font-mono text-sm'
 return <section className="mt-8 border-t border-border pt-6 space-y-3">
  <h2 className="font-semibold text-base">Transfer with Token-2022 Fees</h2>
  <p className="text-sm text-muted-foreground">
   Send an exact amount between two existing token accounts owned by the
   same signing wallet. Preview the current on-chain fee before authorizing.
   The private key is sent to this application server for transaction signing.
  </p>
  <label className="block text-sm">Signer private key
   <input className={cls} type="password" autoComplete="off" value={secret}
    onChange={e=>{setSecret(e.target.value);setQuote(null)}} placeholder="Base58 wallet key"/>
  </label>
  <button type="button" disabled={busy||!secret||!mint} onClick={()=>refresh(false)}
   className="rounded-md border border-primary px-3 py-2 text-sm disabled:opacity-50">
   Find my existing token accounts
  </button>
  {accounts.length>0&&<div className="space-y-3">
   <p className="text-xs text-muted-foreground">
    {accounts.length} matching account(s), mint precision {decimals} decimals.
    Two distinct accounts are required; frozen accounts cannot send.
   </p>
   <label className="block text-sm">Source account
    <select className={cls} value={source} onChange={e=>{setSource(e.target.value);setQuote(null)}}>
     <option value="">Select source</option>
     {accounts.map(a=><option key={a.address} value={a.address} disabled={a.isFrozen}>
      {a.address.slice(0,12)}… ({a.amountBaseUnits} base units{a.isFrozen?', frozen':''})
     </option>)}
    </select>
   </label>
   <label className="block text-sm">Destination account (same owner)
    <select className={cls} value={destination} onChange={e=>{setDestination(e.target.value);setQuote(null)}}>
     <option value="">Select destination</option>
     {accounts.map(a=><option key={a.address} value={a.address} disabled={a.isFrozen||a.address===source}>
      {a.address.slice(0,12)}…
     </option>)}
    </select>
   </label>
   <label className="block text-sm">Amount in tokens
    <input className={cls} inputMode="decimal" value={amount}
     onChange={e=>{setAmount(e.target.value);setQuote(null)}}
     placeholder="e.g. 1.25"/>
   </label>
   <button type="button" disabled={busy||!amount||!source||!destination||source===destination}
    onClick={()=>refresh(true)}
    className="rounded-md border border-primary px-3 py-2 text-sm disabled:opacity-50">
    Preview exact transfer fee
   </button>
   {quote&&amount===previewAmount&&<div className="border border-border rounded-md p-3 text-xs space-y-1">
    <p>Sending: {quote.amountBaseUnits} base units</p>
    <p>Fee: {quote.feeBaseUnits} base units</p>
    <p>Receiving: {quote.netBaseUnits} base units</p>
    <p className="text-muted-foreground">The fee may change at an epoch boundary; the server checks again before signing.</p>
   </div>}
   <label className="flex gap-2 items-start text-sm">
    <input type="checkbox" checked={authorized} onChange={e=>setAuthorized(e.target.checked)}/>
    I authorize this specific on-chain transfer between my owned accounts.
   </label>
   <button type="button" disabled={busy||!authorized||!quote||amount!==previewAmount||source===destination}
    onClick={send} className="w-full bg-primary text-primary-foreground rounded-md px-4 py-3 disabled:opacity-50">
    {busy?'Checking…':'Submit One Verified Transfer'}
   </button>
  </div>}
  {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
  {outcome&&<p role="status" className="text-sm text-buy break-all">{outcome}</p>}
 </section>
}

"use client"

import {useState} from 'react'
import {useSearchParams} from 'next/navigation'
import * as api from '@/lib/api-client'

/** Owner-authorized fee management; all transactions require explicit user action. */
export default function Token2022FeeRecovery() {
 const query=useSearchParams()
 const [mint,setMint]=useState(query.get('mint')||'')
 const [sourceTokenAccount,setSource]=useState('')
 const [secret,setSecret]=useState('')
 const [busy,setBusy]=useState(false)
 const [confirmation,setConfirmation]=useState(false)
 const [result,setResult]=useState('')
 const [error,setError]=useState('')
 async function withdraw() {
  if(busy)return
  if(!confirmation){setError('Confirm you control the withdrawal authority for this mint.');return}
  setBusy(true);setError('');setResult('')
  try {
   const data=await api.withdrawToken2022WithheldFees({
    mint:mint.trim(),sourceTokenAccount:sourceTokenAccount.trim(),adminPrivateKey:secret.trim(),
   })
   setResult('Verified fee withdrawal: '+(data.data?.signature||'see receipt'))
   setSecret('')
  }catch(e:any){
   setError((e?.message||'Fee withdrawal status could not be verified')+
    ' A connection timeout may follow a successful send. Verify the original transaction and source account before retrying.')
  }finally{setBusy(false)}
 }
 const cls='w-full border border-border bg-input rounded-md px-3 py-2 font-mono text-sm'
 return <main className="max-w-xl p-4 sm:p-6 space-y-4">
  <h1 className="text-lg font-semibold">Token-2022 Withheld Transfer Fees</h1>
  <p className="text-sm text-muted-foreground">
   Recover fees already withheld in a Token-2022 token account, using
   the token&apos;s authorized withdrawal wallet. The bot deposits the fees
   into that wallet&apos;s associated token account for the same mint.
   This does not transfer another holder&apos;s spendable token balance.
  </p>
  <label className="block text-sm space-y-1">Mint address
   <input className={cls} value={mint} onChange={e=>setMint(e.target.value)}
    placeholder="Token-2022 mint"/>
  </label>
  <label className="block text-sm space-y-1">Source token account with withheld fees
   <input className={cls} value={sourceTokenAccount} onChange={e=>setSource(e.target.value)}
    placeholder="Token account address (not wallet address)"/>
  </label>
  <label className="block text-sm space-y-1">Withheld fee withdrawal-authority private key
   <input className={cls} type="password" autoComplete="off" value={secret}
    onChange={e=>setSecret(e.target.value)} placeholder="Base58 private key"/>
  </label>
  <label className="flex gap-2 items-start text-sm p-3 rounded-md border border-amber-500/30">
   <input type="checkbox" checked={confirmation} onChange={e=>setConfirmation(e.target.checked)}/>
   I am authorized to withdraw the fees, and I understand this is a real
   on-chain transaction if the application is not in dry-run mode.
  </label>
  {error&&<p role="alert" className="text-destructive text-sm">{error}</p>}
  {result&&<p role="status" className="text-buy text-sm break-all">{result}</p>}
  <button onClick={withdraw} disabled={busy||!mint||!sourceTokenAccount||!secret||!confirmation}
   className="px-4 py-3 bg-primary text-primary-foreground rounded-lg w-full disabled:opacity-50">
   {busy?'Submitting and verifying…':'Withdraw Withheld Transfer Fees'}
  </button>
 </main>
}

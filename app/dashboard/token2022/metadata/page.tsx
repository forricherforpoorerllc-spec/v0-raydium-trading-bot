"use client"

import {useState} from 'react'
import {useSearchParams} from 'next/navigation'
import * as api from '@/lib/api-client'
import {ShieldCheck,AlertTriangle,Loader2} from 'lucide-react'

export default function Token2022MetadataManager(){
 const params=useSearchParams()
 const [mint,setMint]=useState(params.get('mint')||'')
 const [secret,setSecret]=useState('')
 const [action,setAction]=useState<'update'|'revoke'>('update')
 const [field,setField]=useState<'name'|'symbol'|'uri'>('name')
 const [value,setValue]=useState('')
 const [confirmRevoke,setConfirmRevoke]=useState(false)
 const [sending,setSending]=useState(false)
 const [result,setResult]=useState('')
 const [error,setError]=useState('')
 const submit=async()=>{
  if(sending)return
  setError('');setResult('')
  if(action==='revoke'&&!confirmRevoke){
   setError('Confirm permanent metadata authority revocation before continuing.')
   return
  }
  if(!mint.trim()||!secret.trim()){
   setError('Token mint and current metadata update-authority key are required.')
   return
  }
  setSending(true)
  try{
   const response=await api.mutateToken2022Metadata({
    mint:mint.trim(),adminPrivateKey:secret.trim(),action,
    field:action==='update'?field:undefined,
    value:action==='update'?value.trim():undefined,
   })
   if (response.data?.dryRun || response.data?.noTransactionSubmitted) {
    setResult('Preview only — no on-chain metadata change was submitted.')
   } else if (typeof response.data?.signature === 'string' && response.data.signature) {
    setResult('Verified on-chain operation: '+response.data.signature)
   } else {
    setError('Metadata operation did not return a verifiable receipt. Check the mint before retrying.')
   }
   setSecret('')
  }catch(e:any){
   setError((e?.message||'Metadata operation outcome unknown')+
    ' If any transaction was submitted, reconcile its signature before retrying.')
  }finally{setSending(false)}
 }
 return (
  <main className="p-4 sm:p-6 max-w-xl space-y-4">
   <div className="flex items-center gap-2">
    <ShieldCheck className="w-5 h-5 text-primary"/>
    <h1 className="font-semibold text-lg">Token-2022 Metadata Authority</h1>
   </div>
   <p className="text-sm text-muted-foreground">
    Edit the on-mint token name, symbol or metadata URL, or permanently
    revoke the ability to update these fields. This tool requires your
    existing metadata update-authority wallet.
   </p>
   <label className="block text-sm space-y-1">
    <span>Token mint</span>
    <input value={mint} onChange={e=>setMint(e.target.value)}
      className="bg-input border border-border rounded-md p-2 w-full font-mono text-sm"
      placeholder="Solana Token-2022 mint address"/>
   </label>
   <label className="block text-sm space-y-1">
    <span>Metadata update-authority private key</span>
    <input type="password" autoComplete="off" value={secret}
      onChange={e=>setSecret(e.target.value)}
      className="bg-input border border-border rounded-md p-2 w-full font-mono text-sm"
      placeholder="Base58 wallet private key"/>
   </label>
   <div className="grid grid-cols-2 gap-2">
    <button onClick={()=>setAction('update')}
      className={`rounded-md border p-2 text-sm ${action==='update'?'border-primary bg-primary/10':'border-border'}`}>
      Update metadata
    </button>
    <button onClick={()=>setAction('revoke')}
      className={`rounded-md border p-2 text-sm ${action==='revoke'?'border-amber-500 bg-amber-500/10':'border-border'}`}>
      Revoke authority
    </button>
   </div>
   {action==='update'?(
    <div className="space-y-3">
     <label className="block text-sm space-y-1">
      <span>Metadata field</span>
      <select value={field} onChange={e=>setField(e.target.value as typeof field)}
        className="bg-input border border-border rounded-md p-2 w-full">
       <option value="name">Token name</option>
       <option value="symbol">Token symbol</option>
       <option value="uri">Metadata URI</option>
      </select>
     </label>
     <label className="block text-sm space-y-1">
      <span>New {field}</span>
      <input value={value} onChange={e=>setValue(e.target.value)}
        className="bg-input border border-border rounded-md p-2 w-full"
        placeholder={field==='uri'?'https://gateway.pinata.cloud/ipfs/...':'New '+field}/>
     </label>
    </div>
   ):(
    <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 space-y-3 text-sm">
     <p className="flex items-start gap-2"><AlertTriangle className="w-4 h-4 shrink-0"/>
       This action is irreversible. You will never be able to change this
       mint&apos;s metadata after revocation.
     </p>
     <label className="flex gap-2 items-start">
      <input type="checkbox" checked={confirmRevoke}
        onChange={e=>setConfirmRevoke(e.target.checked)}/>
      I understand that metadata changes will be permanently disabled.
     </label>
    </div>
   )}
   {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
   {result&&<p role="status" className="text-sm text-buy break-all">{result}</p>}
   <button type="button" disabled={sending||!mint||!secret}
    onClick={submit}
    className="w-full rounded-lg bg-primary text-primary-foreground px-4 py-3 font-semibold disabled:opacity-50">
    {sending?<><Loader2 className="inline w-4 h-4 animate-spin mr-2"/>Verifying receipt…</>:
      action==='revoke'?'Permanently Revoke Metadata Authority':'Save Metadata On-Chain'}
   </button>
  </main>
 )
}

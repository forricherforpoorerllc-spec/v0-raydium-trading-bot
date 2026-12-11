"use client"

import {useState} from 'react'
import {useSearchParams} from 'next/navigation'
import * as api from '@/lib/api-client'
import OwnedFeeTransfer from './OwnedFeeTransfer'
import {Keypair} from '@solana/web3.js'
import bs58 from 'bs58'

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
 const [lookingUp,setLookingUp]=useState(false)
 const [availableSources,setAvailableSources]=useState<Array<{address:string;withheldBaseUnits:string}>>([])
 const [lookupNote,setLookupNote]=useState('')
 const [destinationAtaExists,setDestinationAtaExists]=useState<boolean|null>(null)
 async function findOwnedWithheldFees(){
  setLookingUp(true);setError('');setLookupNote('');setAvailableSources([])
  try{
   const signer=Keypair.fromSecretKey(bs58.decode(secret.trim()))
   const response=await api.getToken2022OwnedFeeSources({
    mint:mint.trim(),authority:signer.publicKey.toBase58(),
   })
   const data=response.data
   const accounts=Array.isArray(data?.accounts)?data.accounts:[]
   setAvailableSources(accounts)
   setDestinationAtaExists(data?.destinationExists===true)
   if(accounts.length){
    // Selecting the first eligible owned account avoids manual address entry.
    setSource(accounts[0].address)
    setLookupNote(accounts.length+' owned account(s) with withdrawable fees found.')
   }else setLookupNote('No withheld fee balance found in owned token accounts for this mint.')
  }catch(e:any){
   setError(e?.message||'Could not discover withheld fees')
  }finally{setLookingUp(false)}
 }
 async function withdraw() {
  if(busy)return
  if(!confirmation){setError('Confirm you control the withdrawal authority for this mint.');return}
  setBusy(true);setError('');setResult('')
  try {
   const data=await api.withdrawToken2022WithheldFees({
    mint:mint.trim(),sourceTokenAccount:sourceTokenAccount.trim(),adminPrivateKey:secret.trim(),
   })
   setResult(data.data?.dryRun
    ? 'Dry-run only: no transaction submitted. Withheld units: '+(data.data?.withheldBaseUnits||'0')
    : 'Verified fee withdrawal: '+(data.data?.signature||'receipt unavailable'))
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
  <button type="button" onClick={findOwnedWithheldFees}
    disabled={lookingUp||busy||!mint.trim()||!secret.trim()}
    className="w-full rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-sm disabled:opacity-50">
    {lookingUp?'Finding accounts…':'Find My Withheld Fee Accounts'}
  </button>
  {lookupNote&&<p role="status" className="text-sm text-muted-foreground">{lookupNote}</p>}
  {availableSources.length>0&&(
    <div className="rounded-md border border-border p-3 text-sm space-y-2">
      <p className="font-semibold">Owned accounts with fees</p>
      {availableSources.map(account=>(
        <button key={account.address} type="button" onClick={()=>setSource(account.address)}
          className={`block w-full rounded border p-2 text-left break-all ${sourceTokenAccount===account.address?
            'border-primary bg-primary/10':'border-border bg-background'}`}>
          <span className="block font-mono text-xs">{account.address}</span>
          <span className="text-xs text-muted-foreground">{account.withheldBaseUnits} withheld base units</span>
        </button>
      ))}
      {destinationAtaExists===false&&
        <p className="text-xs text-amber-600">The receiving account does not exist yet; the withdrawal flow will create it automatically using your signer wallet's SOL for rent.</p>}
    </div>
  )}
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
  <OwnedFeeTransfer mint={mint}/>
 </main>
}

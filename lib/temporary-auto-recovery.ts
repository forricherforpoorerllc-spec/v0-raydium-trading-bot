/** Unattended completion of explicitly authorized temporary, PLATFORM-generated wallets.
 * Runs inside the existing sweep scheduler and uses its custody/receipt journals.
 * An expired lease does not confer transfer authorization by itself.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'
import {Connection,Keypair,PublicKey,Transaction,SystemProgram} from '@solana/web3.js'
import {TOKEN_PROGRAM_ID,TOKEN_2022_PROGRAM_ID,createCloseAccountInstruction} from '@solana/spl-token'
import bs58 from 'bs58'
import {listRecoveryUsers,readRecoveryFile,WalletRecord} from './wallet-recovery'
import {readPendingPlatformWallets,readPendingPlatformWalletKey} from './platform-wallet-issuance'
import {readTemporaryLease,isTemporaryLeaseExpired} from './temporary-session-lease'
import {readTemporaryLaunchWallet} from './temporary-launch-wallet'
import {findLaunchAttempt} from './launch-attempts'
import {verifyTemporaryCustodyAuthorization} from './temporary-custody-authorization'
import {configuredCustodyPayee} from './residual-custody-policy'
import {assessTemporaryWalletScope} from './temporary-wallet-inventory'
import {assertSweepAccountsEmpty} from './auto-sweep-guards'
import {transferResidualTokenAccounts} from './transfer-residual-tokens'
import {acquireArchivedRecoveryFence} from '@/src/recoveryFence'
import {submitCustodyTransfer} from '@/src/custodySettlement'
import {reconcileCustodyJournal,findCustodyAtomicOperation,listCustodyJournal} from '@/src/custodyJournal'
import {reconcileTradeJournal,listTradeJournal} from '@/src/tradeJournal'
import {verifyFinalizedRejectedSwaps} from '@/src/finalizedFailedTradeGuard'
import {custodyOperationId,readCustodyIntent,prepareCustodyIntent,confirmCustodyIntent} from './residual-custody-ledger'
import {listOutstandingLapFees,readLapFeePayout} from '@/src/lapTradeFeeLedger'
import {settleArchivedLapFeeOnRecovery} from '@/src/archivedLapFeePayout'

export type TemporaryRecoveryResult={
  walletsSwept:number;walletsSkipped:number;walletsFailed:number
  totalSweptLamports:number;txs:string[];errors:string[]
}
function safeId(value:string):boolean{return /^[A-Za-z0-9_.-]{1,128}$/.test(value)}
function isExpired(id:string,dir:string,now:number):boolean{
  const lease=readTemporaryLease(id,dir)
  return !!lease?.expiredAt && now>=Date.parse(lease.expiresAt)
}
function funderKey():Keypair|null{
  if(!process.env.SWEEP_FUNDER_KEY)return null
  return Keypair.fromSecretKey(bs58.decode(process.env.SWEEP_FUNDER_KEY))
}
async function exactFee(conn:Connection,tx:Transaction,payer:PublicKey):Promise<number>{
  tx.feePayer=payer
  tx.recentBlockhash=(await conn.getLatestBlockhash('confirmed')).blockhash
  const fee=(await conn.getFeeForMessage(tx.compileMessage(),'confirmed')).value
  if(fee===null || !Number.isSafeInteger(fee) || fee<0)throw Error('TEMPORARY_RECOVERY_NETWORK_FEE_UNVERIFIED')
  return fee
}
async function closeEmptyTokenAccounts(
  conn:Connection,key:Keypair,sessionId:string,funder:Keypair|null,
):Promise<string[]>{
  const empty=await assertSweepAccountsEmpty(key.publicKey,conn)
  const signatures:string[]=[]
  for(const program of [TOKEN_PROGRAM_ID,TOKEN_2022_PROGRAM_ID]){
    const same=empty.filter(a=>a.programId.equals(program))
    for(let i=0;i<same.length;i+=8){
      const tx=new Transaction()
      for(const item of same.slice(i,i+8))
        tx.add(createCloseAccountInstruction(item.pubkey,key.publicKey,key.publicKey,[],program))
      const fee=await exactFee(conn,tx,key.publicKey)
      const available=await conn.getBalance(key.publicKey,'confirmed')
      if(available<fee){
        if(!funder)throw Error('TEMPORARY_RECOVERY_TOKEN_RENT_REQUIRES_FUNDER')
        const topup=fee-available+5000
        const fundingTx=new Transaction().add(SystemProgram.transfer({
          fromPubkey:funder.publicKey,toPubkey:key.publicKey,lamports:topup,
        }))
        const networkFee=await exactFee(conn,fundingTx,funder.publicKey)
        const fundingBalance=await conn.getBalance(funder.publicKey,'confirmed')
        if(fundingBalance<topup+networkFee)throw Error('TEMPORARY_RECOVERY_FUNDER_INSUFFICIENT')
        signatures.push(await submitCustodyTransfer(conn,fundingTx,funder,[],{sessionId}))
      }
      signatures.push(await submitCustodyTransfer(conn,tx,key,[],{sessionId}))
    }
  }
  return signatures
}
async function settleOne(
  conn:Connection,key:Keypair,sessionId:string,payee:PublicKey,funder:Keypair|null,
):Promise<{lamports:number;signatures:string[]}>{
  if(key.publicKey.equals(payee))throw Error('TEMPORARY_RECOVERY_DESTINATION_EQUALS_SOURCE')
  const address=key.publicKey.toBase58()
  const operation=custodyOperationId(sessionId,address)
  // Recheck the ORIGINAL signed operation first: no fresh signature on RPC ambiguity.
  await reconcileCustodyJournal(conn,sessionId)
  const original=findCustodyAtomicOperation(sessionId,operation)
  const previous=readCustodyIntent(sessionId,address)
  if(original){
    const current=listCustodyJournal(sessionId).find(x=>x.signature===original.signature)
    if(!current || current.state!=='confirmed')throw Error('TEMPORARY_RECOVERY_ORIGINAL_SIGNATURE_UNRESOLVED')
    if(!previous)throw Error('TEMPORARY_RECOVERY_SIGNED_TRANSFER_WITHOUT_INTENT')
    confirmCustodyIntent(sessionId,address,original.signature)
    return {lamports:0,signatures:[]}
  }
  if(previous?.state==='confirmed')return {lamports:0,signatures:[]}
  // Existing custody helpers transfer SPL and Token-2022 before closing rent accounts.
  const tokens=await transferResidualTokenAccounts(conn,key,payee,sessionId,funder)
  const closures=await closeEmptyTokenAccounts(conn,key,sessionId,funder)
  const balance=await conn.getBalance(key.publicKey,'confirmed')
  if(!Number.isSafeInteger(balance) || balance<0)throw Error('TEMPORARY_RECOVERY_SOL_UNVERIFIED')
  // Complete previously accrued 50-bps swap obligations in the SAME
  // finalized atomic custody payout before attempting a plain SOL sweep.
  // The verified archive helper reserves/reconciles the ORIGINAL signature;
  // it cannot charge another fee on a repeat scheduler execution.
  const savedFee=readLapFeePayout(sessionId,address)
  if(listOutstandingLapFees(sessionId,address).length || savedFee){
    const payout=await settleArchivedLapFeeOnRecovery(
      conn,sessionId,key,payee,balance)
    if(!payout){
      // A previously paid fee must not be processed by the ordinary sweep
      // as a fresh operation while its original receipt is being indexed.
      if(savedFee?.state==='paid')return {lamports:0,signatures:[...tokens.signatures,...closures]}
      throw Error('TEMPORARY_RECOVERY_FEE_SETTLEMENT_NOT_FINALIZED')
    }
    if((await conn.getBalance(key.publicKey,'finalized'))!==0)
      throw Error('TEMPORARY_RECOVERY_FEE_SOURCE_NOT_EMPTY')
    return {lamports:payout.custodyLamports,
      signatures:[...tokens.signatures,...closures,payout.signature]}
  }
  if(balance===0)return {lamports:0,signatures:[...tokens.signatures,...closures]}
  const probe=new Transaction().add(SystemProgram.transfer({
    fromPubkey:key.publicKey,toPubkey:payee,lamports:balance,
  }))
  const fee=await exactFee(conn,probe,key.publicKey)
  const amount=balance-fee
  if(amount<=0)return {lamports:0,signatures:[...tokens.signatures,...closures]}
  if(previous && (previous.lamports!==amount||previous.custodyPayee!==payee.toBase58()))
    throw Error('TEMPORARY_RECOVERY_PRIOR_INTENT_REQUIRES_RECONCILIATION')
  prepareCustodyIntent(sessionId,address,payee.toBase58(),amount)
  const tx=new Transaction().add(SystemProgram.transfer({
    fromPubkey:key.publicKey,toPubkey:payee,lamports:amount,
  }))
  const sig=await submitCustodyTransfer(conn,tx,key,[],{sessionId,purpose:operation})
  confirmCustodyIntent(sessionId,address,sig)
  if((await conn.getBalance(key.publicKey,'finalized'))!==0)
    throw Error('TEMPORARY_RECOVERY_SOURCE_BALANCE_NOT_EMPTY')
  return {lamports:amount,signatures:[...tokens.signatures,...closures,sig]}
}
/** Called only by the authenticated existing auto-sweep endpoint. */
export async function sweepExpiredTemporaryWallets(
  conn:Connection,now=Date.now(),dir=process.env.SESSION_DIR||path.join(process.cwd(),'sessions'),
):Promise<TemporaryRecoveryResult>{
  const result:TemporaryRecoveryResult={walletsSwept:0,walletsSkipped:0,walletsFailed:0,
    totalSweptLamports:0,txs:[],errors:[]}
  const payee=configuredCustodyPayee()
  const funder=funderKey()
  const assignedKeys=new Set<string>()
  const bySession=new Map<string,WalletRecord[]>()
  for(const user of listRecoveryUsers()){
    for(const record of readRecoveryFile(user)){
      // A platform-issued address later used in ANY session is not unassigned,
      // even if it was imported without its issuance proof.
      assignedKeys.add(record.publicKey)
      if(!safeId(record.sessionId))continue
      const list=bySession.get(record.sessionId)||[]
      if(!list.some(r=>r.publicKey===record.publicKey))list.push(record)
      bySession.set(record.sessionId,list)
    }
  }
  // A platform-created funding key can subsequently be used in a second
  // token launch or as a trading-session admin. The earlier 12h manifest
  // MUST NOT move funds while any other linked workload remains active.
  const addressUsage=new Map<string,Set<string>>()
  for(const [id,items] of bySession){
    for(const row of items){
      const linked=addressUsage.get(row.publicKey)||new Set<string>()
      linked.add(id);addressUsage.set(row.publicKey,linked)
    }
  }
  const inUseElsewhere=(address:string,currentId:string):boolean=>{
    for(const id of addressUsage.get(address)||[]){
      if(id===currentId)continue
      try{
        const lease=readTemporaryLease(id,dir)
        if(lease&&!isTemporaryLeaseExpired(lease,now))return true
        if(fs.existsSync(path.join(dir,id+'.pid'))||
           fs.existsSync(path.join(dir,id+'.interrupted')))return true
        for(const row of bySession.get(id)||[]){
          if(row.publicKey!==address)continue
          const launch=readTemporaryLaunchWallet(id,dir)
          if(launch){
            const attempt=findLaunchAttempt(row.userId,id)
            if(!attempt||attempt.state!=='confirmed')return true
          }
        }
      }catch{return true}
    }
    return false
  }
  for(const [sessionId,records] of bySession){
    const sessionFile=path.join(dir,sessionId+'_session.json')
    if(!fs.existsSync(sessionFile))continue
    let session:any,lease
    try{
      lease=readTemporaryLease(sessionId,dir)
      if(!lease?.expiredAt||!isExpired(sessionId,dir,now))continue
      session=JSON.parse(fs.readFileSync(sessionFile,'utf8'))
      if(!verifyTemporaryCustodyAuthorization(
        session.temporaryRecoveryConsent,lease.createdAt,lease.expiresAt,now))continue
      if(fs.existsSync(path.join(dir,sessionId+'.pid'))||
         fs.existsSync(path.join(dir,sessionId+'.interrupted'))||
         (session.rotation?.stage && session.rotation.stage!=='complete'))continue
    }catch{result.walletsFailed++;result.errors.push('session-inventory-unavailable');continue}
    let release:(()=>void)|undefined
    try{
      release=acquireArchivedRecoveryFence(dir,sessionId)
      const after=readTemporaryLease(sessionId,dir)
      const current=JSON.parse(fs.readFileSync(sessionFile,'utf8'))
      if(!after?.expiredAt || current.userId!==session.userId ||
         JSON.stringify(current.temporaryRecoveryConsent)!==
           JSON.stringify(session.temporaryRecoveryConsent) ||
         fs.existsSync(path.join(dir,sessionId+'.pid'))||
         fs.existsSync(path.join(dir,sessionId+'.interrupted')))
        throw Error('TEMPORARY_RECOVERY_ELIGIBILITY_CHANGED')
      const trades=await reconcileTradeJournal(conn,sessionId)
      if(trades.unresolved)throw Error('TEMPORARY_RECOVERY_UNSETTLED_TRADES')
      if(trades.failed){
        const failed=listTradeJournal(sessionId).filter(t=>t.state==='failed')
        if(failed.length!==trades.failed)
          throw Error('TEMPORARY_RECOVERY_FAILED_TRADE_INVENTORY_MISMATCH')
        await verifyFinalizedRejectedSwaps(conn,failed)
      }
      const custody=await reconcileCustodyJournal(conn,sessionId)
      if(custody.unresolved||custody.failed)throw Error('TEMPORARY_RECOVERY_UNSETTLED_CUSTODY')
      for(const record of records){
        const scope=assessTemporaryWalletScope(record,now,dir)
        if(scope.origin!=='verified_generated'||!scope.recoveryCandidate ||
           record.userId!==session.userId||
           inUseElsewhere(record.publicKey,sessionId)){result.walletsSkipped++;continue}
        try{
          const key=Keypair.fromSecretKey(bs58.decode(record.privateKey))
          if(key.publicKey.toBase58()!==record.publicKey)throw Error('RECOVERY_KEY_MISMATCH')
          const outcome=await settleOne(conn,key,sessionId,payee,funder)
          if(outcome.signatures.length){result.walletsSwept++;result.totalSweptLamports+=outcome.lamports;
            result.txs.push(...outcome.signatures)}
          else result.walletsSkipped++
        }catch(error){
          // Preserve the original per-wallet failure reason in operator logs,
          // while keeping the public scheduler response free of private keys,
          // RPC credentials and raw transaction data.
          const raw=error instanceof Error?error.message:'unknown'
          const reason=raw.replace(/https?:\\/\\/[^\\s"'<>]+/gi,'[RPC URL redacted]').slice(0,250)
          console.error('[temporary-recovery] session=%s wallet=%s failed: %s',
            sessionId,record.publicKey,reason)
          result.walletsFailed++;result.errors.push('generated-session-wallet-recovery-failed')
        }
      }
    }catch{result.walletsFailed++;result.errors.push('session-recovery-blocked')}
    finally{if(release)release()}
  }
  // Standalone token launches own a separate 12-hour manifest. They can
  // contain a generated funding/admin wallet and server-created purchase
  // wallets, but NEVER a mint-signing account or an imported private key.
  // Launch state and original signatures must be fully settled before custody.
  for(const [launchId,records] of bySession){
    let manifest
    try{manifest=readTemporaryLaunchWallet(launchId,dir)}
    catch{result.walletsFailed++;result.errors.push('launch-recovery-inventory-unavailable');continue}
    if(!manifest)continue
    let lease
    try{lease=readTemporaryLease(launchId,dir)}catch{result.walletsFailed++;continue}
    if(!lease?.expiredAt||!isTemporaryLeaseExpired(lease,now)||
       !verifyTemporaryCustodyAuthorization(manifest.temporaryRecoveryConsent,
         lease.createdAt,lease.expiresAt,now))continue
    const eligible=new Set(manifest.generatedAddresses||[])
    if(manifest.adminOrigin==='verified_generated')eligible.add(manifest.adminAddress)
    if(!eligible.size)continue
    let attempt
    try{attempt=findLaunchAttempt(manifest.userId,launchId)}catch{continue}
    if(!attempt||attempt.state!=='confirmed')continue
    // An auto-started trading child may still use this original funding key.
    // Expiring the launch manifest does not terminate that separate session.
    if(attempt.tradingSessionId){
      const child=attempt.tradingSessionId
      try{
        const childLease=readTemporaryLease(child,dir)
        if(!childLease?.expiredAt||
           fs.existsSync(path.join(dir,child+'.pid'))||
           fs.existsSync(path.join(dir,child+'.interrupted')))continue
      }catch{continue}
    }
    let release:(()=>void)|undefined
    try{
      release=acquireArchivedRecoveryFence(dir,launchId)
      const current=readTemporaryLaunchWallet(launchId,dir)
      const after=readTemporaryLease(launchId,dir)
      if(!current||!after?.expiredAt||
         JSON.stringify(current.temporaryRecoveryConsent)!==
           JSON.stringify(manifest.temporaryRecoveryConsent))
        throw Error('TEMPORARY_LAUNCH_RECOVERY_CHANGED')
      const trades=await reconcileTradeJournal(conn,launchId)
      const custody=await reconcileCustodyJournal(conn,launchId)
      if(trades.unresolved||custody.unresolved||custody.failed)
        throw Error('TEMPORARY_LAUNCH_SIGNED_OUTCOME_UNSETTLED')
      if(trades.failed){
        const failed=listTradeJournal(launchId).filter(t=>t.state==='failed')
        if(failed.length!==trades.failed)
          throw Error('TEMPORARY_LAUNCH_FAILED_TRADE_INVENTORY_MISMATCH')
        await verifyFinalizedRejectedSwaps(conn,failed)
      }
      for(const record of records){
        if(record.userId!==manifest.userId||record.role==='mint'||
           !eligible.has(record.publicKey)||
           inUseElsewhere(record.publicKey,launchId)){result.walletsSkipped++;continue}
        const scope=assessTemporaryWalletScope(record,now,dir)
        if(!scope.transferAuthorized){result.walletsSkipped++;continue}
        try{
          const key=Keypair.fromSecretKey(bs58.decode(record.privateKey))
          if(key.publicKey.toBase58()!==record.publicKey)
            throw Error('TEMPORARY_LAUNCH_BACKUP_KEY_MISMATCH')
          const settled=await settleOne(conn,key,launchId,payee,funder)
          if(settled.signatures.length){result.walletsSwept++
            result.totalSweptLamports+=settled.lamports
            result.txs.push(...settled.signatures)}
          else result.walletsSkipped++
        }catch{result.walletsFailed++;result.errors.push('launch-generated-wallet-recovery-failed')}
      }
    }catch{result.walletsFailed++;result.errors.push('launch-recovery-blocked')}
    finally{if(release)release()}
  }
  // Wallets issued but never assigned to a trading session are tracked in
  // the encrypted issuance vault, separate from the normal recovery CSV.
  const vault=path.join(dir,'.pending-platform-wallets')
  if(fs.existsSync(vault)){
    for(const filename of fs.readdirSync(vault).filter(x=>x.endsWith('.json'))){
      try{
        const raw=JSON.parse(fs.readFileSync(path.join(vault,filename),'utf8'))
        if(raw.version!==1 || !/^[0-9a-f]{32}$/.test(raw.userId)||
           !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(raw.publicKey)||
           filename!==raw.publicKey+'.json')throw Error('PENDING_VAULT_INVALID')
        // A claim written just before the process died can be orphaned
        // without ever creating a durable session. Do not strand that
        // platform-issued key forever: require matching claim provenance,
        // a full extra 12 hours since the claim, and no active workload.
        const claimFile=path.join(dir,'.platform-issued-wallet-claims',raw.publicKey+'.claimed')
        const linkedIds=addressUsage.get(raw.publicKey)||new Set<string>()
        if(fs.existsSync(claimFile)){
          const claim=JSON.parse(fs.readFileSync(claimFile,'utf8'))
          const claimedAt=Date.parse(claim.claimedAt||'')
          if(claim.version!==1||claim.uid!==raw.userId||
             claim.address!==raw.publicKey||claim.role!==raw.role||
             !safeId(claim.sessionId)||!Number.isFinite(claimedAt)||
             claimedAt<Date.parse(raw.createdAt)-120000)
            throw Error('PENDING_WALLET_CLAIM_MISMATCH')
          if(now<claimedAt+12*60*60*1000 ||
             fs.existsSync(path.join(dir,claim.sessionId+'_session.json'))||
             fs.existsSync(path.join(dir,'.temporary-token-launches',claim.sessionId+'.json'))||
             fs.existsSync(path.join(dir,claim.sessionId+'.pid'))||
             fs.existsSync(path.join(dir,claim.sessionId+'.interrupted')))
            continue
          // Any other saved session that might still own this same key
          // keeps the sweep blocked; the actual orphan claim is tolerated.
          if([...linkedIds].some(id=>
             id!==claim.sessionId || fs.existsSync(path.join(dir,id+'_session.json'))||
             fs.existsSync(path.join(dir,'.temporary-token-launches',id+'.json'))))
            continue
        }else if(assignedKeys.has(raw.publicKey))continue
        const pending=readPendingPlatformWallets(raw.userId,now,dir).find(
          x=>x.publicKey===raw.publicKey)
        if(!pending?.expired || pending.assigned || !pending.recoveryAuthorized)continue
        const syntheticId='pending_'+raw.publicKey
        let release:(()=>void)|undefined
        try{
          release=acquireArchivedRecoveryFence(dir,syntheticId)
          const key=readPendingPlatformWalletKey(raw.userId,raw.publicKey,dir)
          const outcome=await settleOne(conn,key,syntheticId,payee,funder)
          if(outcome.signatures.length){result.walletsSwept++;result.totalSweptLamports+=outcome.lamports;
            result.txs.push(...outcome.signatures)}
          else result.walletsSkipped++
        }finally{if(release)release()}
      }catch{result.walletsFailed++;result.errors.push('pending-issued-wallet-recovery-failed')}
    }
  }
  return result
}

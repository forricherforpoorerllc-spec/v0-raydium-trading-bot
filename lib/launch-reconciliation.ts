/**
 * Reconcile a saved launch against the ORIGINAL signed receipt journals.
 * No transaction construction, wallet keys, Jupiter orders, or rebroadcasts.
 *
 * A confirmed receipt must refer to a complete, same-slot bundle (when Jito
 * was used), AND to the requested mint/pool account existing on chain.
 * Only modern requests with an explicit operation type can be auto-promoted.
 * Older ambiguous registry entries remain visible for manual inspection.
 */
import {Connection,PublicKey} from '@solana/web3.js'
import {TOKEN_PROGRAM_ID,TOKEN_2022_PROGRAM_ID,getAssociatedTokenAddressSync,getAccount} from '@solana/spl-token'
import {reconcileTradeJournal,listTradeJournal,TradeJournalEntry} from '@/src/tradeJournal'
import {reconcileCustodyJournal,listCustodyJournal} from '@/src/custodyJournal'
import {swapConfig} from '@/src/swapConfig'
import {LaunchAttempt,updateLaunchAttempt,recordConfirmedLaunchOutcome} from '@/lib/launch-attempts'
import {verifyFinalizedAtomicLaunchFee} from '@/lib/launch-atomic-fee-receipt'

type ChainCheck={
  refreshed:boolean
  tradeConfirmed:number
  tradeUnknown:number
  custodyConfirmed:number
  custodyUnknown:number
  creationProven:boolean
  reason:string
}

function earliestVerifiedBundle(
  entries:TradeJournalEntry[],requiredCreateSignature?:string,
  expectedBundleSize?:number,requiredBuyers?:string[]
):boolean {
  const groups=new Map<string,TradeJournalEntry[]>()
  for(const entry of entries){
    if(entry.kind!=='jito-bundle'||!entry.bundleKey)continue
    const group=groups.get(entry.bundleKey)||[]
    group.push(entry)
    groups.set(entry.bundleKey,group)
  }
  if(groups.size===0)return false
  // New single-bundle AMM v4 launches never permit multiple signed attempts.
  if(expectedBundleSize!==undefined && groups.size!==1)return false
  const first=[...groups.values()].sort((a,b)=>
    a.map(e=>e.createdAt).sort()[0].localeCompare(b.map(e=>e.createdAt).sort()[0]))[0]
  const n=first[0]?.bundleSize
  if(!Number.isSafeInteger(n)||!n||first.length!==n)return false
  if(new Set(first.map(e=>e.signature)).size!==n)return false
  if(expectedBundleSize!==undefined&&n!==expectedBundleSize)return false
  if(requiredCreateSignature&&!first.some(e=>e.signature===requiredCreateSignature))return false
  if(requiredBuyers){
    if(!requiredCreateSignature||!Array.isArray(requiredBuyers)||
       requiredBuyers.length!==n-2||
       new Set(requiredBuyers).size!==requiredBuyers.length)return false
    const creator=first.find(e=>e.signature===requiredCreateSignature)?.payer
    if(!creator||requiredBuyers.includes(creator)||
       first.filter(e=>e.payer===creator).length!==2)return false
    for(const buyer of requiredBuyers){
      if(first.filter(e=>e.payer===buyer).length!==1)return false
    }
  }
  if(first.some(e=>e.state!=='confirmed'||!Number.isSafeInteger(e.slot)))return false
  return new Set(first.map(e=>e.slot)).size===1
}

export async function reconcileSavedLaunchAttempt(
  connection:Connection,userId:string,attempt:LaunchAttempt,
):Promise<ChainCheck> {
  const id=attempt.requestId
  const fallback=(reason:string):ChainCheck=>({
    refreshed:false,tradeConfirmed:0,tradeUnknown:0,
    custodyConfirmed:0,custodyUnknown:0,creationProven:false,reason,
  })
  // Confirmed launch is terminal for the mint/pool. Its separately paid
  // platform fee may nevertheless be unresolved after a response timeout.
  // Look up the ONE original signature whose intent was journaled before send.
  // Never create a new fee transaction or infer fee settlement from other
  // custody transfers in the same launch session.
  if(attempt.state==='confirmed'){
    if(attempt.platformFeeStatus!=='needs_review')
      return fallback('Confirmed launch and recorded fee status already final')
    if(attempt.platformFeeMode==='atomic-create'){
      if(!attempt.platformFeeSignature||!attempt.platformFeeRecipient||
        !attempt.platformFeeLamports)
        return fallback('Original atomic fee expectation incomplete; do not resend')
      try{
        const check=await verifyFinalizedAtomicLaunchFee(
          connection,attempt.platformFeeSignature,attempt.ownerWallet,
          attempt.platformFeeRecipient,attempt.platformFeeLamports)
        if(!check.proven)return fallback(
          'Original atomic fee receipt still unresolved: '+check.reason+'; do not resend')
        recordConfirmedLaunchOutcome(userId,id,{
          platformFeeStatus:'confirmed',
          platformFeeSignature:check.signature,
          note:'Original finalized pool-create transaction contains exactly one expected platform fee'
        })
        return {...fallback('Original atomic platform fee reconciled'),
          refreshed:true,creationProven:true}
      }catch{
        return fallback('Original atomic platform fee RPC unavailable; do not resend')
      }
    }
    try{
      await reconcileCustodyJournal(connection,id)
      const records=listCustodyJournal(id)
      const fees=records.filter(e=>e.purpose==='launch-fee')
      if(fees.length!==1)
        return fallback(fees.length?
          'Multiple launch-fee receipts require individual review without replay':
          'No identified launch-fee receipt; inspect original operation before payment')
      const fee=fees[0]
      const confirmed=fee.state==='confirmed'
      recordConfirmedLaunchOutcome(userId,id,{
        platformFeeStatus:confirmed?'confirmed':'needs_review',
        platformFeeSignature:fee.signature,
        note:confirmed?
          'Original platform-fee transaction confirmed on chain':
          'Original platform-fee receipt '+fee.state+'; do not resend before review',
      })
      return {
        refreshed:true,tradeConfirmed:0,tradeUnknown:0,
        custodyConfirmed:records.filter(e=>e.state==='confirmed').length,
        custodyUnknown:records.filter(e=>e.state!=='confirmed'&&e.state!=='failed').length,
        creationProven:true,
        reason:confirmed?'Original platform fee reconciled':
          'Original fee signature saved; receipt still requires review',
      }
    }catch{
      return fallback('Fee reconciliation unavailable; original signed receipt retained')
    }
  }
  if(attempt.state==='rejected_before_submission')return fallback('Rejected before submission')
  try{
    await reconcileTradeJournal(connection,id)
    await reconcileCustodyJournal(connection,id)
    const trades=listTradeJournal(id)
    const custody=listCustodyJournal(id)
    const checked:ChainCheck={
      refreshed:true,
      tradeConfirmed:trades.filter(e=>e.state==='confirmed').length,
      tradeUnknown:trades.filter(e=>e.state!=='confirmed'&&e.state!=='failed').length,
      custodyConfirmed:custody.filter(e=>e.state==='confirmed').length,
      custodyUnknown:custody.filter(e=>e.state!=='confirmed'&&e.state!=='failed').length,
      creationProven:false,
      reason:'Original receipts refreshed; launch not yet fully verified',
    }
    if(!attempt.operation || !attempt.mintAddress){
      checked.reason='Original record lacks a verified operation or mint identity'
      return checked
    }
    const mint=new PublicKey(attempt.mintAddress)
    const mintAccount=await connection.getAccountInfo(mint,'confirmed')
    const mintValid=!!mintAccount &&
      (mintAccount.owner.equals(TOKEN_PROGRAM_ID) ||
       mintAccount.owner.equals(TOKEN_2022_PROGRAM_ID))
    if(!mintValid) {
      checked.reason='Original mint not verified on chain'
      return checked
    }
    if(attempt.operation==='mint-only'){
      // The prepared mint is freshly generated and recorded before signing.
      // A fee receipt alone is insufficient: the MINT MUST exist on chain.
      checked.creationProven=custody.some(e=>e.state==='confirmed')
    }else if(attempt.operation==='pumpfun'){
      if(attempt.platformFeeMode==='atomic-create'){
        // Pump CreateV2 mints Token-2022 and produces an actual bonding
        // curve. A Jito group or a platform-fee receipt on its own cannot
        // certify successful token creation or the requested first buy.
        if(!mintAccount?.owner.equals(TOKEN_2022_PROGRAM_ID)||
           !attempt.poolId||!attempt.platformFeeSignature){
          checked.reason='Native Pump mint, curve or original create signature missing'
          return checked
        }
        const curve=new PublicKey(attempt.poolId)
        const info=await connection.getAccountInfo(curve,'confirmed')
        if(!info?.owner.equals(new PublicKey(
          '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P'))){
          checked.reason='Native Pump curve not yet verified on chain'
          return checked
        }
        let tokensVerified=attempt.nativePumpCreatorBuy===false
        if(attempt.nativePumpCreatorBuy===true){
          try{
            const owner=new PublicKey(attempt.ownerWallet)
            const ata=getAssociatedTokenAddressSync(
              mint,owner,false,TOKEN_2022_PROGRAM_ID)
            const token=await getAccount(connection,ata,'confirmed',
              TOKEN_2022_PROGRAM_ID)
            tokensVerified=token.amount>0n&&token.owner.equals(owner)&&
              token.mint.equals(mint)
          }catch{tokensVerified=false}
        }
        const original=attempt.platformFeeSignature
        const direct=attempt.nativePumpCreatorBuy===false&&
          trades.length===1&&trades[0].kind==='pool-create'&&
          trades[0].signature===original&&
          trades[0].state==='confirmed'&&
          Number.isSafeInteger(trades[0].slot)&&
          (!attempt.bundleId||
            attempt.bundleId==='RPC_DIRECT_'+original)
        const bundled=attempt.nativePumpCreatorBuy===true&&
          earliestVerifiedBundle(trades,original,3)&&
          trades.every(e=>e.payer===attempt.ownerWallet)
        checked.creationProven=tokensVerified&&(direct||bundled)
      }else checked.creationProven=earliestVerifiedBundle(trades)
    }else if(attempt.operation==='raydium-pool'||attempt.operation==='raydium-amm-v4'||attempt.operation==='pumpswap-pool'||attempt.operation==='launchlab-standard'){
      if(attempt.poolId){
        const poolAccount=await connection.getAccountInfo(
          new PublicKey(attempt.poolId),'confirmed')
        const poolOwnerProven=!!poolAccount&&
          poolAccount.owner.equals(attempt.operation==='pumpswap-pool'
            ?new PublicKey('pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA')
            :attempt.operation==='launchlab-standard'
              ?new PublicKey('LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj')
              :attempt.operation==='raydium-amm-v4'
                ?new PublicKey('675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8')
                :new PublicKey(swapConfig.RAYDIUM_CPMM))
        // A CPMM pool-only launch does not need Jito. Its one finalized
        // direct-RPC signature is the atomic pool+platform-fee transaction.
        // Do not require a nonexistent Jito bundle, but never mistake a
        // finalized fee transfer for a pool without checking its program.
        const isDirect=attempt.bundleId?.startsWith('RPC_DIRECT_')===true
        const original=attempt.platformFeeSignature
        const directReceipt=isDirect&&!!original&&trades.length===1&&
          trades[0].kind==='pool-create'&&
          trades[0].signature===original&&
          trades[0].state==='confirmed'&&
          Number.isSafeInteger(trades[0].slot)&&
          attempt.bundleId==='RPC_DIRECT_'+original
        let buyersVerified=true
        if(attempt.operation==='raydium-amm-v4'){
          // The persisted buyers must have received the requested token.
          // A finalized tip and pool alone cannot certify three purchases.
          const count=attempt.snipeCount
          if(!Array.isArray(attempt.buyerWallets)||
             typeof count!=='number'||!Number.isSafeInteger(count)||
             count<1||count>3||attempt.buyerWallets.length!==count)
            return {...checked,reason:'AMM v4 initial buyer identities incomplete'}
          for(const address of attempt.buyerWallets){
            try{
              const buyer=new PublicKey(address)
              const ata=getAssociatedTokenAddressSync(mint,buyer)
              const account=await getAccount(connection,ata,'confirmed')
              if(!account.mint.equals(mint)||!account.owner.equals(buyer)||
                 account.amount<=0n){buyersVerified=false;break}
            }catch{buyersVerified=false;break}
          }
        }
        checked.creationProven=poolOwnerProven&&buyersVerified&&
          (isDirect
            ?Boolean(directReceipt)
            :earliestVerifiedBundle(
              trades,
              attempt.platformFeeMode==='atomic-create'
                ?original||'ORIGINAL_CREATE_SIGNATURE_MISSING'
                :undefined,
              attempt.operation==='raydium-amm-v4'
                ?(attempt.snipeCount||0)+2:undefined,
              attempt.operation==='raydium-amm-v4'?attempt.buyerWallets:undefined))
      }
    }
    if(!checked.creationProven){
      checked.reason='Creation receipts or requested pool not yet fully verified'
      return checked
    }
    // For NEW CPMM atomic-fee attempts, inspect the original finalized
    // signed create transaction. A landed bundle alone does not prove the
    // intended amount/recipient in that transaction.
    let verifiedAtomicFee=false
    let feeReason=''
    if((attempt.operation==='raydium-pool'||attempt.operation==='raydium-amm-v4'||attempt.operation==='pumpswap-pool'||attempt.operation==='launchlab-standard'||attempt.operation==='pumpfun')&&attempt.platformFeeMode==='atomic-create'){
      if(!attempt.platformFeeSignature||!attempt.platformFeeRecipient||
        !Number.isSafeInteger(attempt.platformFeeLamports)||
        (attempt.platformFeeLamports||0)<=0){
        feeReason='Original atomic fee expectation incomplete; manual review'
      }else{
        try{
          const fee=await verifyFinalizedAtomicLaunchFee(
            connection,attempt.platformFeeSignature,attempt.ownerWallet,
            attempt.platformFeeRecipient,attempt.platformFeeLamports!)
          verifiedAtomicFee=fee.proven
          if(!fee.proven)feeReason=fee.reason
        }catch{
          feeReason='Original atomic fee RPC receipt unavailable'
        }
      }
    }
    // The pool and its original group are fully verified: release the
    // idempotency lock without ever creating a new platform payment.
    // Uncertain atomic fees remain visible for a separate read-only refresh.
    const atomic=(attempt.operation==='raydium-pool'||attempt.operation==='raydium-amm-v4'||attempt.operation==='pumpswap-pool'||attempt.operation==='launchlab-standard'||attempt.operation==='pumpfun')&&
      attempt.platformFeeMode==='atomic-create'
    // The AMM v4 POST and restart reconciliation must use the same fee gate.
    // Keep the existing reservation when the original atomic receipt is unresolved.
    const pendingAtomicFee=(attempt.operation==='raydium-amm-v4'||
      (attempt.operation==='pumpfun'&&attempt.platformFeeMode==='atomic-create'))&&
      (!atomic||!verifiedAtomicFee)
    if(pendingAtomicFee){
      updateLaunchAttempt(userId,id,{
        state:'needs_review',platformFeeStatus:'needs_review',
        note:'Pool receipts verified; original atomic platform fee remains unresolved: '+
          (feeReason||'Original atomic fee expectation incomplete')+'; do not resend',
      })
      checked.reason='Original pool verified; atomic fee unresolved; retry remains blocked'
      return checked
    }
    updateLaunchAttempt(userId,id,{
      state:'confirmed',
      mintAddress:attempt.mintAddress,
      poolId:attempt.poolId,
      bundleId:attempt.bundleId,
      ...(atomic?{
        platformFeeStatus:verifiedAtomicFee?'confirmed' as const:'needs_review' as const,
        platformFeeSignature:attempt.platformFeeSignature
      }:{}),
      note:atomic
        ?(verifiedAtomicFee
          ?'Original pool and exact atomic platform-fee transfer confirmed on chain'
          :'Pool creation confirmed; platform fee requires read-only reconciliation: '+feeReason)
        :'Original mint/pool confirmed by refreshed on-chain receipts; review ancillary steps separately',
    })
    checked.reason=atomic
      ?(verifiedAtomicFee?'Original pool and exact atomic fee confirmed':
         'Original pool confirmed; platform fee receipt requires further review')
      :'Original mint/pool confirmed from on-chain receipts'
    return checked
  }catch(error:any){
    // Preserve known receipt state and the active recovery reference on RPC
    // failures, lock conflicts, or incomplete/partial Jito bundle landings.
    return fallback('Reconciliation requires further review: '+
      String(error?.message||error).replace(/https?:\/\/[^\s"'<>]+/gi,'[RPC URL hidden]').slice(0,180))
  }
}

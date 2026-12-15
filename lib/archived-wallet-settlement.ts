/** Confirm that all custody/trade submissions relevant to an archived wallet
 * are finalized. Sessions may continue with NEW trading wallets; their newer
 * receipts must not delay an independently retired wallet's twelve-hour sweep.
 * Read-only RPC resolution only; NEVER resend a transaction.
 */
import type { Connection } from '@solana/web3.js'
import { listTradeJournal, markTradeJournal } from '@/src/tradeJournal'
import { listCustodyJournal, markCustodyJournal } from '@/src/custodyJournal'
import { requireResolvedForwardWallets } from '@/src/authorizedSpotForward'
import {verifyFinalizedRejectedSwaps} from '@/src/finalizedFailedTradeGuard'

type Entry = { signature:string; state:string; createdAt:string; payer:string; kind?:string }
export async function verifyArchivedWalletReceipts(
  conn:Connection, sessionId:string, walletAddress:string, archivedAt:string,
  sessionDir:string,
):Promise<void>{
  const cutoff=Date.parse(archivedAt)
  if(!Number.isFinite(cutoff))throw Error('ARCHIVED_WALLET_INVALID_ARCHIVE_TIME')
  requireResolvedForwardWallets([walletAddress],sessionDir)
  const trades=listTradeJournal(sessionId)
  const custody=listCustodyJournal(sessionId)
  const verify=async(
    entries:readonly Entry[],
    kind:'trade'|'custody',
  )=>{
    for(const item of entries){
      const when=Date.parse(item.createdAt)
      if(!Number.isFinite(when))throw Error('ARCHIVED_WALLET_RECEIPT_TIME_INVALID')
      if(when>cutoff){
        if(kind==='trade' && item.payer===walletAddress)
          throw Error('ARCHIVED_WALLET_REUSED_AFTER_RETIREMENT')
        // Later-lap operations on OTHER wallets do not delay this archive.
        // Recovery custody receipts signed by THIS wallet must settle before
        // the scheduler can issue another closure or transfer.
        if(item.payer!==walletAddress)continue
      }
      if(item.state==='confirmed')continue
      if(item.state==='failed'){
        if(kind!=='trade'||item.kind!=='swap')
          throw Error('ARCHIVED_WALLET_EARLIER_RECEIPT_FAILED')
        await verifyFinalizedRejectedSwaps(conn,[{
          signature:item.signature,state:'failed',kind:'swap',
        }])
        continue
      }
      const result=await conn.getSignatureStatuses([item.signature],{searchTransactionHistory:true})
      const state=result.value?.[0]
      if(!state || state.confirmationStatus!=='finalized')
        throw Error('ARCHIVED_WALLET_ORIGINAL_TRANSACTION_UNRESOLVED')
      if(state.err){
        if(kind==='trade'&&item.kind==='swap'){
          markTradeJournal(item.signature,'failed',sessionId,'Finalized chain rejection',state.slot)
          continue
        }
        if(kind==='trade')markTradeJournal(item.signature,'failed',sessionId,'Finalized chain error',state.slot)
        else markCustodyJournal(item.signature,'failed','Finalized chain error',sessionId)
        throw Error('ARCHIVED_WALLET_ORIGINAL_TRANSACTION_FAILED')
      }
      if(kind==='trade')markTradeJournal(item.signature,'confirmed',sessionId,'Finalized before archived recovery',state.slot)
      else markCustodyJournal(item.signature,'confirmed','Finalized before archived recovery',sessionId)
    }
  }
  await verify(trades,'trade')
  await verify(custody,'custody')
}

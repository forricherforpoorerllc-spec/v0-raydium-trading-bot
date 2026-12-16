/**
 * Verified pool-ONLY direct RPC settlement (Raydium CPMM or PumpSwap). No initial buys -> no reason to
 * require a Jito bundle or spend an additional Jito tip. This is a single,
 * pre-signed, atomic Solana pool-create + platform-fee transaction.
 *
 * The ORIGINAL signature is recorded on the persistent trade journal before
 * the first send. On any ambiguous submission/status no retry or replacement
 * transaction is attempted; read-only recovery owns the next decision.
 */
import {Connection,VersionedTransaction} from '@solana/web3.js'
import bs58 from 'bs58'
import {prepareTradeJournal,markTradeJournal} from '../tradeJournal'
import {verifySignedVersionedTransaction} from './verifiedJitoLaunchEnvelope'

export type VerifiedDirectCpmmOutcome={
  status:'landed'|'failed'|'timeout'
  bundleId:string // Legacy dashboard field; explicitly prefixed RPC_DIRECT
  signatures:[string]
  transport:'rpc-direct'
}

const sleep=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms))

export async function submitVerifiedDirectPoolOnly(
  transaction:VersionedTransaction,
  connection:Connection,
  sessionId:string,
  timeoutMs=45000,
  preflightMode:'standard'|'simulate-before-relay'='standard',
):Promise<VerifiedDirectCpmmOutcome>{
  if(process.env.DRY_RUN==='true')
    throw Error('CPMM_DIRECT_DRY_RUN_BROADCAST_FORBIDDEN')
  if(!/^[a-zA-Z0-9_.-]{1,128}$/.test(sessionId))
    throw Error('CPMM_DIRECT_INVALID_SESSION_ID')
  if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1000||timeoutMs>120000)
    throw Error('CPMM_DIRECT_INVALID_RECEIPT_TIMEOUT')
  verifySignedVersionedTransaction(transaction)
  if(preflightMode==='simulate-before-relay'){
    // Mainnet public RPC pools can simulate a fresh blockhash successfully
    // and reject the SAME bytes on their second, load-balanced preflight.
    // Verify signed bytes ourselves first; only skip the duplicate RPC
    // preflight, never bypass the signed simulation or finality checks.
    const simulation=await connection.simulateTransaction(transaction,{
      sigVerify:true,commitment:'confirmed'
    })
    if(simulation.value.err)
      throw Error('LAUNCH_DIRECT_SIGNED_SIMULATION_FAILED: '+
        JSON.stringify(simulation.value.err).slice(0,240))
  }
  const signature=bs58.encode(Buffer.from(transaction.signatures[0]))
  const bundleId='RPC_DIRECT_'+signature
  // This durable record precedes any network submission.
  prepareTradeJournal(transaction,signature,'pool-create',sessionId)
  // The RPC may retransmit these SAME signed bytes for packet delivery.
  // This is NOT a second API submission, new blockhash or new fee signature.
  let sentSignature:string
  try{
    sentSignature=await connection.sendRawTransaction(transaction.serialize(),{
      skipPreflight:preflightMode==='simulate-before-relay',
      preflightCommitment:'confirmed',maxRetries:20
    })
  }catch(error:any){
    markTradeJournal(signature,'unknown',sessionId,'Original pool-create transport outcome ambiguous; do not resend')
    throw Error('CPMM_DIRECT_SEND_OUTCOME_UNKNOWN: '+String(error?.message||error).slice(0,260))
  }
  if(sentSignature!==signature){
    markTradeJournal(signature,'unknown',sessionId,'RPC returned a different signature; reconcile original only')
    throw Error('CPMM_DIRECT_RPC_SIGNATURE_MISMATCH')
  }
  markTradeJournal(signature,'submitted',sessionId,'Original signed pool-create accepted by RPC')
  const deadline=Date.now()+timeoutMs
  while(Date.now()<deadline){
    let status
    try{
      const reply=await connection.getSignatureStatus(signature,{searchTransactionHistory:true})
      status=reply.value
    }catch{
      // Provider outage does not prove that a transaction failed. Keep
      // checking original signature without submitting any new transaction.
      await sleep(800)
      continue
    }
    if(status?.confirmationStatus==='finalized'){
      if(status.err){
        markTradeJournal(signature,'failed',sessionId,'Original pool-create finalized with execution error')
        return {status:'failed',bundleId,signatures:[signature],transport:'rpc-direct'}
      }
      markTradeJournal(signature,'confirmed',sessionId,
        'Original pool-create and its in-transaction platform fee finalized',
        status.slot)
      return {status:'landed',bundleId,signatures:[signature],transport:'rpc-direct'}
    }
    await sleep(800)
  }
  markTradeJournal(signature,'unknown',sessionId,
    'Original pool-create not finalized by deadline; never assume fee unpaid or retry')
  return {status:'timeout',bundleId,signatures:[signature],transport:'rpc-direct'}
}

/** Legacy name retained for the existing CPMM dashboard and CLI callers. */
export const submitVerifiedCpmmPoolOnly=submitVerifiedDirectPoolOnly

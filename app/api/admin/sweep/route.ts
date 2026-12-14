import { NextRequest, NextResponse } from 'next/server'
import * as fs from 'fs'
import * as path from 'path'
import { requireAdminToken } from '@/lib/admin-auth'
import { readRecoveryFile } from '@/lib/wallet-recovery'
import { getSessionManager } from '@/lib/session-manager'
import { acquireArchivedRecoveryFence } from '@/src/recoveryFence'
import { getConnectionWithFallback } from '@/lib/rpc'
import { listOutstandingLapFees,readLapFeePayout } from '@/src/lapTradeFeeLedger'
import { Keypair, PublicKey, Transaction, SystemProgram, LAMPORTS_PER_SOL } from '@solana/web3.js'
import { requireEmptyCustodyTokenInventory } from '@/src/custodyInventory'
import { submitCustodyTransfer } from '@/src/custodySettlement'
import { reconcileCustodyJournal } from '@/src/custodyJournal'
import { reconcileTradeJournal } from '@/src/tradeJournal'
import bs58 from 'bs58'

export const maxDuration = 300

/** Administrative SOL rescue. No auto retries and never drains a live session.
 * Requires an explicit session and keeps the historical wallet recovery keys.
 * All token mints must be empty before SOL is withdrawn.
 */
export async function POST(req: NextRequest) {
  const authErr = requireAdminToken(req)
  if (authErr) return authErr
  if (process.env.DRY_RUN === 'true') {
    return NextResponse.json({
      ok:false,error:'DRY_RUN_CUSTODY_BROADCAST_DISABLED',
    },{status:409})
  }
  let body: {userId?:string;sessionId?:string;publicKeys?:string[];destination?:string}
  try {body = await req.json()} catch {
    return NextResponse.json({ok:false,error:'Invalid JSON body'},{status:400})
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ok:false,error:'Invalid recovery request'},{status:400})
  }
  const safeId = body.userId
  const sessionId = body.sessionId
  if (!safeId || !/^[a-zA-Z0-9_-]{1,64}$/.test(safeId)) {
    return NextResponse.json({ok:false,error:'Invalid userId'},{status:400})
  }
  // A broad cross-session operation cannot be made atomic against a running
  // bot. Require one explicit stopped session per request.
  if (!sessionId || !/^[a-zA-Z0-9_.-]{1,128}$/.test(sessionId)) {
    return NextResponse.json({ok:false,error:'Explicit sessionId is required for safe recovery'},{status:400})
  }
  if (!body.destination) return NextResponse.json({ok:false,error:'Destination required'},{status:400})
  let destination: PublicKey
  try {
    destination = new PublicKey(body.destination)
    if (!PublicKey.isOnCurve(destination.toBuffer())) throw new Error('Off-curve destination')
  } catch {return NextResponse.json({ok:false,error:'Invalid destination'},{status:400})}

  try {
    const mgr = getSessionManager()
    return await mgr.withCustodyLock(sessionId,async () => {
      const sessionDir = process.env.SESSION_DIR || path.join(process.cwd(),'sessions')
      const releaseArchivedRecovery=acquireArchivedRecoveryFence(sessionDir,sessionId)
      try {
      const sessionFile = path.join(sessionDir,sessionId.endsWith('_session.json')?sessionId:sessionId+'_session.json')
      const session = JSON.parse(fs.readFileSync(sessionFile,'utf8'))
      const recordedSafeId = String(session.userId || '').replace(/[^a-zA-Z0-9_-]/g,'_').slice(0,64)
      if (recordedSafeId !== safeId) throw new Error('Session user identity mismatch')
      const allowed = new Set([
        ...(session.wallets || []),
        ...(session.archivedWallets || []),
        ...(session.holderWallets || []),
      ].map((record:any) => record.address))
      const records = readRecoveryFile(safeId).filter(record=>
        record.sessionId === sessionId &&
        record.role === 'trading' &&
        allowed.has(record.publicKey) &&
        (!body.publicKeys?.length || body.publicKeys.includes(record.publicKey))
      )
      const keys = new Map<string,Keypair>()
      for (const record of records) {
        if (!record.privateKey || keys.has(record.publicKey)) continue
        const kp = Keypair.fromSecretKey(bs58.decode(record.privateKey))
        if (kp.publicKey.toBase58() !== record.publicKey ||
            kp.publicKey.toBase58() === session.admin.address) {
          throw new Error('Invalid admin recovery wallet key/address')
        }
        keys.set(record.publicKey,kp)
      }
      if (!keys.size) return NextResponse.json({ok:false,error:'No eligible session wallets found'},{status:404})

      // Never bypass 0.5% obligations with a broad owner recovery transfer.
      // These wallets must first complete their signed atomic lap return.
      for(const address of keys.keys()){
        const pending=listOutstandingLapFees(sessionId,address)
        const payout=readLapFeePayout(sessionId,address)
        if(pending.length || payout?.state==='prepared')
          return NextResponse.json({
            ok:false,error:'LAP_TRADE_FEE_ATOMIC_SETTLEMENT_REQUIRED',
          },{status:409})
      }
      const conn = await getConnectionWithFallback()
      const trades = await reconcileTradeJournal(conn,sessionId)
      if (trades.unresolved > 0 || trades.failed > 0) {
        return NextResponse.json({ok:false,error:'Unresolved swap/Jito signature prevents administrative sweeping',unresolved:trades.unresolved},{status:409})
      }
      const journal = await reconcileCustodyJournal(conn,sessionId)
      if (journal.unresolved > 0 || journal.failed > 0) return NextResponse.json({
        ok:false,error:'Pending signed custody transfers must be reconciled before admin sweep',
        unresolved:journal.unresolved,
      },{status:409})
      for (const kp of keys.values()) await requireEmptyCustodyTokenInventory(conn,kp.publicKey)

      const txs:string[]=[]
      const failedWallets:string[]=[]
      let sentLamports=0
      for (const kp of keys.values()) {
        try {
          await requireEmptyCustodyTokenInventory(conn,kp.publicKey)
          const balance = await conn.getBalance(kp.publicKey,'confirmed')
          if (balance===0) continue
          const probe = new Transaction().add(SystemProgram.transfer({
            fromPubkey:kp.publicKey,toPubkey:destination,lamports:balance,
          }))
          probe.feePayer=kp.publicKey
          probe.recentBlockhash=(await conn.getLatestBlockhash('confirmed')).blockhash
          const fee=(await conn.getFeeForMessage(probe.compileMessage(),'confirmed')).value
          if (fee===null || !Number.isSafeInteger(fee) || fee<0) throw new Error('Unknown SOL recovery fee')
          const amount=balance-fee
          if (amount<=0) throw new Error('Wallet holds fee dust')
          const tx = new Transaction().add(SystemProgram.transfer({
            fromPubkey:kp.publicKey,toPubkey:destination,lamports:amount,
          }))
          const sig=await submitCustodyTransfer(conn,tx,kp,[],{sessionId})
          txs.push(sig)
          sentLamports+=amount
          if ((await conn.getBalance(kp.publicKey,'confirmed'))!==0) throw new Error('Unresolved SOL residual')
        } catch {failedWallets.push(kp.publicKey.toBase58())}
      }
      const data={walletsSwept:txs.length,walletsSkipped:keys.size-txs.length,
        totalSweptSol:sentLamports/LAMPORTS_PER_SOL,destination:destination.toBase58(),
        txCount:txs.length,txs:txs.slice(0,50),failedWallets,
      }
      if (failedWallets.length) {
        return NextResponse.json({ok:false,error:'Partial administrative sweep; reconcile unresolved wallet balances',data},{status:409})
      }
      return NextResponse.json({ok:true,data})
      } finally { releaseArchivedRecovery() }
    })
  } catch (error: any) {
    const message=error instanceof Error?error.message:String(error)
    return NextResponse.json({ok:false,error:message},{status:message.startsWith('CUSTODY_')?409:500})
  }
}

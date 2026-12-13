import { NextRequest, NextResponse } from 'next/server'
import * as fs from 'fs'
import * as path from 'path'
import { Keypair, PublicKey, Transaction, SystemProgram, LAMPORTS_PER_SOL } from '@solana/web3.js'
import bs58 from 'bs58'
import { decryptKey } from '@/lib/crypto'
import { requireAuth } from '@/lib/auth'
import { getUserId } from '@/lib/user'
import { getSessionManager } from '@/lib/session-manager'
import { acquireArchivedRecoveryFence } from '@/src/recoveryFence'
import { getConnectionWithFallback } from '@/lib/rpc'
import { recordFeeCollection } from '@/lib/analytics'
import { requireEmptyCustodyTokenInventory } from '@/src/custodyInventory'
import { submitCustodyTransfer } from '@/src/custodySettlement'
import { reconcileCustodyJournal } from '@/src/custodyJournal'
import { reconcileTradeJournal } from '@/src/tradeJournal'
import { recordUserRecoveryCompleted } from '@/lib/recovery-window'

export const maxDuration = 300

function uniqueTradingWallets(session: any): any[] {
  const records = [...(session.wallets || []),...(session.archivedWallets || []),...(session.holderWallets || [])]
  const map = new Map<string, any>()
  for (const item of records) {
    if (!item?.address || !item?.privateKey) throw new Error('Missing wallet recovery key or address')
    if (!map.has(item.address)) map.set(item.address,item)
  }
  return [...map.values()]
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{id: string}> },
) {
  const authErr = requireAuth(req)
  if (authErr) return authErr
  const {id} = await params
  const userId = getUserId(req)
  if (!userId) return NextResponse.json({ok:false,error:'User identity required'},{status:401})
  const mgr = getSessionManager()
  if (!mgr.checkOwnership(id,userId)) {
    return NextResponse.json({ok:false,error:'Session not found'},{status:404})
  }
  let body: {target?: string}
  try { body = await req.json() } catch {
    return NextResponse.json({ok:false,error:'Invalid JSON body'},{status:400})
  }
  // Validate user input before opening a custody lock or contacting RPC.
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ok:false,error:'Invalid request body'},{status:400})
  }
  if (body.target !== undefined) {
    if (typeof body.target !== 'string' || body.target.length > 64) {
      return NextResponse.json({ok:false,error:'Invalid sweep target'},{status:400})
    }
    try { new PublicKey(body.target) } catch {
      return NextResponse.json({ok:false,error:'Invalid sweep target'},{status:400})
    }
  }
  // The API does not share the CLI's in-memory dry-run custody ledger.
  // Refuse, rather than accidentally sending REAL SOL during a dry-run session.
  if (process.env.DRY_RUN === 'true') {
    return NextResponse.json({ok:false,error:'DRY_RUN_CUSTODY_BROADCAST_DISABLED'},{status:409})
  }
  try {
    return await mgr.withCustodyLock(id,async () => {
      const releaseArchivedRecovery=acquireArchivedRecoveryFence(
        process.env.SESSION_DIR || path.join(process.cwd(),'sessions'),id)
      try {

      if (!/^[a-zA-Z0-9_.-]{1,128}$/.test(id)) throw new Error('Invalid session ID')
      const sessionFile = path.join(process.env.SESSION_DIR || path.join(process.cwd(),'sessions'),
        id.endsWith('_session.json') ? id : id+'_session.json')
      const session = JSON.parse(fs.readFileSync(sessionFile,'utf8'))
      if (session.userId && session.userId !== userId) throw new Error('Session owner mismatch')
      const conn = await getConnectionWithFallback()
      const trades = await reconcileTradeJournal(conn,id)
      if (trades.unresolved > 0 || trades.failed > 0) {
        return NextResponse.json({ok:false,error:'Unresolved trade/Jito receipts; sweeping is blocked until reconciliation',unresolved:trades.unresolved},{status:409})
      }
      const journal = await reconcileCustodyJournal(conn,id)
      if (journal.unresolved > 0 || journal.failed > 0) return NextResponse.json({
        ok:false,error:'Pending custody receipts must be reconciled before sweeping',
        unresolved:journal.unresolved,
      },{status:409})
      const admin = Keypair.fromSecretKey(bs58.decode(decryptKey(session.admin.privateKey)))
      if (admin.publicKey.toBase58() !== session.admin.address) throw new Error('Invalid admin wallet identity')
      const target = body.target ? new PublicKey(body.target) : admin.publicKey
      const walletRecords = uniqueTradingWallets(session)
      const wallets: Keypair[] = []

      // Preflight the ENTIRE wallet inventory before moving any SOL.
      // Do not strand unswept tokens in a wallet with no gas.
      for (const item of walletRecords) {
        const kp = Keypair.fromSecretKey(bs58.decode(decryptKey(item.privateKey)))
        if (kp.publicKey.toBase58() !== item.address || kp.publicKey.equals(admin.publicKey)) {
          throw new Error('Wallet key/address mismatch or duplicate admin identity')
        }
        await requireEmptyCustodyTokenInventory(conn,kp.publicKey)
        wallets.push(kp)
      }

      const txs: string[] = []
      let solRecoveredLamports = 0
      const failedWallets: string[] = []
      for (const kp of wallets) {
        try {
          // Check again in case balances changed after the preflight snapshot.
          await requireEmptyCustodyTokenInventory(conn,kp.publicKey)
          const balance = await conn.getBalance(kp.publicKey,'confirmed')
          if (balance === 0) continue
          const probe = new Transaction().add(SystemProgram.transfer({
            fromPubkey:kp.publicKey,toPubkey:admin.publicKey,lamports:balance,
          }))
          probe.feePayer = kp.publicKey
          probe.recentBlockhash = (await conn.getLatestBlockhash('confirmed')).blockhash
          const fee = (await conn.getFeeForMessage(probe.compileMessage(),'confirmed')).value
          if (fee === null || !Number.isSafeInteger(fee) || fee < 0) throw new Error('Unknown transfer fee')
          const sendLamports = balance - fee
          if (sendLamports <= 0) throw new Error('Fee dust remains; preserve wallet key')
          const tx = new Transaction().add(SystemProgram.transfer({
            fromPubkey:kp.publicKey,toPubkey:admin.publicKey,lamports:sendLamports,
          }))
          const sig = await submitCustodyTransfer(conn,tx,kp,[],{sessionId:id})
          txs.push(sig)
          solRecoveredLamports += sendLamports
          const residual = await conn.getBalance(kp.publicKey,'confirmed')
          if (residual !== 0) throw new Error('SOL residual after signed sweep; inspect custody journal')
        } catch {
          failedWallets.push(kp.publicKey.toBase58())
        }
      }

      // Partial success must never forward collected funds elsewhere while
      // any wallet still has an uncertain receipt or token/SOL residual.
      if (failedWallets.length) {
        return NextResponse.json({ok:false,error:'Partial sweep: reconcile failed wallet receipts before forwarding',data:{
          failedWallets,partialSolRecovered:solRecoveredLamports/LAMPORTS_PER_SOL,
          txs,
        }},{status:409})
      }
      const feeBps = Number(process.env.PLATFORM_FEE_BPS || 150)
      if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > 10000) throw new Error('Invalid platform fee')
      const feeLamports = Math.floor(solRecoveredLamports*feeBps/10000)
      if (feeLamports > 0) {
        const feeDest = new PublicKey(process.env.PLATFORM_FEE_WALLET || '5bVGpohGj5YPq783rV21eQrN43VHPUYiBB2A5898uX1s')
        const tx = new Transaction().add(SystemProgram.transfer({
          fromPubkey:admin.publicKey,toPubkey:feeDest,lamports:feeLamports,
        }))
        const sig = await submitCustodyTransfer(conn,tx,admin,[],{sessionId:id})
        txs.push(sig)
        recordFeeCollection({sessionId:id,adminBalanceLamports:solRecoveredLamports,
          feeLamports,walletCount:wallets.length,txHash:sig})
      }
      const amountNet = solRecoveredLamports - feeLamports
      if (!target.equals(admin.publicKey) && amountNet > 0) {
        const balance = await conn.getBalance(admin.publicKey,'confirmed')
        const reserve = 50_000
        if (balance < amountNet+reserve) throw new Error('Admin SOL insufficient to forward recovered funds')
        const tx = new Transaction().add(SystemProgram.transfer({
          fromPubkey:admin.publicKey,toPubkey:target,lamports:amountNet,
        }))
        txs.push(await submitCustodyTransfer(conn,tx,admin,[],{sessionId:id}))
      }
      // Signed receipts are finalized; prevent unattended recollection.
      recordUserRecoveryCompleted(id,process.env.SESSION_DIR || path.join(process.cwd(),'sessions'))
      return NextResponse.json({ok:true,data:{
        amount:amountNet/LAMPORTS_PER_SOL,txCount:txs.length,txs:txs.slice(0,50),
        sourceWallets:wallets.length,includesArchived:true,
      }})
      } finally { releaseArchivedRecovery() }
    })
  } catch (e: any) {
    const message = e instanceof Error ? e.message : String(e)
    return NextResponse.json({ok:false,error:message},{status:message.startsWith('CUSTODY_')?409:500})
  }
}

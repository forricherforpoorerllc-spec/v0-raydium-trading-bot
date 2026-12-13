import { NextRequest, NextResponse } from 'next/server'
import * as fs from 'fs'
import * as path from 'path'
import { Keypair, Transaction, SystemProgram, LAMPORTS_PER_SOL } from '@solana/web3.js'
import { createCloseAccountInstruction } from '@solana/spl-token'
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

// Maximum runtime depends on hosting plan; operations are sequential by design.
export const maxDuration = 300

function getSessionDir(): string {
  return process.env.SESSION_DIR || path.join(process.cwd(), 'sessions')
}
function sessionPathFor(id: string): string {
  if (!/^[a-zA-Z0-9_.-]{1,128}$/.test(id)) throw new Error('Invalid session ID')
  return path.join(getSessionDir(), id.endsWith('_session.json') ? id : id + '_session.json')
}
function distinctWalletRecords(session: any): any[] {
  const all = [...(session.wallets || []), ...(session.archivedWallets || []), ...(session.holderWallets || [])]
  const unique = new Map<string, any>()
  for (const record of all) {
    if (!record?.address || !record?.privateKey) throw new Error('Missing wallet recovery identity; refusing close')
    if (!unique.has(record.address)) unique.set(record.address, record)
  }
  return [...unique.values()]
}

// CLOSE is non-destructive: never burn a customer's tokens.
// Require explicit collection of ALL token mints before rent recovery or
// closing a session. Preserve its encrypted keys in a durable archive.
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const authErr = requireAuth(req)
  if (authErr) return authErr
  const { id } = await params
  const userId = getUserId(req)
  if (!userId) return NextResponse.json({ok:false,error:'User identity required'},{status:401})
  const mgr = getSessionManager()
  if (!mgr.checkOwnership(id,userId)) {
    return NextResponse.json({ok:false,error:'Session not found'},{status:404})
  }

  try {
    return await mgr.withCustodyLock(id, async () => {
      const releaseArchivedRecovery=acquireArchivedRecoveryFence(
        process.env.SESSION_DIR || path.join(process.cwd(),'sessions'),id)
      try {

      const filePath = sessionPathFor(id)
      const session = JSON.parse(fs.readFileSync(filePath,'utf8'))
      if (session.userId && session.userId !== userId) {
        return NextResponse.json({ok:false,error:'Session ownership changed'},{status:403})
      }
      if (process.env.DRY_RUN === 'true') {
        // A dry run must never destroy encrypted custody records. Do not
        // archive, unlink or retire a session without verified on-chain
        // balances and an explicit confirmed close.
        return NextResponse.json({ok:true,data:{
          dryRun:true,noTransactionSubmitted:true,sessionPreserved:true,
          tokensBurned:0,accountsClosed:0,solRecovered:0,txCount:0,txs:[],
        }})
      }

      const conn = await getConnectionWithFallback()
      const trades = await reconcileTradeJournal(conn,id)
      if (trades.unresolved > 0 || trades.failed > 0) {
        return NextResponse.json({ok:false,error:'Unresolved trade or Jito receipts; reconcile before closing',unresolved:trades.unresolved},{status:409})
      }
      const journal = await reconcileCustodyJournal(conn,id)
      if (journal.unresolved > 0 || journal.failed > 0) {
        return NextResponse.json({ok:false,error:'Unresolved custody signatures; reconcile before closing',count:journal.unresolved},{status:409})
      }
      const admin = Keypair.fromSecretKey(bs58.decode(decryptKey(session.admin.privateKey)))
      if (admin.publicKey.toBase58() !== session.admin.address) throw new Error('Admin wallet key/address mismatch')
      const wallets = distinctWalletRecords(session)
      const keys: Keypair[] = []
      // Phase 1: preflight EVERY wallet and EVERY classic/2022 token account.
      // No transaction is sent if even one wallet still holds tokens.
      for (const w of wallets) {
        const kp = Keypair.fromSecretKey(bs58.decode(decryptKey(w.privateKey)))
        if (kp.publicKey.toBase58() !== w.address) throw new Error('Wallet key/address mismatch: ' + w.address)
        if (kp.publicKey.equals(admin.publicKey)) throw new Error('Admin wallet must not be included as a trading wallet')
        await requireEmptyCustodyTokenInventory(conn,kp.publicKey)
        keys.push(kp)
      }

      const txs: string[] = []
      let closed = 0
      let solRecoveredLamports = 0
      // Phase 2: close only verified EMPTY token accounts. Each signature is
      // persisted and confirmed before proceeding. No automatic replacement
      // transaction on timeout or lost acknowledgement.
      for (const kp of keys) {
        const emptyAccounts = await requireEmptyCustodyTokenInventory(conn,kp.publicKey)
        for (const acc of emptyAccounts) {
          const tx = new Transaction().add(createCloseAccountInstruction(
            acc.address,admin.publicKey,kp.publicKey,[],acc.programId,
          ))
          const signature = await submitCustodyTransfer(conn,tx,admin,[kp],{sessionId:id})
          txs.push(signature)
          closed++
        }
        const afterClose = await requireEmptyCustodyTokenInventory(conn,kp.publicKey)
        if (afterClose.length) throw new Error('Token accounts still open after confirmed closure')

        const balance = await conn.getBalance(kp.publicKey,'confirmed')
        if (balance > 0) {
          // A regular SOL transfer pays one ordinary signature fee. Ask RPC
          // rather than using a constant that leaves persistent wallet dust.
          const feeProbe = new Transaction().add(SystemProgram.transfer({
            fromPubkey:kp.publicKey,toPubkey:admin.publicKey,lamports:balance,
          }))
          feeProbe.feePayer = kp.publicKey
          feeProbe.recentBlockhash = (await conn.getLatestBlockhash('confirmed')).blockhash
          const fee = (await conn.getFeeForMessage(feeProbe.compileMessage(),'confirmed')).value
          if (fee === null || !Number.isSafeInteger(fee) || fee < 0) throw new Error('Cannot price final SOL recovery transaction')
          const sendLamports = balance - fee
          if (sendLamports <= 0) throw new Error('Trading wallet holds unrecoverable fee dust; retain keys for manual recovery')
          const tx = new Transaction().add(SystemProgram.transfer({
            fromPubkey:kp.publicKey,toPubkey:admin.publicKey,lamports:sendLamports,
          }))
          const sig = await submitCustodyTransfer(conn,tx,kp,[],{sessionId:id})
          txs.push(sig)
          solRecoveredLamports += sendLamports
          const afterSol = await conn.getBalance(kp.publicKey,'confirmed')
          if (afterSol !== 0) throw new Error('Wallet has nonzero SOL after confirmed final drain; retain session')
        }
      }

      // Phase 3: verify every owned account is now closed/empty once more.
      for (const kp of keys) {
        if ((await requireEmptyCustodyTokenInventory(conn,kp.publicKey)).length !== 0 ||
            (await conn.getBalance(kp.publicKey,'confirmed')) !== 0) {
          throw new Error('Wallet residual assets remain; refusing session retirement')
        }
      }
      const feeBps = Number(process.env.PLATFORM_FEE_BPS || 150)
      if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > 10_000) throw new Error('Invalid close platform fee')
      const platformFee = Math.floor(solRecoveredLamports * feeBps / 10000)
      if (platformFee > 0) {
        const feeDestination = new (await import('@solana/web3.js')).PublicKey(
          process.env.PLATFORM_FEE_WALLET || '5bVGpohGj5YPq783rV21eQrN43VHPUYiBB2A5898uX1s'
        )
        const tx = new Transaction().add(SystemProgram.transfer({
          fromPubkey:admin.publicKey,toPubkey:feeDestination,lamports:platformFee,
        }))
        const sig = await submitCustodyTransfer(conn,tx,admin,[],{sessionId:id})
        txs.push(sig)
        recordFeeCollection({sessionId:id,adminBalanceLamports:solRecoveredLamports,
          feeLamports:platformFee,walletCount:keys.length,txHash:sig})
      }

      // Do NOT destroy encrypted wallet keys. An archive allows forensic
      // review even after balances verify zero; remove only the active entry.
      const archiveDir = path.join(getSessionDir(),'.closed')
      fs.mkdirSync(archiveDir,{recursive:true,mode:0o700})
      const archive = path.join(archiveDir,path.basename(filePath))
      if (fs.existsSync(archive)) throw new Error('Closed-session archive already exists; manual reconciliation required')
      fs.renameSync(filePath,archive)
      mgr.retireClosedSession(id)
      const flagFile = path.join(getSessionDir(),id+'_sellall.flag')
      if (fs.existsSync(flagFile)) fs.unlinkSync(flagFile)
      return NextResponse.json({ok:true,data:{
        tokensBurned:0,accountsClosed:closed,
        solRecovered:(solRecoveredLamports-platformFee)/LAMPORTS_PER_SOL,
        txCount:txs.length,txs:txs.slice(0,50),
        encryptedRecoveryArchive:true,
      }})
      } finally { releaseArchivedRecovery() }
    })
  } catch (error: any) {
    const message = error instanceof Error ? error.message : String(error)
    return NextResponse.json({ok:false,error:message},{status:message.startsWith('CUSTODY_')?409:500})
  }
}

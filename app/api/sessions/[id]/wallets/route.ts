import { NextRequest, NextResponse } from 'next/server'
import * as fs from 'fs'
import * as path from 'path'
import {
  Keypair, PublicKey, Transaction, SystemProgram,
  LAMPORTS_PER_SOL,
} from '@solana/web3.js'
import {
  createAssociatedTokenAccountIdempotentInstruction, createTransferCheckedInstruction,
  getAccount, getAssociatedTokenAddressSync, getMint,
} from '@solana/spl-token'
import bs58 from 'bs58'
import { getSessionManager } from '@/lib/session-manager'

// Vercel: allow up to 5 minutes for 100-wallet batch distribute/collect operations
export const maxDuration = 300
import { decryptKey } from '@/lib/crypto'
import { requireAuth } from '@/lib/auth'
import { getUserId } from '@/lib/user'
import { getConnectionWithFallback } from '@/lib/rpc'
import { recordFeeCollection } from '@/lib/analytics'
import { resolveTokenProgram, readTokenCustodySnapshot } from '@/src/walletTokenCustody'
import { submitCustodyTransfer } from '@/src/custodySettlement'
import { reconcileCustodyJournal } from '@/src/custodyJournal'
import { reconcileTradeJournal } from '@/src/tradeJournal'
import { planExactSolDistribution } from '@/src/rotationFunding'
import {settleAccruedLapFeeOnReturn} from '@/src/lapFeeCustodyPayout'
import {acquireArchivedRecoveryFence} from '@/src/recoveryFence'
import { calculateDistributionBudget, requestedSolToLamports, WALLET_DISTRIBUTION_FEE_BUFFER_LAMPORTS } from '@/lib/distribution-budget'

const PLATFORM_FEE_WALLET = process.env.PLATFORM_FEE_WALLET || '5bVGpohGj5YPq783rV21eQrN43VHPUYiBB2A5898uX1s'
const PLATFORM_FEE_BPS = Number(process.env.PLATFORM_FEE_BPS ?? '150') // 1.5% initial funding; 0.5% separately per finalized trade
const TX_FEE_BUFFER = WALLET_DISTRIBUTION_FEE_BUFFER_LAMPORTS // existing collection reserve
const DIST_JITTER_PERCENT = 25
const RECOVERY_BATCH = 10   // wallets processed concurrently; safe for all RPC tiers

function getSessionDir(): string {
  return process.env.SESSION_DIR || path.join(process.cwd(), 'sessions')
}

function loadSessionFile(id: string): any {
  const dir = getSessionDir()
  const fileName = id.endsWith('_session.json') ? id : `${id}_session.json`
  const filePath = path.join(dir, fileName)
  if (!fs.existsSync(filePath)) throw new Error('Session not found')
  return JSON.parse(fs.readFileSync(filePath, 'utf-8'))
}

function resolveDistributionTargetLamports(session: any, body: { solAmount?: number }): number {
  const requestedSol = Number.isFinite(body.solAmount)
    ? Number(body.solAmount)
    : Number(session.solToDistribute)

  if (!Number.isFinite(requestedSol) || requestedSol <= 0) {
    throw new Error('Session is missing a valid SOL distribution amount')
  }

  return requestedSolToLamports(requestedSol)
}

// Run `fn` over `items` with at most `concurrency` in-flight at a time.
// Uses Promise.allSettled per batch so one failed wallet never blocks the rest.
async function batchProcess<T>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  for (let i = 0; i < items.length; i += concurrency) {
    await Promise.allSettled(items.slice(i, i + concurrency).map(fn))
  }
}

// All custody operations sign once and require a verified receipt; never blindly retry.

// GET /api/sessions/:id/wallets — get wallet balances for a session
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const authErr = requireAuth(req)
  if (authErr) return authErr
  const { id } = await params
  const userId = getUserId(req)
  if (!userId) return NextResponse.json({ ok: false, error: 'User identity required' }, { status: 401 })
  const mgr = getSessionManager()

  if (!mgr.checkOwnership(id, userId)) {
    return NextResponse.json({ ok: false, error: 'Session not found' }, { status: 404 })
  }

  // An RPC failure must not masquerade as a zero balance or produce an
  // HTML 500 that breaks the dashboard's JSON-only API client.
  try {
    const balances = await mgr.getWalletBalances(id)
    if (!balances.length) {
      return NextResponse.json({ ok: false, error: 'Session not found' }, { status: 404 })
    }
    return NextResponse.json({
      ok: true,
      data: balances.map((wallet) => ({
        ...wallet,
        balance: wallet.sol,
      })),
    },{headers:{'Cache-Control':'no-store'}})
  } catch {
    return NextResponse.json({
      ok:false,error:'Wallet balances could not be verified. Retry the RPC check.',
    },{status:503,headers:{'Cache-Control':'no-store'}})
  }
}

// POST /api/sessions/:id/wallets — distribute SOL to wallets or collect back
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const authErr = requireAuth(req)
  if (authErr) return authErr
  const { id } = await params
  const userId = getUserId(req)
  if (!userId) return NextResponse.json({ ok: false, error: 'User identity required' }, { status: 401 })
  const mgr2 = getSessionManager()
  if (!mgr2.checkOwnership(id, userId)) {
    return NextResponse.json({ ok: false, error: 'Session not found' }, { status: 404 })
  }
  let body: { action?: string; solAmount?: number; distributeTokens?: boolean }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 })
  }

  const { action } = body
  if (action !== 'distribute' && action !== 'collect') {
    return NextResponse.json({ ok: false, error: 'Invalid action' }, { status: 400 })
  }

  // This API executes RPC-signed transfers and has no shared synthetic ledger.
  // Fail closed in dry-run instead of silently sending real funds.
  if (process.env.DRY_RUN === 'true') {
    return NextResponse.json({ok:false,error:'DRY_RUN_CUSTODY_BROADCAST_DISABLED'},{status:409})
  }

  const status = mgr2.getStatus(id)
  if (status === 'running' || status === 'paused' || status === 'stopping') {
    return NextResponse.json(
      { ok: false, error: 'Pause or stop the session before wallet fund operations' },
      { status: 409 },
    )
  }

  try {
    return await mgr2.withCustodyLock(id, async () => {
    const releaseArchive=acquireArchivedRecoveryFence(getSessionDir(),id)
    try {
    const session = loadSessionFile(id)
    const connection = await getConnectionWithFallback()
    const trades = await reconcileTradeJournal(connection, id)
    if (trades.unresolved > 0 || trades.failed > 0) {
      return NextResponse.json({ok:false,error:'Unresolved swap or Jito receipts; reconcile before moving funds',unresolved:trades.unresolved},{status:409})
    }
    const journal = await reconcileCustodyJournal(connection, id)
    if (journal.unresolved > 0 || journal.failed > 0) {
      return NextResponse.json({ok:false,error:'Unresolved prior custody transactions; reconcile signatures before moving funds',unresolved:journal.unresolved},{status:409})
    }
    const adminKeypair = Keypair.fromSecretKey(bs58.decode(decryptKey(session.admin.privateKey)))
    if(adminKeypair.publicKey.toBase58()!==session.admin.address)
      throw Error('Stored admin wallet identity does not match its signing key')

    // The collection action is an explicit recovery request: retrieve all
    // generations, not just the active set shown by the trading process.
    // A retired holder or archived wallet may still contain recoverable
    // tokens or SOL. Funding must NEVER send to those retired wallets.
    const activeWallets: any[] = Array.isArray(session.wallets) ? session.wallets : []
    const wallets: any[] = action === 'collect' ?
      [...activeWallets,
       ...(Array.isArray(session.holderWallets) ? session.holderWallets : []),
       ...(Array.isArray(session.archivedWallets) ? session.archivedWallets : [])] :
      activeWallets

    // Verify and deduplicate every recovery key before the first transfer.
    // Encryption can use different IVs for the same key; compare derived
    // wallet identities rather than encrypted ciphertext.
    const verified = new Map<string,any>()
    for(const wallet of wallets){
      if(!wallet?.privateKey || typeof wallet.address !== 'string')
        throw Error('Session contains an unrecoverable wallet record')
      const derived=Keypair.fromSecretKey(
        bs58.decode(decryptKey(wallet.privateKey)),
      ).publicKey.toBase58()
      if(derived!==wallet.address || derived===session.admin.address)
        throw Error('Session recovery key/address mismatch or admin overlap')
      if(verified.has(derived) && action==='distribute')
        throw Error('Duplicate active wallet: refusing ambiguous SOL allocation')
      if(!verified.has(derived))verified.set(derived,wallet)
    }
    wallets.splice(0,wallets.length,...verified.values())

    if(session.rotation?.stage && session.rotation.stage!=='complete')
      return NextResponse.json({
        ok:false,error:'Wallet rotation has unresolved custody receipts. Reconcile that generation before moving any funds.',
      },{status:409})

    if (wallets.length === 0) {
      return NextResponse.json({ ok: false, error: 'No trading wallets in session' }, { status: 400 })
    }

    if (action === 'distribute') {
      // ── Distribute SOL from admin to trading wallets ──────────────────────
      const adminBalance = await connection.getBalance(adminKeypair.publicKey)
      const requestedLamports = resolveDistributionTargetLamports(session, body)

      // The New Session wizard's optional token-distribution checkbox must
      // activate an actual token transfer, not disappear in the API request.
      // Plan checked amounts BEFORE moving any SOL.
      let tokensToDistribute: {
        mint:PublicKey;programId:PublicKey;decimals:number;
        perWalletUnits:bigint;
        sources:Array<{address:PublicKey;remaining:bigint}>;
      }|null=null
      if(body.distributeTokens===true){
        if(!session.tokenAddress)throw Error('Token distribution requires a session mint')
        const mint=new PublicKey(session.tokenAddress)
        const snapshot=await readTokenCustodySnapshot(connection,adminKeypair.publicKey,mint)
        if(snapshot.totalAmount>0n){
          const perWalletUnits=snapshot.totalAmount/BigInt(wallets.length)
          if(perWalletUnits===0n)
            return NextResponse.json({ok:false,error:'Admin token balance cannot fund each requested wallet by one base unit'},{status:400})
          const sources=snapshot.accounts.filter(a=>a.amount>0n&&!a.isFrozen)
            .map(a=>({address:a.address,remaining:a.amount}))
          const sendTotal=perWalletUnits*BigInt(wallets.length)
          if(sources.reduce((sum,x)=>sum+x.remaining,0n)<sendTotal)
            return NextResponse.json({ok:false,error:'Insufficient transferable admin tokens (frozen or unavailable accounts)'},{status:400})
          tokensToDistribute={mint,programId:snapshot.programId,decimals:snapshot.decimals,
            perWalletUnits,sources}
        }
      }

      // Existing exact-lamport allocator is already part of the tested core.
      // Use it here as well. The prior independent jitter plan often funded
      // less than the amount the user configured.
      const distributionPlan=planExactSolDistribution({
        grossLamports:requestedLamports,walletCount:wallets.length,
        // Requested SOL is the NET wallet distribution; budget reserves the
        // separately collected 1.5% fee above it. Do not subtract it twice.
        feeBps:0,jitterPercent:DIST_JITTER_PERCENT,minLamports:2_000_000,
      })
      const fundingBudget = calculateDistributionBudget({
        requestedLamports,
        walletCount: wallets.length,
        feeBps: PLATFORM_FEE_BPS,
        includeTokenAtaReserve: Boolean(tokensToDistribute),
      })
      const requiredLamports = fundingBudget.requiredLamports

      if (adminBalance < requiredLamports) {
        return NextResponse.json({
          ok: false,
          error: 'Insufficient admin balance for requested distribution',
          details: {
            balanceSol: adminBalance / LAMPORTS_PER_SOL,
            requiredSol: requiredLamports / LAMPORTS_PER_SOL,
            requestedSol: requestedLamports / LAMPORTS_PER_SOL,
            allocationFeeSol: fundingBudget.feeLamports / LAMPORTS_PER_SOL,
            reserveSol: (fundingBudget.txFeeBufferLamports + fundingBudget.tokenAtaReserveLamports) / LAMPORTS_PER_SOL,
          },
        }, { status: 400 })
      }

      const txs: string[] = []

      // Verify every recipient before any payment, then apply one exact plan.
      const recipientKeys = await Promise.all(wallets.map(async (w: any) => {
        if (!w.privateKey) throw new Error('Cannot fund wallet without its recoverable key')
        const kp = Keypair.fromSecretKey(bs58.decode(decryptKey(w.privateKey)))
        if (kp.publicKey.toBase58() !== w.address) throw new Error('Stored wallet address/key mismatch')
        const alreadyFunded = await connection.getBalance(kp.publicKey, 'confirmed')
        if (alreadyFunded > 0) {
          throw new Error('Wallet already contains SOL; refuse duplicate distribution until reconciled: ' + w.address)
        }
        return kp.publicKey
      }))
      const walletAmountList = wallets.map((w,i)=>({
        w,lamports:distributionPlan.amountLamports[i],
      }))

      // Distribute to each wallet — custody signatures are persisted before send.
      const distSigs: string[] = []
      const failedWallets: string[] = []
      let distributedLamports = 0

      await batchProcess(walletAmountList, RECOVERY_BATCH, async ({ w, lamports }) => {
        if (!w.privateKey || lamports <= 0) {
          failedWallets.push(w.address || 'unrecoverable-wallet')
          return
        }
        try {
          const recipientPubkey = recipientKeys[wallets.findIndex((item: any) => item.address === w.address)]
          if (!recipientPubkey) throw new Error('Wallet funding recipient inventory changed')
          const tx = new Transaction().add(SystemProgram.transfer({
            fromPubkey: adminKeypair.publicKey,
            toPubkey: recipientPubkey,
            lamports,
          }))
          // The exact signature is fsync'd before any broadcast, and an
          // uncertain response is NEVER retried with a different blockhash.
          const sig = await submitCustodyTransfer(connection, tx, adminKeypair, [], {sessionId:id})
          distSigs.push(sig)
          distributedLamports += lamports
        } catch {
          failedWallets.push(w.address || 'unknown-wallet')
        }
      })

      txs.push(...distSigs)

      // Partial funding is NOT successful. Never reissue transfers to funded
      // addresses without reconciling the exact signed receipts first.
      if (failedWallets.length > 0) {
        return NextResponse.json({ok:false,error:'Partial or uncertain wallet funding; inspect custody journal and wallet balances before retrying',data:{successfulWallets:distSigs.length,failedWallets,txs}},{status:409})
      }
      // Collect platform fee only after all planned wallets are confirmed.
      const feeLamports = Math.floor(distributedLamports * PLATFORM_FEE_BPS / 10000)
      if (feeLamports > 0) {
        const feeTx = new Transaction().add(
          SystemProgram.transfer({
            fromPubkey: adminKeypair.publicKey,
            toPubkey: new PublicKey(PLATFORM_FEE_WALLET),
            lamports: feeLamports,
          }),
        )
        const feeSig = await submitCustodyTransfer(connection, feeTx, adminKeypair, [], {sessionId:id})
        txs.push(feeSig)
        recordFeeCollection({
          sessionId: id,
          adminBalanceLamports: distributedLamports,
          feeLamports,
          walletCount: wallets.length,
          txHash: feeSig,
        })
      }

      // Optional verified SPL token distribution, performed only AFTER all
      // SOL-funding signatures are confirmed. The same session custody
      // journal is used for recipient ATA creation and token transfers.
      const tokenTxs:string[]=[]
      const failedTokenWallets:string[]=[]
      let tokenUnitsDistributed=0n
      if(tokensToDistribute){
        const {mint,programId,decimals,perWalletUnits,sources}=tokensToDistribute
        for(const w of wallets){
          const recipient=new PublicKey(w.address)
          const dest=getAssociatedTokenAddressSync(mint,recipient,false,programId)
          let left=perWalletUnits
          try {
            for(const source of sources){
              if(left===0n)break
              if(source.remaining<=0n)continue
              const units=source.remaining<left?source.remaining:left
              const tokenTx=new Transaction().add(
                createAssociatedTokenAccountIdempotentInstruction(
                  adminKeypair.publicKey,dest,recipient,mint,programId,
                ),
                createTransferCheckedInstruction(
                  source.address,mint,dest,adminKeypair.publicKey,units,decimals,[],programId,
                ),
              )
              const tokenSig=await submitCustodyTransfer(
                connection,tokenTx,adminKeypair,[],{sessionId:id},
              )
              tokenTxs.push(tokenSig)
              txs.push(tokenSig)
              tokenUnitsDistributed+=units
              source.remaining-=units
              left-=units
            }
            if(left!==0n)throw Error('No verified token source has remaining balance')
          }catch(error:any){
            failedTokenWallets.push(w.address)
            break // Stop on the first partial transfer: preserve exact receipts.
          }
        }
        if(failedTokenWallets.length){
          return NextResponse.json({
            ok:false,error:'Token distribution incomplete; SOL funded but token receipts require recovery before starting',
            data:{action:'distribute',solDistributed:distributedLamports/LAMPORTS_PER_SOL,
              tokenUnitsDistributed:tokenUnitsDistributed.toString(),
              tokenTxs,failedTokenWallets,txs:txs.slice(0,40)},
          },{status:409})
        }
      }

      if (distributedLamports <= 0) {
        return NextResponse.json({
          ok: false,
          error: 'Distribution failed for all wallets. No funds were sent.',
          details: {
            requestedSol: parseFloat((requestedLamports / LAMPORTS_PER_SOL).toFixed(6)),
            failedWallets: failedWallets.length,
          },
        }, { status: 502 })
      }

      return NextResponse.json({
        ok: true,
        data: {
          action: 'distribute',
          requested: parseFloat((requestedLamports / LAMPORTS_PER_SOL).toFixed(6)),
          distributed: parseFloat((distributedLamports / LAMPORTS_PER_SOL).toFixed(6)),
          successfulWallets: distSigs.length,
          failedWallets: failedWallets.length,
          tokensRequested:body.distributeTokens===true,
          tokenDistributionStatus:!body.distributeTokens?'not-requested':
            tokensToDistribute?'transferred':'no-admin-token-balance',
          tokenUnitsDistributed:tokenUnitsDistributed.toString(),
          tokenTxs,
          txCount: txs.length,
          txs: txs.slice(0, 20),
          ...(failedWallets.length > 0 ? { warning: 'Partial distribution completed. Some wallets failed and retained admin-side funds.' } : {}),
        },
      })
    }

    // ── Collect all accounts for the session mint before any SOL sweep ────
    // Preserve arbitrary non-ATA token accounts and Token-2022 compatibility.
    const mintPubkey = session.tokenAddress ? new PublicKey(session.tokenAddress) : null
    if (!mintPubkey) return NextResponse.json({ok:false,error:'Session is missing a token mint'},{status:400})
    const tokenProgram = await resolveTokenProgram(connection, mintPubkey)
    const mintInfo = await getMint(connection, mintPubkey, 'confirmed', tokenProgram)
    const adminAta = getAssociatedTokenAddressSync(mintPubkey, adminKeypair.publicKey, false, tokenProgram)
    if (!(await connection.getAccountInfo(adminAta, 'confirmed'))) {
      const create = new Transaction().add(createAssociatedTokenAccountIdempotentInstruction(
        adminKeypair.publicKey, adminAta, adminKeypair.publicKey, mintPubkey, tokenProgram,
      ))
      await submitCustodyTransfer(connection, create, adminKeypair, [], {sessionId:id})
    }
    const adminTokenAccount = await getAccount(connection, adminAta, 'confirmed', tokenProgram)
    if (!adminTokenAccount.owner.equals(adminKeypair.publicKey) || !adminTokenAccount.mint.equals(mintPubkey) || adminTokenAccount.isFrozen) {
      throw new Error('Admin custody token account failed owner/mint/frozen verification')
    }

    const txs: string[] = []
    const failedWallets: string[] = []
    let totalCollectedLamports = 0
    let totalCollectedTokenUnits = 0n
    for (const w of wallets) {
      try {
        if (!w.privateKey) throw new Error('Missing wallet recovery key')
        const walletKeypair = Keypair.fromSecretKey(bs58.decode(decryptKey(w.privateKey)))
        if (walletKeypair.publicKey.toBase58() !== w.address) throw new Error('Wallet key/address mismatch')
        const tokenSnapshot = await readTokenCustodySnapshot(connection, walletKeypair.publicKey, mintPubkey)
        for (const account of tokenSnapshot.accounts) {
          if (account.amount === 0n) continue
          if (account.isFrozen) throw new Error('Frozen token account prevents collection')
          const transfer = new Transaction().add(createTransferCheckedInstruction(
            account.address, mintPubkey, adminAta, walletKeypair.publicKey,
            account.amount, tokenSnapshot.decimals, [], tokenSnapshot.programId,
          ))
          const sig = await submitCustodyTransfer(connection, transfer, adminKeypair, [walletKeypair], {sessionId:id})
          txs.push(sig)
          totalCollectedTokenUnits += account.amount
        }
        const remaining = await readTokenCustodySnapshot(connection, walletKeypair.publicKey, mintPubkey)
        if (remaining.totalAmount !== 0n) throw new Error('Confirmed transfers did not empty the session token holdings')
        // An RPC failure must never be interpreted as an empty wallet.
        const balance = await connection.getBalance(walletKeypair.publicKey, 'confirmed')
        // An explicit wallet collection uses the identical two-recipient
        // atomic 50-bps fee return as the normal trading lap. The original
        // signed custody signature is reconciled, never blindly retried.
        const split=await settleAccruedLapFeeOnReturn(
          connection,id,walletKeypair,adminKeypair,
          Math.max(0,balance-TX_FEE_BUFFER))
        if(split){
          txs.push(split.signature)
          totalCollectedLamports+=Number(split.administratorLamports)
          const after=await connection.getBalance(walletKeypair.publicKey,'confirmed')
          if(after>TX_FEE_BUFFER)
            throw Error('LAP_FEE_MANUAL_COLLECTION_RESIDUAL_UNVERIFIED')
          continue
        }
        const sendLamports = balance - TX_FEE_BUFFER
        if (sendLamports > 0) {
          const transfer = new Transaction().add(SystemProgram.transfer({
            fromPubkey: walletKeypair.publicKey,
            toPubkey: adminKeypair.publicKey,
            lamports: sendLamports,
          }))
          const sig = await submitCustodyTransfer(connection, transfer, adminKeypair, [walletKeypair], {sessionId:id})
          txs.push(sig)
          totalCollectedLamports += sendLamports
          const afterSol = await connection.getBalance(walletKeypair.publicKey, 'confirmed')
          if (afterSol > TX_FEE_BUFFER) throw new Error('SOL collection did not settle as expected')
        }
      } catch {
        failedWallets.push(w.address || 'unknown-wallet')
      }
    }
    const responseData = {
      action:'collect',
      solCollected:totalCollectedLamports / LAMPORTS_PER_SOL,
      tokensCollected: Number(totalCollectedTokenUnits) / 10 ** mintInfo.decimals,
      tokenUnitsCollected:totalCollectedTokenUnits.toString(),
      txCount:txs.length,
      txs:txs.slice(0,50),
      failedWallets,
    }
    if (failedWallets.length > 0) {
      return NextResponse.json({ok:false,error:'Incomplete wallet recovery: token/SOL receipts or balances unresolved',data:responseData},{status:409})
    }
    return NextResponse.json({ok:true,data:responseData})
    } finally {releaseArchive()}
    })
  } catch (err: any) {
    const message = err instanceof Error ? err.message : String(err)
    const conflict = /CUSTODY_|SESSION_|already contains SOL|unresolved|prior funding/i.test(message)
    return NextResponse.json({ok:false,error:message},{status:conflict?409:500})
  }
}

import { NextRequest, NextResponse } from 'next/server'
import * as fs from 'fs'
import * as path from 'path'
import { getSessionManager } from '@/lib/session-manager'
import { requireAuth } from '@/lib/auth'
import { getUserId } from '@/lib/user'
import { Keypair } from '@solana/web3.js'
import bs58 from 'bs58'
import { decryptKey } from '@/lib/crypto'
import { getConnectionWithFallback } from '@/lib/rpc'
import { readCustodyTokenInventory } from '@/src/custodyInventory'
import { reconcileCustodyJournal } from '@/src/custodyJournal'
import { reconcileTradeJournal } from '@/src/tradeJournal'

function getSessionDir(): string {
  return process.env.SESSION_DIR || path.join(process.cwd(), 'sessions')
}

// GET /api/sessions/:id — get session detail
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const authErr = requireAuth(req)
  if (authErr) return authErr

  try {
    const { id } = await params
    const userId = getUserId(req)
    if (!userId) return NextResponse.json({ ok: false, error: 'User identity required' }, { status: 401 })
    const mgr = getSessionManager()

    if (!mgr.checkOwnership(id, userId)) {
      return NextResponse.json({ ok: false, error: 'Session not found' }, { status: 404 })
    }

    const session = await mgr.getSession(id)
    if (!session) {
      return NextResponse.json({ ok: false, error: 'Session not found' }, { status: 404 })
    }

    return NextResponse.json({ ok: true, data: session })
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e.message || 'Failed to load session' }, { status: 500 })
  }
}

// DELETE /api/sessions/:id — archive an empty session only after verifying
// every saved wallet generation is empty and every transaction has settled.
// Deletion must never discard the only durable wallet recovery record.
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const authErr = requireAuth(req)
  if (authErr) return authErr

  try {
    const { id } = await params
    const userId = getUserId(req)
    if (!userId) return NextResponse.json({ok:false,error:'User identity required'},{status:401})
    const mgr = getSessionManager()
    if (!mgr.checkOwnership(id,userId)) {
      return NextResponse.json({ok:false,error:'Session not found'},{status:404})
    }

    return await mgr.withCustodyLock(id,async()=>{
      const dir = getSessionDir()
      const fileName = id.endsWith('_session.json') ? id : id+'_session.json'
      const filePath = path.join(dir,fileName)
      const session = JSON.parse(fs.readFileSync(filePath,'utf8'))
      if (session.userId !== userId) throw Error('Session owner mismatch')

      const conn = await getConnectionWithFallback()
      const trades = await reconcileTradeJournal(conn,id)
      const custody = await reconcileCustodyJournal(conn,id)
      if (trades.unresolved || trades.failed || custody.unresolved || custody.failed) {
        return NextResponse.json({ok:false,error:'Unresolved transaction or custody journal; reconcile before removing session'},{status:409})
      }

      const all = [session.admin,
        ...(Array.isArray(session.wallets)?session.wallets:[]),
        ...(Array.isArray(session.archivedWallets)?session.archivedWallets:[]),
        ...(Array.isArray(session.holderWallets)?session.holderWallets:[])]
      if (!session.admin || !all.length) throw Error('Missing wallet recovery records')
      const checked = new Set<string>()
      for (const record of all) {
        if (typeof record?.address !== 'string' || typeof record?.privateKey !== 'string')
          throw Error('Missing wallet recovery identity')
        const signer=Keypair.fromSecretKey(bs58.decode(decryptKey(record.privateKey)))
        const owner=signer.publicKey.toBase58()
        if (owner!==record.address) throw Error('Stored wallet key does not match its address')
        if (checked.has(owner))continue
        checked.add(owner)
        const lamports=await conn.getBalance(signer.publicKey,'confirmed')
        if (!Number.isSafeInteger(lamports) || lamports<0)
          throw Error('Unable to verify wallet SOL balance')
        if (lamports!==0) {
          return NextResponse.json({ok:false,error:'Wallet SOL remains; use Close & Recover before removing the session',wallet:owner},{status:409})
        }
        // Check *both* SPL Token and Token-2022 accounts. Even an empty token
        // account retains refundable rent and requires the original wallet key.
        const accounts=await readCustodyTokenInventory(conn,signer.publicKey)
        if (accounts.length) {
          return NextResponse.json({ok:false,error:'Wallet token accounts remain; use Close & Recover first',wallet:owner},{status:409})
        }
      }

      const archiveDir=path.join(dir,'.removed')
      fs.mkdirSync(archiveDir,{recursive:true,mode:0o700})
      const destination=path.join(archiveDir,fileName)
      if(fs.existsSync(destination)) {
        return NextResponse.json({ok:false,error:'A recovery archive for this session already exists'},{status:409})
      }
      // A same-filesystem rename preserves the complete encrypted record.
      fs.renameSync(filePath,destination)
      for(const folder of [dir,archiveDir]){
        const fd=fs.openSync(folder,'r')
        try { fs.fsyncSync(fd) } finally { fs.closeSync(fd) }
      }
      mgr.retireClosedSession(id)
      const flagPath=path.join(dir,id+'_sellall.flag')
      if(fs.existsSync(flagPath))fs.unlinkSync(flagPath)
      return NextResponse.json({ok:true,data:{archived:true,recoverableWallets:checked.size}})
    })
  } catch(e:any) {
    const message=e instanceof Error?e.message:String(e)
    return NextResponse.json({ok:false,error:message},{
      status:/CUSTODY_|JOURNAL_|SESSION_/.test(message)?409:500,
    })
  }
}

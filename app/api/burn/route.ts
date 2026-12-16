import { NextRequest, NextResponse } from 'next/server'
import {
  Keypair, PublicKey,
} from '@solana/web3.js'
import {
  getAssociatedTokenAddress, getAccount, getMint,
} from '@solana/spl-token'
import bs58 from 'bs58'
import { requireAuth } from '@/lib/auth'
import { getConnectionWithFallback } from '@/lib/rpc'
import {makeVerifiedTokenBurnTransaction,programForTokenBurn} from '@/src/tokenBurnCompatibility'
import {submitCustodyTransfer} from '@/src/custodySettlement'

/**
 * POST /api/burn
 *
 * Burns a specified amount of SPL tokens from the admin wallet's ATA.
 *
 * Body:
 *   mint:            string  — Token mint address
 *   adminPrivateKey: string  — Base58 secret key of the token holder
 *   amount:          number  — Human-readable amount to burn (e.g. 1000000)
 *   burnAll:         boolean — If true, burn entire balance (ignores amount)
 */
export async function POST(req: NextRequest) {
  const authErr = requireAuth(req)
  if (authErr) return authErr

  let body: {
    mint?: string
    adminPrivateKey?: string
    amount?: number | string
    burnAll?: boolean
  }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 })
  }

  const { mint, adminPrivateKey, amount, burnAll } = body

  // ── Validation ────────────────────────────────────────────────────────────
  if (!mint || typeof mint !== 'string') {
    return NextResponse.json({ ok: false, error: 'mint is required' }, { status: 400 })
  }
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) {
    return NextResponse.json({ ok: false, error: 'Invalid mint address format' }, { status: 400 })
  }
  if (!adminPrivateKey || typeof adminPrivateKey !== 'string') {
    return NextResponse.json({ ok: false, error: 'adminPrivateKey is required' }, { status: 400 })
  }
  if (!burnAll && (amount === undefined || amount === null || (typeof amount !== 'number' && typeof amount !== 'string'))) {
    return NextResponse.json({ ok: false, error: 'amount must be > 0 (or set burnAll: true)' }, { status: 400 })
  }

  let keypair: Keypair
  try {
    keypair = Keypair.fromSecretKey(bs58.decode(adminPrivateKey.trim()))
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid private key' }, { status: 400 })
  }

  const mintPubkey = new PublicKey(mint)

  // ── DRY_RUN mode ──────────────────────────────────────────────────────────
  if (process.env.DRY_RUN === 'true') {
    const simAmount = burnAll ? 1_000_000_000 : (amount ?? 0)
    return NextResponse.json({
      ok: true,
      data: {
        dryRun: true,
        burned: simAmount,
        mint,
        wallet: keypair.publicKey.toBase58(),
        tx: `DRY_BURN_${Date.now()}`,
      },
    })
  }

  try {
    const connection = await getConnectionWithFallback()

    const mintAccount=await connection.getAccountInfo(mintPubkey,'confirmed')
    if(!mintAccount)
      return NextResponse.json({ok:false,error:'Token mint not found'},{status:404})
    // The on-chain mint owner determines ATA derivation and the token program.
    const tokenProgram=programForTokenBurn(mintAccount.owner)
    const mintInfo=await getMint(connection,mintPubkey,'confirmed',tokenProgram)
    const decimals=mintInfo.decimals
    const ata=await getAssociatedTokenAddress(mintPubkey,keypair.publicKey,false,tokenProgram)
    const tokenAccount=await getAccount(connection,ata,'confirmed',tokenProgram).catch(()=>null)
    if(!tokenAccount)
      return NextResponse.json({ok:false,error:'No token account found for this wallet'},{status:404})
    if(!tokenAccount.owner.equals(keypair.publicKey) ||
       !tokenAccount.mint.equals(mintPubkey))
      return NextResponse.json({ok:false,error:'Verified token account owner or mint mismatch'},{status:403})

    const {transaction,burnAmount}=makeVerifiedTokenBurnTransaction({
      mint:mintPubkey,mintProgramOwner:mintAccount.owner,
      tokenAccount:ata,tokenAccountOwner:tokenAccount.owner,signer:keypair.publicKey,
      decimals,verifiedBalance:tokenAccount.amount,amount,burnAll:!!burnAll,
    })
    const sessionId='token_burn_'+mintPubkey.toBase58().slice(0,16)+
      '_'+keypair.publicKey.toBase58().slice(0,16)
    // The signed signature is journaled before any RPC submission.
    // Unknown outcomes cannot automatically generate a replacement burn.
    const sig=await submitCustodyTransfer(
      connection,transaction,keypair,[],{sessionId},
    )
    const precision=10n**BigInt(decimals)
    const rawToDecimalString=(value:bigint):string=>{
      const whole=value/precision
      const fractional=(value%precision).toString().padStart(decimals,'0').replace(/0+$/,'')
      return fractional?whole.toString()+'.'+fractional:whole.toString()
    }
    return NextResponse.json({
      ok:true,data:{
        burned:rawToDecimalString(burnAmount),
        mint:mintPubkey.toBase58(),
        wallet:keypair.publicKey.toBase58(),
        tx:sig,
        remainingBalance:rawToDecimalString(tokenAccount.amount-burnAmount),
        programId:tokenProgram.toBase58(),
        isToken2022:tokenProgram.toBase58()!==
          'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
      },
    })
  } catch (err: any) {
    const message=err?.message||'Burn failed'
    const inputErr=/^BURN_(?:INVALID|UNSUPPORTED|AMOUNT|SIGNER)/.test(message)
    return NextResponse.json({ok:false,error:message,
      requiresReceiptReview:!inputErr&&process.env.DRY_RUN!=='true',
    },{status:inputErr?400:500})
  }
}

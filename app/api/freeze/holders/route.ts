import { NextRequest, NextResponse } from 'next/server'
import {
  Connection,
  PublicKey,
} from '@solana/web3.js'
import {
  TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  AccountLayout,
  MintLayout,
} from '@solana/spl-token'
import { requireAuth } from '@/lib/auth'
import { getConnectionWithFallback } from '@/lib/rpc'
import { readFreezeMintState, readFreezeHolderAccounts } from '@/src/launch/freezeProgramSafety'

// GET /api/freeze/holders?mint=<address>
export async function GET(req: NextRequest) {
  const authErr = requireAuth(req)
  if (authErr) return authErr

  const mint = req.nextUrl.searchParams.get('mint')
  if (!mint) {
    return NextResponse.json({ ok: false, error: 'Missing mint parameter' }, { status: 400 })
  }

  let mintPubkey: PublicKey
  try {
    mintPubkey = new PublicKey(mint)
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid mint address' }, { status: 400 })
  }

  try {
    const connection = await getConnectionWithFallback()

    // Select EXACT mint-owner token program; Token-2022 extended ATAs
    // cannot be scanned with a hard-coded dataSize=165 filter.
    const mintState=await readFreezeMintState(connection,mintPubkey)
    const accounts=await readFreezeHolderAccounts(connection,mintPubkey,mintState)

    const holders: {
      tokenAccount: string
      owner: string
      balance: string
      isFrozen: boolean
    }[] = []

    for (const record of accounts) {
      // Keep frozen zero-balance holders visible so they can be thawed
      // before mint freeze authority is permanently revoked.
      if (record.amount === 0n && !record.isFrozen) continue
      holders.push({
        tokenAccount:record.address.toBase58(),
        owner:record.owner.toBase58(),
        balance:record.amount.toString(),
        isFrozen:record.isFrozen,
      })
    }

    // Sort by balance descending — using string comparison isn't safe for bigint,
    // but we've already stringified; convert back inline
    holders.sort((a, b) => {
      const bBal = BigInt(b.balance)
      const aBal = BigInt(a.balance)
      if (bBal > aBal) return 1
      if (bBal < aBal) return -1
      return 0
    })

    const isToken2022=mintState.programId.equals(TOKEN_2022_PROGRAM_ID)
    const freezeAuthority=mintState.freezeAuthority?.toBase58()||null
    return NextResponse.json({ok:true,data:holders,isToken2022,freezeAuthority})
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 })
  }
}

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

function getConnection(): Connection {
  const url = process.env.RPC_URL || ''
  if (!url) throw new Error('RPC_URL not configured in .env')
  return new Connection(url, 'confirmed')
}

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
    const connection = getConnection()

    const filters = [
      { dataSize: AccountLayout.span },
      { memcmp: { offset: 0, bytes: mintPubkey.toBase58() } },
    ]

    // Query both Token Program and Token-2022
    let accounts: Awaited<ReturnType<Connection['getProgramAccounts']>>
    try {
      const [legacy, token2022] = await Promise.all([
        connection.getProgramAccounts(TOKEN_PROGRAM_ID, { filters }),
        connection.getProgramAccounts(TOKEN_2022_PROGRAM_ID, { filters }).catch(() => []),
      ])
      accounts = [...legacy, ...token2022]
    } catch {
      accounts = await connection.getProgramAccounts(TOKEN_PROGRAM_ID, { filters })
    }

    const holders: {
      tokenAccount: string
      owner: string
      balance: string
      isFrozen: boolean
    }[] = []

    for (const { pubkey, account } of accounts) {
      const decoded = AccountLayout.decode(new Uint8Array(account.data))
      const balance = decoded.amount
      if (balance === BigInt(0)) continue // skip dust/empty accounts

      holders.push({
        tokenAccount: pubkey.toBase58(),
        owner: new PublicKey(decoded.owner).toBase58(),
        balance: balance.toString(),
        isFrozen: decoded.state === 2,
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

    // Detect Token-2022 and read freeze authority from mint account
    let isToken2022 = false
    let freezeAuthority: string | null = null
    try {
      const mintInfo = await connection.getAccountInfo(mintPubkey)
      if (mintInfo) {
        isToken2022 = mintInfo.owner.toBase58() === TOKEN_2022_PROGRAM_ID.toBase58()
        const mintData = MintLayout.decode(new Uint8Array(mintInfo.data))
        // freezeAuthorityOption: 1 = Some, 0 = None (revoked)
        if (mintData.freezeAuthorityOption === 1) {
          freezeAuthority = new PublicKey(mintData.freezeAuthority).toBase58()
        }
      }
    } catch { /* non-fatal */ }

    return NextResponse.json({ ok: true, data: holders, isToken2022, freezeAuthority })
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 })
  }
}

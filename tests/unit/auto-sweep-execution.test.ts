import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import bs58 from 'bs58'
import { Keypair, SystemProgram } from '@solana/web3.js'

jest.mock('@/lib/wallet-recovery', () => ({
  listRecoveryUsers: jest.fn(),
  readRecoveryFile: jest.fn(),
}))
jest.mock('@/lib/rpc', () => ({
  getConnectionWithFallback: jest.fn(),
}))
jest.mock('@/src/custodySettlement', () => ({
  submitCustodyTransfer: jest.fn(),
}))
import { POST } from '@/app/api/internal/auto-sweep/route'
import { listRecoveryUsers, readRecoveryFile } from '@/lib/wallet-recovery'
import { getConnectionWithFallback } from '@/lib/rpc'
import { submitCustodyTransfer } from '@/src/custodySettlement'

const recovery = listRecoveryUsers as jest.Mock
const readRecords = readRecoveryFile as jest.Mock
const rpcFactory = getConnectionWithFallback as jest.Mock
const submit = submitCustodyTransfer as jest.Mock
const body = { headers: { get: () => 'Bearer synthetic-secret' } } as any
const recordFor = (key: Keypair, role: 'admin' | 'trading', id: string) => ({
  sessionId: id, userId: 'synthetic-user', role,
  publicKey: key.publicKey.toBase58(),
  privateKey: bs58.encode(key.secretKey),
  tokenAddress: Keypair.generate().publicKey.toBase58(),
  lap: 1, createdAt: '2025-01-01T00:00:00Z',
})

describe('actual auto-sweep POST with synthetic records, no network broadcast', () => {
  let dir: string
  const old = {
    secret: process.env.CRON_SECRET,
    enabled: process.env.AUTO_SWEEP_ENABLED,
    session: process.env.SESSION_DIR,
    dry: process.env.DRY_RUN,
  }
  const reset = (name: keyof typeof old, value: string | undefined) => {
    const key = { secret: 'CRON_SECRET', enabled: 'AUTO_SWEEP_ENABLED', session: 'SESSION_DIR', dry: 'DRY_RUN' }[name]
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
  beforeEach(() => {
    jest.clearAllMocks()
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sweep-post-audit-'))
    process.env.SESSION_DIR = dir
    process.env.CRON_SECRET = 'synthetic-secret'
    process.env.AUTO_SWEEP_ENABLED = 'true'
    process.env.DRY_RUN = 'false'
    recovery.mockReturnValue(['synthetic-user'])
    submit.mockResolvedValue('OFFLINE_RECEIPT_CONFIRMED')
  })
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
    reset('secret', old.secret)
    reset('enabled', old.enabled)
    reset('session', old.session)
    reset('dry', old.dry)
  })

  function setup(positiveTokens = false, closureAccounts = false) {
    const id = 'synthetic_12.09.2026_aabb'
    const admin = Keypair.generate(), retired = Keypair.generate()
    const active = Keypair.generate(), holder = Keypair.generate()
    fs.writeFileSync(path.join(dir, id + '_session.json'), JSON.stringify({
      userId: 'synthetic-user',
      admin: { address: admin.publicKey.toBase58() },
      wallets: [{ address: active.publicKey.toBase58() }],
      archivedWallets: [{ address: retired.publicKey.toBase58(), archivedAt: '2025-01-02T00:00:00Z' }],
      holderWallets: [{ address: holder.publicKey.toBase58() }],
    }))
    readRecords.mockReturnValue([
      recordFor(admin, 'admin', id),
      recordFor(active, 'trading', id),
      recordFor(holder, 'trading', id),
      recordFor(retired, 'trading', id),
    ])
    let tokenQueries = 0
    const fakeAccount = Keypair.generate().publicKey
    const connection: any = {
      getTokenAccountsByOwner: async () => {
        tokenQueries++
        return { value: closureAccounts || positiveTokens ? [{ pubkey: fakeAccount }] : [] }
      },
      getTokenAccountBalance: async () => ({
        value: { amount: positiveTokens ? '1' : '0' },
      }),
      getBalance: async () => 1_000_000_000,
      getLatestBlockhash: async () => ({
        blockhash: Keypair.generate().publicKey.toBase58(),
        lastValidBlockHeight: 100,
      }),
      getFeeForMessage: async () => ({ value: 5000 }),
    }
    rpcFactory.mockResolvedValue(connection)
    return { admin, retired, active, holder, connection, tokenQueries: () => tokenQueries }
  }

  it('never starts RPC or recovery under DRY_RUN even when cron is enabled',async()=>{
    process.env.DRY_RUN='true'
    const response=await POST(body)
    expect(response.status).toBe(409)
    expect((await response.json()).error).toBe('DRY_RUN_CUSTODY_BROADCAST_DISABLED')
    expect(rpcFactory).not.toHaveBeenCalled()
    expect(submit).not.toHaveBeenCalled()
  })

  it('sends recovered SOL only from archived wallet to its own admin', async () => {
    const { admin, retired, connection } = setup()
    const response = await POST(body)
    expect(response.status).toBe(200)
    const data = await response.json()
    expect(data.data.walletsSwept).toBe(1)
    expect(data.data.walletsSkipped).toBe(3)
    expect(data.data.destination).toBe('per-session admin wallet')
    expect(submit).toHaveBeenCalledTimes(1)
    const args = submit.mock.calls[0]
    expect(args[0]).toBe(connection)
    expect(args[2].publicKey.toBase58()).toBe(retired.publicKey.toBase58())
    expect(args[4].sessionId).toBe('synthetic_12.09.2026_aabb')
    const tx = args[1]
    expect(tx.instructions[0].programId.equals(SystemProgram.programId)).toBe(true)
    expect(tx.instructions[0].keys[1].pubkey.toBase58()).toBe(admin.publicKey.toBase58())
    expect(tx.instructions[0].data.readBigUInt64LE(4)).toBe(BigInt(999995000))
  })

  it('holds the exclusive session PID fence throughout the signed sweep, then releases it',async()=>{
    const {retired}=setup()
    const pid=path.join(dir,'synthetic_12.09.2026_aabb.pid')
    expect(fs.existsSync(pid)).toBe(false)
    submit.mockImplementation(async(_conn:any,_tx:any,sender:Keypair)=>{
      expect(sender.publicKey.toBase58()).toBe(retired.publicKey.toBase58())
      expect(fs.existsSync(pid)).toBe(true)
      expect(fs.readFileSync(pid,'utf8')).toContain('recovery:')
      return 'OFFLINE_FENCED_RECEIPT_CONFIRMED'
    })
    const response=await POST(body)
    expect(response.status).toBe(200)
    expect((await response.json()).data.walletsSwept).toBe(1)
    expect(submit).toHaveBeenCalledTimes(1)
    expect(fs.existsSync(pid)).toBe(false)
  })

  it('refuses an archived sweep when a different live process owns the PID fence',async()=>{
    setup()
    const pid=path.join(dir,'synthetic_12.09.2026_aabb.pid')
    fs.writeFileSync(pid,'222222')
    const response=await POST(body)
    expect(response.status).toBe(200)
    expect((await response.json()).data.walletsSwept).toBe(0)
    expect(submit).not.toHaveBeenCalled()
    expect(fs.readFileSync(pid,'utf8')).toBe('222222')
  })

  it('never closes token accounts or sweeps SOL if even one token remains', async () => {
    setup(true)
    const response = await POST(body)
    expect(response.status).toBe(200)
    expect((await response.json()).data.walletsSwept).toBe(0)
    expect(submit).not.toHaveBeenCalled()
  })

  it('builds token account closure before SOL return for empty accounts', async () => {
    setup(false, true)
    const response = await POST(body)
    expect(response.status).toBe(200)
    expect(submit).toHaveBeenCalledTimes(3)
    const calls = submit.mock.calls
    expect(calls[0][1].instructions[0].programId.toBase58()).not.toBe(SystemProgram.programId.toBase58())
    expect(calls[1][1].instructions[0].programId.toBase58()).not.toBe(SystemProgram.programId.toBase58())
    expect(calls[2][1].instructions[0].programId.equals(SystemProgram.programId)).toBe(true)
  })
})

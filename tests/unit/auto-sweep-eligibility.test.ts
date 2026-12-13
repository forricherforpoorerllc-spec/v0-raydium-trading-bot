import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { Keypair, PublicKey } from '@solana/web3.js'
import {POST} from '@/app/api/internal/auto-sweep/route'
import {getEligibleSweepDestination,assertSweepAccountsEmpty} from '@/lib/auto-sweep-guards'

const fake = () => Keypair.generate().publicKey.toBase58()

describe('auto-sweep: account preservation and authorized eligibility', () => {
  let dir: string
  const priorSecret = process.env.CRON_SECRET
  const priorEnabled = process.env.AUTO_SWEEP_ENABLED
  const priorDryRun = process.env.DRY_RUN

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sweep-eligibility-'))
    process.env.CRON_SECRET = 'audit-secret-only'
    delete process.env.AUTO_SWEEP_ENABLED
    process.env.DRY_RUN = 'false'
  })
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
    if (priorSecret === undefined) delete process.env.CRON_SECRET
    else process.env.CRON_SECRET = priorSecret
    if (priorEnabled === undefined) delete process.env.AUTO_SWEEP_ENABLED
    else process.env.AUTO_SWEEP_ENABLED = priorEnabled
    if (priorDryRun === undefined) delete process.env.DRY_RUN
    else process.env.DRY_RUN = priorDryRun
  })

  it('default-disabled route does not even begin reading RPC state', async () => {
    const request: any = { headers: { get: (key: string) =>
      key.toLowerCase() === 'authorization' ? 'Bearer audit-secret-only' : null } }
    const response = await POST(request)
    expect(response.status).toBe(503)
    const body = await response.json()
    expect(body.ok).toBe(false)
    expect(body.error).toMatch(/disabled/i)
  })

  it('rejects unknown credentials before revealing enabled state', async () => {
    const request: any = { headers: { get: () => 'Bearer wrong-secret' } }
    const response = await POST(request)
    expect(response.status).toBe(401)
  })

  it('never sweeps active, admin, holder or unknown-session wallets', () => {
    const sessionId = 'AUDIT_12.09.2026_ab12'
    const userId = 'synthetic-user'
    const admin = fake(), retired = fake(), active = fake(), holder = fake(), unrelated = fake()
    fs.writeFileSync(path.join(dir, sessionId + '_session.json'), JSON.stringify({
      userId, admin: { address: admin },
      wallets: [{ address: active }],
      archivedWallets: [{ address: retired, archivedAt: '2025-12-01T00:00:00Z' }],
      holderWallets: [{ address: holder }],
    }))
    const record = (role: string, publicKey: string) => ({
      sessionId, userId, role, publicKey, createdAt: '2025-12-01T00:00:00Z',
    })
    expect(getEligibleSweepDestination(record('trading', retired), dir)?.toBase58()).toBe(admin)
    expect(getEligibleSweepDestination(record('admin', admin), dir)).toBeNull()
    expect(getEligibleSweepDestination(record('trading', active), dir)).toBeNull()
    expect(getEligibleSweepDestination(record('trading', holder), dir)).toBeNull()
    expect(getEligibleSweepDestination(record('trading', unrelated), dir)).toBeNull()
    expect(getEligibleSweepDestination({ ...record('trading', retired), userId: 'another-user' }, dir)).toBeNull()
    // Wallet creation time is not the archival clock.
    expect(getEligibleSweepDestination({ ...record('trading', retired), createdAt: new Date().toISOString() }, dir)?.toBase58()).toBe(admin)
    fs.writeFileSync(path.join(dir,sessionId+'_session.json'),JSON.stringify({
      userId,admin:{address:admin},wallets:[{address:active}],
      holderWallets:[{address:holder}],
      archivedWallets:[{address:retired,archivedAt:new Date().toISOString()}],
    }))
    expect(getEligibleSweepDestination(record('trading',retired),dir)).toBeNull()
    fs.writeFileSync(path.join(dir, sessionId + '.pid'), '1234')
    expect(getEligibleSweepDestination(record('trading', retired), dir)).toBeNull()
  })

  it('requires zero balances from both SPL programs including Token-2022', async () => {
    const owner = Keypair.generate().publicKey
    const a = Keypair.generate().publicKey
    const b = Keypair.generate().publicKey
    let lookups = 0
    const connection: any = {
      getTokenAccountsByOwner: async () => ({
        value: [{ pubkey: lookups++ === 0 ? a : b }],
      }),
      getTokenAccountBalance: async () => ({ value: { amount: '0' } }),
    }
    const accounts = await assertSweepAccountsEmpty(owner, connection)
    expect(accounts).toHaveLength(2)
  })

  it('refuses nonzero token balance and all RPC errors instead of proceeding', async () => {
    const owner = Keypair.generate().publicKey
    const account = Keypair.generate().publicKey
    const positive: any = {
      getTokenAccountsByOwner: async () => ({ value: [{ pubkey: account }] }),
      getTokenAccountBalance: async () => ({ value: { amount: '1' } }),
    }
    await expect(assertSweepAccountsEmpty(owner, positive)).rejects.toThrow('still holds tokens')
    const outage: any = {
      getTokenAccountsByOwner: async () => { throw new Error('RPC 429') },
    }
    await expect(assertSweepAccountsEmpty(owner, outage)).rejects.toThrow('RPC 429')
  })
})

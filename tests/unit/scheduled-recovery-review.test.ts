import { NextRequest } from 'next/server'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { Keypair } from '@solana/web3.js'
import { POST } from '../../app/api/internal/recovery-review/route'
import { readPublicRecoveryInventory } from '../../lib/wallet-recovery'
import { assessOwnerRecoveryReview } from '../../lib/owner-recovery-review'
import { getConnectionWithFallback } from '../../lib/rpc'

jest.mock('@/lib/wallet-recovery', () => ({ readPublicRecoveryInventory: jest.fn() }))
jest.mock('@/lib/owner-recovery-review', () => ({ assessOwnerRecoveryReview: jest.fn() }))
jest.mock('@/lib/rpc', () => ({ getConnectionWithFallback: jest.fn() }))

const inventory = readPublicRecoveryInventory as jest.Mock
const review = assessOwnerRecoveryReview as jest.Mock
const rpc = getConnectionWithFallback as jest.Mock
const secret = 'test-only-recovery-review-secret'
const record = { sessionId: 'test-session', userId: 'test-user', role: 'trading', publicKey: Keypair.generate().publicKey.toBase58() }
const request = (token = secret) => new NextRequest('https://example.com/api/internal/recovery-review', { method: 'POST', headers: { authorization: 'Bearer ' + token } })

describe('scheduled public recovery review', () => {
  const previous = process.env.CRON_SECRET
  const previousDir=process.env.SESSION_DIR
  let dir:string
  beforeEach(() => {
    dir=fs.mkdtempSync(path.join(os.tmpdir(),'recovery-review-test-'))
    process.env.SESSION_DIR=dir
    jest.resetAllMocks()
    process.env.CRON_SECRET = secret
    inventory.mockReturnValue([record])
    review.mockReturnValue({ reviewDue: true })
    rpc.mockResolvedValue({
      getBalance: jest.fn().mockResolvedValue(0),
      getParsedTokenAccountsByOwner: jest.fn().mockResolvedValue({ value: [] }),
    })
  })
  afterEach(() => {
    fs.rmSync(dir,{force:true,recursive:true})
    if(previousDir===undefined)delete process.env.SESSION_DIR
    else process.env.SESSION_DIR=previousDir
    if (previous === undefined) delete process.env.CRON_SECRET
    else process.env.CRON_SECRET = previous
  })
  test('rejects unauthenticated requests before inventory or RPC reads', async () => {
    expect((await POST(request('wrong'))).status).toBe(401)
    expect(inventory).not.toHaveBeenCalled()
    expect(rpc).not.toHaveBeenCalled()
  })
  test('does not query wallets that are not due', async () => {
    review.mockReturnValue({ reviewDue: false })
    const response = await POST(request())
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ due: 0, checked: 0, transfers: 0 })
    expect(rpc).not.toHaveBeenCalled()
  })
  test('deduplicates addresses and detects empty wallets', async () => {
    inventory.mockReturnValue([record, record])
    const response = await POST(request())
    expect(await response.json()).toMatchObject({ ok: true, due: 1, checked: 1, empty: 1, transfers: 0 })
  })
  test('detects recoverable token-account rent even when SOL is zero', async () => {
    rpc.mockResolvedValue({
      getBalance: jest.fn().mockResolvedValue(0),
      getParsedTokenAccountsByOwner: jest.fn().mockResolvedValue({ value: [{}] }),
    })
    expect(await (await POST(request())).json()).toMatchObject({ funded: 1, empty: 0, transfers: 0 })
  })
  test('RPC failures are unknown rather than empty', async () => {
    rpc.mockResolvedValue({
      getBalance: jest.fn().mockRejectedValue(new Error('private provider error')),
      getParsedTokenAccountsByOwner: jest.fn().mockResolvedValue({ value: [] }),
    })
    const response = await POST(request())
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({ ok: false, unknown: 1, empty: 0, transfers: 0 })
  })
  test('missing or malformed storage cannot be reported as an empty inventory', async () => {
    inventory.mockImplementation(() => { throw Error('private storage path') })
    const response = await POST(request())
    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({ ok: false, transfers: 0 })
    expect(rpc).not.toHaveBeenCalled()
  })
})

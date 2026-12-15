import { NextRequest } from 'next/server'
import { Keypair } from '@solana/web3.js'
import bs58 from 'bs58'
import { POST } from '../../app/api/wallet/preflight/route'
import { getConnectionWithFallback } from '../../lib/rpc'

jest.mock('../../lib/auth', () => ({ requireAuth: () => null }))
jest.mock('../../lib/rpc', () => ({ getConnectionWithFallback: jest.fn() }))
const mockRpc = getConnectionWithFallback as jest.Mock

describe('server-calculated wallet preflight matches exact distribution budget', () => {
  const key = bs58.encode(Keypair.generate().secretKey)
  const originalFeeBps = process.env.PLATFORM_FEE_BPS
  const originalDryRun = process.env.DRY_RUN

  beforeEach(() => {
    jest.clearAllMocks()
    process.env.PLATFORM_FEE_BPS = '150'
    delete process.env.DRY_RUN
  })
  afterAll(() => {
    if (originalFeeBps === undefined) delete process.env.PLATFORM_FEE_BPS
    else process.env.PLATFORM_FEE_BPS = originalFeeBps
    if (originalDryRun === undefined) delete process.env.DRY_RUN
    else process.env.DRY_RUN = originalDryRun
  })
  const invoke = (walletCount: number) => POST(new NextRequest('https://example.com/api/wallet/preflight', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ privateKey: key, solToDistribute: 1, walletCount, distributeTokens: false }),
  }))

  test('rejects one lamport below the actual 20-wallet requirement', async () => {
    mockRpc.mockResolvedValue({ getBalance: jest.fn(async () => 1_015_209_999) })
    const response = await invoke(20)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.data.distributionBudget.requiredLamports).toBe(1_015_210_000)
    expect(body.data.distributionBudget.feeLamports).toBe(15_000_000)
    expect(body.data.sufficient).toBe(false)
  })

  test('accepts the exact funding threshold, without a floating rounding shortcut', async () => {
    mockRpc.mockResolvedValue({ getBalance: jest.fn(async () => 1_015_210_000) })
    const response = await invoke(20)
    const body = await response.json()
    expect(body.data.sufficient).toBe(true)
    expect(body.data.requiredSol).toBe(1.01521)
  })

  test('includes token-account reserve when token distribution is requested', async () => {
    mockRpc.mockResolvedValue({ getBalance: jest.fn(async () => 2_000_000_000) })
    const response = await POST(new NextRequest('https://example.com/api/wallet/preflight', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ privateKey: key, solToDistribute: 1, walletCount: 20, distributeTokens: true }),
    }))
    const body = await response.json()
    expect(body.data.distributionBudget.tokenAtaReserveLamports).toBe(60_000_000)
  })

  test('rejects malformed funding input without a chain RPC call', async () => {
    const response = await invoke(0)
    expect(response.status).toBe(400)
    expect(mockRpc).not.toHaveBeenCalled()
  })
})

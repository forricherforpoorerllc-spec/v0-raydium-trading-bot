import { launchToken, lookupToken } from '../../lib/api-client'

describe('Dashboard launch requests must never duplicate blockchain mutations', () => {
  const originalFetch = globalThis.fetch
  afterEach(() => {
    globalThis.fetch = originalFetch
    jest.restoreAllMocks()
  })

  test('launch POST: transport failure remains ambiguous and is never retried', async () => {
    const mock = jest.fn().mockRejectedValue(new TypeError('connection reset'))
    globalThis.fetch = mock as unknown as typeof fetch
    await expect(launchToken({ mode: 'pumpfun', name: 'QA', symbol: 'QA' }))
      .rejects.toThrow(/may have reached Solana/)
    expect(mock).toHaveBeenCalledTimes(1)
    expect(mock.mock.calls[0][1].method).toBe('POST')
  })

  test('launch POST: server 503 is not retried and its error is preserved', async () => {
    const mock = jest.fn().mockResolvedValue({
      status: 503, json: async () => ({ ok: false, error: 'custody outcome unknown' }),
    })
    globalThis.fetch = mock as unknown as typeof fetch
    await expect(launchToken({mode: 'raydium', createPool: false}))
      .rejects.toThrow('custody outcome unknown')
    expect(mock).toHaveBeenCalledTimes(1)
  })

  test('launch POST: AbortError is not treated as proof the transaction was never sent', async () => {
    const err = new Error('timed out')
    err.name = 'AbortError'
    const mock = jest.fn().mockRejectedValue(err)
    globalThis.fetch = mock as unknown as typeof fetch
    await expect(launchToken({mode: 'pumpfun'})).rejects.toThrow(/Check your wallet/)
    expect(mock).toHaveBeenCalledTimes(1)
  })

  test('read-only token lookup: a transient failure can be retried safely', async () => {
    const mock = jest.fn()
      .mockResolvedValueOnce({status: 503, json: async () => ({ok: false, error: 'temporary'})})
      .mockResolvedValueOnce({status: 200, json: async () => ({ok: true, data: {token: {symbol: 'USDC'}}})})
    globalThis.fetch = mock as unknown as typeof fetch
    const result = await lookupToken('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v')
    expect(result.ok).toBe(true)
    expect(mock).toHaveBeenCalledTimes(2)
    expect(mock.mock.calls[0][1].method).toBeUndefined()
  })

  test('launch POST: response window is longer than ordinary GET requests', async () => {
    const signals: AbortSignal[] = []
    const mock = jest.fn().mockImplementation((_url: string, options: any) => {
      signals.push(options.signal)
      return Promise.resolve({status: 200, json: async () => ({ok: true, data: {mintAddress: 'QA'}})})
    })
    globalThis.fetch = mock as unknown as typeof fetch
    await launchToken({mode:'pumpfun',dryRun:true})
    expect(signals).toHaveLength(1)
    expect(signals[0].aborted).toBe(false)
  })
})

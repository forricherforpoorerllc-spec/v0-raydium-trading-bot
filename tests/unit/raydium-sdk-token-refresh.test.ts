/**
 * Regression: a just-purchased SPL token account must be visible to Raydium's
 * transaction builder on an immediate sell, even if the SDK has a cached
 * pre-purchase wallet snapshot. This test never signs or submits a transaction.
 */
import bs58 from 'bs58'
import { Keypair } from '@solana/web3.js'
import RaydiumSwap from '../../src/RaydiumSwap'
import { swapConfig } from '../../src/swapConfig'

describe('Raydium SDK token-account freshness before sell', () => {
  const oldDry = swapConfig.DRY_RUN
  afterAll(() => { swapConfig.DRY_RUN = oldDry })

  test.each(['AMM', 'CPMM', 'CLMM'] as const)(
    '%s SELL bypasses SDK token account cache before quote / transaction construction',
    async poolType => {
      swapConfig.DRY_RUN = false
      const owner = Keypair.generate()
      const swap = new RaydiumSwap('https://offline.invalid', bs58.encode(owner.secretKey))
      const fetchWalletTokenAccounts = jest.fn().mockResolvedValue({ tokenAccountRawInfos: [] })
      const sdk = { account: { fetchWalletTokenAccounts } }
      ;(swap as any).getSDK = jest.fn().mockResolvedValue(sdk)
      const stopBeforeQuote = new Error('BUILD_STOPPED_BEFORE_QUOTE_NO_NETWORK')
      jest.spyOn(swap, 'getTokenDecimals').mockRejectedValue(stopBeforeQuote)

      await expect(swap.buildTx(
        'sell', 0.049775,
        Keypair.generate().publicKey.toBase58(), { id: 'mock-pool' }, poolType, 0.02,
      )).rejects.toThrow('BUILD_STOPPED_BEFORE_QUOTE_NO_NETWORK')

      expect(fetchWalletTokenAccounts).toHaveBeenCalledTimes(1)
      expect(fetchWalletTokenAccounts).toHaveBeenCalledWith({ forceUpdate: true })
    },
  )
})

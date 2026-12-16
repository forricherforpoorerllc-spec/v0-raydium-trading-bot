/**
 * Regression coverage for the real, on-chain Pump market decoder.
 * Uses synthetic account bytes only; no keys, RPC calls or trade execution.
 */
import { Connection, Keypair, PublicKey } from '@solana/web3.js'
import { verifySolQuotedPumpMarket } from '../../src/pumpMarketValidation'

const PUMP = new PublicKey('6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P')
const AMM = new PublicKey('pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA')
const WSOL = new PublicKey('So11111111111111111111111111111111111111112')
const USDC = new PublicKey('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v')
const MINT = Keypair.generate().publicKey
const POOL = Keypair.generate().publicKey

function curve(quote = WSOL, completed = false): Buffer {
  const data = Buffer.alloc(115)
  Buffer.from([23, 183, 248, 55, 96, 216, 172, 96]).copy(data)
  data[48] = completed ? 1 : 0
  if (!quote.equals(WSOL)) quote.toBuffer().copy(data, 83)
  return data
}

function pool(base = MINT, quote = WSOL): Buffer {
  const data = Buffer.alloc(107)
  Buffer.from([241, 154, 109, 4, 17, 177, 109, 188]).copy(data)
  base.toBuffer().copy(data, 43)
  quote.toBuffer().copy(data, 75)
  return data
}

function rpc(data: Buffer | null, owner: PublicKey): Connection {
  return {
    getAccountInfo: jest.fn(async () => data === null ? null : { owner, data }),
  } as unknown as Connection
}

const curveInfo = { mint: MINT.toBase58(), dexId: 'pumpfun' }
const poolInfo = { mint: MINT.toBase58(), dexId: 'pump-amm', pairAddress: POOL.toBase58() }

describe('authoritative Pump market validation', () => {
  test('accepts active SOL-quoted bonding curve', async () => {
    await expect(verifySolQuotedPumpMarket(rpc(curve(), PUMP), MINT.toBase58(), curveInfo))
      .resolves.toBe('bonding-curve')
  })

  test('blocks a non-SOL quote before a transaction can be built', async () => {
    await expect(verifySolQuotedPumpMarket(rpc(curve(USDC), PUMP), MINT.toBase58(), curveInfo))
      .rejects.toThrow('PUMP_UNSUPPORTED_QUOTE_MINT')
  })

  test('does not treat a completed curve as an active one', async () => {
    await expect(verifySolQuotedPumpMarket(rpc(curve(WSOL, true), PUMP), MINT.toBase58(), curveInfo))
      .rejects.toThrow('PUMP_CURVE_COMPLETE')
  })

  test('accepts PumpSwap with the requested base mint and SOL quote', async () => {
    await expect(verifySolQuotedPumpMarket(rpc(pool(), AMM), MINT.toBase58(), poolInfo))
      .resolves.toBe('pump-amm')
  })

  test('blocks a PumpSwap market with a different base mint', async () => {
    await expect(verifySolQuotedPumpMarket(rpc(pool(USDC), AMM), MINT.toBase58(), poolInfo))
      .rejects.toThrow('PUMP_MARKET_MINT_MISMATCH')
  })

  test('blocks a PumpSwap market with a non-SOL quote', async () => {
    await expect(verifySolQuotedPumpMarket(rpc(pool(MINT, USDC), AMM), MINT.toBase58(), poolInfo))
      .rejects.toThrow('PUMP_UNSUPPORTED_QUOTE_MINT')
  })

  test('requires official program ownership', async () => {
    await expect(verifySolQuotedPumpMarket(rpc(pool(), PUMP), MINT.toBase58(), poolInfo))
      .rejects.toThrow('PUMP_MARKET_UNVERIFIED')
  })
})

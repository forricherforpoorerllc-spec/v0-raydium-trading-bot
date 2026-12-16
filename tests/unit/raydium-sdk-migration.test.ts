/**
 * Guard Raydium SDK migration and CPMM 2026 creator-fee semantics.
 * All tests are pure mathematics and package-level checks; no RPC,
 * mainnet trade, user wallet or bundle is accessed.
 */
import BN from 'bn.js'
import { CurveCalculator, FeeOn } from '@raydium-io/raydium-sdk-v2'

process.env.RPC_URL = process.env.RPC_URL || 'https://offline.invalid'
process.env.DRY_RUN = 'true'
const {
  cpmmCreatorFeeOnInput,
  quoteCpmmExactInput,
  toSwapBaseUnits,
} = require('../../src/RaydiumSwap')

describe('Raydium SDK 0.2.88-alpha compatibility', () => {
  test('root dashboard and trading subprocess pin the same Raydium SDK release', () => {
    const root = require('../../package.json')
    const bot = require('../../src/package.json')
    const rootLock = require('../../package-lock.json')
    const botLock = require('../../src/package-lock.json')
    for (const pkg of [root, bot]) {
      expect(pkg.dependencies['@raydium-io/raydium-sdk-v2']).toBe('0.2.88-alpha')
    }
    for (const lock of [rootLock, botLock]) {
      expect(lock.packages['node_modules/@raydium-io/raydium-sdk-v2'].version).toBe('0.2.88-alpha')
    }
    // Render builds using yarn --frozen-lockfile before npm run build.
    // Updating npm locks alone must never leave its install on an old SDK.
    const yarnLock = require('fs').readFileSync(require('path').join(process.cwd(), 'yarn.lock'), 'utf8')
    expect(yarnLock).toContain('0.2.88-alpha')
    expect(yarnLock).not.toContain('@raydium-io/raydium-sdk-v2@0.2.39-alpha')
  })

  test('exact base units and u64 overflow enforce no rounding overspend', () => {
    expect(toSwapBaseUnits(0.00001, 9).toString()).toBe('10000')
    expect(toSwapBaseUnits(0.1234567898, 9).toString()).toBe('123456789')
    expect(toSwapBaseUnits(1e-18, 18).toString()).toBe('1')
    expect(() => toSwapBaseUnits(1e-12, 9)).toThrow(/below one/)
    expect(() => toSwapBaseUnits(1e12, 9)).toThrow(/u64/)
  })

  test.each([
    [FeeOn.BothToken, true, true],
    [FeeOn.BothToken, false, true],
    [FeeOn.OnlyTokenA, true, true],
    [FeeOn.OnlyTokenA, false, false],
    [FeeOn.OnlyTokenB, true, false],
    [FeeOn.OnlyTokenB, false, true],
  ])('CPMM feeOn %s with baseIn %s charges input %s', (feeOn, baseIn, expected) => {
    expect(cpmmCreatorFeeOnInput({ feeOn }, baseIn)).toBe(expected)
  })

  test('CPMM quote accounts for fee direction and disabled creator fee', () => {
    const configInfo = {
      tradeFeeRate: new BN(2500),
      creatorFeeRate: new BN(900),
      protocolFeeRate: new BN(1000),
      fundFeeRate: new BN(1000),
    }
    const reserves = { baseReserve: new BN('14000000000'), quoteReserve: new BN('8000000000') }
    const amountIn = new BN(3100000)
    for (const feeOn of [FeeOn.BothToken, FeeOn.OnlyTokenA, FeeOn.OnlyTokenB]) {
      for (const baseIn of [true, false]) {
        for (const enabled of [true, false]) {
          const pool = { ...reserves, feeOn, configInfo, enableCreatorFee: enabled }
          const actual = quoteCpmmExactInput(pool, amountIn, baseIn)
          const expected = CurveCalculator.swapBaseInput(
            amountIn,
            baseIn ? reserves.baseReserve : reserves.quoteReserve,
            baseIn ? reserves.quoteReserve : reserves.baseReserve,
            configInfo.tradeFeeRate,
            enabled ? configInfo.creatorFeeRate : new BN(0),
            configInfo.protocolFeeRate,
            configInfo.fundFeeRate,
            cpmmCreatorFeeOnInput({ feeOn }, baseIn),
          )
          expect(actual.outputAmount.toString()).toBe(expected.outputAmount.toString())
          expect(actual.creatorFee.toString()).toBe(expected.creatorFee.toString())
          expect(actual.outputAmount.gt(new BN(0))).toBe(true)
          if (!enabled) expect(actual.creatorFee.isZero()).toBe(true)
        }
      }
    }
  })

  test('rejects unavailable or unsupported current pool fees', () => {
    const reserves = { baseReserve: new BN('100000000'), quoteReserve: new BN('90000000') }
    expect(() => cpmmCreatorFeeOnInput({ feeOn: 99 }, true)).toThrow(/orientation/)
    expect(() => quoteCpmmExactInput({
      ...reserves, feeOn: FeeOn.BothToken, enableCreatorFee: true,
    }, new BN(1000), true)).toThrow(/configuration unavailable/)
  })
})

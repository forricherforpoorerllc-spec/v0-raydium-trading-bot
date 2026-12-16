import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import {
  getAutoTopUpSettings, setAutoTopUpSettings, getAutoTopUpTargetSol,
  getAutoTopUpPlan,
  getAutoTopUpView, planAutoTopUp, reserveAutoTopUp, settleAutoTopUp,
  noticeAutoTopUpIssue, grossTopUpLamports,
} from '../../lib/auto-top-up-state'

describe('Auto Top-Up funding budget and durable duplicate protection', () => {
  const oldRoot = process.env.SESSION_DIR
  let dir: string
  const session = 'autotopup-test'
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'autotopup-'))
    process.env.SESSION_DIR = dir
    fs.writeFileSync(path.join(dir, session + '_session.json'), JSON.stringify({
      solToDistribute: 1, wallets: Array.from({ length: 20 }, (_, i) => ({number: i + 1})),
    }))
  })
  afterEach(() => {
    if (oldRoot === undefined) delete process.env.SESSION_DIR
    else process.env.SESSION_DIR = oldRoot
    fs.rmSync(dir, { recursive: true, force: true })
  })

  test('OFF by default, target based on existing per-wallet funding, and no dust refills', () => {
    expect(getAutoTopUpSettings(session)).toEqual({ enabled: false, maxSessionSol: 0.5 })
    expect(getAutoTopUpTargetSol(session)).toBeCloseTo(0.04925, 5)
    expect(getAutoTopUpPlan(session)).toEqual({
      refillBelowSol: 0.009975, refillToSol: 0.04925,
    })
    expect(planAutoTopUp(0.05, 0.03, 0.04925)).toBe(0)
    expect(planAutoTopUp(0.03, 0.009, 0.04925)).toBe(19_250_000)
    expect(planAutoTopUp(0.04925, 0, 0.04925)).toBe(0)
  })
  test('user-selected trigger and refill-to values drive the real funding plan', () => {
    const settings = setAutoTopUpSettings(session, {
      enabled: true, maxSessionSol: 0.6,
      refillBelowSol: 0.007, refillToSol: 0.05,
    })
    expect(getAutoTopUpSettings(session)).toEqual(settings)
    expect(getAutoTopUpPlan(session)).toEqual({
      refillBelowSol: 0.007, refillToSol: 0.05,
    })
    expect(getAutoTopUpView(session).refillToSol).toBe(0.05)
    expect(getAutoTopUpView(session).refillBelowSol).toBe(0.007)
    expect(planAutoTopUp(0.02, 0.007, 0.05, 0.007)).toBe(0)
    expect(planAutoTopUp(0.02, 0.0069, 0.05, 0.007)).toBe(30_000_000)
    // The trigger is buy budget; the target is spendable SOL, not SOL plus
    // reserved transaction fees. Already sufficient SOL must not be refilled.
    expect(planAutoTopUp(0.05, 0.001, 0.05, 0.007)).toBe(0)
    const gross = grossTopUpLamports(30_000_000, 150)
    expect(gross - Math.floor(gross * 150 / 10000)).toBeGreaterThanOrEqual(30_000_000)
  })
  test('invalid target, threshold and half-configurations reject before any funding', () => {
    const base = { enabled: true, maxSessionSol: 0.5 }
    expect(() => setAutoTopUpSettings(session, { ...base,
      refillBelowSol: 0.007 })).toThrow('threshold and target')
    expect(() => setAutoTopUpSettings(session, { ...base,
      refillToSol: 0.05 })).toThrow('threshold and target')
    expect(() => setAutoTopUpSettings(session, { ...base,
      refillBelowSol: 0.04, refillToSol: 0.05 })).toThrow('threshold and target')
    expect(() => setAutoTopUpSettings(session, { ...base,
      refillBelowSol: 0.001, refillToSol: 0.02 })).toThrow('threshold and target')
    expect(() => setAutoTopUpSettings(session, { ...base,
      refillBelowSol: Infinity, refillToSol: 0.05 })).toThrow('threshold and target')
    expect(() => planAutoTopUp(0.03, 0.002, 0.05, 0.04))
      .toThrow('Invalid wallet balance')
    // A rejected edit must not overwrite the previous session configuration.
    expect(getAutoTopUpSettings(session)).toEqual({enabled: false, maxSessionSol: 0.5})
  })
  test('positive session limit prevents accidental unbounded payments', () => {
    setAutoTopUpSettings(session, { enabled: true, maxSessionSol: 0.05 })
    const first = reserveAutoTopUp(session, 4, 'wallet-4', 30_000_000)
    expect('id' in first).toBe(true)
    expect(reserveAutoTopUp(session, 5, 'wallet-5', 30_000_000))
      .toEqual({ reason: 'limit' })
    const view = getAutoTopUpView(session)
    expect(view.reservedSol).toBe(0.03)
    expect(view.unresolvedCount).toBe(1)
    expect(view.enabled).toBe(true)
  })
  test('unknown signed outcome cannot be sent again even after settings are raised', () => {
    setAutoTopUpSettings(session, { enabled: true, maxSessionSol: 0.05 })
    const receipt = reserveAutoTopUp(session, 4, 'wallet-4', 20_000_000)
    if (!('id' in receipt)) throw Error('Expected reservation')
    settleAutoTopUp(session, receipt.id, 'unknown', 'original-signature')
    setAutoTopUpSettings(session, { enabled: true, maxSessionSol: 1 })
    expect(reserveAutoTopUp(session, 4, 'wallet-4', 10_000_000))
      .toEqual({ reason: 'pending' })
    expect(getAutoTopUpView(session).unresolvedCount).toBe(1)
    expect(getAutoTopUpView(session).lastIssue?.kind).toBe('verifying')
  })
  test('confirmed receipt is visible and does not create a second charge', () => {
    setAutoTopUpSettings(session, { enabled: true, maxSessionSol: 0.5 })
    const receipt = reserveAutoTopUp(session, 5, 'wallet-5', 25_000_000)
    if (!('id' in receipt)) throw Error('Expected reservation')
    const notice = settleAutoTopUp(session, receipt.id, 'confirmed', 'signed-transfer')
    expect(notice.kind).toBe('refilled')
    expect(notice.signature).toBe('signed-transfer')
    expect(getAutoTopUpView(session).unresolvedCount).toBe(0)
    expect(getAutoTopUpView(session).reservedSol).toBe(0.025)
    expect(() => settleAutoTopUp(session, receipt.id, 'confirmed'))
      .toThrow('previously settled')
  })
  test('admin-low warning is throttled instead of flooding activity', () => {
    const first = noticeAutoTopUpIssue(session, 'admin_low', 4, 'Admin funding low')
    expect(first?.kind).toBe('admin_low')
    expect(noticeAutoTopUpIssue(session, 'admin_low', 5, 'Admin funding low'))
      .toBeNull()
    expect(getAutoTopUpView(session).lastIssue?.kind).toBe('admin_low')
  })
  test('gross session cap includes existing funding fee without changing 0.5% trading fee', () => {
    for (const net of [2_000_000, 20_000_000, 250_000_000]) {
      const gross = grossTopUpLamports(net, 150)
      const existingDistributionFee = Math.floor(gross * 150 / 10000)
      expect(gross - existingDistributionFee).toBeGreaterThanOrEqual(net)
      expect(gross).toBeGreaterThan(net)
    }
    expect(grossTopUpLamports(20_000_000, 0)).toBe(20_000_000)
    expect(() => grossTopUpLamports(20_000_000, 10000)).toThrow()
    expect(() => grossTopUpLamports(-1, 150)).toThrow()
  })
  test('definitively unsent reservation releases the funding cap, but unknown stays blocked', () => {
    setAutoTopUpSettings(session, { enabled: true, maxSessionSol: 0.03 })
    const first = reserveAutoTopUp(session, 4, 'wallet-4', 20_000_000, 19_700_000)
    if (!('id' in first)) throw Error('Expected reservation')
    settleAutoTopUp(session, first.id, 'failed')
    expect(getAutoTopUpView(session).reservedSol).toBe(0)
    expect(getAutoTopUpView(session).unresolvedCount).toBe(0)
    const retry = reserveAutoTopUp(session, 4, 'wallet-4', 20_000_000, 19_700_000)
    expect('id' in retry).toBe(true)
    if (!('id' in retry)) throw Error('Expected second reservation')
    settleAutoTopUp(session, retry.id, 'unknown')
    expect(getAutoTopUpView(session).reservedSol).toBe(0.02)
    expect(getAutoTopUpView(session).unresolvedCount).toBe(1)
  })
  test('malformed settings fail closed', () => {
    expect(() => setAutoTopUpSettings(session,
      { enabled: true, maxSessionSol: Infinity })).toThrow()
    expect(() => setAutoTopUpSettings(session,
      { enabled: true, maxSessionSol: -0.2 })).toThrow()
  })
})

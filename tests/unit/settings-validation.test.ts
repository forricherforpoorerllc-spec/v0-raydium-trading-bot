import { validateSettingValue, validateSettingsRecord } from '../../lib/settings-validation'

describe('settings API fail-closed numeric validation', () => {
  test.each(['NaN', 'Infinity', '-10', '', '  ', '100abc', '1e999', '1.2.3', '0x10'])(
    'rejects malformed runtime percentage: %s',
    input => expect(() => validateSettingValue('SLIPPAGE_PERCENT', input)).toThrow(),
  )
  test('rejects unsafe intervals and overlarge retry counts', () => {
    expect(() => validateSettingValue('buyDuration', '-1')).toThrow()
    expect(() => validateSettingValue('loopInterval', '99999999999')).toThrow()
    expect(() => validateSettingValue('maxRetries', 'NaN')).toThrow()
    expect(() => validateSettingValue('maxLamports', '0.01')).toThrow()
  })
  test('accepts valid existing UI values without changing values', () => {
    const source = { buyDuration: '61000', sellDuration: '30000', loopInterval: '8000',
      minPercentage: '5', maxPercentage: '15', LOG_LEVEL: 'info', DUST_RETAIN_PERCENT: '5' }
    expect(validateSettingsRecord(source)).toEqual(source)
    expect(validateSettingValue('SIM_TOKEN_PRICE_SOL', '0.000001')).toBe('0.000001')
    expect(validateSettingValue('COLD_WALLET_ADDRESS', '')).toBe('')
  })
  test('rejects inverted percentage ranges instead of silently swapping strategy values', () => {
    expect(() => validateSettingsRecord({ minPercentage: '80', maxPercentage: '10' })).toThrow()
    expect(() => validateSettingsRecord({ minSellPercentage: '90', maxSellPercentage: '80' })).toThrow()
  })
  test('forbids invalid verbosity and insecure webhook URLs', () => {
    expect(() => validateSettingValue('LOG_LEVEL', 'trace')).toThrow()
    expect(() => validateSettingValue('ALERT_WEBHOOK_URL', 'http://127.0.0.1:8080/private')).toThrow()
  })
})

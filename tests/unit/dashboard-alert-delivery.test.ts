import fetch from 'node-fetch'
import { sendAlert } from '../../src/alerts'
import { validateSettingValue } from '../../lib/settings-validation'
import { buildSubprocessEnv,saveUserSettings } from '../../lib/user-settings'
import * as fs from 'fs'
import * as path from 'path'
import * as os from 'os'

jest.mock('../../src/swapConfig', () => ({
  swapConfig: { ALERT_WEBHOOK_URL: 'https://alerts.example.invalid/webhook' },
}))

const mockFetch = jest.fn() as jest.MockedFunction<typeof fetch>
describe('dashboard alert checkboxes reach actual worker delivery', () => {
  const oldWebhook = process.env.ALERT_WEBHOOK_URL
  const oldTypes = process.env.ALERT_TYPES
  const oldSettingsDir = process.env.USER_SETTINGS_DIR
  let root: string
  const uid = '1234567890abcdef1234567890abcdef'
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-alert-types-'))
    process.env.USER_SETTINGS_DIR = root
    process.env.ALERT_WEBHOOK_URL = 'https://alerts.example.invalid/webhook'
    mockFetch.mockReset()
    mockFetch.mockResolvedValue({ok: true} as any)
  })
  afterEach(() => {
    if(oldWebhook === undefined) delete process.env.ALERT_WEBHOOK_URL
    else process.env.ALERT_WEBHOOK_URL = oldWebhook
    if(oldTypes === undefined) delete process.env.ALERT_TYPES
    else process.env.ALERT_TYPES = oldTypes
    if(oldSettingsDir === undefined) delete process.env.USER_SETTINGS_DIR
    else process.env.USER_SETTINGS_DIR = oldSettingsDir
    fs.rmSync(root, {recursive:true,force:true})
  })
  it('rejects invalid categories instead of accepting a misleading saved setting', () => {
    expect(validateSettingValue('ALERT_TYPES','crash,whale,pnl,status')).toBe('crash,whale,pnl,status')
    expect(validateSettingValue('ALERT_TYPES','')).toBe('')
    expect(() => validateSettingValue('ALERT_TYPES','crash,invalid')).toThrow()
    expect(() => validateSettingValue('ALERT_TYPES','crash,crash')).toThrow()
  })
  it('passes saved alert choices unchanged to the worker environment', () => {
    saveUserSettings(uid,{ALERT_TYPES:'crash,pnl'})
    expect(buildSubprocessEnv(uid).ALERT_TYPES).toBe('crash,pnl')
    saveUserSettings(uid,{ALERT_TYPES:''})
    expect(buildSubprocessEnv(uid).ALERT_TYPES).toBe('')
  })
  it('sends only the selected categories', async () => {
    process.env.ALERT_TYPES='crash,pnl'
    await sendAlert({type:'crash',title:'Crash',message:'Stopped'}, mockFetch)
    await sendAlert({type:'pnl',title:'PnL',message:'Settled'}, mockFetch)
    await sendAlert({type:'whale',title:'Other',message:'Filtered'}, mockFetch)
    await sendAlert({type:'info',title:'Status',message:'Filtered'}, mockFetch)
    expect(mockFetch).toHaveBeenCalledTimes(2)
    expect(JSON.stringify(mockFetch.mock.calls[0][1])).toContain('Crash')
    expect(JSON.stringify(mockFetch.mock.calls[1][1])).toContain('PnL')
  })
  it('honors disabling every checkbox', async () => {
    process.env.ALERT_TYPES=''
    await sendAlert({type:'crash',title:'Crash',message:'Stopped'}, mockFetch)
    await sendAlert({type:'pnl',title:'PnL',message:'Settled'}, mockFetch)
    await sendAlert({type:'sweep',title:'Sweep',message:'Protected'}, mockFetch)
    expect(mockFetch).not.toHaveBeenCalled()
  })
  it('maps operational events to the status checkbox and retains legacy defaults if unset', async () => {
    process.env.ALERT_TYPES='status'
    await sendAlert({type:'info',title:'Online',message:'Running'}, mockFetch)
    await sendAlert({type:'shutdown',title:'Offline',message:'Stopped'}, mockFetch)
    await sendAlert({type:'sweep',title:'Sweep',message:'Finished'}, mockFetch)
    await sendAlert({type:'crash',title:'Crash',message:'Not selected'}, mockFetch)
    expect(mockFetch).toHaveBeenCalledTimes(3)
    delete process.env.ALERT_TYPES
    await sendAlert({type:'crash',title:'Legacy',message:'Default'}, mockFetch)
    expect(mockFetch).toHaveBeenCalledTimes(4)
  })
})

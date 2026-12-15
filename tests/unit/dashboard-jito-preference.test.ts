/** Jito delivery is a saved dashboard toggle applied to NEW worker sessions. */
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { saveUserSettings, buildSubprocessEnv, loadUserSettings } from '../../lib/user-settings'
import { validateSettingValue } from '../../lib/settings-validation'
import { ALLOWED_KEYS } from '../../lib/allowed-user-settings'

describe('dashboard Jito toggle reaches actual subprocess environment',()=>{
  let tmp:string
  const uid='0123456789abcdef0123456789abcdef'
  const prior={USER_SETTINGS_DIR:process.env.USER_SETTINGS_DIR,JITO_ENABLED:process.env.JITO_ENABLED}
  beforeEach(()=>{
    tmp=fs.mkdtempSync(path.join(os.tmpdir(),'dashboard-jito-'))
    process.env.USER_SETTINGS_DIR=tmp
    process.env.JITO_ENABLED='true'
  })
  afterEach(()=>{
    fs.rmSync(tmp,{force:true,recursive:true})
    for(const [key,value] of Object.entries(prior)){
      if(value===undefined)delete process.env[key]
      else process.env[key]=value
    }
  })
  it('uses manual default OFF even when server-wide environment is ON',()=>{
    expect(ALLOWED_KEYS).toContain('JITO_ENABLED')
    expect(buildSubprocessEnv(uid).JITO_ENABLED).toBe('false')
  })
  it('persists ON then OFF and passes the exact saved choice into new workers',()=>{
    saveUserSettings(uid,{JITO_ENABLED:validateSettingValue('JITO_ENABLED','true')})
    expect(loadUserSettings(uid).JITO_ENABLED).toBe('true')
    expect(buildSubprocessEnv(uid).JITO_ENABLED).toBe('true')
    saveUserSettings(uid,{JITO_ENABLED:validateSettingValue('JITO_ENABLED','false')})
    expect(loadUserSettings(uid).JITO_ENABLED).toBe('false')
    expect(buildSubprocessEnv(uid).JITO_ENABLED).toBe('false')
  })
  it('rejects an ambiguous or malformed Jito selection',()=>{
    for(const value of ['yes','1','TRUE','', 'true\nfalse'])
      expect(()=>validateSettingValue('JITO_ENABLED',value)).toThrow()
  })
})

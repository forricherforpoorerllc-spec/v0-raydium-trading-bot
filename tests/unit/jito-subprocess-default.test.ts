import fs from 'fs'
import os from 'os'
import path from 'path'
import {buildSubprocessEnv,saveUserSettings} from '../../lib/user-settings'

describe('production Jito routing reaches the trading child',()=>{
  const old={...process.env}
  const directory=path.join(os.tmpdir(),'slt-jito-settings-'+process.pid+'-'+Date.now())
  beforeAll(()=>{process.env.USER_SETTINGS_DIR=directory;fs.mkdirSync(directory,{recursive:true})})
  afterAll(()=>{process.env=old;fs.rmSync(directory,{recursive:true,force:true})})
  test('operator-enabled Jito is the default for new sessions',()=>{
    process.env.JITO_ENABLED='true'
    expect(buildSubprocessEnv('new-bot-user').JITO_ENABLED).toBe('true')
  })
  test('a user can explicitly opt out while the server remains enabled',()=>{
    process.env.JITO_ENABLED='true'
    saveUserSettings('optout-bot-user',{JITO_ENABLED:'false'})
    expect(buildSubprocessEnv('optout-bot-user').JITO_ENABLED).toBe('false')
    expect(buildSubprocessEnv('new-bot-user').JITO_ENABLED).toBe('true')
  })
  test('operator-disabled Jito remains disabled by default',()=>{
    process.env.JITO_ENABLED='false'
    expect(buildSubprocessEnv('another-new-user').JITO_ENABLED).toBe('false')
  })
})

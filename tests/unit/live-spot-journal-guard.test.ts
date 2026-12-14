import * as fs from 'fs'
import * as path from 'path'
import { configureLiveSpotJournals, verifyWritableLiveSpotJournals } from '../../src/liveSpotJournalGuard'

const KEYS=[
  'JUPITER_SPOT_PERSISTENT_JOURNAL_DIR','SPOT_TRADE_FEE_JOURNAL_DIR',
  'LAP_TRADE_FEE_JOURNAL_DIR',
  'CUSTODY_JOURNAL_DIR','TRADE_JOURNAL_DIR',
]
describe('pre-funded Jito/router persistent journal gate',()=>{
  const old=new Map<string,string|undefined>()
  let root:string
  beforeEach(()=>{
    // Must be absolute and non-ephemeral to exercise the production gate.
    root=fs.mkdtempSync(path.join(process.cwd(),'router-qa-'))
    for(const k of KEYS){old.set(k,process.env[k]);delete process.env[k]}
  })
  afterEach(()=>{
    for(const [k,v] of old){
      if(v===undefined) delete process.env[k]
      else process.env[k]=v
    }
    old.clear()
    fs.rmSync(root,{recursive:true,force:true})
  })
  test('binds every journal to the exact same absolute session storage root',()=>{
    const resolved=configureLiveSpotJournals('/data/sessions')
    expect(Object.keys(resolved).sort()).toEqual([...KEYS].sort())
    for(const k of KEYS) expect(resolved[k]).toMatch(/^\/data\/sessions\//)
  })
  test('rejects an ephemeral or relative session root before any Jito buy',()=>{
    expect(()=>configureLiveSpotJournals('./sessions')).toThrow('PERSISTENT_SESSION_DIR')
    expect(()=>configureLiveSpotJournals('/tmp/sessions')).toThrow('PERSISTENT_SESSION_DIR')
  })
  test('writes and fsyncs all five journals without changing trading state',()=>{
    // A real temporary filesystem proves I/O mechanics, not persistence of
    // a production Render mount. Use explicit paths with separate root.
    const dir=path.join(root,'sessions')
    verifyWritableLiveSpotJournals(dir)
    for(const k of KEYS){
      expect(fs.existsSync(process.env[k]!)).toBe(true)
      expect(fs.readdirSync(process.env[k]!)).toEqual([])
    }
  })
  test('invalid preconfigured destination rejects rather than using a fallback',()=>{
    process.env.CUSTODY_JOURNAL_DIR='./relative-custody'
    expect(()=>configureLiveSpotJournals('/data/sessions'))
      .toThrow('PERSISTENT_SESSION_DIR_REQUIRED')
  })
  test('journal write failure never produces a success assertion',()=>{
    const target=path.join(root,'not-a-directory')
    fs.writeFileSync(target,'x')
    process.env.SPOT_TRADE_FEE_JOURNAL_DIR=target
    expect(()=>verifyWritableLiveSpotJournals(path.join(root,'sessions')))
      .toThrow('UNIFIED_SPOT_DURABLE_JOURNAL_UNAVAILABLE_SPOT_TRADE_FEE_JOURNAL_DIR')
  })
})

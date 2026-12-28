'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { normalizeReport, statusPath, readStatus, writeStatus, startRecoveryMonitor } = require('../scripts/recovery-monitor.cjs')

const report = { ok: true, due: 2, authorizedDue: 1, authorizedFunded: 1, checked: 2, funded: 1, empty: 1, unknown: 0, interruptionsReconciled: 0, interruptionsBlocked: 0, transfers: 0 }
test('accepts complete aggregate results without retaining extraneous data', () => {
  assert.deepEqual(normalizeReport({ ...report, secret: 'discard' }), report)
})
test('rejects incomplete successful reports and any transfer results', () => {
  assert.throws(() => normalizeReport({ ...report, due: 3 }))
  assert.throws(() => normalizeReport({ ...report, transfers: 1 }))
  assert.throws(() => normalizeReport({ ...report, funded: -1 }))
  assert.throws(() => normalizeReport({ ...report, checked: 1 }))
})
test('durable atomic status survives a fresh read and replacement', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'recovery-monitor-'))
  try {
    const file = statusPath({ SESSION_DIR: dir })
    assert.equal(readStatus(file), null)
    writeStatus(file, { state: 'running' })
    assert.deepEqual(readStatus(file), { state: 'running' })
    writeStatus(file, { state: 'complete', report })
    assert.deepEqual(readStatus(file), { state: 'complete', report })
    assert.deepEqual(fs.readdirSync(path.dirname(file)), ['status.json'])
    fs.writeFileSync(file, '{broken')
    assert.throws(() => readStatus(file))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
test('requires an absolute configured status path', () => {
  assert.throws(() => statusPath({}))
  assert.throws(() => statusPath({ SESSION_DIR: 'relative' }))
})
test('nonproduction monitor and invalid production configuration never call network', () => {
  const fetcher = () => { throw Error('unexpected network') }
  startRecoveryMonitor({ env: {}, fetcher })()
  let logged = false
  startRecoveryMonitor({ env: { NODE_ENV: 'production' }, fetcher, log: { error: () => { logged = true } } })()
  assert.equal(logged, true)
})

test('an unresolved review cannot starve unrelated authorized recovery; status remains incomplete', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'recovery-scheduler-'))
  const originalSetTimeout = global.setTimeout
  const originalClearTimeout = global.clearTimeout
  let scheduled
  const calls = []
  global.setTimeout = (callback, ms) => {
    if (ms === 15000) scheduled = callback
    return { unref() {} }
  }
  global.clearTimeout = () => {}
  let stop = () => {}
  try {
    const env = { SESSION_DIR: dir, PORT: '3000', CRON_SECRET: 'local-only',
      NODE_ENV: 'production', DRY_RUN: 'false' }
    stop = startRecoveryMonitor({env,log:{info(){},error(){}},fetcher: async url => {
      calls.push(url)
      if (url.endsWith('/api/internal/session-expiry')) return {
        ok: true, json: async()=>({
          due:0,stopRequested:0,expired:0,blocked:0,
          legacySkipped:0,transfers:0,
        }),
      }
      if (url.endsWith('/api/internal/recovery-review')) return {
        ok: false, json: async()=>({
          ...report,ok:false,due:2,authorizedDue:1,authorizedFunded:1,
          checked:1,funded:1,empty:0,unknown:1,transfers:0,
        }),
      }
      if (url.endsWith('/api/internal/auto-sweep')) return {
        ok:true,json:async()=>({ok:true,data:{
          walletsSwept:1,walletsFailed:0,txCount:1,totalSweptSol:0.1,
        }}),
      }
      throw Error('unexpected route')
    }})
    assert.equal(typeof scheduled,'function')
    scheduled()
    for(let i=0;i<30;i++){
      if(calls.length===3 && readStatus(statusPath(env))?.state==='incomplete')break
      await new Promise(resolve=>setImmediate(resolve))
    }
    assert.deepEqual(calls.map(x=>x.split('/').pop()),['session-expiry','recovery-review','auto-sweep'])
    const state=readStatus(statusPath(env))
    assert.equal(state.state,'incomplete')
    assert.equal(state.sweep.walletsSwept,1)
    assert.equal(state.report.unknown,1)
  } finally {
    stop()
    global.setTimeout=originalSetTimeout
    global.clearTimeout=originalClearTimeout
    fs.rmSync(dir,{recursive:true,force:true})
  }
})

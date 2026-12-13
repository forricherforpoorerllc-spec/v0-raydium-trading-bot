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
test('disabled monitor and invalid configuration never call network', () => {
  const fetcher = () => { throw Error('unexpected network') }
  startRecoveryMonitor({ env: {}, fetcher })()
  let logged = false
  startRecoveryMonitor({ env: { RECOVERY_MONITOR_ENABLED: 'true' }, fetcher, log: { error: () => { logged = true } } })()
  assert.equal(logged, true)
})

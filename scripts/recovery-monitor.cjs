'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')

const REVIEW_INTERVAL = 15 * 60 * 1000
const RETRY = 300000
const COUNTS = ['due', 'authorizedDue', 'authorizedFunded', 'checked', 'funded', 'empty', 'unknown', 'interruptionsReconciled', 'interruptionsBlocked']

function statusPath(env = process.env) {
  if (!env.SESSION_DIR || !path.isAbsolute(env.SESSION_DIR)) throw Error('SESSION_DIR must be an absolute path')
  return path.join(env.SESSION_DIR, '.recovery-monitor', 'status.json')
}

function readStatus(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

function writeStatus(file, value) {
  const dir = path.dirname(file)
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const temp = path.join(dir, '.status-' + randomUUID())
  let fd
  try {
    fd = fs.openSync(temp, 'wx', 0o600)
    fs.writeFileSync(fd, JSON.stringify(value) + '\n')
    fs.fsyncSync(fd)
    fs.closeSync(fd)
    fd = undefined
    fs.renameSync(temp, file)
    const dirfd = fs.openSync(dir, 'r')
    try { fs.fsyncSync(dirfd) } finally { fs.closeSync(dirfd) }
  } finally {
    if (fd !== undefined) fs.closeSync(fd)
    try { fs.unlinkSync(temp) } catch (e) { if (e.code !== 'ENOENT') throw e }
  }
}

// Accept aggregate monitoring results only; never persist keys or arbitrary server data.
function normalizeReport(value) {
  if (!value || typeof value.ok !== 'boolean' || value.transfers !== 0 ||
      !COUNTS.every(k => Number.isSafeInteger(value[k]) && value[k] >= 0) ||
      value.checked !== value.funded + value.empty ||
      value.checked + value.unknown > value.due) throw Error('INVALID_REVIEW_RESPONSE')
  if (value.ok && (value.checked !== value.due || value.unknown !== 0)) throw Error('INCOMPLETE_REVIEW')
  if (value.authorizedDue > value.due || value.authorizedFunded > value.funded ||
      value.authorizedFunded > value.authorizedDue) throw Error('INCONSISTENT_RECOVERY_AUTHORIZATION')
  return Object.fromEntries([['ok', value.ok], ...COUNTS.map(k => [k, value[k]]), ['transfers', 0]])
}

function startRecoveryMonitor({ env = process.env, fetcher = globalThis.fetch, log = console, port = env.PORT || '3000' } = {}) {
  // Production recovery scheduling is standard behavior, not an operator opt-in.
  // Development and tests never start the unattended money-moving monitor.
  if (env.NODE_ENV !== 'production') return () => {}
  const secret = env.CRON_SECRET
  const parsedPort = Number(port)
  if (!secret || !Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
    log.error('[recovery-monitor] Invalid scheduler configuration')
    return () => {}
  }
  let file
  try { file = statusPath(env) } catch {
    log.error('[recovery-monitor] Persistent status path missing')
    return () => {}
  }
  let stopped = false
  let timer
  let controller
  function schedule(delay) {
    if (!stopped) timer = setTimeout(() => { void tick() }, delay)
  }
  async function tick() {
    let previous = null
    let success = false
    const startedAt = new Date().toISOString()
    try {
      previous = readStatus(file)
      writeStatus(file, { ...previous, state: 'running', startedAt })
      controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), 285000)
      try {
        let expiration = null
        // Temporary-session expiry is part of every production review cycle.
        {
          const expiryResponse = await fetcher(
            'http://127.0.0.1:' + parsedPort + '/api/internal/session-expiry', {
              method: 'POST', headers: { authorization: 'Bearer ' + secret },
              signal: controller.signal, redirect: 'error',
            })
          const payload = await expiryResponse.json()
          if (!payload || !Number.isSafeInteger(payload.due) ||
              !Number.isSafeInteger(payload.stopRequested) ||
              !Number.isSafeInteger(payload.expired) ||
              !Number.isSafeInteger(payload.blocked) ||
              !Number.isSafeInteger(payload.legacySkipped) ||
              payload.transfers !== 0)
            throw Error('INVALID_TEMPORARY_SESSION_EXPIRY_RESPONSE')
          expiration = {
            due: payload.due, stopRequested: payload.stopRequested,
            expired: payload.expired, blocked: payload.blocked,
          }
          // An active child still shutting down is not a fatal scheduler
          // failure; retry the next interval. No custody transfer is made.
          if (!expiryResponse.ok && payload.blocked > 0)
            log.info('[recovery-monitor] Temporary session stop needs retry')
        }
        const response = await fetcher('http://127.0.0.1:' + parsedPort + '/api/internal/recovery-review', {
          method: 'POST', headers: { authorization: 'Bearer ' + secret },
          signal: controller.signal, redirect: 'error',
        })
        const report = normalizeReport(await response.json())
        success = response.ok && report.ok
        let sweep = null
        // A blocked review of an unrelated session must not starve other
        // eligible generated wallets. The sweep endpoint independently
        // rechecks consent, due times, worker status and original signatures
        // for EVERY wallet. Keep the review's aggregate failure status.
        // The endpoint verifies each wallet's explicit consent, expiry, verified
        // ownership and original custody receipts. DRY_RUN never broadcasts.
        if (env.DRY_RUN !== 'true') {
          const sweepResponse = await fetcher(
            'http://127.0.0.1:' + parsedPort + '/api/internal/auto-sweep', {
              method: 'POST', headers: { authorization: 'Bearer ' + secret },
              signal: controller.signal, redirect: 'error',
            })
          const payload = await sweepResponse.json()
          const data = payload && payload.data
          if (!data || !Number.isSafeInteger(data.walletsSwept) ||
              !Number.isSafeInteger(data.walletsFailed) ||
              !Number.isSafeInteger(data.txCount) ||
              !Number.isFinite(data.totalSweptSol) ||
              data.walletsSwept < 0 || data.walletsFailed < 0 ||
              data.txCount < 0 || data.totalSweptSol < 0)
            throw Error('INVALID_CUSTODY_SWEEP_RESULT')
          sweep = {
            walletsSwept: data.walletsSwept, walletsFailed: data.walletsFailed,
            txCount: data.txCount, totalSweptSol: data.totalSweptSol,
          }
          success = success && sweepResponse.ok && payload.ok === true && sweep.walletsFailed === 0
        }
        writeStatus(file, {
          state: success ? 'complete' : 'incomplete',
          startedAt, finishedAt: new Date().toISOString(),
          lastSuccessAt: success ? new Date().toISOString() : previous?.lastSuccessAt || null,
          report, sweep, expiration,
        })
      } finally { clearTimeout(timeout); controller = undefined }
      log.info('[recovery-monitor] ' + (success ? 'Review complete' : 'Review incomplete'))
    } catch {
      try {
        writeStatus(file, {
          state: 'failed', startedAt, finishedAt: new Date().toISOString(),
          lastSuccessAt: previous?.lastSuccessAt || null, report: null,
        })
      } catch { log.error('[recovery-monitor] Cannot persist review status') }
      log.error('[recovery-monitor] Review failed; retry scheduled')
    } finally {
      schedule(success ? REVIEW_INTERVAL : RETRY)
    }
  }
  // Wait briefly for Next to bind. A startup or transient RPC failure is retried.
  schedule(15000)
  return () => {
    stopped = true
    clearTimeout(timer)
    controller?.abort()
  }
}

module.exports = { startRecoveryMonitor, normalizeReport, statusPath, readStatus, writeStatus }

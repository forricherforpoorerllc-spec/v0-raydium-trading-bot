#!/usr/bin/env node
/**
 * scripts/cleanup-sessions.mjs
 *
 * Run nightly via cron / systemd timer. Deletes session JSON files and their
 * sidecar files (.pid, _sellall.flag) older than CLEANUP_DAYS (default 30) so
 * SESSION_DIR doesn't grow unbounded.
 *
 * Wallet recovery CSVs in RECOVERY_DIR are NEVER touched — those are the
 * permanent backup the user/operator falls back to.
 *
 * Usage:
 *   node scripts/cleanup-sessions.mjs
 *   CLEANUP_DAYS=60 SESSION_DIR=/data/sessions node scripts/cleanup-sessions.mjs
 *   DRY_RUN=true   node scripts/cleanup-sessions.mjs   # report only
 */

import * as fs from 'node:fs'
import * as path from 'node:path'

const SESSION_DIR  = process.env.SESSION_DIR || path.join(process.cwd(), 'sessions')
const CLEANUP_DAYS = Math.max(1, parseInt(process.env.CLEANUP_DAYS || '30', 10))
const DRY_RUN      = process.env.DRY_RUN === 'true'
const cutoff       = Date.now() - CLEANUP_DAYS * 24 * 60 * 60 * 1000

if (!fs.existsSync(SESSION_DIR)) {
  console.log(`[cleanup] session dir not found: ${SESSION_DIR} — nothing to do`)
  process.exit(0)
}

const all = fs.readdirSync(SESSION_DIR)
const sessions = all.filter(f => f.endsWith('_session.json'))
const sidecarSuffixes = ['.pid', '_sellall.flag']

let deleted = 0
let kept    = 0
let bytes   = 0

for (const file of sessions) {
  const full = path.join(SESSION_DIR, file)
  let stat
  try { stat = fs.statSync(full) } catch { continue }

  if (stat.mtimeMs >= cutoff) { kept++; continue }

  // Skip if a pid file still exists for this session — it might be running
  const sessionId = file.replace(/_session\.json$/, '')
  const pidPath = path.join(SESSION_DIR, `${sessionId}.pid`)
  if (fs.existsSync(pidPath)) {
    let pidAlive = false
    try {
      const pid = parseInt(fs.readFileSync(pidPath, 'utf-8').trim(), 10)
      if (Number.isFinite(pid)) {
        try { process.kill(pid, 0); pidAlive = true } catch { /* dead */ }
      }
    } catch { /* ignore */ }
    if (pidAlive) { kept++; continue }
  }

  bytes += stat.size
  if (DRY_RUN) {
    console.log(`[cleanup] would delete ${file} (${Math.round(stat.size / 1024)} KB)`)
  } else {
    try { fs.unlinkSync(full) } catch { /* ignore */ }
    for (const suf of sidecarSuffixes) {
      try { fs.unlinkSync(path.join(SESSION_DIR, `${sessionId}${suf}`)) } catch { /* ignore */ }
    }
  }
  deleted++
}

const verb = DRY_RUN ? 'would delete' : 'deleted'
console.log(`[cleanup] ${verb} ${deleted} session(s) older than ${CLEANUP_DAYS}d, freeing ~${Math.round(bytes / 1024)} KB. Kept ${kept}.`)

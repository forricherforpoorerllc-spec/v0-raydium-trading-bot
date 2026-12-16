#!/usr/bin/env node
/**
 * Aged-session retention audit — intentionally NEVER deletes wallet records.
 *
 * Recovery must not be based on file age. A trading session may have tokens,
 * uncollected SOL, unresolved receipts, or an interrupted rotation months
 * after its last modification. Verified close moves files to .closed; only
 * a separate explicitly authorized recovery/retention workflow may purge.
 *
 * This cron-safe script counts old sessions without touching session JSON,
 * PID sentinels, sell-all requests, Jito/custody journals or backup keys.
 */
import * as fs from 'node:fs'
import * as path from 'node:path'

const SESSION_DIR = process.env.SESSION_DIR || path.join(process.cwd(), 'sessions')
const cleanupDays = Number(process.env.CLEANUP_DAYS || '30')
if (!Number.isSafeInteger(cleanupDays) || cleanupDays < 1) {
  throw new Error('Invalid CLEANUP_DAYS: expected a positive integer')
}
const cutoff = Date.now() - cleanupDays * 86400_000

if (!fs.existsSync(SESSION_DIR)) {
  console.log('[cleanup] session directory absent; no files touched')
  process.exit(0)
}
let old = 0, recent = 0, bytes = 0
for (const entry of fs.readdirSync(SESSION_DIR, { withFileTypes: true })) {
  if (!entry.isFile() || !entry.name.endsWith('_session.json')) continue
  const file = path.join(SESSION_DIR, entry.name)
  const stat = fs.statSync(file)
  if (stat.mtimeMs < cutoff) {
    old++
    bytes += stat.size
  } else recent++
}
console.log('[cleanup] audit only: ' + old + ' sessions older than ' +
  cleanupDays + ' days (' + bytes + ' bytes), ' + recent + ' newer')
console.log('[cleanup] 0 wallet/session records deleted. Verified close/archive is required before retention cleanup.')

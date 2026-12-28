/**
 * lib/user-settings.ts — per-user settings storage on disk.
 *
 * Each user's trading preferences are stored in data/users/{userId}.json.
 * Global infrastructure settings (RPC_URL, encryption key, etc.) remain in .env.
 */

import * as fs from 'fs'
import * as path from 'path'
import { randomBytes } from 'crypto'
import { ALLOWED_USER_SETTING_KEYS } from './allowed-user-settings'
import { validateSettingsRecord } from './settings-validation'

// Persistent dir — set USER_SETTINGS_DIR=/data/users when the app data lives
// on a mounted volume (Render disk, Hetzner volume, Oracle block volume, etc.)
function getDataDir(): string {
  return process.env.USER_SETTINGS_DIR || path.join(process.cwd(), 'data', 'users')
}

function sanitizeId(userId: string): string {
  if (typeof userId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(userId)) {
    throw new Error('Invalid user settings identity')
  }
  return userId
}

function settingsPath(userId: string): string {
  return path.join(getDataDir(), `${sanitizeId(userId)}.json`)
}

/** Load a user's saved settings. Returns empty object if none exist. */
export function loadUserSettings(userId: string): Record<string, string> {
  const p = settingsPath(userId)
  if (!fs.existsSync(p)) return {}
  // A damaged or truncated settings record is NOT equivalent to defaults.
  // Using defaults silently can change the behavior of a recovered session.
  const decoded: unknown = JSON.parse(fs.readFileSync(p, 'utf-8'))
  if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded)) {
    throw new Error('USER_SETTINGS_CORRUPT_RECORD')
  }
  return validateSettingsRecord(decoded as Record<string, string>)
}

/** Save a user's settings to disk. */
export function saveUserSettings(userId: string, settings: Record<string, string>): void {
  const checked=validateSettingsRecord(settings)
  const dir = getDataDir()
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const p = settingsPath(userId)
  const tmp = p + '.' + process.pid + '.' + randomBytes(5).toString('hex') + '.tmp'
  let fd: number | null = null
  try {
    fd=fs.openSync(tmp,'wx',0o600)
    fs.writeFileSync(fd, JSON.stringify(checked,null,2), 'utf8')
    fs.fsyncSync(fd)
    fs.closeSync(fd)
    fd=null
    fs.renameSync(tmp,p)
    const dirFd=fs.openSync(dir,'r')
    try { fs.fsyncSync(dirFd) } finally { fs.closeSync(dirFd) }
  } finally {
    if(fd!==null)fs.closeSync(fd)
    try { fs.unlinkSync(tmp) } catch { /* renamed or interrupted before create */ }
  }
}

/**
 * Build the env vars for a trading subprocess by merging:
 *  1. Server .env (infrastructure: RPC_URL, encryption key, etc.)
 *  2. User settings (trading params: buy/sell %, jitter, timing, etc.)
 *
 * User settings override .env for overlapping keys.
 */
export function buildSubprocessEnv(userId: string): Record<string, string> {
  const userSettings = loadUserSettings(userId)
  // Persistent settings are operator-untrusted data. Only the exact keys
  // allowed through the user settings API may enter a child process.
  // Never override server-controlled RPC, auth, custody, fee destination,
  // encryption, NODE_ENV, DRY_RUN, or signing keys from an on-disk record.
  const overrides=Object.fromEntries(
    Object.entries(userSettings).filter(([key])=>ALLOWED_USER_SETTING_KEYS.has(key)),
  )
  const env: Record<string, string | undefined> = {
    ...process.env as Record<string, string | undefined>,
    // Honor the operator's production Jito default. Explicit per-user
    // dashboard preferences still override it without changing other users.
    JITO_ENABLED: process.env.JITO_ENABLED==='true'?'true':'false',
    ...overrides,
  }

  delete env.NODE_OPTIONS
  delete env.VSCODE_INSPECTOR_OPTIONS

  return Object.fromEntries(
    Object.entries(env).filter(([, value]) => typeof value === 'string'),
  ) as Record<string, string>
}

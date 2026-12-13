/**
 * lib/user-settings.ts — per-user settings storage on disk.
 *
 * Each user's trading preferences are stored in data/users/{userId}.json.
 * Global infrastructure settings (RPC_URL, encryption key, etc.) remain in .env.
 */

import * as fs from 'fs'
import * as path from 'path'
import { validateSettingsRecord } from './settings-validation'

// Persistent dir — set USER_SETTINGS_DIR=/data/users when the app data lives
// on a mounted volume (Render disk, Hetzner volume, Oracle block volume, etc.)
function getDataDir(): string {
  return process.env.USER_SETTINGS_DIR || path.join(process.cwd(), 'data', 'users')
}

function sanitizeId(userId: string): string {
  return userId.replace(/[^a-zA-Z0-9]/g, '')
}

function settingsPath(userId: string): string {
  return path.join(getDataDir(), `${sanitizeId(userId)}.json`)
}

/** Load a user's saved settings. Returns empty object if none exist. */
export function loadUserSettings(userId: string): Record<string, string> {
  const p = settingsPath(userId)
  if (!fs.existsSync(p)) return {}
  try { return JSON.parse(fs.readFileSync(p, 'utf-8')) } catch { return {} }
}

/** Save a user's settings to disk. */
export function saveUserSettings(userId: string, settings: Record<string, string>): void {
  const dir = getDataDir()
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  const p = settingsPath(userId)
  fs.writeFileSync(p, JSON.stringify(settings, null, 2))
  try { fs.chmodSync(p, 0o600) } catch { /* best-effort */ }
}

/**
 * Build the env vars for a trading subprocess by merging:
 *  1. Server .env (infrastructure: RPC_URL, encryption key, etc.)
 *  2. User settings (trading params: buy/sell %, jitter, timing, etc.)
 *
 * User settings override .env for overlapping keys.
 */
export function buildSubprocessEnv(userId: string): Record<string, string> {
  const userSettings = validateSettingsRecord(loadUserSettings(userId))
  const env: Record<string, string | undefined> = {
    ...process.env as Record<string, string | undefined>,
    ...userSettings,
  }

  delete env.NODE_OPTIONS
  delete env.VSCODE_INSPECTOR_OPTIONS

  return Object.fromEntries(
    Object.entries(env).filter(([, value]) => typeof value === 'string'),
  ) as Record<string, string>
}

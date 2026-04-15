/**
 * lib/wallet-recovery.ts — append-only wallet backup for admin recovery.
 *
 * Every wallet ever generated (admin + trading, every lap) is written to a
 * per-user CSV file in data/.wallet-recovery/.  The directory is mode 0o700
 * and each file is mode 0o600 so they are not web-accessible.
 *
 * Private keys are encrypted with SESSION_ENCRYPTION_KEY (AES-256-GCM) when
 * the env var is set — same scheme as lib/crypto.ts.  If the key is not set
 * they are stored as plaintext bs58 — still only accessible to the server
 * operator, which is the intended use case.
 *
 * Usage:
 *   import { backupWallets, WalletRecord } from '@/lib/wallet-recovery'
 *   backupWallets([{ sessionId, userId, lap, role, publicKey, privateKey, tokenAddress, createdAt }])
 *
 * The function is fire-and-forget safe — it never throws.  Wrap calls in
 * try/catch at the call-site if you want to log failures.
 */

import * as fs from 'fs'
import * as path from 'path'
import * as crypto from 'crypto'

const ALGORITHM = 'aes-256-gcm'

function getKey(): Buffer | null {
  const hex = process.env.SESSION_ENCRYPTION_KEY
  if (!hex || hex.length !== 64 || !/^[0-9a-fA-F]{64}$/.test(hex)) return null
  return Buffer.from(hex, 'hex')
}

function encryptValue(plaintext: string): string {
  const key = getKey()
  if (!key) return plaintext
  const iv = crypto.randomBytes(16)
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv)
  let enc = cipher.update(plaintext, 'utf8', 'hex')
  enc += cipher.final('hex')
  const tag = (cipher as crypto.CipherGCM).getAuthTag().toString('hex')
  return `${iv.toString('hex')}:${tag}:${enc}`
}

function getRecoveryDir(): string {
  const base = process.env.RECOVERY_DIR || path.join(process.cwd(), 'data', '.wallet-recovery')
  if (!fs.existsSync(base)) fs.mkdirSync(base, { recursive: true, mode: 0o700 })
  return base
}

export interface WalletRecord {
  sessionId: string
  userId: string
  lap: number              // 0 = session creation, 1+ = lap number
  role: 'admin' | 'trading'
  publicKey: string
  privateKey: string       // raw bs58 plaintext — encrypted at write time
  tokenAddress: string
  createdAt: string        // ISO 8601
}

const CSV_HEADER = 'sessionId,userId,lap,role,publicKey,privateKey,tokenAddress,createdAt'

/**
 * Append wallet records to the per-user recovery CSV.
 * Groups records by userId so each user gets their own file.
 * Never throws — failures are swallowed to avoid breaking trading.
 */
export function backupWallets(records: WalletRecord[]): void {
  if (records.length === 0) return
  try {
    const dir = getRecoveryDir()

    // Group by userId
    const byUser = new Map<string, WalletRecord[]>()
    for (const r of records) {
      if (!r.userId) continue
      if (!byUser.has(r.userId)) byUser.set(r.userId, [])
      byUser.get(r.userId)!.push(r)
    }

    for (const [userId, userRecords] of byUser) {
      // Sanitize userId for use as a filename — keep only alphanumeric, dash, underscore
      const safeId = userId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64)
      const filePath = path.join(dir, `${safeId}.csv`)
      const needsHeader = !fs.existsSync(filePath)

      const lines: string[] = []
      if (needsHeader) lines.push(CSV_HEADER)

      for (const r of userRecords) {
        const encKey = encryptValue(r.privateKey)
        // Wrap encrypted key in quotes — it may contain colons
        lines.push(
          [r.sessionId, r.userId, r.lap, r.role, r.publicKey, `"${encKey}"`, r.tokenAddress, r.createdAt].join(',')
        )
      }

      fs.appendFileSync(filePath, lines.join('\n') + '\n', { mode: 0o600 })
    }
  } catch {
    // Never propagate — backup is best-effort
  }
}

// ── Admin read API ────────────────────────────────────────────────────────────

/** Decrypt a private key stored in a recovery CSV (handles both encrypted and plaintext). */
function decryptValue(value: string): string {
  const key = getKey()
  if (!key) return value
  const parts = value.split(':')
  if (parts.length !== 3) return value
  const [ivHex, authTagHex, encHex] = parts
  if (ivHex.length !== 32 || authTagHex.length !== 32) return value
  try {
    const decipher = crypto.createDecipheriv(
      ALGORITHM,
      key,
      Buffer.from(ivHex, 'hex'),
    ) as crypto.DecipherGCM
    decipher.setAuthTag(Buffer.from(authTagHex, 'hex'))
    let dec = decipher.update(encHex, 'hex', 'utf8')
    dec += decipher.final('utf8')
    return dec
  } catch {
    return value
  }
}

/**
 * Parse a single line of the recovery CSV, handling quoted fields.
 * Returns null if the line is malformed.
 */
function parseCsvLine(line: string): string[] | null {
  const fields: string[] = []
  let current = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      inQuotes = !inQuotes
    } else if (ch === ',' && !inQuotes) {
      fields.push(current)
      current = ''
    } else {
      current += ch
    }
  }
  fields.push(current)
  return fields.length >= 8 ? fields : null
}

/** List all user IDs that have a recovery file. */
export function listRecoveryUsers(): string[] {
  try {
    const dir = getRecoveryDir()
    return fs.readdirSync(dir)
      .filter(f => f.endsWith('.csv'))
      .map(f => f.replace(/\.csv$/, ''))
  } catch {
    return []
  }
}

/** Read and decrypt all wallet records for a given user (file name without .csv). */
export function readRecoveryFile(safeUserId: string): WalletRecord[] {
  const dir = getRecoveryDir()
  const filePath = path.join(dir, `${safeUserId}.csv`)
  if (!fs.existsSync(filePath)) return []

  const lines = fs.readFileSync(filePath, 'utf-8').split('\n').filter(Boolean)
  const records: WalletRecord[] = []

  for (const line of lines) {
    if (line.startsWith('sessionId,')) continue // skip header
    const fields = parseCsvLine(line)
    if (!fields) continue
    const [sessionId, userId, lapStr, role, publicKey, encKey, tokenAddress, createdAt] = fields
    records.push({
      sessionId,
      userId,
      lap: parseInt(lapStr, 10) || 0,
      role: role === 'admin' ? 'admin' : 'trading',
      publicKey,
      privateKey: decryptValue(encKey),
      tokenAddress,
      createdAt,
    })
  }
  return records
}

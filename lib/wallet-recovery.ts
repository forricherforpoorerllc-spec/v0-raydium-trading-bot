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
  role: 'admin' | 'trading' | 'mint'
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
      role:role === 'admin'?'admin':role==='trading'?'trading':role==='mint'?'mint':(()=>{
        throw new Error('RECOVERY_UNKNOWN_WALLET_ROLE')
      })(),
      publicKey,
      privateKey: decryptValue(encKey),
      tokenAddress,
      createdAt,
    })
  }
  return records
}

/**
 * Verified persistence for money-bearing wallet keys.
 * Unlike backupWallets(), this cannot silently accept a failed write.
 * The plaintext fallback is forbidden in production.
 */
export function backupWalletsVerified(records: WalletRecord[]): void {
  if (records.length === 0) return;
  const configured = process.env.SESSION_ENCRYPTION_KEY || '';
  if (process.env.NODE_ENV === 'production' && !/^[a-fA-F0-9]{64}$/.test(configured)) {
    throw new Error('SESSION_ENCRYPTION_KEY is required for production wallet recovery backups');
  }
  const baseline = new Map<string, number>();
  const grouped = new Map<string, WalletRecord[]>();
  for (const record of records) {
    if (!record.userId || !record.publicKey || !record.privateKey || !record.sessionId) {
      throw new Error('Invalid recovery backup record');
    }
    const safeId = record.userId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
    if (!grouped.has(safeId)) grouped.set(safeId, []);
    grouped.get(safeId)!.push(record);
  }
  for (const [safeId] of grouped) {
    baseline.set(safeId, readRecoveryFile(safeId).length);
  }
  backupWallets(records);
  for (const [safeId, expected] of grouped) {
    const persisted = readRecoveryFile(safeId).slice(baseline.get(safeId)!);
    if (persisted.length !== expected.length) {
      throw new Error('Recovery backup was not saved completely for ' + safeId);
    }
    for (let i = 0; i < expected.length; i++) {
      const saved = persisted[i];
      const actual = expected[i];
      if (saved.userId !== actual.userId || saved.sessionId !== actual.sessionId ||
          saved.publicKey !== actual.publicKey || saved.privateKey !== actual.privateKey ||
          saved.lap !== actual.lap || saved.role !== actual.role) {
        throw new Error('Recovery backup verification mismatch for ' + actual.publicKey);
      }
    }
    if (configured) {
      const raw = fs.readFileSync(path.join(getRecoveryDir(), safeId + '.csv'), 'utf8');
      for (const actual of expected) {
        if (raw.includes(actual.privateKey)) {
          throw new Error('Recovery backup contains an unencrypted wallet key');
        }
      }
    }
    // A successful read-back is not proof the CSV reached durable media.
    // Flush every verified backup file AND the directory containing any
    // newly created filename before any wallet funding may begin.
    // Unlike backupWallets(), failures are fatal and must propagate.
    const backupFile = path.join(getRecoveryDir(), safeId + '.csv');
    const fd = fs.openSync(backupFile, 'r');
    try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  }
  const recoveryDir = getRecoveryDir();
  const fd = fs.openSync(recoveryDir, 'r');
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}

/** Strict public-only inventory for read-only monitoring. Missing or malformed
 * storage is an error, not an empty inventory. Never decrypt wallet keys here.
 */
export function readPublicRecoveryInventory(): Pick<WalletRecord, 'sessionId' | 'userId' | 'role' | 'publicKey' | 'lap'>[] {
  const dir = process.env.RECOVERY_DIR || path.join(process.cwd(), 'data', '.wallet-recovery')
  const records: Pick<WalletRecord, 'sessionId' | 'userId' | 'role' | 'publicKey' | 'lap'>[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.name.endsWith('.csv')) continue
    if (!entry.isFile()) throw Error('INVALID_RECOVERY_FILE')
    const lines = fs.readFileSync(path.join(dir, entry.name), 'utf8').split(/\r?\n/)
    if (lines.shift() !== CSV_HEADER) throw Error('INVALID_RECOVERY_HEADER')
    for (const line of lines) {
      if (!line) continue
      const fields = parseCsvLine(line)
      if (!fields || fields.length !== 8) throw Error('INVALID_RECOVERY_RECORD')
      const [sessionId, userId, lapText, role, publicKey] = fields
      const lap=Number(lapText)
      if(!Number.isSafeInteger(lap)||lap<0)throw Error('INVALID_RECOVERY_LAP')
      if (!sessionId || !userId || !publicKey || (role !== 'admin' && role !== 'trading' && role !== 'mint')) throw Error('INVALID_RECOVERY_RECORD')
      records.push({ sessionId, userId, role: role as WalletRecord['role'], publicKey, lap })
    }
  }
  return records
}

/**
 * tests/unit/wallet-recovery.test.ts
 *
 * Unit tests for lib/wallet-recovery.ts — the append-only wallet backup store
 * that lets the operator recover user funds if a session is lost or corrupt.
 *
 * Covers:
 *  - backupWallets: no-op on empty, directory + file creation, permissions
 *  - CSV header written exactly once per file
 *  - Full round-trip: write records, read back, values match
 *  - Multiple records for same user appended (not overwritten)
 *  - Multiple users get separate files
 *  - listRecoveryUsers: empty dir → [], populated → correct IDs
 *  - readRecoveryFile: missing user → [], CSV parse, lap parsing
 *  - Encryption round-trip when SESSION_ENCRYPTION_KEY is set
 *  - Plaintext storage when SESSION_ENCRYPTION_KEY is not set
 *  - backupWallets never throws (fire-and-forget, swallows errors)
 *  - userId sanitisation: special chars become underscores in filename
 *  - Private key values survive encryption/decryption intact
 */

import * as fs from 'fs'
import * as path from 'path'
import * as os from 'os'
import * as crypto from 'crypto'

// We import the real module and override RECOVERY_DIR via env
// so tests use a temp directory and never touch data/.wallet-recovery
let backupWallets: typeof import('@/lib/wallet-recovery').backupWallets
let listRecoveryUsers: typeof import('@/lib/wallet-recovery').listRecoveryUsers
let readRecoveryFile: typeof import('@/lib/wallet-recovery').readRecoveryFile
type WalletRecord = import('@/lib/wallet-recovery').WalletRecord

let tmpDir: string

function makeTmpDir(): string {
  const dir = path.join(os.tmpdir(), `rv-wrecovery-test-${crypto.randomBytes(4).toString('hex')}`)
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

function makeRecord(overrides: Partial<WalletRecord> = {}): WalletRecord {
  return {
    sessionId: 'TestToken_04.09.2026_10.00.00am',
    userId: 'test-user-abc',
    lap: 0,
    role: 'admin',
    publicKey: '3GTGuLuYLdKApqdSDFMKm5xJqbXFzHEZsjBtYf1avXQQ',
    privateKey: crypto.randomBytes(32).toString('hex'), // random key, hex-encoded
    tokenAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    createdAt: new Date().toISOString(),
    ...overrides,
  }
}

beforeEach(async () => {
  tmpDir = makeTmpDir()
  process.env.RECOVERY_DIR = tmpDir
  delete process.env.SESSION_ENCRYPTION_KEY
  // Re-require the module so it picks up the new env vars
  jest.resetModules()
  const mod = await import('@/lib/wallet-recovery')
  backupWallets = mod.backupWallets
  listRecoveryUsers = mod.listRecoveryUsers
  readRecoveryFile = mod.readRecoveryFile
})

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true })
  delete process.env.RECOVERY_DIR
  delete process.env.SESSION_ENCRYPTION_KEY
  jest.resetModules()
})

// ── backupWallets — no-op behaviour ─────────────────────────────────────────

describe('backupWallets — no-op', () => {
  test('empty array call does nothing and does not create files', () => {
    backupWallets([])
    const files = fs.readdirSync(tmpDir)
    expect(files).toHaveLength(0)
  })

  test('never throws even when RECOVERY_DIR is unwritable', () => {
    // Make tmpDir read-only
    fs.chmodSync(tmpDir, 0o444)
    expect(() => backupWallets([makeRecord()])).not.toThrow()
    fs.chmodSync(tmpDir, 0o755) // restore so cleanup can delete it
  })
})

// ── backupWallets — file creation ────────────────────────────────────────────

describe('backupWallets — file creation', () => {
  test('creates a CSV file named after the sanitised userId', () => {
    backupWallets([makeRecord({ userId: 'user-123' })])
    expect(fs.existsSync(path.join(tmpDir, 'user-123.csv'))).toBe(true)
  })

  test('sanitises userId: special chars become underscores', () => {
    backupWallets([makeRecord({ userId: 'user@email.com' })])
    expect(fs.existsSync(path.join(tmpDir, 'user_email_com.csv'))).toBe(true)
  })

  test('truncates very long userIds to 64 chars', () => {
    const longId = 'a'.repeat(100)
    backupWallets([makeRecord({ userId: longId })])
    const files = fs.readdirSync(tmpDir)
    expect(files.length).toBe(1)
    expect(files[0].replace('.csv', '').length).toBeLessThanOrEqual(64)
  })

  test('CSV file starts with the correct header line', () => {
    backupWallets([makeRecord()])
    const files = fs.readdirSync(tmpDir)
    const content = fs.readFileSync(path.join(tmpDir, files[0]), 'utf-8')
    expect(content.split('\n')[0]).toBe('sessionId,userId,lap,role,publicKey,privateKey,tokenAddress,createdAt')
  })

  test('header is written only once across multiple calls', () => {
    backupWallets([makeRecord()])
    backupWallets([makeRecord({ lap: 1 })])
    const files = fs.readdirSync(tmpDir)
    const content = fs.readFileSync(path.join(tmpDir, files[0]), 'utf-8')
    const headerLines = content.split('\n').filter(l => l.startsWith('sessionId,'))
    expect(headerLines).toHaveLength(1)
  })
})

// ── backupWallets — round-trip ────────────────────────────────────────────────

describe('backupWallets — round-trip', () => {
  test('written record can be read back with all fields intact', () => {
    const rec = makeRecord({ userId: 'roundtrip-user', lap: 3, role: 'trading' })
    backupWallets([rec])

    const records = readRecoveryFile('roundtrip-user')
    expect(records).toHaveLength(1)
    expect(records[0].sessionId).toBe(rec.sessionId)
    expect(records[0].userId).toBe(rec.userId)
    expect(records[0].lap).toBe(rec.lap)
    expect(records[0].role).toBe(rec.role)
    expect(records[0].publicKey).toBe(rec.publicKey)
    expect(records[0].privateKey).toBe(rec.privateKey)
    expect(records[0].tokenAddress).toBe(rec.tokenAddress)
    expect(records[0].createdAt).toBe(rec.createdAt)
  })

  test('multiple records appended across calls all round-trip', () => {
    const recs = [
      makeRecord({ userId: 'multi-user', lap: 0, role: 'admin' }),
      makeRecord({ userId: 'multi-user', lap: 1, role: 'trading' }),
      makeRecord({ userId: 'multi-user', lap: 2, role: 'trading' }),
    ]
    backupWallets([recs[0]])
    backupWallets([recs[1]])
    backupWallets([recs[2]])

    const records = readRecoveryFile('multi-user')
    expect(records).toHaveLength(3)
    expect(records.map(r => r.lap)).toEqual([0, 1, 2])
  })

  test('batch of multiple records in a single call all round-trip', () => {
    const userId = 'batch-user'
    const batch = Array.from({ length: 5 }, (_, i) =>
      makeRecord({ userId, lap: i, publicKey: `PK${i}`.padEnd(44, '1') }),
    )
    backupWallets(batch)

    const records = readRecoveryFile(userId)
    expect(records).toHaveLength(5)
    for (let i = 0; i < 5; i++) {
      expect(records[i].lap).toBe(batch[i].lap)
    }
  })

  test('different users get separate files', () => {
    backupWallets([makeRecord({ userId: 'alice' })])
    backupWallets([makeRecord({ userId: 'bob' })])

    const aliceRecords = readRecoveryFile('alice')
    const bobRecords = readRecoveryFile('bob')
    expect(aliceRecords).toHaveLength(1)
    expect(bobRecords).toHaveLength(1)

    const files = fs.readdirSync(tmpDir).filter(f => f.endsWith('.csv'))
    expect(files).toHaveLength(2)
    expect(files).toContain('alice.csv')
    expect(files).toContain('bob.csv')
  })

  test('single call with mixed userIds splits into separate files', () => {
    backupWallets([
      makeRecord({ userId: 'user-a' }),
      makeRecord({ userId: 'user-b' }),
      makeRecord({ userId: 'user-a', lap: 1 }),
    ])
    expect(readRecoveryFile('user-a')).toHaveLength(2)
    expect(readRecoveryFile('user-b')).toHaveLength(1)
  })
})

// ── listRecoveryUsers ────────────────────────────────────────────────────────

describe('listRecoveryUsers', () => {
  test('returns empty array when no recovery files exist', () => {
    expect(listRecoveryUsers()).toEqual([])
  })

  test('returns safeId list after writing records', () => {
    backupWallets([makeRecord({ userId: 'alice' })])
    backupWallets([makeRecord({ userId: 'bob' })])
    const users = listRecoveryUsers()
    expect(users.sort()).toEqual(['alice', 'bob'])
  })

  test('does not include non-CSV files', () => {
    fs.writeFileSync(path.join(tmpDir, 'notes.txt'), 'ignore me')
    backupWallets([makeRecord({ userId: 'real-user' })])
    const users = listRecoveryUsers()
    expect(users).toEqual(['real-user'])
    expect(users).not.toContain('notes')
  })
})

// ── readRecoveryFile ─────────────────────────────────────────────────────────

describe('readRecoveryFile', () => {
  test('returns empty array for a user with no file', () => {
    expect(readRecoveryFile('nonexistent-user')).toEqual([])
  })

  test('parses admin role correctly', () => {
    backupWallets([makeRecord({ userId: 'u1', role: 'admin' })])
    const [rec] = readRecoveryFile('u1')
    expect(rec.role).toBe('admin')
  })

  test('parses trading role correctly', () => {
    backupWallets([makeRecord({ userId: 'u2', role: 'trading' })])
    const [rec] = readRecoveryFile('u2')
    expect(rec.role).toBe('trading')
  })

  test('lap field is parsed as a number', () => {
    backupWallets([makeRecord({ userId: 'lapuser', lap: 42 })])
    const [rec] = readRecoveryFile('lapuser')
    expect(typeof rec.lap).toBe('number')
    expect(rec.lap).toBe(42)
  })

  test('skips malformed lines without crashing', () => {
    const userId = 'corrupt-user'
    backupWallets([makeRecord({ userId })])
    const file = path.join(tmpDir, `${userId}.csv`)
    fs.appendFileSync(file, 'not,enough,columns\n')
    // Should only return the valid record, not crash
    expect(() => readRecoveryFile(userId)).not.toThrow()
    expect(readRecoveryFile(userId)).toHaveLength(1)
  })
})

// ── Encryption ───────────────────────────────────────────────────────────────

describe('Encryption — SESSION_ENCRYPTION_KEY set', () => {
  beforeEach(async () => {
    process.env.SESSION_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex')
    jest.resetModules()
    const mod = await import('@/lib/wallet-recovery')
    backupWallets = mod.backupWallets
    listRecoveryUsers = mod.listRecoveryUsers
    readRecoveryFile = mod.readRecoveryFile
  })

  test('private key in CSV is not stored as plaintext', () => {
    const rec = makeRecord({ userId: 'enc-user' })
    backupWallets([rec])
    const raw = fs.readFileSync(path.join(tmpDir, 'enc-user.csv'), 'utf-8')
    // The plaintext private key should NOT appear verbatim in the raw CSV
    expect(raw).not.toContain(rec.privateKey)
  })

  test('private key is recovered correctly after encrypt/decrypt round-trip', () => {
    const rec = makeRecord({ userId: 'enc-rt', privateKey: 'test-private-key-plaintext-abc123' })
    backupWallets([rec])
    const [result] = readRecoveryFile('enc-rt')
    expect(result.privateKey).toBe('test-private-key-plaintext-abc123')
  })

  test('all other fields are still readable in plaintext', () => {
    const rec = makeRecord({ userId: 'enc-fields' })
    backupWallets([rec])
    const [result] = readRecoveryFile('enc-fields')
    expect(result.sessionId).toBe(rec.sessionId)
    expect(result.publicKey).toBe(rec.publicKey)
    expect(result.tokenAddress).toBe(rec.tokenAddress)
    expect(result.lap).toBe(rec.lap)
    expect(result.role).toBe(rec.role)
  })
})

describe('Encryption — SESSION_ENCRYPTION_KEY not set', () => {
  test('private key is stored and returned as plaintext', () => {
    const rec = makeRecord({ userId: 'plain-user', privateKey: 'my-plaintext-key-xyz' })
    backupWallets([rec])
    const raw = fs.readFileSync(path.join(tmpDir, 'plain-user.csv'), 'utf-8')
    expect(raw).toContain('my-plaintext-key-xyz')
    const [result] = readRecoveryFile('plain-user')
    expect(result.privateKey).toBe('my-plaintext-key-xyz')
  })
})

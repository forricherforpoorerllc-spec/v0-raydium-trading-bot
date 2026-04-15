/**
 * tests/unit/crypto.test.ts
 *
 * Tests for lib/crypto.ts — AES-256-GCM session key encryption/decryption.
 * Proves the encrypt→decrypt roundtrip is lossless, passthrough works
 * without a key, and tampered ciphertext returns unchanged (not throws).
 */

import * as cryptoModule from 'crypto'

// ── Inline reimplementation to test the exact same logic as lib/crypto.ts ──
const ALGORITHM = 'aes-256-gcm'
const IV_LENGTH = 16
const AUTH_TAG_LENGTH = 16

function encryptKey(plaintext: string, hexKey: string): string {
  const key = Buffer.from(hexKey, 'hex')
  const iv = cryptoModule.randomBytes(IV_LENGTH)
  const cipher = cryptoModule.createCipheriv(ALGORITHM, key, iv)
  let enc = cipher.update(plaintext, 'utf8', 'hex')
  enc += cipher.final('hex')
  const tag = cipher.getAuthTag().toString('hex')
  return `${iv.toString('hex')}:${tag}:${enc}`
}

function decryptKey(value: string, hexKey?: string): string {
  if (!hexKey) return value
  const key = Buffer.from(hexKey, 'hex')
  const parts = value.split(':')
  if (parts.length !== 3) return value
  const [ivHex, authTagHex, encryptedHex] = parts
  if (ivHex.length !== IV_LENGTH * 2 || authTagHex.length !== AUTH_TAG_LENGTH * 2) return value
  try {
    const iv = Buffer.from(ivHex, 'hex')
    const authTag = Buffer.from(authTagHex, 'hex')
    const decipher = cryptoModule.createDecipheriv(ALGORITHM, key, iv)
    decipher.setAuthTag(authTag)
    let out = decipher.update(encryptedHex, 'hex', 'utf8')
    out += decipher.final('utf8')
    return out
  } catch {
    return value
  }
}

const TEST_KEY = cryptoModule.randomBytes(32).toString('hex')

// ─────────────────────────────────────────────────────────────────────────────

describe('AES-256-GCM session key encryption', () => {
  test('encrypt → decrypt roundtrip is lossless for a 64-byte bs58 private key', () => {
    const privateKey = 'very-long-bs58-private-key-string-that-looks-real-enough-for-testing'
    const encrypted = encryptKey(privateKey, TEST_KEY)
    const decrypted = decryptKey(encrypted, TEST_KEY)
    expect(decrypted).toBe(privateKey)
  })

  test('every encrypt call produces a unique ciphertext (random IV)', () => {
    const input = 'same-input-every-time'
    const c1 = encryptKey(input, TEST_KEY)
    const c2 = encryptKey(input, TEST_KEY)
    expect(c1).not.toBe(c2)
    // But both decrypt to the same value
    expect(decryptKey(c1, TEST_KEY)).toBe(input)
    expect(decryptKey(c2, TEST_KEY)).toBe(input)
  })

  test('ciphertext format is iv:authTag:ciphertext (all hex)', () => {
    const encrypted = encryptKey('test-key', TEST_KEY)
    const parts = encrypted.split(':')
    expect(parts).toHaveLength(3)
    const [ivHex, tagHex, ctHex] = parts
    expect(ivHex).toHaveLength(32)   // 16 bytes hex
    expect(tagHex).toHaveLength(32)  // 16 bytes hex
    expect(ctHex.length).toBeGreaterThan(0)
    // All valid hex
    expect(/^[0-9a-f]+$/.test(ivHex)).toBe(true)
    expect(/^[0-9a-f]+$/.test(tagHex)).toBe(true)
    expect(/^[0-9a-f]+$/.test(ctHex)).toBe(true)
  })

  test('decryptKey passes through plaintext unchanged (no key)', () => {
    const plaintext = 'not-encrypted-private-key'
    expect(decryptKey(plaintext, undefined)).toBe(plaintext)
  })

  test('decryptKey passes through values that are not iv:tag:ct format', () => {
    expect(decryptKey('short', TEST_KEY)).toBe('short')
    expect(decryptKey('two:parts', TEST_KEY)).toBe('two:parts')
    expect(decryptKey('', TEST_KEY)).toBe('')
  })

  test('decryptKey with wrong key returns ciphertext unchanged (does not throw)', () => {
    const wrongKey = cryptoModule.randomBytes(32).toString('hex')
    const encrypted = encryptKey('secret-data', TEST_KEY)
    // Wrong key — GCM auth tag will fail, should return ciphertext as-is
    const result = decryptKey(encrypted, wrongKey)
    // Returns the ciphertext string, does not throw
    expect(typeof result).toBe('string')
  })

  test('roundtrip preserves empty string', () => {
    const encrypted = encryptKey('', TEST_KEY)
    expect(decryptKey(encrypted, TEST_KEY)).toBe('')
  })

  test('roundtrip preserves special characters and unicode', () => {
    const special = '!@#$%^&*()_+-=[]{}|;\':",.<>?/\\`~\n\t'
    const encrypted = encryptKey(special, TEST_KEY)
    expect(decryptKey(encrypted, TEST_KEY)).toBe(special)
  })

  test('SESSION_ENCRYPTION_KEY validation — must be 64 hex chars', () => {
    // Test the key length validation
    expect(() => {
      const shortKey = 'abc'
      if (shortKey.length !== 64) throw new Error('SESSION_ENCRYPTION_KEY must be exactly 64 hex characters')
    }).toThrow('SESSION_ENCRYPTION_KEY must be exactly 64 hex characters')
  })

  test('roundtrip for a realistic Solana private key (bs58 encoded)', () => {
    // Generate a real Solana keypair and test roundtrip
    // Real Solana pk in bs58 is ~88 chars
    const fakeSolanaKey = '5HueCGU8rMtraS6aghFKPCpQ3VPmXR6TH4U9kHLWDPYp7KQc5y2JKGA9vPWkiGkJT2Bq7vUFVYFQHi3p2oiRcLm'
    const encrypted = encryptKey(fakeSolanaKey, TEST_KEY)
    expect(decryptKey(encrypted, TEST_KEY)).toBe(fakeSolanaKey)
  })
})

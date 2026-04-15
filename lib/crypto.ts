/**
 * lib/crypto.ts — lightweight AES-256-GCM decrypt for API routes.
 *
 * Mirrors src/sessionEncryption.ts but lives in the Next.js lib/ tree so
 * API routes can decrypt session private keys without importing src/ modules
 * (which carry Raydium SDK and other Node-only heavy deps).
 *
 * Decision rule:
 *  - If SESSION_ENCRYPTION_KEY is not set, return the value unchanged.
 *  - If the value matches the iv:tag:ciphertext format, decrypt it.
 *  - Otherwise return the value unchanged (already plaintext).
 */

import * as crypto from 'crypto'

const ALGORITHM       = 'aes-256-gcm'
const IV_LENGTH       = 16
const AUTH_TAG_LENGTH = 16

function getKey(): Buffer | null {
  const hex = process.env.SESSION_ENCRYPTION_KEY
  if (!hex) return null
  if (hex.length !== 64) {
    throw new Error(
      'SESSION_ENCRYPTION_KEY must be exactly 64 hex characters (32 bytes). ' +
      'Generate with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"'
    )
  }
  return Buffer.from(hex, 'hex')
}

/**
 * Decrypt a private key that may have been encrypted by src/sessionEncryption.ts.
 * Returns the original string unchanged if no encryption key is configured or
 * if the string is not in the expected iv:tag:ciphertext hex format.
 */
export function decryptKey(value: string): string {
  const key = getKey()
  if (!key) return value

  const parts = value.split(':')
  if (parts.length !== 3) return value  // not encrypted

  const [ivHex, authTagHex, encryptedHex] = parts
  if (ivHex.length !== IV_LENGTH * 2 || authTagHex.length !== AUTH_TAG_LENGTH * 2) {
    return value  // not in expected format
  }

  try {
    const iv      = Buffer.from(ivHex, 'hex')
    const authTag = Buffer.from(authTagHex, 'hex')
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv)
    decipher.setAuthTag(authTag)
    let out = decipher.update(encryptedHex, 'hex', 'utf8')
    out += decipher.final('utf8')
    return out
  } catch {
    // Wrong key or corrupt ciphertext — return as-is (will fail downstream on bs58 decode)
    return value
  }
}

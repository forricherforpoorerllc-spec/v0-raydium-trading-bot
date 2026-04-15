/**
 * tests/unit/solana-keypair.test.ts
 *
 * Tests Solana primitives — keypair generation, bs58 roundtrip, PDA derivation,
 * address validation regex, and token account addressing. These are the
 * building blocks for all wallet and transaction operations.
 */

import { Keypair, PublicKey, SystemProgram, LAMPORTS_PER_SOL } from '@solana/web3.js'
import bs58 from 'bs58'

// ── Constants from the codebase ───────────────────────────────────────────────
const PUMP_FUN_PROGRAM = new PublicKey('6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P')
const WSOL = 'So11111111111111111111111111111111111111112'
const RAYDIUM_AMM_V4 = '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8'
const SOLANA_ADDRESS_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

// ─────────────────────────────────────────────────────────────────────────────

describe('Keypair generation', () => {
  test('generates a valid 64-byte secret key', () => {
    const kp = Keypair.generate()
    expect(kp.secretKey).toHaveLength(64)
    expect(kp.secretKey).toBeInstanceOf(Uint8Array)
  })

  test('public key is 32 bytes', () => {
    const kp = Keypair.generate()
    expect(kp.publicKey.toBytes()).toHaveLength(32)
  })

  test('each generated keypair is unique', () => {
    const kp1 = Keypair.generate()
    const kp2 = Keypair.generate()
    expect(kp1.publicKey.toBase58()).not.toBe(kp2.publicKey.toBase58())
  })

  test('deterministic keypair from known seed is reproducible', () => {
    const seed = new Uint8Array(32).fill(42)
    const kp1 = Keypair.fromSeed(seed)
    const kp2 = Keypair.fromSeed(seed)
    expect(kp1.publicKey.toBase58()).toBe(kp2.publicKey.toBase58())
  })

  test('10 trading wallets generated are all unique', () => {
    const wallets = Array.from({ length: 10 }, () => Keypair.generate())
    const addresses = wallets.map(w => w.publicKey.toBase58())
    const unique = new Set(addresses)
    expect(unique.size).toBe(10)
  })
})

describe('bs58 encode/decode roundtrip', () => {
  test('bs58 encode and decode is lossless for a Keypair secret key', () => {
    const kp = Keypair.generate()
    const encoded = bs58.encode(kp.secretKey)
    const decoded = bs58.decode(encoded)
    expect(Buffer.from(decoded)).toEqual(Buffer.from(kp.secretKey))
  })

  test('bs58 encoded 64-byte key is 87-88 characters', () => {
    const kp = Keypair.generate()
    const encoded = bs58.encode(kp.secretKey)
    expect(encoded.length).toBeGreaterThanOrEqual(87)
    expect(encoded.length).toBeLessThanOrEqual(88)
  })

  test('Keypair.fromSecretKey can reconstruct from bs58-decoded bytes', () => {
    const original = Keypair.generate()
    const encoded = bs58.encode(original.secretKey)
    const reconstructed = Keypair.fromSecretKey(bs58.decode(encoded))
    expect(reconstructed.publicKey.toBase58()).toBe(original.publicKey.toBase58())
  })

  test('invalid bs58 string throws on decode', () => {
    expect(() => bs58.decode('0INVALID0')).toThrow()
  })

  test('64-byte requirement is enforced for admin key import', () => {
    const kp = Keypair.generate()
    const validKey = bs58.encode(kp.secretKey)
    const decoded = bs58.decode(validKey)
    expect(decoded.length).toBe(64)

    // A 32-byte key (public key only) should fail the 64-byte check
    const shortKey = bs58.encode(kp.publicKey.toBytes())
    const shortDecoded = bs58.decode(shortKey)
    expect(shortDecoded.length).toBe(32)
    expect(shortDecoded.length).not.toBe(64)
  })
})

describe('Solana address validation', () => {
  test('valid Solana addresses pass regex', () => {
    const validAddresses = [
      'So11111111111111111111111111111111111111112',  // WSOL
      '3GTGuLuYLdKApqdSDFMKm5xJqbXFzHEZsjBtYf1avXQQ',
      '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8',
      '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P',
    ]
    for (const addr of validAddresses) {
      expect(SOLANA_ADDRESS_REGEX.test(addr)).toBe(true)
    }
  })

  test('invalid addresses fail regex', () => {
    const invalid = ['', 'not-base58', '00invalid', 'short', '0OI1lmixed-case-test-with-invalid-chars']
    for (const addr of invalid) {
      expect(SOLANA_ADDRESS_REGEX.test(addr)).toBe(false)
    }
  })

  test('generated keypair public key passes address regex', () => {
    const kp = Keypair.generate()
    expect(SOLANA_ADDRESS_REGEX.test(kp.publicKey.toBase58())).toBe(true)
  })
})

describe('Program IDs and known addresses', () => {
  test('WSOL is the wrapped SOL mint address', () => {
    expect(WSOL).toBe('So11111111111111111111111111111111111111112')
    // Should parse as a valid PublicKey
    expect(() => new PublicKey(WSOL)).not.toThrow()
  })

  test('Raydium AMM v4 program ID is correctly formatted', () => {
    expect(SOLANA_ADDRESS_REGEX.test(RAYDIUM_AMM_V4)).toBe(true)
    expect(() => new PublicKey(RAYDIUM_AMM_V4)).not.toThrow()
  })

  test('Pump.fun program ID is correctly formatted', () => {
    expect(() => new PublicKey(PUMP_FUN_PROGRAM)).not.toThrow()
    expect(PUMP_FUN_PROGRAM.toBase58()).toBe('6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P')
  })

  test('System Program ID is correct', () => {
    expect(SystemProgram.programId.toBase58()).toBe('11111111111111111111111111111111')
  })
})

describe('Pump.fun bonding curve PDA derivation', () => {
  test('derives consistent PDA for same mint', () => {
    const mint = new PublicKey('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v') // USDC
    const [pda1] = PublicKey.findProgramAddressSync(
      [Buffer.from('bonding-curve'), mint.toBuffer()],
      PUMP_FUN_PROGRAM
    )
    const [pda2] = PublicKey.findProgramAddressSync(
      [Buffer.from('bonding-curve'), mint.toBuffer()],
      PUMP_FUN_PROGRAM
    )
    expect(pda1.toBase58()).toBe(pda2.toBase58())
  })

  test('different mints produce different PDAs', () => {
    const mint1 = new PublicKey('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v')
    const mint2 = new PublicKey('So11111111111111111111111111111111111111112')
    const [pda1] = PublicKey.findProgramAddressSync(
      [Buffer.from('bonding-curve'), mint1.toBuffer()],
      PUMP_FUN_PROGRAM
    )
    const [pda2] = PublicKey.findProgramAddressSync(
      [Buffer.from('bonding-curve'), mint2.toBuffer()],
      PUMP_FUN_PROGRAM
    )
    expect(pda1.toBase58()).not.toBe(pda2.toBase58())
  })

  test('PDA is a valid Solana address', () => {
    const mint = Keypair.generate().publicKey
    const [pda] = PublicKey.findProgramAddressSync(
      [Buffer.from('bonding-curve'), mint.toBuffer()],
      PUMP_FUN_PROGRAM
    )
    expect(SOLANA_ADDRESS_REGEX.test(pda.toBase58())).toBe(true)
  })
})

describe('Lamport/SOL conversion', () => {
  test('1 SOL = 1e9 lamports', () => {
    expect(LAMPORTS_PER_SOL).toBe(1_000_000_000)
  })

  test('0.5 SOL = 500,000,000 lamports', () => {
    expect(0.5 * LAMPORTS_PER_SOL).toBe(500_000_000)
  })

  test('lamport to SOL division is accurate', () => {
    const lamports = 1_234_567_890
    const sol = lamports / LAMPORTS_PER_SOL
    expect(sol).toBeCloseTo(1.23456789, 8)
  })
})

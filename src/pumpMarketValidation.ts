/**
 * Read-only, authoritative market validation for explicitly SOL-denominated
 * Pump.fun and PumpSwap trades. Based on the official program IDLs:
 * https://github.com/pump-fun/pump-public-docs/tree/main/idl
 *
 * No transaction is built, signed or submitted here.
 */
import { Connection, PublicKey } from '@solana/web3.js';

const PUMP_PROGRAM = new PublicKey('6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P');
const PUMP_AMM_PROGRAM = new PublicKey('pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA');
const WRAPPED_SOL = new PublicKey('So11111111111111111111111111111111111111112');
const CURVE_DISC = Buffer.from([23, 183, 248, 55, 96, 216, 172, 96]);
const POOL_DISC = Buffer.from([241, 154, 109, 4, 17, 177, 109, 188]);

export type PumpMarketVenue = 'bonding-curve' | 'pump-amm';

/**
 * Validate the precise venue and quote currency before contacting an
 * externally hosted transaction builder. A SOL amount cannot be assumed to
 * represent a USDC or other quote amount.
 */
export async function verifySolQuotedPumpMarket(
  connection: Connection,
  requestedMint: string,
  poolInfo: { dexId?: unknown; pairAddress?: unknown; mint?: unknown },
): Promise<PumpMarketVenue> {
  const mint = new PublicKey(requestedMint);
  if (poolInfo?.mint !== requestedMint) {
    throw new Error('PUMP_MARKET_MINT_MISMATCH: market mint does not match requested token');
  }
  const dex = String(poolInfo?.dexId ?? '').toLowerCase().replace(/[._\s]/g, '-');

  if (dex === 'pump-amm' || dex === 'pumpswap') {
    if (typeof poolInfo?.pairAddress !== 'string') {
      throw new Error('PUMP_MARKET_UNVERIFIED: missing PumpSwap pool address');
    }
    const poolAddress = new PublicKey(poolInfo.pairAddress);
    const account = await connection.getAccountInfo(poolAddress, 'confirmed');
    if (!account || !account.owner.equals(PUMP_AMM_PROGRAM)) {
      throw new Error('PUMP_MARKET_UNVERIFIED: selected pool is not owned by the official PumpSwap program');
    }
    // Pool IDL: discriminator(8), pool_bump(u8), index(u16), creator(pubkey),
    // base_mint(pubkey), quote_mint(pubkey).
    const data = Buffer.from(account.data);
    if (data.length < 107 || !data.subarray(0, 8).equals(POOL_DISC)) {
      throw new Error('PUMP_MARKET_UNVERIFIED: invalid PumpSwap pool data');
    }
    const baseMint = new PublicKey(data.subarray(43, 75));
    const quoteMint = new PublicKey(data.subarray(75, 107));
    if (!baseMint.equals(mint)) {
      throw new Error('PUMP_MARKET_MINT_MISMATCH: on-chain pool base mint differs from requested token');
    }
    if (!quoteMint.equals(WRAPPED_SOL)) {
      throw new Error('PUMP_UNSUPPORTED_QUOTE_MINT: this trade specifies SOL but the selected PumpSwap pool uses a different quote token');
    }
    return 'pump-amm';
  }

  if (dex === 'pumpfun' || dex === 'pump-fun') {
    const [curveAddress] = PublicKey.findProgramAddressSync(
      [Buffer.from('bonding-curve'), mint.toBuffer()],
      PUMP_PROGRAM,
    );
    const account = await connection.getAccountInfo(curveAddress, 'confirmed');
    if (!account || !account.owner.equals(PUMP_PROGRAM)) {
      throw new Error('PUMP_MARKET_UNVERIFIED: selected bonding curve is missing or has an unexpected owner');
    }
    const data = Buffer.from(account.data);
    if (data.length < 49 || !data.subarray(0, 8).equals(CURVE_DISC)) {
      throw new Error('PUMP_MARKET_UNVERIFIED: invalid bonding curve data');
    }
    // BondingCurve IDL: discriminator(8), five u64 fields, complete(bool).
    // Optional appended fields: creator(32), is_mayhem(1), cashback(1),
    // quote_mint(32). Older SOL-paired curves omit these trailing fields.
    if (data.length > 83 && data.length < 115) {
      throw new Error('PUMP_MARKET_UNVERIFIED: partial quote mint account data');
    }
    if (data.length >= 115 && !data.subarray(83, 115).equals(Buffer.alloc(32))) {
      throw new Error('PUMP_UNSUPPORTED_QUOTE_MINT: this bonding curve is not SOL-quoted');
    }
    if (data[48] !== 0) {
      throw new Error('PUMP_CURVE_COMPLETE: bonding curve is complete; select the migrated PumpSwap pool');
    }
    return 'bonding-curve';
  }

  throw new Error('PUMP_MARKET_UNVERIFIED: unsupported or unknown Pump venue');
}

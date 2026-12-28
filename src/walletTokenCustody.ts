/**
 * Token account enumeration for funds custody.
 *
 * Always use integer base units and derive the token program from the mint.
 * Never mistake an RPC failure for zero funds or assume a wallet's tokens
 * live in a single associated token account.
 */
import { Connection, PublicKey } from '@solana/web3.js';
import {
  TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, getMint, unpackAccount,
  ExtensionType, getExtensionTypes,
} from '@solana/spl-token';

export interface TokenCustodyAccount {
  address: PublicKey;
  amount: bigint;
  isFrozen: boolean;
}
export interface TokenCustodySnapshot {
  programId: PublicKey;
  decimals: number;
  accounts: TokenCustodyAccount[];
  totalAmount: bigint;
}

/**
 * Conservative custody policy for Token-2022. Additional extensions may
 * alter transferred amounts, demand extra accounts or block movement.
 * Do not claim collection success for a mint the simple TransferChecked
 * instruction cannot safely settle.
 */
export function assertSupportedTokenCustodyMintExtensions(extensions: ExtensionType[]): void {
  const readOnlyMetadata = new Set<ExtensionType>([
    ExtensionType.MetadataPointer,
    ExtensionType.TokenMetadata,
    // Raydium CPMM-supported Token-2022 extensions, with raw-unit custody.
    ExtensionType.TransferFeeConfig,
    ExtensionType.InterestBearingConfig,
    ExtensionType.ScaledUiAmountConfig,
  ]);
  for (const ext of extensions) {
    if (!readOnlyMetadata.has(ext)) {
      throw new Error('Unsupported Token-2022 mint extension for custody transfer: ' + ExtensionType[ext]);
    }
  }
}
export function assertSupportedTokenCustodyAccountExtensions(extensions: ExtensionType[]): void {
  // Token-2022 fee mints initialize TransferFeeAmount on every account.
  // A separate, atomic harvest is required before closing such accounts.
  const permitted = new Set<ExtensionType>([
    ExtensionType.ImmutableOwner,ExtensionType.TransferFeeAmount,
  ]);
  for (const ext of extensions) {
    if (!permitted.has(ext)) {
      throw new Error('Unsupported Token-2022 account extension for custody transfer: ' + ExtensionType[ext]);
    }
  }
}

export async function resolveTokenProgram(
  connection: Connection, mint: PublicKey,
): Promise<PublicKey> {
  const account = await connection.getAccountInfo(mint, 'confirmed');
  if (!account) throw new Error('Mint account is missing: ' + mint.toBase58());
  if (!account.owner.equals(TOKEN_PROGRAM_ID) && !account.owner.equals(TOKEN_2022_PROGRAM_ID)) {
    throw new Error('Unsupported token mint program for ' + mint.toBase58() + ': ' + account.owner.toBase58());
  }
  return account.owner;
}

export async function readTokenCustodySnapshot(
  connection: Connection, owner: PublicKey, mint: PublicKey,
): Promise<TokenCustodySnapshot> {
  const programId = await resolveTokenProgram(connection, mint);
  const mintInfo = await getMint(connection, mint, 'confirmed', programId);
  if (programId.equals(TOKEN_2022_PROGRAM_ID)) {
    assertSupportedTokenCustodyMintExtensions(getExtensionTypes(mintInfo.tlvData));
  }
  if (!Number.isInteger(mintInfo.decimals) || mintInfo.decimals < 0 || mintInfo.decimals > 18) {
    throw new Error('Custody transfer requires verified token decimals from 0 to 18');
  }

  const response = await connection.getTokenAccountsByOwner(owner, { programId }, 'confirmed');
  const accounts: TokenCustodyAccount[] = [];
  const seen = new Set<string>();
  for (const record of response.value) {
    // A malformed account must be treated as an unverified balance; do not silently skip it.
    const account = unpackAccount(record.pubkey, record.account, programId);
    if (!account.mint.equals(mint)) continue;
    if (programId.equals(TOKEN_2022_PROGRAM_ID)) {
      assertSupportedTokenCustodyAccountExtensions(getExtensionTypes(account.tlvData));
    }
    if (!account.owner.equals(owner)) {
      throw new Error('Token account owner mismatch: ' + record.pubkey.toBase58());
    }
    const address = record.pubkey.toBase58();
    if (seen.has(address)) throw new Error('Duplicate token account in RPC snapshot: ' + address);
    seen.add(address);
    accounts.push({
      address: record.pubkey,
      amount: account.amount,
      isFrozen: account.isFrozen,
    });
  }
  return {
    programId,
    decimals: mintInfo.decimals,
    accounts,
    totalAmount: accounts.reduce((sum, a) => sum + a.amount, 0n),
  };
}

/** Exact lamports-style accounting. Retain up to retainPpm parts per million. */
export function planTokenRecovery(
  balances: TokenCustodyAccount[],
  retainPpm: number,
  minimumKeepUnits = 0n,
): { address: PublicKey; sendUnits: bigint; keepUnits: bigint }[] {
  if (!Number.isInteger(retainPpm) || retainPpm < 0 || retainPpm > 1_000_000 || minimumKeepUnits < 0n) {
    throw new Error('Invalid custody retention parameters');
  }
  const total = balances.reduce((sum, a) => sum + a.amount, 0n);
  if (balances.some(a => a.amount < 0n)) throw new Error('Negative token account amount');
  const pctKeep = total * BigInt(retainPpm) / 1_000_000n;
  let remainingKeep = pctKeep > minimumKeepUnits ? pctKeep : minimumKeepUnits;
  const plan = balances.map(a => {
    const keepUnits = a.amount < remainingKeep ? a.amount : remainingKeep;
    remainingKeep -= keepUnits;
    return { address: a.address, sendUnits: a.amount - keepUnits, keepUnits };
  });
  if (plan.reduce((sum, p) => sum + p.sendUnits + p.keepUnits, 0n) !== total) {
    throw new Error('Token recovery accounting does not conserve balances');
  }
  return plan;
}

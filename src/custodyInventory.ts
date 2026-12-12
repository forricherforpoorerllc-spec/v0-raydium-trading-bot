/**
 * Read every SPL and Token-2022 account owned by a wallet before any
 * irreversible close, SOL-only drain or session retirement.
 * RPC errors are UNKNOWN, never equivalent to an empty inventory.
 */
import { Connection, PublicKey } from '@solana/web3.js';
import { TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, unpackAccount } from '@solana/spl-token';

export interface CustodyTokenAccount {
  address: PublicKey;
  programId: PublicKey;
  mint: PublicKey;
  amount: bigint;
  isFrozen: boolean;
}

export async function readCustodyTokenInventory(
  connection: Connection, owner: PublicKey,
): Promise<CustodyTokenAccount[]> {
  const result: CustodyTokenAccount[] = [];
  const seen = new Set<string>();
  for (const programId of [TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID]) {
    const response = await connection.getTokenAccountsByOwner(owner, {programId}, 'confirmed');
    for (const record of response.value) {
      const account = unpackAccount(record.pubkey, record.account, programId);
      if (!account.owner.equals(owner)) {
        throw new Error('CUSTODY_TOKEN_OWNER_MISMATCH: ' + record.pubkey.toBase58());
      }
      const key = record.pubkey.toBase58();
      if (seen.has(key)) throw new Error('CUSTODY_DUPLICATE_TOKEN_ACCOUNT: ' + key);
      seen.add(key);
      result.push({
        address:record.pubkey, programId, mint:account.mint,
        amount:account.amount, isFrozen:account.isFrozen,
      });
    }
  }
  return result;
}

/** Refuse SOL sweep or session retirement while ANY mint has any tokens. */
export async function requireEmptyCustodyTokenInventory(
  connection: Connection, owner: PublicKey,
): Promise<CustodyTokenAccount[]> {
  const inventory = await readCustodyTokenInventory(connection, owner);
  const nonzero = inventory.find(a => a.amount !== 0n);
  if (nonzero) {
    throw new Error('CUSTODY_TOKENS_REMAIN: ' + nonzero.address.toBase58() +
      ' mint=' + nonzero.mint.toBase58() + ' units=' + nonzero.amount.toString());
  }
  return inventory;
}

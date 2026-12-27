/**
 * Legacy CLI custody acceptance. RPC, signed transfers and balances are
 * synthetic; the suite must NEVER broadcast a transaction.
 */
import bs58 from 'bs58';
import { Keypair, PublicKey } from '@solana/web3.js';
import { TOKEN_PROGRAM_ID, getAccount } from '@solana/spl-token';
jest.mock('@solana/spl-token', () => ({
  ...jest.requireActual('@solana/spl-token'),
  getAccount: jest.fn(),
}));
 // The trading worker uses its own immutable src/package-lock. Mock its
 // separately installed SPL Token module as well as the Next.js root copy.
jest.mock('../../src/node_modules/@solana/spl-token', () => ({
  ...jest.requireActual('../../src/node_modules/@solana/spl-token'),
  getAccount: jest.fn(),
}));
jest.mock('../../src/custodyInventory', () => ({
  readCustodyTokenInventory: jest.fn(),
}));
jest.mock('../../src/walletTokenCustody', () => ({
  readTokenCustodySnapshot: jest.fn(),
}));
jest.mock('../../src/utility', () => ({
  getOrCreateAssociatedTokenAccount: jest.fn(),
  sendSol: jest.fn(),
}));
jest.mock('../../src/custodySettlement', () => ({
  submitCustodyTransfer: jest.fn(),
}));
import { closeTokenAccountsAndSendBalance } from '../../src/addedOptions';
import { swapConfig } from '../../src/swapConfig';
import { readCustodyTokenInventory } from '../../src/custodyInventory';
import { readTokenCustodySnapshot } from '../../src/walletTokenCustody';
import { getOrCreateAssociatedTokenAccount, sendSol } from '../../src/utility';
import { submitCustodyTransfer } from '../../src/custodySettlement';
import WalletWithNumber from '../../src/wallet';

const inventory = readCustodyTokenInventory as jest.Mock;
const snapshots = readTokenCustodySnapshot as jest.Mock;
const createATA = getOrCreateAssociatedTokenAccount as jest.Mock;
const transfer = submitCustodyTransfer as jest.Mock;
const liveAccount = getAccount as jest.Mock;
const srcLiveAccount = require('../../src/node_modules/@solana/spl-token').getAccount as jest.Mock;
const sweep = sendSol as jest.Mock;
const wallet = (i: number) => WalletWithNumber.fromPrivateKey(
  bs58.encode(Keypair.generate().secretKey), i,
);
const mint = Keypair.generate().publicKey;
const tokenAccount = Keypair.generate().publicKey;
const dest = Keypair.generate().publicKey;
const account = (amount: bigint) => ({
  address: tokenAccount, mint, amount, programId: TOKEN_PROGRAM_ID, isFrozen: false,
});

describe('legacy CLI wallet close never burns or blindly retries', () => {
  let admin: WalletWithNumber;
  let source: WalletWithNumber;
  let connection: any;
  let oldDry: boolean;
  beforeEach(() => {
    jest.resetAllMocks();
    oldDry = swapConfig.DRY_RUN;
    swapConfig.DRY_RUN = false;
    admin = wallet(0);
    source = wallet(1);
    createATA.mockResolvedValue(dest);
    // Manual custody now re-reads the *actual* token account before
    // an owner-signed close. The legacy synthetic test must provide it.
    const verifiedLiveAccount={
      address:tokenAccount,mint,owner:new PublicKey(source.publicKey),
      amount:0n,isFrozen:false,closeAuthority:null,tlvData:Buffer.alloc(0),
    };
    liveAccount.mockResolvedValue(verifiedLiveAccount);
    srcLiveAccount.mockResolvedValue(verifiedLiveAccount);
    transfer.mockResolvedValue('SYNTHETIC_RECEIPT');
    sweep.mockResolvedValue('SYNTHETIC_SOL_RECEIPT');
    connection = {
      getBalance: jest.fn().mockResolvedValueOnce(2_000_000)
        .mockResolvedValue(0), // zero-dust final close, not invalid 45k residue
      getAccountInfo: jest.fn().mockResolvedValue(null),
      getLatestBlockhash: jest.fn().mockResolvedValue({
        blockhash: Keypair.generate().publicKey.toBase58(),
        lastValidBlockHeight: 100000,
      }),
      getFeeForMessage: jest.fn().mockResolvedValue({value:5000}),
    };
  });
  afterEach(() => { swapConfig.DRY_RUN = oldDry; });

  test('recovers tokens, closes only empty accounts, and sweeps SOL LAST', async () => {
    inventory.mockResolvedValueOnce([account(125n)])
      .mockResolvedValueOnce([account(0n)])
      .mockResolvedValueOnce([]);
    snapshots.mockResolvedValueOnce({
      programId: TOKEN_PROGRAM_ID, decimals: 6,
      accounts: [{ address: tokenAccount, amount: 125n, isFrozen: false }],
      totalAmount: 125n,
    }).mockResolvedValueOnce({
      programId: TOKEN_PROGRAM_ID, decimals: 6,
      accounts: [{ address: tokenAccount, amount: 0n, isFrozen: false }],
      totalAmount: 0n,
    });
    await closeTokenAccountsAndSendBalance(admin, [source], mint.toBase58(), connection);
    expect(transfer).toHaveBeenCalledTimes(2);
    // SPL-Token TransferChecked = instruction 12; CloseAccount = 9.
    expect(transfer.mock.calls.map(args => args[1].instructions[0].data[0])).toEqual([12, 9]);
    expect(createATA).toHaveBeenCalledTimes(1);
    expect(liveAccount.mock.calls.length+srcLiveAccount.mock.calls.length).toBe(1);
    expect(sweep).toHaveBeenCalledTimes(1);
    expect(sweep.mock.calls[0][3]).toBe(connection);
    expect(sweep.mock.calls[0][4]).toBe(1_995_000); // exactly balance minus fee
  });

  test('fresh close-account mint mismatch stops recovery before rent/SOL moves',async()=>{
    inventory.mockResolvedValueOnce([account(0n)])
      .mockResolvedValueOnce([account(0n)]);
    const mismatched={
      address:tokenAccount,mint:Keypair.generate().publicKey,
      owner:new PublicKey(source.publicKey),
      amount:0n,isFrozen:false,closeAuthority:null,tlvData:Buffer.alloc(0),
    };
    liveAccount.mockResolvedValueOnce(mismatched);
    srcLiveAccount.mockResolvedValueOnce(mismatched);
    await expect(closeTokenAccountsAndSendBalance(admin,[source],mint.toBase58(),connection))
      .rejects.toThrow('CUSTODY_CLOSE_INCOMPLETE');
    expect(transfer).not.toHaveBeenCalled();
    expect(sweep).not.toHaveBeenCalled();
  });

  test('missing/unsupported token snapshot leaves SOL untouched', async () => {
    inventory.mockResolvedValueOnce([account(12n)]);
    snapshots.mockRejectedValueOnce(new Error('Unsupported Token-2022 extension'));
    await expect(closeTokenAccountsAndSendBalance(
      admin, [source], mint.toBase58(), connection,
    )).rejects.toThrow('CUSTODY_CLOSE_INCOMPLETE');
    expect(transfer).not.toHaveBeenCalled();
    expect(sweep).not.toHaveBeenCalled();
  });

  test('ambiguous token receipt is sent once, never burnt or retried', async () => {
    inventory.mockResolvedValueOnce([account(77n)]);
    snapshots.mockResolvedValueOnce({
      programId: TOKEN_PROGRAM_ID, decimals: 6,
      accounts: [{ address: tokenAccount, amount: 77n, isFrozen: false }],
      totalAmount: 77n,
    });
    transfer.mockRejectedValueOnce(new Error('CUSTODY_OUTCOME_UNKNOWN'));
    await expect(closeTokenAccountsAndSendBalance(
      admin, [source], mint.toBase58(), connection,
    )).rejects.toThrow('CUSTODY_CLOSE_INCOMPLETE');
    expect(transfer).toHaveBeenCalledTimes(1);
    expect(sweep).not.toHaveBeenCalled();
  });

  test('RPC outage never converts token inventory to empty wallet', async () => {
    inventory.mockRejectedValueOnce(new Error('HTTP 503'));
    await expect(closeTokenAccountsAndSendBalance(
      admin, [source], mint.toBase58(), connection,
    )).rejects.toThrow('CUSTODY_CLOSE_INCOMPLETE');
    expect(transfer).not.toHaveBeenCalled();
    expect(sweep).not.toHaveBeenCalled();
  });

  test('zero-token wallet sweeps only after two program scans and no token closes', async () => {
    inventory.mockResolvedValue([]);
    await closeTokenAccountsAndSendBalance(admin, [source], mint.toBase58(), connection);
    expect(inventory).toHaveBeenCalledTimes(3);
    expect(transfer).not.toHaveBeenCalled();
    expect(sweep).toHaveBeenCalledTimes(1);
  });

  test('dry-run cannot accidentally broadcast through legacy real-RPC helpers', async () => {
    swapConfig.DRY_RUN = true;
    await expect(closeTokenAccountsAndSendBalance(
      admin, [source], mint.toBase58(), connection,
    )).rejects.toThrow('CUSTODY_CLOSE_REQUIRES_VERIFIED_RPC_MODE');
    expect(transfer).not.toHaveBeenCalled();
    expect(sweep).not.toHaveBeenCalled();
  });
});

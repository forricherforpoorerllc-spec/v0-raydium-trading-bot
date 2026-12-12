import { Keypair, SystemProgram, TransactionMessage, VersionedTransaction } from '@solana/web3.js';
import { validateWalletSignedStandaloneJupiterOrder } from '../../src/jupiterSignedOrder';
import type { JupiterPreparedSpotOrder } from '../../src/jupiterOrder';
import { JUPITER_SOL_MINT } from '../../src/jupiterQuote';

const taker = Keypair.generate();
const another = Keypair.generate();
function transaction(recipient = another.publicKey) {
  return new VersionedTransaction(new TransactionMessage({
    payerKey: taker.publicKey,
    recentBlockhash: Keypair.generate().publicKey.toBase58(),
    instructions: [SystemProgram.transfer({
      fromPubkey: taker.publicKey, toPubkey: recipient, lamports: 1,
    })],
  }).compileToV0Message());
}
// These are deliberately NOT swap transactions. Signature validation must
// never be mistaken for swap instruction, recipient or amount validation.
const unsigned = transaction();
const signed = VersionedTransaction.deserialize(unsigned.serialize());
signed.sign([taker]);
const rawSigned = Buffer.from(signed.serialize()).toString('base64');
const order: JupiterPreparedSpotOrder = {
  source: 'jupiter-v2-unexecuted-order',
  inputMint: JUPITER_SOL_MINT,
  outputMint: 'J8xJDFv4WL4JaFqWqiEwmE5NY44mYcCH7ZxjxmeJJXbU',
  taker: taker.publicKey.toBase58(),
  inputAmountBaseUnits: '1000000',
  expectedOutputAmountBaseUnits: '210000000',
  quotedFeeBps: 10, router: 'metis', requestId: 'unit-order-1',
  transactionBase64: Buffer.from(unsigned.serialize()).toString('base64'),
  transactionBytes: unsigned.serialize().length,
  messageVersion: 'v0',
  feePayer: taker.publicKey.toBase58(),
  requiredSigners: [taker.publicKey.toBase58()],
  fetchedAt: '2026-12-10T20:00:00.000Z',
  lastValidBlockHeight: 1000000, expiresAt: null,
  readyForAutomaticExecution: false, signed: false, broadcast: false,
};
const limits = {
  maxInputAmountBaseUnits: '1200000',
  minOutputAmountBaseUnits: '200000000',
  maxFeeBps: 50,
  currentBlockHeight: 999999,
  now: () => new Date('2026-12-10T20:00:04.000Z'),
};

describe('independent Jupiter wallet signature validation — no execution', () => {
  test('cryptographically verifies taker and exact original message', () => {
    const result = validateWalletSignedStandaloneJupiterOrder(order, rawSigned, limits);
    expect(result).toMatchObject({
      source: 'jupiter-v2-wallet-signature-validated',
      requestId: order.requestId,
      taker: taker.publicKey.toBase58(),
      signedTransactionBase64: rawSigned,
      signerVerified: true, exactPreparedMessageVerified: true,
      instructionPolicyReviewed: false, submissionAuthorized: false,
      broadcast: false,
    });
    expect(result.signature.length).toBeGreaterThan(70);
  });
  test('rejects an unsigned transaction', () => {
    expect(() => validateWalletSignedStandaloneJupiterOrder(
      order, order.transactionBase64, limits,
    )).toThrow('JUPITER_SIGNED_MISSING_SIGNATURE');
  });
  test('rejects invalid Ed25519 signature without changing the message', () => {
    const corrupted = VersionedTransaction.deserialize(Buffer.from(rawSigned, 'base64'));
    corrupted.signatures[0][0] ^= 0x01;
    expect(() => validateWalletSignedStandaloneJupiterOrder(
      order, Buffer.from(corrupted.serialize()).toString('base64'), limits,
    )).toThrow('JUPITER_SIGNED_INVALID_SIGNATURE');
  });
  test('rejects a separately signed transaction with a changed recipient', () => {
    const changed = transaction(Keypair.generate().publicKey);
    changed.sign([taker]);
    expect(() => validateWalletSignedStandaloneJupiterOrder(
      order, Buffer.from(changed.serialize()).toString('base64'), limits,
    )).toThrow('JUPITER_SIGNED_MESSAGE_CHANGED');
  });
  test('rejects another required signer, even when wallet signed', () => {
    expect(() => validateWalletSignedStandaloneJupiterOrder({
      ...order, requiredSigners: [taker.publicKey.toBase58(), another.publicKey.toBase58()],
    }, rawSigned, limits)).toThrow('JUPITER_SIGNED_UNSUPPORTED_SIGNERS');
  });
  test('rejects external fee payer', () => {
    expect(() => validateWalletSignedStandaloneJupiterOrder({
      ...order, feePayer: another.publicKey.toBase58(),
    }, rawSigned, limits)).toThrow('JUPITER_SIGNED_UNSUPPORTED_SIGNERS');
  });
  test('enforces maximum input in exact integer base units', () => {
    expect(() => validateWalletSignedStandaloneJupiterOrder(
      order, rawSigned, {...limits, maxInputAmountBaseUnits: '999999'},
    )).toThrow('JUPITER_SIGNED_INPUT_CAP_EXCEEDED');
  });
  test('enforces minimum output and quoted fee', () => {
    expect(() => validateWalletSignedStandaloneJupiterOrder(
      order, rawSigned, {...limits, minOutputAmountBaseUnits: '210000001'},
    )).toThrow('JUPITER_SIGNED_OUTPUT_BELOW_MINIMUM');
    expect(() => validateWalletSignedStandaloneJupiterOrder(
      order, rawSigned, {...limits, maxFeeBps: 9},
    )).toThrow('JUPITER_SIGNED_FEE_CAP_EXCEEDED');
  });
  test('rejects past block height and missing block height proof', () => {
    expect(() => validateWalletSignedStandaloneJupiterOrder(
      order, rawSigned, {...limits, currentBlockHeight: 1000001},
    )).toThrow('JUPITER_SIGNED_EXPIRED_OR_UNKNOWN_BLOCKHEIGHT');
    expect(() => validateWalletSignedStandaloneJupiterOrder(
      {...order, lastValidBlockHeight: null}, rawSigned, limits,
    )).toThrow('JUPITER_SIGNED_EXPIRED_OR_UNKNOWN_BLOCKHEIGHT');
  });
  test('refuses stale quotes and expired RFQ timestamps', () => {
    expect(() => validateWalletSignedStandaloneJupiterOrder(
      order, rawSigned, {...limits, now: () => new Date('2026-12-10T20:01:00Z')},
    )).toThrow('JUPITER_SIGNED_STALE_ORDER');
    expect(() => validateWalletSignedStandaloneJupiterOrder({
      ...order, expiresAt: Date.parse('2026-12-10T20:00:03Z'),
    }, rawSigned, limits)).toThrow('JUPITER_SIGNED_EXPIRED_ORDER');
  });
  test('rejects tampered/noncanonical base64', () => {
    expect(() => validateWalletSignedStandaloneJupiterOrder(
      order, rawSigned + '#', limits,
    )).toThrow('JUPITER_SIGNED_INVALID_ENCODING');
  });
  test('does not approve instructions even with a valid wallet signature', () => {
    // Fixture contains an arbitrary SystemProgram transfer, NOT a Jupiter swap.
    const result = validateWalletSignedStandaloneJupiterOrder(order, rawSigned, limits);
    expect(result.instructionPolicyReviewed).toBe(false);
    expect(result.submissionAuthorized).toBe(false);
    expect(result.broadcast).toBe(false);
  });
});

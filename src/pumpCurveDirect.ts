/**
 * First-party Pump bonding-curve transaction builder.
 * Never accepts untrusted router instructions. No signing, sending or Jito calls.
 *
 * Official @pump-fun/pump-sdk 4.3.1: use the protocol's on-chain global,
 * fee config and live bonding curve to quote both sides. SDK builds the
 * official Pump instruction and the user's ATA creation when necessary.
 */
import {
  Connection, PublicKey, VersionedTransaction, TransactionMessage,
  ComputeBudgetProgram, SystemProgram, SystemInstruction,
  TransactionInstruction,
} from '@solana/web3.js';
import {
  PUMP_SDK, OnlinePumpSdk, bondingCurvePda,
  getBuyTokenAmountFromSolAmount, getBuySolAmountFromTokenAmount,
  getSellSolAmountFromTokenAmount,
} from '@pump-fun/pump-sdk';
import {
  TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync,
} from '@solana/spl-token';
import BN from 'bn.js';
import Decimal from 'decimal.js';

const PUMP_PROGRAM = new PublicKey('6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P');
const U64_MAX = new BN('18446744073709551615');
const COMPUTE_LIMIT = 400_000;
const NORMAL_PROGRAMS = new Set([
  PUMP_PROGRAM.toBase58(), SystemProgram.programId.toBase58(),
  ComputeBudgetProgram.programId.toBase58(),
  TOKEN_PROGRAM_ID.toBase58(), TOKEN_2022_PROGRAM_ID.toBase58(),
  ASSOCIATED_TOKEN_PROGRAM_ID.toBase58(),
]);
const BUY_TAGS = new Set(['66063d1201daebea','b817ee6167c5d33d','07051dc4f5176550','38fc74089edfc95f','c2ab1c46684d5b2f','e1f7501ed5b38488']);
const SELL_TAGS = new Set(['33e685a4017f83ad','5df6823ce7e940b2','1c92de7726c469d5']);

function units(amount: number, decimals: number): BN {
  if (!Number.isFinite(amount) || amount <= 0 || !Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
    throw Error('PUMP_DIRECT_INVALID_AMOUNT_OR_DECIMALS');
  }
  const raw = new Decimal(amount.toString()).mul(new Decimal(10).pow(decimals)).floor();
  if (!raw.gt(0)) throw Error('PUMP_DIRECT_AMOUNT_BELOW_BASE_UNIT');
  const result = new BN(raw.toFixed(0));
  if (result.gt(U64_MAX)) throw Error('PUMP_DIRECT_U64_OVERFLOW');
  return result;
}

export interface DirectPumpIntent {
  direction: 'buy' | 'sell';
  amount: number; // SOL for buys, token UI units for sells
  mint: string;
  user: PublicKey;
  slippageFraction: number;
  priorityFeeSol: number;
}

/** Checked before wallet signing; no third-party executable is allowed. */
export function assertDirectPumpTransaction(
  transaction: VersionedTransaction,
  intent: DirectPumpIntent,
  quotedAmount: BN,
  requestedBaseAmount: BN,
): void {
  const msg = transaction.message;
  if (msg.header.numRequiredSignatures !== 1 || !msg.staticAccountKeys[0]?.equals(intent.user)) {
    throw Error('PUMP_DIRECT_WRONG_SIGNER');
  }
  if (msg.addressTableLookups.length) throw Error('PUMP_DIRECT_UNEXPECTED_ALT');
  const mint = new PublicKey(intent.mint);
  const curve = bondingCurvePda(mint);
  const allowedTags = intent.direction === 'buy' ? BUY_TAGS : SELL_TAGS;
  let tradeCount = 0;
  for (const ix of msg.compiledInstructions) {
    const program = msg.staticAccountKeys[ix.programIdIndex];
    if (!program || !NORMAL_PROGRAMS.has(program.toBase58())) {
      throw Error('PUMP_DIRECT_UNAPPROVED_PROGRAM: '+program?.toBase58());
    }
    const accounts = Array.from(ix.accountKeyIndexes, i => msg.staticAccountKeys[i]);
    const data = Buffer.from(ix.data);
    if (program.equals(PUMP_PROGRAM)) {
      const discriminator = data.subarray(0,8).toString('hex');
      if (!allowedTags.has(discriminator)) throw Error('PUMP_DIRECT_WRONG_TRADE_INSTRUCTION: '+discriminator);
      if (!accounts.some(a => a?.equals(mint)) ||
          !accounts.some(a => a?.equals(curve)) ||
          !accounts.some(a => a?.equals(intent.user))) {
        throw Error('PUMP_DIRECT_MISMATCHED_MINT_OR_CURVE');
      }
      if (data.length < 24) throw Error('PUMP_DIRECT_TRUNCATED_TRADE');
      const first = data.readBigUInt64LE(8);
      const second = data.readBigUInt64LE(16);
      if (first <= 0n) throw Error('PUMP_DIRECT_ZERO_TRADE');
      if (intent.direction === 'buy') {
        // Exact-quote-in has input in first field; other buys have max quote in second.
        const quoteInFirst = ['38fc74089edfc95f','c2ab1c46684d5b2f','e1f7501ed5b38488'].includes(discriminator);
        const maxSpend = quoteInFirst ? first : second;
        const absoluteBudget = BigInt(units(intent.amount,9).toString());
        const permitted = (absoluteBudget * BigInt(Math.ceil((1 + intent.slippageFraction + .04) * 10000))) / 10000n + 1n;
        if (maxSpend === 0n || maxSpend > permitted) throw Error('PUMP_DIRECT_BUY_SPEND_OVER_BUDGET');
      } else {
        if (first > BigInt(requestedBaseAmount.toString())) throw Error('PUMP_DIRECT_SELL_AMOUNT_EXCEEDS_INTENT');
        // The lower bound must be meaningful and consistent with the prebuilt quote.
        const requiredMin = new BN(quotedAmount.toString()).muln(Math.max(0,Math.floor((1-intent.slippageFraction)*10000)-100)).divn(10000);
        if (second === 0n || second < BigInt(requiredMin.toString())) throw Error('PUMP_DIRECT_SELL_OUTPUT_UNDER_MINIMUM');
      }
      tradeCount++;
    } else if (program.equals(SystemProgram.programId)) {
      const txIx = new TransactionInstruction({
        programId: program,
        keys: accounts.map((pubkey,i)=>({pubkey,isSigner:i===0 && pubkey.equals(intent.user),isWritable:true})),
        data,
      });
      let name: string;
      try { name = SystemInstruction.decodeInstructionType(txIx); } catch { throw Error('PUMP_DIRECT_UNRECOGNIZED_SYSTEM_IX'); }
      if (!['Create','Transfer'].includes(name) || !accounts[0]?.equals(intent.user)) {
        throw Error('PUMP_DIRECT_UNAPPROVED_SYSTEM_DEBIT');
      }
      const lamports = name === 'Create'
        ? BigInt(SystemInstruction.decodeCreateAccount(txIx).lamports.toString())
        : BigInt(SystemInstruction.decodeTransfer(txIx).lamports.toString());
      if (lamports > 8_000_000n) throw Error('PUMP_DIRECT_UNEXPECTED_SOL_DEBIT');
    } else if (program.equals(TOKEN_PROGRAM_ID) || program.equals(TOKEN_2022_PROGRAM_ID)) {
      if (![1,9,16,17,18].includes(data[0])) throw Error('PUMP_DIRECT_UNAPPROVED_SPL_TRANSFER');
    }
  }
  if (tradeCount !== 1) throw Error('PUMP_DIRECT_EXPECTED_EXACTLY_ONE_TRADE');
}

/** Construct, but never sign or transmit, a single venue-verified direct Pump trade. */
export async function buildDirectPumpCurveTransaction(
  connection: Connection,
  intent: DirectPumpIntent,
): Promise<VersionedTransaction> {
  if (!Number.isFinite(intent.slippageFraction) || intent.slippageFraction < 0 || intent.slippageFraction > 1) {
    throw Error('PUMP_DIRECT_INVALID_SLIPPAGE');
  }
  if (!Number.isFinite(intent.priorityFeeSol) || intent.priorityFeeSol < 0 || intent.priorityFeeSol > .01) {
    throw Error('PUMP_DIRECT_INVALID_PRIORITY_FEE');
  }
  const mint = new PublicKey(intent.mint);
  const curve = bondingCurvePda(mint);
  const [mintInfo, curveInfo] = await Promise.all([
    connection.getAccountInfo(mint, 'confirmed'),
    connection.getAccountInfo(curve, 'confirmed'),
  ]);
  if (!mintInfo || ![TOKEN_PROGRAM_ID.toBase58(),TOKEN_2022_PROGRAM_ID.toBase58()].includes(mintInfo.owner.toBase58())) {
    throw Error('PUMP_DIRECT_UNVERIFIED_MINT_PROGRAM');
  }
  if (!curveInfo || !curveInfo.owner.equals(PUMP_PROGRAM)) throw Error('PUMP_DIRECT_UNVERIFIED_CURVE_PROGRAM');
  if (mintInfo.data.length < 82) throw Error('PUMP_DIRECT_INVALID_MINT_DATA');
  const decimals = mintInfo.data[44];
  const bondingCurve = PUMP_SDK.decodeBondingCurve(curveInfo);
  if (bondingCurve.complete) throw Error('PUMP_DIRECT_CURVE_COMPLETE');
  // Older SOL curves store default(0) and new SOL curves may store WSOL.
  const quoteMint = (bondingCurve as any).quoteMint;
  if (quoteMint && !quoteMint.equals(PublicKey.default) &&
      !quoteMint.equals(new PublicKey('So11111111111111111111111111111111111111112'))) {
    throw Error('PUMP_DIRECT_UNSUPPORTED_QUOTE_MINT');
  }
  const online = new OnlinePumpSdk(connection);
  const [global,feeConfig] = await Promise.all([online.fetchGlobal(),online.fetchFeeConfig()]);
  const mintSupply = bondingCurve.tokenTotalSupply;
  let requestedBaseAmount: BN;
  let quotedAmount: BN;
  let instructions: TransactionInstruction[];

  if (intent.direction === 'buy') {
    const buyBudget = units(intent.amount, 9);
    requestedBaseAmount = getBuyTokenAmountFromSolAmount({
      global,feeConfig,mintSupply,bondingCurve,quoteMint:new PublicKey('So11111111111111111111111111111111111111112'),amount:buyBudget,
    });
    if (requestedBaseAmount.lte(new BN(0))) throw Error('PUMP_DIRECT_BUY_QUOTE_ZERO');
    quotedAmount = getBuySolAmountFromTokenAmount({
      global,feeConfig,mintSupply,bondingCurve,quoteMint:new PublicKey('So11111111111111111111111111111111111111112'),amount:requestedBaseAmount,
    });
    const userAta = getAssociatedTokenAddressSync(mint,intent.user,false,mintInfo.owner);
    const associatedUserAccountInfo = await connection.getAccountInfo(userAta,'confirmed');
    instructions = await PUMP_SDK.buyInstructions({
      global,bondingCurveAccountInfo:curveInfo,bondingCurve,
      associatedUserAccountInfo,mint,user:intent.user,
      amount:requestedBaseAmount,solAmount:quotedAmount,
      slippage:intent.slippageFraction*100,tokenProgram:mintInfo.owner,
    });
  } else {
    requestedBaseAmount = units(intent.amount,decimals);
    quotedAmount = getSellSolAmountFromTokenAmount({
      global,feeConfig,mintSupply,bondingCurve,quoteMint:new PublicKey('So11111111111111111111111111111111111111112'),amount:requestedBaseAmount,
    });
    if (quotedAmount.lte(new BN(0))) throw Error('PUMP_DIRECT_SELL_QUOTE_ZERO');
    instructions = await PUMP_SDK.sellInstructions({
      global,bondingCurveAccountInfo:curveInfo,bondingCurve,
      mint,user:intent.user,amount:requestedBaseAmount,
      solAmount:quotedAmount,slippage:intent.slippageFraction*100,
      tokenProgram:mintInfo.owner,
      mayhemMode:bondingCurve.isMayhemMode ?? false,
      cashback:bondingCurve.isCashbackCoin ?? false,
    });
  }

  const microLamports = Math.round(intent.priorityFeeSol * 1e9 * 1e6 / COMPUTE_LIMIT);
  const {blockhash} = await connection.getLatestBlockhash('confirmed');
  const tx = new VersionedTransaction(new TransactionMessage({
    payerKey:intent.user,
    recentBlockhash:blockhash,
    instructions:[
      ComputeBudgetProgram.setComputeUnitLimit({units:COMPUTE_LIMIT}),
      ComputeBudgetProgram.setComputeUnitPrice({microLamports}),
      ...instructions,
    ],
  }).compileToV0Message());
  assertDirectPumpTransaction(tx,intent,quotedAmount,requestedBaseAmount);
  return tx;
}

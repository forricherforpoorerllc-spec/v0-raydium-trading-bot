/**
 * raydiumLaunch.ts — Create an SPL token, launch a Raydium CPMM pool,
 * and optionally submit later snipe buys via a separate Jito bundle.
 *
 * Flow:
 *   Phase 1 (pre-bundle, confirmed separately):
 *     1a. Create SPL token mint
 *     1b. Mint full supply to admin wallet
 *     1c. Create on-chain Metaplex metadata atomically with the mint and supply
 *
 *   Phase 2 (signed, journaled RPC): create and confirm CPMM pool
 *   Phase 3 (optional Jito bundle): submitted buy transactions plus tip
 *
 * Pool creation is not claimed atomic with the later bundle.
 */

import {
  Connection,
  Keypair,
  PublicKey,
  VersionedTransaction,
  LAMPORTS_PER_SOL,
} from '@solana/web3.js';
import {
  createInitializeMintInstruction,
  createMintToInstruction,
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountInstruction,
  getAssociatedTokenAddressSync,
  getMinimumBalanceForRentExemptMint,
  MINT_SIZE,
} from '@solana/spl-token';
import {
  Raydium,
  TxVersion,
  CREATE_CPMM_POOL_PROGRAM,
  CREATE_CPMM_POOL_FEE_ACC,
} from '@raydium-io/raydium-sdk-v2';
import BN from 'bn.js';
import bs58 from 'bs58';
import chalk from 'chalk';
import { swapConfig } from '../swapConfig';
import { launchConfig } from './launchConfig';
import {uploadMetadataToIPFS} from './pumpfunLaunch';
import {buildAtomicSplMintWithMetadata} from './splMintWithMetadata';
import {verifyFungibleMetadataAccount} from './metaplexMetadata';
import {submitCustodyTransfer} from '../custodySettlement';
import { sendJitoBundle, BundleResult } from '../jito';
import { selectPoolLaunchRoute } from './poolRoutePolicy';
import { settleConfirmedCliLaunchFee, type ConfirmedCliLaunchFeeResult } from './confirmedCliLaunchFee';
import { prepareTradeJournal, markTradeJournal } from '../tradeJournal';
import WalletWithNumber from '../wallet';
import RaydiumSwap from '../RaydiumSwap';

// ── Types ─────────────────────────────────────────────────────────────────────
export interface RaydiumLaunchResult {
  mintAddress: string;
  mintKeypair: Keypair;
  poolId: string;
  lpMint: string;
  poolSignature: string;
  bundleResult: BundleResult;
  snipeWallets: WalletWithNumber[];
  launchFee?: ConfirmedCliLaunchFeeResult;
}

// CPMM program deployed on mainnet
// Use published program and fee account constants from the PINNED SDK.
// Previously the hardcoded fee receiver was WRONG for mainnet and would
// make pool initialization fail when the fee transfer checks its accounts.
const RAYDIUM_CPMM_PROGRAM = CREATE_CPMM_POOL_PROGRAM;
const CPMM_FEE_RECEIVER = CREATE_CPMM_POOL_FEE_ACC;

// ── Phase 1: Create the SPL token ─────────────────────────────────────────────
async function createSPLToken(
  adminKeypair: Keypair,
  connection: Connection,
  metadataUri: string,
): Promise<{ mintKeypair: Keypair; mintAddress: string; adminAta: PublicKey }> {
  const mintKeypair=Keypair.generate();
  const mintAddress=mintKeypair.publicKey.toBase58();
  const fields={name:launchConfig.TOKEN_NAME,symbol:launchConfig.TOKEN_SYMBOL,uri:metadataUri};
  const adminAta=getAssociatedTokenAddressSync(mintKeypair.publicKey,adminKeypair.publicKey);
  const tx=await buildAtomicSplMintWithMetadata(
    adminKeypair,mintKeypair,connection,
    launchConfig.TOKEN_TOTAL_SUPPLY,launchConfig.TOKEN_DECIMALS,fields,
  );
  // Stable journal reference contains the mint address for reconciliation.
  const sessionId='cli_raydium_mint_'+mintAddress;
  const signature=await submitCustodyTransfer(connection,tx,adminKeypair,[mintKeypair],{sessionId});
  const metadataPda=await verifyFungibleMetadataAccount(
    connection,mintKeypair.publicKey,adminKeypair.publicKey,fields
  );
  console.log(chalk.green('  Token minted with verifiable Metaplex metadata: '+mintAddress));
  console.log(chalk.gray('  Metadata PDA: '+metadataPda.toBase58()));
  console.log(chalk.gray('  Mint transaction: '+signature));
  return {mintKeypair,mintAddress,adminAta};
}

// ── Phase 2: Build CPMM pool creation tx (signed and sent once by RPC) ────
export async function buildCreateCpmmPoolTx(
  adminKeypair: Keypair,
  mintKeypair: Pick<Keypair,'publicKey'>,
  connection: Connection,
): Promise<{ poolCreateResult: any; poolId: string; lpMint: string }> {
  const raydium = await Raydium.load({
    owner: adminKeypair,
    connection,
    cluster: 'mainnet',
    disableFeatureCheck: true,
    disableLoadToken: true,
    blockhashCommitment: 'confirmed',
  });

  // Fetch CPMM fee configs from Raydium API
  const cpmmConfigs = await raydium.api.getCpmmConfigs();

  // Raydium's standard tier is AmmConfig index 0 (0.25%). It is NOT
  // the lowest-fee tier in mainnet's 26 active configs.
  if (!cpmmConfigs || cpmmConfigs.length === 0) {
    throw new Error('No CPMM configs returned from Raydium API');
  }
  const feeConfig = cpmmConfigs.find(c => Number(c.index) === 0);
  if (!feeConfig) throw new Error('Standard CPMM fee tier index 0 is unavailable');
  console.log(chalk.gray(`    CPMM fee config: id=${feeConfig.id}, tradeFee=${feeConfig.tradeFeeRate}, createFee=${feeConfig.createPoolFee}`));

  const decimals = launchConfig.TOKEN_DECIMALS;
  const tokenForPool = launchConfig.TOKEN_TOTAL_SUPPLY * (launchConfig.INITIAL_LIQUIDITY_TOKEN_PERCENT / 100);
  const mintAAmount = new BN(Math.floor(tokenForPool * Math.pow(10, decimals)).toString());
  const mintBAmount = new BN(Math.floor(launchConfig.INITIAL_LIQUIDITY_SOL * LAMPORTS_PER_SOL).toString());

  const pricePerToken = launchConfig.INITIAL_LIQUIDITY_SOL / tokenForPool;
  console.log(chalk.cyan(`  Pool parameters:`));
  console.log(chalk.gray(`    Token side:     ${tokenForPool.toLocaleString()} tokens (${launchConfig.INITIAL_LIQUIDITY_TOKEN_PERCENT}% of supply)`));
  console.log(chalk.gray(`    SOL side:       ${launchConfig.INITIAL_LIQUIDITY_SOL} SOL`));
  console.log(chalk.gray(`    Launch price:   ${pricePerToken.toExponential(4)} SOL/token`));

  const WSOL = new PublicKey(swapConfig.WSOL_ADDRESS);

  const poolCreateResult = await raydium.cpmm.createPool({
    programId: RAYDIUM_CPMM_PROGRAM,
    poolFeeAccount: CPMM_FEE_RECEIVER,
    mintA: {
      address: mintKeypair.publicKey.toBase58(),
      decimals,
      programId: TOKEN_PROGRAM_ID.toBase58(),
    },
    mintB: {
      address: WSOL.toBase58(),
      decimals: 9,
      programId: TOKEN_PROGRAM_ID.toBase58(),
    },
    mintAAmount,
    mintBAmount,
    startTime: new BN(0),  // immediately tradable
    feeConfig,
    associatedOnly: true,
    ownerInfo: { useSOLBalance: true },
    txVersion: TxVersion.V0,
    computeBudgetConfig: { units: 600_000, microLamports: 50_000 },
  });

  const poolId = (poolCreateResult as any).extInfo?.address?.poolId?.toBase58?.()
    || (poolCreateResult as any).address?.poolId?.toBase58?.()
    || 'unknown';
  const lpMint = (poolCreateResult as any).extInfo?.address?.lpMint?.toBase58?.()
    || (poolCreateResult as any).address?.lpMint?.toBase58?.()
    || 'unknown';

  console.log(chalk.green(`  ✓ Pool creation tx built — poolId: ${poolId}`));
  console.log(chalk.green(`    LP mint: ${lpMint}`));

  return { poolCreateResult, poolId, lpMint };
}

// ── Build snipe buy txs via RaydiumSwap ───────────────────────────────────────
// Pool must exist on-chain before this (Phase 2 confirms through RPC),
// before we attempt to build snipe transactions).
async function buildSnipeBuyTxs(
  snipeWallets: WalletWithNumber[],
  mintAddress: string,
  poolId: string,
  connection: Connection,
): Promise<import('@solana/web3.js').VersionedTransaction[]> {
  const txs: import('@solana/web3.js').VersionedTransaction[] = [];

  for (let i = 0; i < snipeWallets.length; i++) {
    const wallet = snipeWallets[i];
    const raydiumSwap = new RaydiumSwap(swapConfig.RPC_URL!, wallet.privateKey);
    raydiumSwap.connection = connection;

    // Pool is now confirmed on-chain; getPoolInfoFromRpc will succeed
    const poolInfo = { id: poolId, type: 'CPMM' as const };

    const tx = await raydiumSwap.buildTx(
      'buy',
      launchConfig.SNIPE_SOL_PER_WALLET,
      mintAddress,
      poolInfo,
      'CPMM',
      swapConfig.SLIPPAGE_PERCENT / 100,
    );
    txs.push(tx);
    console.log(chalk.green(`    ✓ Snipe buy tx #${i + 1} built (W${wallet.number}: ${launchConfig.SNIPE_SOL_PER_WALLET} SOL)`));
  }

  return txs;
}

// ── Main launch function ──────────────────────────────────────────────────────
export async function launchRaydium(
  adminWallet: WalletWithNumber,
  snipeWallets: WalletWithNumber[],
  connection: Connection,
): Promise<RaydiumLaunchResult> {
  // Fail before minting or pool creation. No fallback to sequential
  // RPC pool creation and later Jito purchases is permitted.
  const poolRoute=selectPoolLaunchRoute(snipeWallets.length);
  if('code' in poolRoute)
    throw Error(poolRoute.code+': no AMM v4/CLMM atomic launch adapter has passed validation; no mint or pool was submitted');
  const adminKeypair = Keypair.fromSecretKey(bs58.decode(adminWallet.privateKey));

  console.log(chalk.bold.white('\n╔══════════════════════════════════════════════════════════════╗'));
  console.log(chalk.bold.white('║  RAYDIUM CPMM — MINT + RPC POOL + LATER JITO BUYS           ║'));
  console.log(chalk.bold.white('╚══════════════════════════════════════════════════════════════╝\n'));

  // ── DRY RUN interception ────────────────────────────────────────────────
  if (swapConfig.DRY_RUN) {
    console.log(chalk.gray('[DRY-RUN] Simulating Raydium CPMM launch — no real transactions'));
    const fakeMintKeypair = Keypair.generate();
    const fakeMintAddress = fakeMintKeypair.publicKey.toBase58();
    const fakePoolId = Keypair.generate().publicKey.toBase58();
    const fakeLpMint = Keypair.generate().publicKey.toBase58();

    const tokenForPool = launchConfig.TOKEN_TOTAL_SUPPLY * (launchConfig.INITIAL_LIQUIDITY_TOKEN_PERCENT / 100);
    const pricePerToken = launchConfig.INITIAL_LIQUIDITY_SOL / tokenForPool;

    console.log(chalk.green(`  [DRY-RUN] Token:       ${launchConfig.TOKEN_NAME} (${launchConfig.TOKEN_SYMBOL})`));
    console.log(chalk.green(`  [DRY-RUN] Mint:        ${fakeMintAddress}`));
    console.log(chalk.green(`  [DRY-RUN] Supply:      ${launchConfig.TOKEN_TOTAL_SUPPLY.toLocaleString()}`));
    console.log(chalk.green(`  [DRY-RUN] Pool:        ${fakePoolId}`));
    console.log(chalk.green(`  [DRY-RUN] LP mint:     ${fakeLpMint}`));
    console.log(chalk.green(`  [DRY-RUN] Liquidity:   ${tokenForPool.toLocaleString()} tokens + ${launchConfig.INITIAL_LIQUIDITY_SOL} SOL`));
    console.log(chalk.green(`  [DRY-RUN] Price:       ${pricePerToken.toExponential(4)} SOL/token`));
    console.log(chalk.green(`  [DRY-RUN] Snipe:       ${snipeWallets.length} × ${launchConfig.SNIPE_SOL_PER_WALLET} SOL`));
    console.log(chalk.green(`  [DRY-RUN] Status:      landed (simulated)`));

    return {
      mintAddress: fakeMintAddress,
      mintKeypair: fakeMintKeypair,
      poolId: fakePoolId,
      lpMint: fakeLpMint,
      // Never present an invented on-chain signature for a simulated pool.
      poolSignature: 'DRY_RUN_NO_BROADCAST',
      bundleResult: { bundleId: `DRY_RAYDIUM_${Date.now().toString(36)}`, status: 'landed' },
      snipeWallets,
    };
  }

  // Fail BEFORE minting any token or charging the launch-platform fee
  // if this mainnet wallet cannot cover the real Raydium CPMM creation
  // fee (0.15 SOL), account rents and the requested seed liquidity.
  const quoteSol=launchConfig.INITIAL_LIQUIDITY_SOL;
  const tokenShare=launchConfig.INITIAL_LIQUIDITY_TOKEN_PERCENT;
  if(!Number.isFinite(quoteSol)||quoteSol<=0||
     !Number.isFinite(tokenShare)||tokenShare<=0||tokenShare>100)
    throw Error('CPMM_LAUNCH_INVALID_LIQUIDITY_PARAMETERS');
  const mintRent=await getMinimumBalanceForRentExemptMint(connection);
  const metadataRentReserve=await connection.getMinimumBalanceForRentExemption(1000);
  const platformFee=Math.ceil(Math.max(0,swapConfig.LAUNCH_PLATFORM_FEE_SOL)*LAMPORTS_PER_SOL);
  const requiredLamports=Math.floor(quoteSol*LAMPORTS_PER_SOL)+
    150_000_000+50_000_000+ // Raydium creation fee plus pool/vault rent reserve
    mintRent+metadataRentReserve+platformFee+
    (snipeWallets.length>0?launchConfig.LAUNCH_TIP_LAMPORTS:0)+
    30_000_000; // priority fees, token ATA, fee and gas headroom
  if(!Number.isSafeInteger(requiredLamports))
    throw Error('CPMM_LAUNCH_INVALID_BUDGET');
  const adminBalance=await connection.getBalance(adminKeypair.publicKey,'confirmed');
  if(adminBalance<requiredLamports)
    throw Error('CPMM_LAUNCH_INSUFFICIENT_SOL_NO_BROADCAST: required='+
      (requiredLamports/LAMPORTS_PER_SOL).toFixed(6)+' available='+
      (adminBalance/LAMPORTS_PER_SOL).toFixed(6)+
      '; includes 0.15 SOL nonrefundable Raydium creation fee and account rent');

  // ── Phase 1: Create SPL token (confirmed separately) ────────────────────
  console.log(chalk.cyan('\n  Phase 1/3: Creating SPL token...'));
  const metadataUri=await uploadMetadataToIPFS();
  const { mintKeypair, mintAddress, adminAta } = await createSPLToken(adminKeypair, connection, metadataUri);

  // ── Phase 2: Submit pool creation tx and wait for confirmation ──────────
  // The pool must exist on-chain before we can build snipe transactions.
  // Doing this separately (vs bundling with snipes) ensures the pool state
  // is queryable when we call buildTx() for the snipe buys.
  console.log(chalk.cyan('\n  Phase 2/3: Creating CPMM pool (confirming on-chain)...'));
  const { poolCreateResult, poolId, lpMint } = await buildCreateCpmmPoolTx(
    adminKeypair, mintKeypair, connection,
  );

  // Raydium builds the V0 transaction but does not guarantee all required
  // signatures have been attached. Sign the fee payer and SDK signers.
  // Do not associate a signed tx with a newly fetched confirmation blockhash:
  // that blockhash may belong to an entirely different transaction.
  const poolTx = (poolCreateResult as any).transaction as import('@solana/web3.js').VersionedTransaction;
  if (!(poolTx instanceof VersionedTransaction)) {
    throw new Error('Raydium SDK did not return V0 CPMM creation transaction');
  }
  if (!poolTx.message.staticAccountKeys[0]?.equals(adminKeypair.publicKey)) {
    throw new Error('CPMM_CREATE_UNEXPECTED_FEE_PAYER');
  }
  const extra: Keypair[] = Array.isArray((poolCreateResult as any).signers)
    ? (poolCreateResult as any).signers
    : [];
  poolTx.sign([adminKeypair, ...extra.filter(kp => !kp.publicKey.equals(adminKeypair.publicKey))]);
  if (poolTx.signatures.length !== poolTx.message.header.numRequiredSignatures ||
      poolTx.signatures.some(sig=>sig.every(byte=>byte===0))) {
    throw new Error('CPMM_CREATE_MISSING_REQUIRED_SIGNATURE');
  }
  const poolTxSig = bs58.encode(Buffer.from(poolTx.signatures[0]));
  // Persist signed transaction identity BEFORE its only RPC broadcast.
  prepareTradeJournal(poolTx,poolTxSig,'pool-create');
  let ack: string|undefined;
  try {
    ack = await connection.sendTransaction(poolTx,{
      skipPreflight:false,preflightCommitment:'confirmed',maxRetries:12,
    });
    if(ack!==poolTxSig)throw Error('CPMM_CREATE_RPC_SIGNATURE_MISMATCH');
    markTradeJournal(poolTxSig,'submitted',undefined,'Pool creation submitted');
  }catch(error:any){
    markTradeJournal(poolTxSig,'unknown',undefined,
      'RPC submission unknown; reconcile signed pool receipt');
    throw Error('CPMM_CREATE_SUBMISSION_OUTCOME_UNKNOWN '+poolTxSig+
      '; reconcile original signature and pool ID, do not retry');
  }
  console.log(chalk.gray(`  Waiting for signed pool creation receipt: ${poolTxSig}`));
  let landed=false;
  for(let attempt=0;attempt<40;attempt++){
    const status=await connection.getSignatureStatus(poolTxSig,{
      searchTransactionHistory:true,
    });
    if(status.value?.err){
      markTradeJournal(poolTxSig,'failed',undefined,JSON.stringify(status.value.err));
      throw Error('CPMM_CREATE_ONCHAIN_FAILED '+poolTxSig);
    }
    if(status.value?.confirmationStatus==='confirmed' ||
       status.value?.confirmationStatus==='finalized'){
      markTradeJournal(poolTxSig,'confirmed',undefined,
        'Signed pool creation receipt verified',status.value.slot);
      landed=true;break;
    }
    if(attempt<39)await new Promise(r=>setTimeout(r,1300));
  }
  if(!landed){
    markTradeJournal(poolTxSig,'unknown',undefined,'Receipt unavailable, no resend');
    throw Error('CPMM_CREATE_OUTCOME_UNKNOWN '+poolTxSig+'; reconcile before any new launch');
  }
  const createdPool=await connection.getAccountInfo(new PublicKey(poolId),'confirmed');
  if(!createdPool?.owner.equals(RAYDIUM_CPMM_PROGRAM))
    throw Error('CPMM_CREATE_POOL_ACCOUNT_UNVERIFIED '+poolId);
  console.log(chalk.green(`  ✓ Pool confirmed: ${poolId}`));

  // ── Phase 3: Build snipe buys and send as a separate Jito bundle ────────
  // Pool is now confirmed — getPoolInfoFromRpc() will succeed.
  console.log(chalk.cyan('\n  Phase 3/3: Building snipe txs + sending Jito bundle...'));

  let snipeTxs: import('@solana/web3.js').VersionedTransaction[] = [];
  let optionalBuildUnresolved=false;
  if (snipeWallets.length > 0 && poolId !== 'unknown') {
    try {
      // Optional transaction preparation is not part of the already-confirmed
      // pool settlement. A builder/RPC failure must preserve the pool result.
      await new Promise(r => setTimeout(r, 3000));
      snipeTxs = await buildSnipeBuyTxs(snipeWallets, mintAddress, poolId, connection);
    }catch {
      optionalBuildUnresolved=true;
      console.log(chalk.yellow('  Optional bundle could not be prepared; confirmed pool identity retained.'));
    }
  }

  let bundleResult: BundleResult;
  if(optionalBuildUnresolved) {
    bundleResult={bundleId:'OPTIONAL_BUILD_UNAVAILABLE',status:'invalid'};
  } else if (snipeTxs.length > 0) {
    try {
      if (snipeTxs.length > 4) {
        throw new Error('Optional bundle exceeds the 4-transaction limit');
      }
      console.log(chalk.cyan('  Submitting optional signed Jito bundle...'));
      bundleResult = await sendJitoBundle(
        snipeTxs, connection, adminKeypair, launchConfig.LAUNCH_TIP_LAMPORTS
      );
    } catch(error:any) {
      // Pool creation was ALREADY verified on chain. Keep its mint, pool,
      // LP mint and original pool signature available for recovery; do not
      // mark the optional Jito bundle landed or retry its signed components.
      bundleResult = {bundleId:'RECONCILE_ORIGINAL_SIGNED_BUNDLE',status:'timeout'};
      console.log(chalk.yellow('  Optional bundle outcome unresolved; retain and reconcile the original Jito trade journal.'));
    }
  } else {
    bundleResult = { bundleId: `NO_SNIPE_${Date.now().toString(36)}`, status: 'landed' };
  }

  // Pool creation is independently confirmed on chain above. A launch fee
  // must never precede that receipt. Journal it with the same CLI session;
  // uncertain payments are never retried from this invocation.
  const launchFee=await settleConfirmedCliLaunchFee(
    connection,adminKeypair,process.env.BOT_SESSION_ID||'cli_raydium_'+mintAddress,
  );
  if(launchFee.status==='requires-reconciliation')
    console.log(chalk.yellow('  Platform fee unresolved: '+launchFee.note));

  // ── Report result ───────────────────────────────────────────────────────
  const poolLanded = true; // pool was confirmed above
  if (poolLanded) {
    console.log(chalk.bold.green('\n  ✓ RAYDIUM CPMM POOL LAUNCHED'));
    console.log(chalk.green(`    Pool tx:  ${poolTxSig}`));
    console.log(chalk.green(`    Mint:     ${mintAddress}`));
    console.log(chalk.green(`    Pool ID:  ${poolId}`));
    console.log(chalk.green(`    LP Mint:  ${lpMint}`));
    console.log(chalk.green(`    Token:    ${launchConfig.TOKEN_NAME} (${launchConfig.TOKEN_SYMBOL})`));
    if (snipeTxs.length > 0) {
      console.log(chalk.green(`    Snipe:    ${bundleResult.status === 'landed' ? '✓ landed' : '✗ ' + bundleResult.status} | ${snipeWallets.length} wallets × ${launchConfig.SNIPE_SOL_PER_WALLET} SOL`));
    }
  }

  return {
    mintAddress,
    mintKeypair,
    poolId,
    lpMint,
    poolSignature:poolTxSig,
    bundleResult,
    snipeWallets,
    launchFee,
  };
}

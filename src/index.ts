import {launchPlatformFeeSol} from './launch/launchPricing';
import * as fs from 'fs';
import * as path from 'path';
import { Connection, PublicKey } from '@solana/web3.js';
import chalk from 'chalk';
import promptSync from 'prompt-sync';
import { closeTokenAccountsAndSendBalance } from './addedOptions';
import { getPoolInfoForToken, selectVerifiedDexTokenMetadata } from './pool-keys';
import { discoverStandaloneSpotRoutes } from './spotRouteDiscovery';
import { JUPITER_SOL_MINT } from './jupiterQuote';
import { swapConfig } from './swapConfig';
import { reconcileCustodyJournal } from './custodyJournal';
import { reconcileTradeJournal } from './tradeJournal';
import { journalSessionIds } from './sessionIdentity';
import { requireResolvedForwardWallets } from './authorizedSpotForward';
import { acquireRecoveryPidFence } from './recoveryFence';
import RaydiumSwap, { createConnection } from './RaydiumSwap';
import {
  formatTimestampToEST,
  distributeSol,
  loadSession,
  loadSessionForRecovery,
  getSolBalance,
  distributeTokens,
  saveSession,
  appendWalletsToSession,
  createWalletWithNumber
} from './utility';
import { dynamicTrade } from './dynamicTrade';
import axios from 'axios';
import { getTokenBalance, stopListeningForPauseCommand } from './startTrading';
import WalletWithNumber from './wallet';
import { runWithAutoRestart as runWithAutoRestartGeneric } from './restartRunner';
import {
  launchConfig,
  validateLaunchConfig,
  launchPumpfun,
  launchRaydium,
  runPostLaunch,
  getTokenHolders,
  freezeAccount,
  thawAccount,
  freezeAllHolders,
  thawAllHolders,
  freezeByThreshold,
  filterWhales,
  printHolderTable,
  monitorAndFreeze,
} from './launch';
import { installShutdownHandlers, finishGracefulShutdown } from './shutdown';
import { alertCrash, alertShutdown } from './alerts';
import { closeLogStream } from './logger';

const prompt = promptSync();
const { SESSION_DIR, RPC_URL } = swapConfig;

let connection: Connection;
let raydiumSwap: RaydiumSwap;
let adminWallet: WalletWithNumber | undefined;
let tradingWallets: WalletWithNumber[] = [];
let tokenAddress: string = '';
let tokenName: string = '';
let tokenSymbol: string = '';
let poolKeys: any = null;  // Cache for pool keys
let sessionTimestamp: string;

interface SessionData {
  admin: {
    number: number;
    privateKey: string;
  };
  wallets: Array<{
    number: number;
    privateKey: string;
    generationTimestamp?: string; // Add generationTimestamp to the interface
  }>;
  tokenAddress: string;
  poolKeys: any;
  tokenName: string;
  timestamp: string;
}


const log = (message: string, color: string = 'white') => console.log(chalk[color](message));

// Initialize connection — probes primary then fallbacks in order
async function getProvider(): Promise<Connection> {
  connection = await createConnection();
  log(`Connected to provider`);
  return connection;
}

// Get Dexscreener data
async function getDexscreenerData(tokenAddress: string): Promise<any> {
  try {
    const response = await axios.get(`https://api.dexscreener.com/latest/dex/tokens/${tokenAddress}`);
    return response.data;
  } catch (error) {
    log(`Failed to fetch token data from Dexscreener: ${error.message}`, 'red');
    return null;
  }
}

// Verify a token mint exists on-chain (works for any SPL token, including fresh pump.fun launches)
async function verifyMintOnChain(mintAddress: string): Promise<boolean> {
  try {
    const pubkey = new PublicKey(mintAddress);
    const info = await connection.getAccountInfo(pubkey);
    // SPL Token mint accounts are owned by the Token Program
    // SPL Token Program (legacy) or Token-2022 Program
    const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
    const TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
    if (info && (info.owner.toBase58() === TOKEN_PROGRAM || info.owner.toBase58() === TOKEN_2022_PROGRAM)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

// ── Auto-restart wrapper ───────────────────────────────────────────────────────
// If dynamicTrade() throws (RPC outage, unhandled chain error, etc.), the bot
// automatically retries up to MAX_AUTO_RESTARTS times with an increasing cooldown.
// The globalTradingFlag is created fresh each attempt so state doesn't bleed over.
const MAX_AUTO_RESTARTS = 3;
const AUTO_RESTART_COOLDOWN_MS = 10_000;

async function runWithAutoRestart(
  admin: WalletWithNumber,
  wallets: WalletWithNumber[],
  token: string,
  strategy: string,
  conn: Connection,
  timestamp: string,
  name: string,
  sessionFileName?: string
): Promise<void> {
  // Reconstruct durable receipts for THIS session before accepting any
  // restart; stale wallet balances are not proof that a trade never landed.
  const journalIds = journalSessionIds(sessionFileName);
  process.env.BOT_SESSION_ID = journalIds[0];
  // A Jupiter wallet lock is independent of generic chain signature finality.
  // Refuse a resumed CLI session until the original authorized spot receipt
  // and its balance/instruction policy are independently reconciled.
  requireResolvedForwardWallets([
    admin.publicKey,
    ...wallets.map(wallet=>wallet.publicKey),
  ],SESSION_DIR);
  for (const journalId of journalIds) {
    const custodyReceipts = await reconcileCustodyJournal(conn,journalId);
    const tradeReceipts = await reconcileTradeJournal(conn,journalId);
    if (custodyReceipts.unresolved > 0 || custodyReceipts.failed > 0 ||
        tradeReceipts.unresolved > 0 || tradeReceipts.failed > 0) {
      throw new Error('CLI restart blocked: unresolved custody/trade receipts for ' +
        journalId + '. Reconcile signatures and balances before trading');
    }
  }
  await runWithAutoRestartGeneric({
    initialState: {
      admin,
      wallets,
      token,
      strategy,
      conn,
      timestamp,
      name,
      sessionFileName,
    },
    maxAttempts: MAX_AUTO_RESTARTS,
    cooldownBaseMs: AUTO_RESTART_COOLDOWN_MS,
    log,
    reloadState: async () => {
      if (!sessionFileName) return undefined;
      const reloaded = await loadSession(sessionFileName);
      if (!reloaded) return undefined;
      return {
        admin: createWalletWithNumber(reloaded.admin.privateKey, reloaded.admin.number),
        wallets: reloaded.wallets.map(wallet => createWalletWithNumber(wallet.privateKey, wallet.number)),
        token: reloaded.tokenAddress,
        strategy,
        conn,
        timestamp: reloaded.timestamp,
        name: reloaded.tokenName,
        sessionFileName,
      };
    },
    run: async (state, flag) => {
      await dynamicTrade(state.admin, state.wallets, state.token, state.strategy, state.conn, state.timestamp, state.name, flag, 1, state.sessionFileName);
    },
  });
}

async function main() {
  try {
    // ── Install graceful shutdown handlers ──────────────────────────────────
    installShutdownHandlers();

    log('Initializing provider...', 'cyanBright');
    connection = await getProvider();
    log('Provider initialized.', 'cyanBright');

    await fs.promises.mkdir(SESSION_DIR, { recursive: true });

    console.log(chalk.blueBright('Choose option:\n' +
      chalk.white('[1] Start a new session\n') +
      chalk.white('[2] Restart session from a specific point\n') +
      chalk.white('[3] Launch a new token\n') +
      chalk.white('[4] Freeze / Thaw token accounts')));
    let sessionOpt = parseInt(prompt('Choose Number: '), 10);

    let currentSessionFileName: string | undefined;

    if (sessionOpt === 1) {
      console.log(chalk.blueBright('Enter token address:'));
      tokenAddress = prompt('Token address: ');

      // Validate the requested on-chain SPL mint; DexScreener is metadata only.
      // Fresh Jupiter-routed markets may have no DexScreener or Raydium pool ID.
      const mintExists = await verifyMintOnChain(tokenAddress);
      if (!mintExists) {
        log('Token mint not verified on-chain. Check the address and try again.', 'red');
        return;
      }
      const tokenData = await getDexscreenerData(tokenAddress);
      const verifiedMetadata = selectVerifiedDexTokenMetadata(tokenData?.pairs, tokenAddress);
      const hasDexscreenerData = !!verifiedMetadata;
      const pair = verifiedMetadata && Array.isArray(tokenData?.pairs)
        ? tokenData.pairs.find((candidate: any) =>
            candidate.chainId === 'solana' &&
            candidate.baseToken?.address === tokenAddress &&
            candidate.baseToken.name === verifiedMetadata.name &&
            candidate.baseToken.symbol === verifiedMetadata.symbol)
        : null;
      if (verifiedMetadata) {
        tokenName = verifiedMetadata.name;
        tokenSymbol = verifiedMetadata.symbol;
        log(`Token Confirmed: ${tokenName} (${tokenSymbol})`, 'green');
      } else {
        log('Mint confirmed on-chain; external token metadata not indexed yet.', 'yellow');
        tokenName = prompt('Enter token name: ');
        tokenSymbol = prompt('Enter token symbol: ');
      }

      {
        const now = new Date();
        sessionTimestamp = now.toISOString();

        // Discover Raydium/Pump markets AND Jupiter-aggregated routes. This is
        // quote-only: no signer, seed buy, or signed transaction at startup.
        // The actual spot execution engine re-quotes and verifies a supported
        // executable route for each trade; a quote is not execution approval.
        try {
          log('Checking direct DEX pools and Jupiter market routes...', 'yellow');
          poolKeys = null;
          const routes = await discoverStandaloneSpotRoutes({
            inputMint: JUPITER_SOL_MINT, outputMint: tokenAddress,
            amountBaseUnits: '1000000',
          }, {
            findDirectPool: async mint => {
              const direct = await getPoolInfoForToken(mint);
              poolKeys = direct;
              return direct;
            },
          });
          if (routes.directCandidate) {
            log(`Direct market discovered: ${routes.directCandidate.venue} (${routes.directCandidate.poolType})`, 'green');
          }
          if (routes.jupiterCandidate) {
            const quote = routes.jupiterCandidate.quote;
            const venues = quote.venues.length ? quote.venues.join(', ') : quote.router;
            log(`Jupiter route discovered (quote only): ${venues}; router ${quote.router}`, 'green');
          }
          if (!routes.directCandidate && !routes.jupiterCandidate) {
            log('No verified SOL-quoted direct pool or Jupiter quote available. No session started.', 'red');
            return;
          }
          // Jupiter-only markets intentionally retain a NULL legacy poolKeys.
          // Never fabricate an AMM/CPMM address from an aggregator quote.
        } catch (error: any) {
          log(`Market discovery failed: ${error?.message || 'unknown read-only error'}`, 'red');
          return;
        }

        // Save session immediately after token discovery with placeholder values
        currentSessionFileName = `${tokenName}_${formatTimestampToEST(new Date(sessionTimestamp))}_session.json`;
        log(`Saving session to file: ${currentSessionFileName}`, 'cyanBright');

        const initialSessionData = {
          admin: {
            number: 'to be created',
            privateKey: 'to be created'
          },
          wallets: [],
          tokenAddress,
          poolKeys,
          tokenName,
          timestamp: formatTimestampToEST(new Date(sessionTimestamp))
        };

        try {
          fs.writeFileSync(path.join(SESSION_DIR, currentSessionFileName), JSON.stringify(initialSessionData, null, 2));
          log('Session saved successfully', 'green');
        } catch (error) {
          log('Failed to save initial session', 'red');
          return;
        }

        if (hasDexscreenerData && pair) {
          console.log(chalk.blueBright('Would you like to view additional token information?'));
          console.log(chalk.green('[1] Yes'));
          console.log(chalk.red('[2] No'));
          const viewInfo = prompt('').toLowerCase();
          if (viewInfo === '1') {    
            console.log(chalk.cyanBright(`Price: ${pair.priceUsd} USD`));
            console.log(chalk.cyanBright(`24h Volume: ${pair.volume.h24}`));
            console.log(chalk.cyanBright(`24h Price Change: ${pair.priceChange.h24}%`));
            console.log(chalk.cyanBright(`24h Buys: ${pair.txns.h24.buys}`));
            console.log(chalk.cyanBright(`24h Sells: ${pair.txns.h24.sells}`));
          }
        }

        console.log(chalk.blueBright('Would you like to import an admin wallet?'));
        console.log(chalk.green('[1] Yes'));
        console.log(chalk.red('[2] No'));
        const importAdmin = prompt('').toLowerCase();
        if (importAdmin === '1') {    
          const adminPrivateKey = prompt('Enter admin wallet private key: ');
          adminWallet = createWalletWithNumber(adminPrivateKey, 0);
          log(`Admin wallet imported\nPublic Key: ${adminWallet.publicKey}`, 'white');
        log('Wallet private key stored in encrypted session recovery; never print secrets to process logs.', 'yellow');

          log(`Updating session file with admin wallet details: ${currentSessionFileName}`, 'cyanBright');
          if (!await saveSession(adminWallet, [], SESSION_DIR, tokenName, sessionTimestamp, tokenAddress, poolKeys, currentSessionFileName)) {
            log('Error updating session with admin wallet. Exiting...', 'red');
            return;
          }
          log('Session updated successfully', 'green');

          log('Deposit funds to the admin wallet and press enter...', 'blueBright');
          prompt('');

          const solBalance = await getSolBalance(adminWallet, connection);
          log(`Deposit Successful\nAdmin Wallet SOL: ${solBalance.toFixed(6)}, Tokens: 0`, 'yellow');
        } else {
          log('Creating admin wallet...', 'cyanBright');
          adminWallet = new WalletWithNumber();
          log(`Admin wallet generated\nPublic Key: ${adminWallet.publicKey}`, 'white');
        log('Wallet private key stored in encrypted session recovery; never print secrets to process logs.', 'yellow');

          log(`Updating session file with admin wallet details: ${currentSessionFileName}`, 'cyanBright');
          if (!await saveSession(adminWallet, [], SESSION_DIR, tokenName, sessionTimestamp, tokenAddress, poolKeys, currentSessionFileName)) {
            log('Error updating session with admin wallet. Exiting...', 'red');
            return;
          }
          log('Session updated successfully', 'green');

          log('Deposit funds to the admin wallet and press enter...', 'blueBright');
          prompt('');

          const solBalance = await getSolBalance(adminWallet, connection);
          log(`Deposit Successful\nAdmin Wallet SOL: ${solBalance.toFixed(6)}, Tokens: 0`, 'yellow');
        }

        console.log(chalk.blueBright('How many wallets do you want to create?'));
        const numWallets = parseInt(prompt('Number of wallets: '), 10);

        const solToSend = parseFloat(prompt('Enter amount in SOL: '));

        // Ensure solToSend is correctly dispersed
        const newWallets = Array.from({ length: numWallets }, () => new WalletWithNumber());
        tradingWallets = newWallets;

        log(`Generated ${numWallets} wallets.`, 'magentaBright');

        log(`Saving session after wallet generation to file: ${currentSessionFileName}`, 'blueBright');
        if (!await appendWalletsToSession(tradingWallets, path.join(SESSION_DIR, currentSessionFileName))) {
          log('Error saving session after wallet generation. Exiting...', 'red');
          return;
        }

        const amountToDisperse = solToSend; // Correctly assign total amount to disperse
        log(`Dispersing ${amountToDisperse.toFixed(6)} SOL to ${numWallets} wallets...`, 'yellow');
        const { successWallets } = await distributeSol(adminWallet, tradingWallets, amountToDisperse, connection);
        tradingWallets = successWallets;

        log(`Successfully loaded ${successWallets.length} wallets.`, 'green');

        const adminWalletKey = process.env.ADMIN_WALLET_PRIVATE_KEY;
        const adminTokenBalance = await getTokenBalance(new RaydiumSwap(swapConfig.RPC_URL, adminWallet.privateKey), tokenAddress);

        if (adminTokenBalance > 0) {
          console.log(chalk.blueBright(`Do you want to transfer ${tokenSymbol} to the wallets?`));
          console.log(chalk.white('[1] Yes\n[2] No'));
          const transferTokensOpt = parseInt(prompt('Choose Number: '), 10);
          if (transferTokensOpt === 1) {
            const amountPerWallet = adminTokenBalance / tradingWallets.length;
            for (const wallet of tradingWallets) {
              await distributeTokens(adminWallet, new PublicKey(adminWallet.publicKey), [wallet], new PublicKey(tokenAddress), amountPerWallet, 9, connection);
            }
            log('Tokens transferred to wallets', 'green');
          }
        } else {
          log('Admin wallet has 0 tokens', 'yellow');
        }        

        console.log(chalk.blueBright('Choose trading strategy:\n' +
          chalk.white('[1] Holders + Makers + Volume\n') +
          chalk.white('[2] Makers + Volume\n') +
          chalk.white('[3] Volume Only')));
            const tradeStrategyOpt = parseInt(prompt('Choose Number: '), 10);

        const tradeStrategy = tradeStrategyOpt === 1 ? 'INCREASE_HOLDERS' : tradeStrategyOpt === 2 ? 'INCREASE_MAKERS_VOLUME' : 'INCREASE_VOLUME_ONLY';

        log('Trading initiated .....', 'cyanBright');

        await runWithAutoRestart(adminWallet, tradingWallets, tokenAddress, tradeStrategy, connection, sessionTimestamp, tokenName, currentSessionFileName);
      }
    } else if (sessionOpt === 2) {
      const sessionFiles = fs.readdirSync(SESSION_DIR).filter(file => file.endsWith('_session.json'));
      if (sessionFiles.length === 0) {
        log('No session files found.', 'red');
        return;
      }

      console.log(chalk.blueBright('Select a session file to restart:'));
      sessionFiles.forEach((file, index) => {
        console.log(chalk.white(`[${index + 1}] ${file}`));
      });

      const fileOpt = parseInt(prompt('Choose Number: '), 10);
      const selectedFile = sessionFiles[fileOpt - 1];

      if (!selectedFile) throw new Error('Invalid session selection');
      console.log(chalk.blueBright('Select a point to restart or recover:'));
      console.log(chalk.white('[1] After token discovery\n[2] After admin wallet creation\n[3] After wallet generation\n[4] After wallet funding\n[5] Token transfer to wallets\n[6] Recover all archived/active wallet assets'));
      const restartOpt = parseInt(prompt('Choose Number: '), 10);

      if (restartOpt === 6) {
        // Never load a stopped/interrupted generation through the regular
        // trading restart loader: it deliberately rejects partial rotations.
        const journalIds = journalSessionIds(selectedFile);
        const custodySessionId = journalIds[0];
        const releaseFence = acquireRecoveryPidFence(SESSION_DIR, custodySessionId);
        try {
        const recovery = await loadSessionForRecovery(selectedFile);
        // Explicit custody recovery is also a signed-wallet operation. Never
        // sweep a wallet with an unknown Jupiter spot trade still in flight.
        requireResolvedForwardWallets([
          recovery.admin.publicKey,
          ...recovery.wallets.map(wallet=>wallet.publicKey),
        ],SESSION_DIR);
        process.env.BOT_SESSION_ID = custodySessionId;
        for (const journalId of journalIds) {
          const custody = await reconcileCustodyJournal(connection, journalId);
          const trades = await reconcileTradeJournal(connection, journalId);
          if (custody.unresolved > 0 || trades.unresolved > 0) {
            throw new Error('CUSTODY_RECOVERY_UNRESOLVED_RECEIPTS: ' + journalId +
              ' has unknown signatures; inspect original transactions before any new transfer');
          }
          if (custody.failed > 0 || trades.failed > 0) {
            console.log(chalk.yellow('[Recovery] ' + journalId +
              ' has confirmed failed receipts; do not resend old transactions. Read balances afresh.'));
          }
        }
        console.log(chalk.cyan('[Recovery] Loaded ' + recovery.wallets.length +
          ' unique active/archived/holder wallets; rotation=' + (recovery.rotationStage??'none')));
        await closeTokenAccountsAndSendBalance(recovery.admin,recovery.wallets,'',connection);
        console.log(chalk.green('Recovered all enumerated wallets without burning tokens.'));
        } finally {
          releaseFence();
        }
        return;
      }

      // Ordinary trading restart still refuses interrupted rotations.
      const sessionData = await loadSession(selectedFile) as SessionData | null;
      if (!sessionData) throw new Error('Session restart could not load wallet keys');
      adminWallet = createWalletWithNumber(sessionData.admin.privateKey,sessionData.admin.number);
      tradingWallets = sessionData.wallets.map(wallet =>
        createWalletWithNumber(wallet.privateKey,wallet.number)
      );
      tokenAddress = sessionData.tokenAddress;
      tokenName = sessionData.tokenName;
      poolKeys = sessionData.poolKeys;
      sessionTimestamp = sessionData.timestamp;
      currentSessionFileName = selectedFile;

      if (restartOpt === 1) {
        log('Creating admin wallet...', 'cyanBright');
        adminWallet = new WalletWithNumber();
        log(`Admin wallet generated\nPublic Key: ${adminWallet.publicKey}`, 'white');
        log('Wallet private key stored in encrypted session recovery; never print secrets to process logs.', 'yellow');

        log(`Updating session file with admin wallet details: ${currentSessionFileName}`, 'cyanBright');
        if (!await saveSession(adminWallet, [], SESSION_DIR, tokenName, sessionTimestamp, tokenAddress, poolKeys, currentSessionFileName)) {
          log('Error updating session with admin wallet. Exiting...', 'red');
          return;
        }
        log('Session updated successfully', 'green');

        log('Deposit funds to the admin wallet and press enter...', 'blueBright');
        prompt('');

        const solBalance = await getSolBalance(adminWallet, connection);
        log(`Deposit Successful\nAdmin Wallet SOL: ${solBalance.toFixed(6)}, Tokens: 0`, 'yellow');
      }

      if (restartOpt === 2) {
        log('Deposit funds to the admin wallet and press enter...', 'blueBright');
        prompt('');
        const solBalance = await getSolBalance(adminWallet, connection);
        log(`Deposit Successful\nAdmin Wallet SOL: ${solBalance.toFixed(6)}, Tokens: 0`, 'yellow');

        console.log(chalk.blueBright('How many wallets do you want to create?'));
        const numWallets = parseInt(prompt('Number of wallets: '), 10);
        const solToSend = parseFloat(prompt('Enter amount in SOL: '));

        const newWallets = Array.from({ length: numWallets }, () => new WalletWithNumber());
        tradingWallets = newWallets;

        log(`Generated ${numWallets} wallets.`, 'yellow');

        log(`Saving session after wallet generation to file: ${currentSessionFileName}`, 'magenta');
        if (!await appendWalletsToSession(tradingWallets, path.join(SESSION_DIR, currentSessionFileName))) {
          log('Error saving session after wallet generation. Exiting...', 'red');
          return;
        }

        const amountToDisperse = solToSend;
        log(`Dispersing ${amountToDisperse.toFixed(6)} SOL to ${numWallets} wallets...`, 'cyanBright');
        const { successWallets } = await distributeSol(adminWallet, tradingWallets, amountToDisperse, connection);
        tradingWallets = successWallets;

        log(`Successfully loaded ${successWallets.length} wallets.`, 'green');
      }

      if (restartOpt === 3) {
        console.log(chalk.blueBright('How much SOL do you want to send?'));
        const solToSend = parseFloat(prompt('Enter amount in SOL: '));

        const amountToDisperse = solToSend / tradingWallets.length;
        log(`Dispersing ${amountToDisperse.toFixed(6)} SOL to ${tradingWallets.length} wallets...`, 'cyanBright');
        const { successWallets } = await distributeSol(adminWallet, tradingWallets, solToSend, connection);
        tradingWallets = successWallets;

        log(`Successfully loaded ${successWallets.length} wallets.`, 'green');
      }

      if (restartOpt === 4) {
        try {
          const adminWalletKey = process.env.ADMIN_WALLET_PRIVATE_KEY;
          const adminTokenBalance = await getTokenBalance(new RaydiumSwap(swapConfig.RPC_URL, adminWalletKey), tokenAddress);
          const adminSolBalance = await getSolBalance(adminWallet, connection);
          console.log(chalk.greenBright(`Admin Wallet SOL: ${chalk.white(adminSolBalance.toFixed(6))}, ${tokenName}: ${chalk.white(adminTokenBalance)}`));

          for (const wallet of tradingWallets) {
            const walletRaydiumSwap = new RaydiumSwap(swapConfig.RPC_URL, wallet.privateKey);
            const walletSolBalance = await getSolBalance(wallet, connection);
            const walletTokenBalance = await getTokenBalance(walletRaydiumSwap, tokenAddress);
            console.log(chalk.greenBright(`Trading Wallet (${chalk.cyan(wallet.number)}) SOL: ${chalk.white(walletSolBalance.toFixed(6))}, ${tokenName}: ${chalk.white(walletTokenBalance)}`));
          }

          console.log(chalk.blueBright('Choose trading strategy:\n' +
            chalk.white('[1] Holders + Makers + Volume\n') +
            chalk.white('[2] Makers + Volume\n') +
            chalk.white('[3] Volume Only')));
                const tradeStrategyOpt = parseInt(prompt('Choose Number: '), 10);
          const tradeStrategy = tradeStrategyOpt === 1 ? 'INCREASE_HOLDERS' : tradeStrategyOpt === 2 ? 'INCREASE_MAKERS_VOLUME' : 'INCREASE_VOLUME_ONLY';

          await runWithAutoRestart(adminWallet, tradingWallets, tokenAddress, tradeStrategy, connection, sessionTimestamp, tokenName, currentSessionFileName);
        } catch (error) {
          log(`Error in restart point 4: ${error.message}`, 'red');
          return;
        }
      }

      if (restartOpt === 5) {
        try {
          const adminWalletKey = process.env.ADMIN_WALLET_PRIVATE_KEY;
          const adminTokenBalance = await getTokenBalance(new RaydiumSwap(swapConfig.RPC_URL, adminWalletKey), tokenAddress);

          if (adminTokenBalance > 0) {
            const amountPerWallet = adminTokenBalance / tradingWallets.length;
            for (const wallet of tradingWallets) {
              await distributeTokens(adminWallet, new PublicKey(adminWallet.publicKey), [wallet], new PublicKey(tokenAddress), amountPerWallet, 9, connection);
            }
            log('Tokens transferred to wallets', 'green');
          } else {
            log('Admin wallet has 0 tokens', 'yellow');
          }
          
          console.log(chalk.blueBright('Choose trading strategy:\n[1] Holders + Makers + Volume\n[2] Makers + Volume\n[3] Volume Only'));
          const tradeStrategyOpt = parseInt(prompt('Choose Number: '), 10);
          const tradeStrategy = tradeStrategyOpt === 1 ? 'INCREASE_HOLDERS' : tradeStrategyOpt === 2 ? 'INCREASE_MAKERS_VOLUME' : 'INCREASE_VOLUME_ONLY';

          await runWithAutoRestart(adminWallet, tradingWallets, tokenAddress, tradeStrategy, connection, sessionTimestamp, tokenName, currentSessionFileName);
        } catch (error) {
          log(`Error in restart point 5: ${error.message}`, 'red');
          return;
        }
      }

    } else if (sessionOpt === 3) {
      // ── OPTION 3: Launch a new token ──────────────────────────────────────
      console.log(chalk.bold.white('\n╔══════════════════════════════════════════════════════════════╗'));
      console.log(chalk.bold.white('║  TOKEN LAUNCH — MARKET-SPECIFIC CREATE, OPTIONAL JITO BUYS  ║'));
      console.log(chalk.bold.white('╚══════════════════════════════════════════════════════════════╝\n'));

      // Validate launch config
      const configErrors = validateLaunchConfig();
      if (configErrors.length > 0) {
        log('Launch config errors:', 'red');
        configErrors.forEach(e => log(`  • ${e}`, 'red'));
        log('\nSet the required values in src/.env and try again.', 'yellow');
        return;
      }

      // Show launch plan
      const mode = launchConfig.LAUNCH_MODE;
      console.log(chalk.cyan(`  Launch mode:    ${mode.toUpperCase()}`));
      console.log(chalk.cyan(`  Token:          ${launchConfig.TOKEN_NAME} (${launchConfig.TOKEN_SYMBOL})`));
      console.log(chalk.cyan(`  Supply:         ${launchConfig.TOKEN_TOTAL_SUPPLY.toLocaleString()}`));
      console.log(chalk.cyan(`  Snipe wallets:  ${launchConfig.SNIPE_WALLET_COUNT} × ${launchConfig.SNIPE_SOL_PER_WALLET} SOL`));
      if (mode === 'pumpfun') {
        console.log(chalk.cyan(`  Dev buy:        ${launchConfig.PUMPFUN_DEV_BUY_SOL} SOL`));
      } else {
        console.log(chalk.cyan(`  LP:             ${launchConfig.INITIAL_LIQUIDITY_SOL} SOL + ${launchConfig.INITIAL_LIQUIDITY_TOKEN_PERCENT}% of supply`));
      }
      console.log(chalk.cyan(`  Jito tip:       ${launchConfig.LAUNCH_TIP_LAMPORTS} lamports`));
      if (mode === 'raydium') {
        log('Raydium CLI: mint first, confirm pool via direct RPC; optional buys use a separate Jito bundle.', 'yellow');
        log('The dashboard uses Jito for pool creation instead; neither path is atomic with later buys.', 'yellow');
      } else {
        log('Pump.fun CLI: create + requested buys + tip are submitted in ONE Jito bundle.', 'cyan');
      }
      console.log(chalk.cyan(`  Revoke mint:    ${launchConfig.REVOKE_MINT_AUTHORITY}`));
      console.log(chalk.cyan(`  Revoke freeze:  ${launchConfig.REVOKE_FREEZE_AUTHORITY}`));
      if (mode === 'raydium') {
        console.log(chalk.cyan(`  Burn LP:        ${launchConfig.BURN_LP}`));
      }

      console.log(chalk.blueBright('\nProceed with launch?'));
      console.log(chalk.green('[1] Yes'));
      console.log(chalk.red('[2] No'));
      const proceedOpt = prompt('Choose Number: ');
      if (proceedOpt !== '1') {
        log('Launch cancelled.', 'yellow');
        return;
      }

      // ── Admin wallet setup ──────────────────────────────────────────────
      console.log(chalk.blueBright('\nAdmin wallet:'));
      console.log(chalk.white('[1] Import existing wallet'));
      console.log(chalk.white('[2] Generate new wallet'));
      const adminOpt = prompt('Choose Number: ');

      if (adminOpt === '1') {
        const adminPrivateKey = prompt('Enter admin wallet private key: ');
        adminWallet = createWalletWithNumber(adminPrivateKey, 0);
        log(`Admin wallet imported: ${adminWallet.publicKey}`, 'green');
      } else {
        adminWallet = new WalletWithNumber();
        log(`Admin wallet generated: ${adminWallet.publicKey}`, 'green');
        log('Deposit funds to the admin wallet and press enter...', 'blueBright');
        prompt('');
      }

      const adminSolBal = await getSolBalance(adminWallet, connection);
      log(`Admin wallet SOL: ${adminSolBal.toFixed(6)}`, 'yellow');

      // Estimate required SOL
      const snipeTotal = launchConfig.SNIPE_WALLET_COUNT * launchConfig.SNIPE_SOL_PER_WALLET;
      // Cover actual Raydium CPMM mainnet creation fee (0.15 SOL), vault
      // rent and metadata overhead BEFORE funding snipe wallets. The old
      // 0.05 SOL estimate underfunded working launch routes.
      const snipeGas=launchConfig.SNIPE_WALLET_COUNT*0.005;
      const launchTips=(launchConfig.LAUNCH_TIP_LAMPORTS/1e9)*
        (mode==='raydium'?(launchConfig.SNIPE_WALLET_COUNT>0?1:0):1);
      const launchCosts = mode === 'raydium'
        ? launchConfig.INITIAL_LIQUIDITY_SOL+snipeTotal+snipeGas+
          0.15+0.05+ // paid pool creation and pool/vault rent
          launchPlatformFeeSol('raydium-cpmm')+0.05+launchTips
        : launchConfig.PUMPFUN_DEV_BUY_SOL+snipeTotal+snipeGas+
          launchPlatformFeeSol('pumpfun',launchConfig.SNIPE_WALLET_COUNT)+0.02+launchTips;
      if (adminSolBal < launchCosts) {
        log(`Warning: admin has ${adminSolBal.toFixed(4)} SOL but launch needs ~${launchCosts.toFixed(4)} SOL`, 'red');
        if (!swapConfig.DRY_RUN) {
          log('Fund the admin wallet before proceeding.', 'red');
          return;
        }
      }

      // ── Generate snipe wallets ──────────────────────────────────────────
      const snipeWallets: WalletWithNumber[] = [];
      for (let i = 0; i < launchConfig.SNIPE_WALLET_COUNT; i++) {
        snipeWallets.push(new WalletWithNumber());
      }
      log(`Generated ${snipeWallets.length} snipe wallets`, 'magentaBright');

      // Persist all generated launch keys BEFORE funding wallets, minting,
      // submitting a Jito bundle or charging launch fees. This is a durable
      // encrypted recovery copy even if the launch crashes mid-operation.
      const launchRecoveryTime = new Date().toISOString();
      const launchRecoveryFile = 'LaunchRecovery_' + Date.now() + '_' + require('crypto').randomBytes(3).toString('hex') + '_session.json';
      if (!await saveSession(adminWallet, snipeWallets, SESSION_DIR,
        'LaunchRecovery', launchRecoveryTime, 'PENDING_LAUNCH', null, launchRecoveryFile)) {
        throw new Error('Encrypted launch wallet recovery file was not saved; funding aborted');
      }
      process.env.BOT_SESSION_ID = journalSessionIds(launchRecoveryFile)[0];

      // Fund snipe wallets
      if (snipeWallets.length > 0) {
        const fundPerWallet = launchConfig.SNIPE_SOL_PER_WALLET + 0.005; // +0.005 for fees
        const totalFunding = fundPerWallet * snipeWallets.length;
        log(`Funding snipe wallets: ${totalFunding.toFixed(4)} SOL total...`, 'yellow');
        const { successWallets } = await distributeSol(adminWallet, snipeWallets, totalFunding, connection);
        if (successWallets.length < snipeWallets.length) {
          // Some wallets may hold SOL. Do not mint a token or create a pool
          // using an incomplete funding set. The encrypted LaunchRecovery file
          // was written above: inspect the original transfers before any retry.
          throw new Error(
            `LAUNCH_SNIPE_PREFUND_PARTIAL_NO_CREATE: ${successWallets.length}/${snipeWallets.length} funded; ` +
            'original encrypted launch recovery file retained for reconciliation'
          );
        }
      }

      // ── Execute launch ──────────────────────────────────────────────────
      let mintAddress: string;
      let lpMintAddress: string | null = null;
      let raydiumSnipeNeedsReview = false;

      if (mode === 'pumpfun') {
        const result = await launchPumpfun(adminWallet, snipeWallets, connection);
        mintAddress = result.mintAddress;

        if (result.bundleResult.status !== 'landed') {
          log(`Launch bundle ${result.bundleResult.status} — aborting. Check on-chain.`, 'red');
          return;
        }
      } else {
        const result = await launchRaydium(adminWallet, snipeWallets, connection);
        mintAddress = result.mintAddress;
        lpMintAddress = result.lpMint !== 'unknown' ? result.lpMint : null;

        if (result.bundleResult.status !== 'landed') {
          // launchRaydium() already confirmed the CPMM pool. The returned
          // bundleResult describes only the optional snipe bundle; never
          // skip LP burn or authority revocations because a snipe failed.
          raydiumSnipeNeedsReview = true;
          log(`Raydium pool confirmed; optional snipe bundle ${result.bundleResult.status}. Post-launch operations will still run.`, 'yellow');
        }
      }

      tokenAddress = mintAddress;
      tokenName = launchConfig.TOKEN_NAME;
      tokenSymbol = launchConfig.TOKEN_SYMBOL;

      // ── Post-launch operations (revoke, burn) ───────────────────────────
      await runPostLaunch(adminWallet, mintAddress, lpMintAddress, connection);

      if (raydiumSnipeNeedsReview) {
        // Pool creation was successful; optional snipe receipts still need
        // reconciliation. LaunchRecovery was durably saved before any send.
        // Do not start unrelated trades while an optional snipe is unresolved.
        log('Raydium pool post-launch actions completed. Check the optional Jito snipe receipts and wallet recovery before starting a trading session.', 'yellow');
        return;
      }

      // ── Save session ────────────────────────────────────────────────────
      sessionTimestamp = new Date().toISOString();
      const currentSessionFileName = `${tokenName}_${formatTimestampToEST(new Date(sessionTimestamp))}_session.json`;

      // Discover pool for the new token
      log('\nDiscovering pool for the new token...', 'yellow');
      let retries = 0;
      const maxPoolRetries = 15;
      while (retries < maxPoolRetries) {
        try {
          poolKeys = await getPoolInfoForToken(tokenAddress);
          if (poolKeys) {
            log(`Pool confirmed: ${(poolKeys as any).poolType} pool (${(poolKeys as any).poolId})`, 'green');
            break;
          }
        } catch { /* retry */ }
        retries++;
        if (retries < maxPoolRetries) {
          log(`Pool not indexed yet, retrying (${retries}/${maxPoolRetries})...`, 'yellow');
          await new Promise(r => setTimeout(r, 3000));
        }
      }
      if (!poolKeys) {
        log('Pool not found after retries. Save session for manual restart.', 'red');
      }

      if (!await saveSession(adminWallet, snipeWallets, SESSION_DIR, tokenName, sessionTimestamp, tokenAddress, poolKeys, currentSessionFileName)) {
        throw new Error('Launch wallet recovery file was not saved; refusing subsequent trading');
      }

      // ── Transition to volume trading ────────────────────────────────────
      console.log(chalk.blueBright('\nProceed to volume trading?'));
      console.log(chalk.white('[1] Yes — start trading now'));
      console.log(chalk.white('[2] No — exit'));
      const tradeOpt = prompt('Choose Number: ');

      if (tradeOpt === '1') {
        // Merge snipe wallets as trading wallets or generate new ones
        console.log(chalk.blueBright('Use snipe wallets for trading, or create fresh ones?'));
        console.log(chalk.white('[1] Use snipe wallets (already funded)'));
        console.log(chalk.white('[2] Generate new trading wallets'));
        const walletOpt = prompt('Choose Number: ');

        if (walletOpt === '2') {
          console.log(chalk.blueBright('How many wallets do you want to create?'));
          const numWallets = parseInt(prompt('Number of wallets: '), 10);
          const solToSend = parseFloat(prompt('Enter total SOL to distribute: '));

          const newWallets = Array.from({ length: numWallets }, () => new WalletWithNumber());
          tradingWallets = newWallets;

          if (!await appendWalletsToSession(tradingWallets, path.join(SESSION_DIR, currentSessionFileName))) {
            log('Error saving new wallets to session.', 'red');
          }

          const { successWallets } = await distributeSol(adminWallet, tradingWallets, solToSend, connection);
          tradingWallets = successWallets;
          log(`Loaded ${successWallets.length} trading wallets.`, 'green');
        } else {
          tradingWallets = snipeWallets;
          log(`Using ${snipeWallets.length} snipe wallets for trading.`, 'green');
        }

        console.log(chalk.blueBright('Choose trading strategy:\n' +
          chalk.white('[1] Holders + Makers + Volume\n') +
          chalk.white('[2] Makers + Volume\n') +
          chalk.white('[3] Volume Only')));
        const tradeStrategyOpt = parseInt(prompt('Choose Number: '), 10);
        const tradeStrategy = tradeStrategyOpt === 1 ? 'INCREASE_HOLDERS' : tradeStrategyOpt === 2 ? 'INCREASE_MAKERS_VOLUME' : 'INCREASE_VOLUME_ONLY';

        log('Trading initiated.....', 'cyanBright');
        await runWithAutoRestart(adminWallet, tradingWallets, tokenAddress, tradeStrategy, connection, sessionTimestamp, tokenName, currentSessionFileName);
      } else {
        log('Session saved. Restart with option 2 to resume.', 'green');
      }

    } else if (sessionOpt === 4) {
      // ── OPTION 4: Freeze / Thaw token accounts ──────────────────────────
      console.log(chalk.bold.white('\n╔══════════════════════════════════════════════════════════════╗'));
      console.log(chalk.bold.white('║  FREEZE / THAW TOKEN ACCOUNTS                              ║'));
      console.log(chalk.bold.white('╚══════════════════════════════════════════════════════════════╝\n'));

      // Admin wallet
      console.log(chalk.blueBright('Enter freeze-authority wallet private key:'));
      const freezePrivKey = prompt('Private key: ');
      adminWallet = createWalletWithNumber(freezePrivKey, 0);
      log(`Freeze authority wallet: ${adminWallet.publicKey}`, 'green');

      console.log(chalk.blueBright('Enter token mint address:'));
      const freezeMint = prompt('Mint address: ');

      // Validate mint address format
      let mintPubkey: PublicKey;
      try {
        mintPubkey = new PublicKey(freezeMint);
      } catch {
        log('Invalid mint address format. Must be a valid base58 public key.', 'red');
        return;
      }

      // Verify freeze authority on-chain before showing menu
      if (!swapConfig.DRY_RUN) {
        try {
          const { getMint } = await import('@solana/spl-token');
          const mintInfo = await getMint(connection, mintPubkey).catch(() => null);
          if (!mintInfo) {
            log('Mint not found on-chain. Check the address and RPC.', 'red');
            return;
          }
          if (mintInfo.freezeAuthority === null) {
            log('This mint has NO freeze authority — it was revoked. Cannot freeze accounts.', 'red');
            return;
          }
          if (mintInfo.freezeAuthority.toBase58() !== adminWallet.publicKey) {
            log(`Freeze authority mismatch!\n  Mint freeze authority: ${mintInfo.freezeAuthority.toBase58()}\n  Your wallet:           ${adminWallet.publicKey}`, 'red');
            return;
          }
          log('Freeze authority verified ✓', 'green');
        } catch (err: any) {
          log(`Warning: Could not verify freeze authority: ${err.message}`, 'yellow');
        }
      }

      let freezeRunning = true;
      while (freezeRunning) {
        console.log(chalk.blueBright('\nFreeze/Thaw menu:'));
        console.log(chalk.white('[1] List all token holders (with supply %)'));
        console.log(chalk.white('[2] Freeze a single account'));
        console.log(chalk.white('[3] Thaw a single account'));
        console.log(chalk.white('[4] Freeze ALL holders (excludes your wallet)'));
        console.log(chalk.white('[5] Thaw ALL frozen accounts'));
        console.log(chalk.white('[6] Freeze whales by min token balance'));
        console.log(chalk.white('[7] Freeze whales by % of supply'));
        console.log(chalk.white('[8] Auto-monitor & freeze whales (real-time)'));
        console.log(chalk.white('[9] Exit'));
        const freezeOpt = parseInt(prompt('Choose Number: '), 10);

        if (freezeOpt === 1) {
          // ── List holders with supply % ───────────────────────────────────
          log('Fetching token holders...', 'yellow');
          const holders = await getTokenHolders(freezeMint, connection);
          if (holders.length === 0) {
            log('No token accounts found for this mint.', 'red');
          } else {
            console.log(chalk.cyan(`\n  Found ${holders.length} token account(s):\n`));
            printHolderTable(holders);
          }

        } else if (freezeOpt === 2) {
          // ── Freeze single ────────────────────────────────────────────────
          console.log(chalk.blueBright('Enter the token account address to freeze:'));
          const ata = prompt('Token account: ');
          try {
            const sig = await freezeAccount(adminWallet, freezeMint, ata, connection);
            log(`Frozen — tx: ${sig}`, 'green');
          } catch (err: any) {
            log(`Freeze failed: ${err.message}`, 'red');
          }

        } else if (freezeOpt === 3) {
          // ── Thaw single ─────────────────────────────────────────────────
          console.log(chalk.blueBright('Enter the token account address to thaw:'));
          const ata = prompt('Token account: ');
          try {
            const sig = await thawAccount(adminWallet, freezeMint, ata, connection);
            log(`Thawed — tx: ${sig}`, 'green');
          } catch (err: any) {
            log(`Thaw failed: ${err.message}`, 'red');
          }

        } else if (freezeOpt === 4) {
          // ── Freeze all ──────────────────────────────────────────────────
          console.log(chalk.yellow('This will freeze ALL holders except your wallet.'));
          console.log(chalk.blueBright('Are you sure? [1] Yes  [2] No'));
          const confirm = prompt('Choose Number: ');
          if (confirm === '1') {
            const result = await freezeAllHolders(adminWallet, freezeMint, connection);
            log(`Done: ${result.frozen.length} frozen, ${result.skipped.length} skipped, ${result.failed.length} failed`, 'green');
          } else {
            log('Cancelled.', 'yellow');
          }

        } else if (freezeOpt === 5) {
          // ── Thaw all ────────────────────────────────────────────────────
          console.log(chalk.yellow('This will thaw ALL frozen holders.'));
          console.log(chalk.blueBright('Are you sure? [1] Yes  [2] No'));
          const confirm = prompt('Choose Number: ');
          if (confirm === '1') {
            const result = await thawAllHolders(adminWallet, freezeMint, connection);
            log(`Done: ${result.thawed.length} thawed, ${result.skipped.length} skipped, ${result.failed.length} failed`, 'green');
          } else {
            log('Cancelled.', 'yellow');
          }

        } else if (freezeOpt === 6) {
          // ── Freeze by min balance ───────────────────────────────────────
          console.log(chalk.blueBright('Enter minimum token balance to freeze (raw amount, e.g. 1000000):'));
          const minBalStr = prompt('Min balance: ');
          let minBalance: bigint;
          try {
            minBalance = BigInt(minBalStr);
          } catch {
            log('Invalid input. Enter a whole number.', 'red');
            continue;
          }
          if (minBalance <= BigInt(0)) {
            log('Invalid balance. Must be > 0.', 'red');
            continue;
          }

          log('Scanning holders...', 'yellow');
          const holders = await getTokenHolders(freezeMint, connection);
          const targets = filterWhales(holders, adminWallet.publicKey, { minBalance });

          if (targets.length === 0) {
            log('No holders exceed that threshold.', 'yellow');
            continue;
          }

          console.log(chalk.yellow(`\n  ${targets.length} account(s) hold ≥ ${minBalStr} tokens:`));
          printHolderTable(holders, targets.map((t) => t.owner));

          console.log(chalk.blueBright('Freeze these accounts? [1] Yes  [2] No'));
          const confirm = prompt('Choose Number: ');
          if (confirm === '1') {
            const result = await freezeByThreshold(adminWallet, freezeMint, connection, { minBalance });
            log(`Done: ${result.frozen.length} frozen, ${result.failed.length} failed`, 'green');
          } else {
            log('Cancelled.', 'yellow');
          }

        } else if (freezeOpt === 7) {
          // ── Freeze by % of supply ───────────────────────────────────────
          console.log(chalk.blueBright('Enter minimum % of supply to freeze (e.g. 2 = holders with ≥2%):'));
          const pctStr = prompt('Min %: ');
          const minPct = parseFloat(pctStr);
          if (isNaN(minPct) || minPct <= 0 || minPct > 100) {
            log('Invalid percentage. Must be between 0 and 100.', 'red');
            continue;
          }

          log('Scanning holders...', 'yellow');
          const holders = await getTokenHolders(freezeMint, connection);
          const targets = filterWhales(holders, adminWallet.publicKey, { minSupplyPercent: minPct });

          if (targets.length === 0) {
            log(`No holders own ≥ ${minPct}% of supply.`, 'yellow');
            continue;
          }

          console.log(chalk.yellow(`\n  ${targets.length} account(s) hold ≥ ${minPct}% of supply:`));
          printHolderTable(holders, targets.map((t) => t.owner));

          console.log(chalk.blueBright('Freeze these accounts? [1] Yes  [2] No'));
          const confirm = prompt('Choose Number: ');
          if (confirm === '1') {
            const result = await freezeByThreshold(adminWallet, freezeMint, connection, { minSupplyPercent: minPct });
            log(`Done: ${result.frozen.length} frozen, ${result.failed.length} failed`, 'green');
          } else {
            log('Cancelled.', 'yellow');
          }

        } else if (freezeOpt === 8) {
          // ── Auto-monitor & freeze ───────────────────────────────────────
          console.log(chalk.bold.yellow('\n  === AUTO-MONITOR & FREEZE ==='));
          console.log(chalk.white('  This will continuously scan for new large holders and'));
          console.log(chalk.white('  automatically freeze them. Press Enter to stop.\n'));

          console.log(chalk.blueBright('Set threshold type:'));
          console.log(chalk.white('  [1] Min token balance'));
          console.log(chalk.white('  [2] Min % of supply'));
          const threshType = parseInt(prompt('Choose Number: '), 10);

          let monitorMinBalance: bigint | undefined;
          let monitorMinPct: number | undefined;

          if (threshType === 1) {
            console.log(chalk.blueBright('Enter min token balance to auto-freeze:'));
            try {
              monitorMinBalance = BigInt(prompt('Min balance: '));
            } catch {
              log('Invalid input. Enter a whole number.', 'red');
              continue;
            }
            if (monitorMinBalance <= BigInt(0)) {
              log('Invalid. Must be > 0.', 'red');
              continue;
            }
          } else if (threshType === 2) {
            console.log(chalk.blueBright('Enter min % of supply to auto-freeze:'));
            monitorMinPct = parseFloat(prompt('Min %: '));
            if (isNaN(monitorMinPct) || monitorMinPct <= 0) {
              log('Invalid. Must be > 0.', 'red');
              continue;
            }
          } else {
            log('Invalid option.', 'red');
            continue;
          }

          console.log(chalk.blueBright('Poll interval in seconds (min 30, default 30):'));
          const pollStr = prompt('Seconds: ') || '30';
          const pollMs = Math.max(30_000, parseInt(pollStr, 10) * 1000);

          let frozenCount = 0;
          const monitor = monitorAndFreeze(adminWallet, freezeMint, connection, {
            minBalance: monitorMinBalance,
            minSupplyPercent: monitorMinPct,
            pollIntervalMs: pollMs,
            onFreeze: (holder, sig) => {
              frozenCount++;
              log(`  [${frozenCount}] Whale frozen: ${holder.owner.slice(0, 16)}... (${holder.balance.toString()} tokens)`, 'green');
            },
          });

          const threshLabel = monitorMinBalance
            ? `≥ ${monitorMinBalance.toString()} tokens`
            : `≥ ${monitorMinPct}% of supply`;
          console.log(chalk.green(`\n  Monitor ACTIVE — threshold: ${threshLabel}, polling every ${pollMs / 1000}s`));
          console.log(chalk.gray('  Press Enter to stop monitoring...\n'));
          prompt('');
          monitor.stop();
          log(`Monitor stopped. ${frozenCount} account(s) were auto-frozen.`, 'yellow');

        } else {
          freezeRunning = false;
        }
      }

    } else {
      log('Invalid option. Exiting...', 'red');
      return;
    }
  } catch (error) {
    process.exitCode = 1;
    log('Unhandled error in main function', 'redBright');
    log(error, 'redBright');
    alertCrash(error instanceof Error ? error : new Error(String(error)), 'main').catch(() => {});
  } finally {
    try { await finishGracefulShutdown(); }
    finally {
      stopListeningForPauseCommand();
      closeLogStream();
    }
  }
}

main().catch(error => {
  process.exitCode = 1;
  log('Unhandled error in main function', 'redBright');
  log(error, 'redBright');
  alertCrash(error instanceof Error ? error : new Error(String(error)), 'main:uncaught').catch(() => {});
  closeLogStream();
});
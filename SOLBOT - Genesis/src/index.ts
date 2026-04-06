import * as fs from 'fs';
import * as path from 'path';
import {
  PublicKey, Connection, Transaction, SystemProgram, sendAndConfirmTransaction, Keypair, LAMPORTS_PER_SOL
} from '@solana/web3.js';
import chalk from 'chalk';
import promptSync from 'prompt-sync';
import { getPoolKeysForTokenAddress, getMarketIdForTokenAddress } from './pool-keys';
import { performSwap } from './performSwap';
import { swapConfig } from './swapConfig';
import RaydiumSwap from './RaydiumSwap';
import * as bs58 from 'bs58';
import { createTransferCheckedInstruction } from '@solana/spl-token';
import axios from 'axios';

const prompt = promptSync();
const { 
  SESSION_DIR, TRADE_DURATION, RPC_URL, minPercentage, maxPercentage, loopInterval, minSolBalance
} = swapConfig;

let connection: Connection;
let raydiumSwap: RaydiumSwap;
let adminWallet: Keypair;
let tradingWallets: Keypair[] = [];
let allWallets: Keypair[] = [];
let tokenAddress: string = '';
let tokenName: string = '';
let tokenSymbol: string = '';
let poolKeys: any = null;  // Cache for pool keys
let sessionTimestamp: string;

const log = (message: string, color: string = 'white') => console.log(chalk[color](message));

// Initialize connection
async function getProvider(): Promise<Connection> {
  connection = new Connection(RPC_URL, 'confirmed');
  log(`Connected to provider: ${RPC_URL}`);
  return connection;
}

// Initialize RaydiumSwap
async function initializeRaydiumSwap(privateKey: Uint8Array) {
  raydiumSwap = new RaydiumSwap(RPC_URL, bs58.encode(privateKey));
}

// Get SOL balance
async function getSolBalance(wallet: Keypair): Promise<number> {
  const balance = await connection.getBalance(wallet.publicKey);
  return balance / LAMPORTS_PER_SOL;
}

// Transfer SOL
async function sendSol(fromWallet: Keypair, toPublicKey: PublicKey, amountSol: number) {
  const transaction = new Transaction().add(
    SystemProgram.transfer({
      fromPubkey: fromWallet.publicKey,
      toPubkey: toPublicKey,
      lamports: Math.round(amountSol * LAMPORTS_PER_SOL),
    })
  );
  const signature = await sendAndConfirmTransaction(connection, transaction, [fromWallet]);
  log(`Sent ${amountSol} SOL from ${fromWallet.publicKey.toBase58()} to ${toPublicKey.toBase58()}, tx hash: ${signature}`, 'yellow');
  return signature;
}

// Get token balance
async function getTokenBalance(tokenAccountPubkey: PublicKey): Promise<{ decimals: number, amount: string }> {
  try {
    const tokenAccountBalance = await connection.getTokenAccountBalance(tokenAccountPubkey);
    return { decimals: tokenAccountBalance.value.decimals, amount: tokenAccountBalance.value.amount };
  } catch (error) {
    if (error.message.includes("Invalid param: not a Token account")) {
      // Return a balance of 0 if the token account does not exist
      return { decimals: 0, amount: '0' };
    }
    throw error;
  }
}

// Transfer token
async function transferToken(fromWallet: Keypair, fromTokenAccountPubkey: PublicKey, toTokenAccountPubkey: PublicKey, mintPubkey: PublicKey, amount: number, decimals: number) {
  const transaction = new Transaction().add(
    createTransferCheckedInstruction(
      fromTokenAccountPubkey,
      mintPubkey,
      toTokenAccountPubkey,
      fromWallet.publicKey,
      amount,
      decimals
    )
  );
  const signature = await sendAndConfirmTransaction(connection, transaction, [fromWallet]);
  log(`Transferred ${amount} tokens from ${fromTokenAccountPubkey.toBase58()} to ${toTokenAccountPubkey.toBase58()}, tx hash: ${signature}`, 'yellow');
  return signature;
}

// Create Keypair
function createKeypair(): Keypair {
  const keypair = Keypair.generate();
  log(`Public key: ${keypair.publicKey.toBase58()}`);
  log(`Private key (bs58): ${bs58.encode(keypair.secretKey)}`);
  return keypair;
}

// Save session
async function saveSession(adminWallet: Keypair, allWallets: Keypair[], sessionDir: string, tokenName: string, timestamp: string, tokenAddress: string, poolKeys: any): Promise<boolean> {
  log(`Saving session to ${sessionDir}`);
  const sessionData = {
      admin: {
          address: adminWallet.publicKey.toBase58(),
          privateKey: Buffer.from(adminWallet.secretKey).toString('base64'),
      },
      wallets: allWallets.map(wallet => ({
          address: wallet.publicKey.toBase58(),
          privateKey: Buffer.from(wallet.secretKey).toString('base64'),
      })),
      tokenAddress,
      poolKeys,
  };
  try {
      const fileName = path.join(sessionDir, `${tokenName}_${timestamp}_session.json`);
      await fs.promises.writeFile(fileName, JSON.stringify(sessionData, null, 2));
      log('Session saved successfully');

      // Verify that the session data has been written correctly
      const savedData = JSON.parse(await fs.promises.readFile(fileName, 'utf-8'));
      if (savedData.admin.address === adminWallet.publicKey.toBase58() && savedData.wallets.length === allWallets.length) {
          return true;
      } else {
          throw new Error('Session verification failed');
      }
  } catch (error) {
      log('Failed to save session', 'red');
      return false;
  }
}

// Function to load session
async function loadSession(sessionDir: string, sessionFile: string): Promise<{ adminWallet: Keypair; wallets: Keypair[]; tokenAddress: string; poolKeys: any } | null> {
  log(`Loading session from ${sessionDir}`, 'blue');
  try {
      const fileName = path.join(sessionDir, sessionFile);
      const sessionData = JSON.parse((await fs.promises.readFile(fileName)).toString());

      // Create Keypair instances for admin and wallets
      const adminWallet = Keypair.fromSecretKey(Buffer.from(sessionData.admin.privateKey, 'base64'));
      const wallets = sessionData.wallets.map((wallet: any) => Keypair.fromSecretKey(Buffer.from(wallet.privateKey, 'base64')));

      log(`Admin Wallet Public Key: ${adminWallet.publicKey.toBase58()}`, 'cyan');
      wallets.forEach(wallet => {
          log(`Wallet Public Key: ${wallet.publicKey.toBase58()} (expected: ${wallet.address})`, 'cyan');
      });

      log('Session loaded successfully', 'green');
      return { adminWallet, wallets, tokenAddress: sessionData.tokenAddress, poolKeys: sessionData.poolKeys };
  } catch (error) {
      log(`Failed to load session, starting a new session instead: ${error.message}`, 'red');
      return null;
  }
}

// Distribute SOL
async function distributeSol(adminWallet: Keypair, wallets: Keypair[], totalAmount: number) {
  log(`Distributing ${totalAmount.toFixed(6)} SOL to ${wallets.length} wallets`);
  const amountPerWallet = totalAmount / wallets.length;
  const successWallets: Keypair[] = [];

  for (const wallet of wallets) {
    try {
      const signature = await sendSol(adminWallet, wallet.publicKey, amountPerWallet);
      log(`Distributed ${amountPerWallet.toFixed(6)} SOL to wallet ${wallet.publicKey.toBase58()}, tx hash: ${signature}`, 'yellow');
      successWallets.push(wallet);
    } catch (error) {
      log(`Failed to distribute SOL to wallet ${wallet.publicKey.toBase58()}`, 'red');
    }
  }

  return { successWallets };
}

// Get random amount
const getRandomAmount = (minPercentage: number, maxPercentage: number, baseAmount: number) => {
  const minAmount = baseAmount * (minPercentage / 100);
  const maxAmount = baseAmount * (maxPercentage / 100);
  return minAmount + Math.random() * (maxAmount - minAmount);
};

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

// Swap loop
const swapLoop = async (wallet: Keypair, walletNumber: number, tokenAddress: string, tradeStrategy: string) => {
  try {
    log(`Wallet ${walletNumber} - Trading is about to begin...`, 'cyan');

    while (true) {
      const solBalance = await getSolBalance(wallet);
      if (solBalance < minSolBalance) {
        log(`Wallet ${walletNumber} - Insufficient SOL for trading`, 'red');
        break;
      }

      const buyAmount = getRandomAmount(minPercentage, maxPercentage, solBalance);
      const buyTxHash = await performSwap(raydiumSwap, 'buy', buyAmount, walletNumber);
      if (buyTxHash) {
        const tokenAccountPubkey = new PublicKey(tokenAddress);
        const tokenBalance = await getTokenBalance(tokenAccountPubkey);
        log(`Wallet ${walletNumber} Buy ${buyAmount.toFixed(6)} SOL for ${tokenBalance.amount} ${tokenSymbol}`, 'green');
        log(`Successful Buy: https://solscan.io/tx/${buyTxHash}`, 'green');

        await new Promise(resolve => setTimeout(resolve, loopInterval / 2));

        if (parseFloat(tokenBalance.amount) > 0) {
          const sellTxHash = await performSwap(raydiumSwap, 'sell', parseFloat(tokenBalance.amount), walletNumber);
          if (sellTxHash) {
            log(`Wallet ${walletNumber} Sell ${tokenBalance.amount} ${tokenSymbol} for ${buyAmount.toFixed(6)} SOL`, 'red');
            log(`Successful Sell: https://solscan.io/tx/${sellTxHash}`, 'red');
          }
        }
      }

      await new Promise(resolve => setTimeout(resolve, loopInterval / 2));
    }
  } catch (error) {
    log(`Error in swap loop for wallet ${walletNumber}: ${error.message}`, 'redBright');
  }
};

// Dynamic trade function with TRADE_DURATION
async function dynamicTrade(wallets: Keypair[], tokenAddress: string, tradeStrategy: string) {
  const startTime = Date.now();
  while (Date.now() - startTime < TRADE_DURATION) {
    const tradePromises = wallets.map((wallet, index) => {
      return swapLoop(wallet, index + 1, tokenAddress, tradeStrategy);
    });

    await Promise.all(tradePromises);

    const totalSolReturned = await getSolBalance(adminWallet);

    if (totalSolReturned < minSolBalance) { // Threshold for ending session
      log('Insufficient funds to continue trading', 'red');
      break;
    }

    const numWallets = wallets.length;
    const newWallets = Array.from({ length: numWallets }, () => createKeypair());
    tradingWallets = newWallets.map(kp => Keypair.fromSecretKey(kp.secretKey));
    allWallets.push(...tradingWallets);

    log(`Generated ${numWallets} new wallets for next trading round.`, 'green');

    if (!(await saveSession(adminWallet, allWallets, SESSION_DIR, tokenName, sessionTimestamp, tokenAddress, poolKeys))) {
      log('Error saving session after new wallet generation. Exiting...', 'red');
      return;
    }

    const solToSend = totalSolReturned - minSolBalance;
    const { successWallets } = await distributeSol(adminWallet, tradingWallets, solToSend);
    tradingWallets = successWallets;

    log(`Successfully distributed SOL to ${successWallets.length} wallets for the next round.`, 'yellow');
  }
}

// Main function
async function main() {
  try {
    log('Initializing provider...', 'cyanBright');
    await getProvider();
    log('Provider initialized.', 'cyanBright');

    await fs.promises.mkdir(SESSION_DIR, { recursive: true });

    console.log(chalk.blue('Choose option:\n[1] Start a new session\n[2] Restart session from a specific point'));
    let sessionOpt = parseInt(prompt('Choose Number: '), 10);

    if (sessionOpt === 1) {
      console.log(chalk.blue('Enter token address:'));
      tokenAddress = prompt('Token address: ');

      // Fetch token data
      const tokenData = await getDexscreenerData(tokenAddress);
      if (tokenData && tokenData.pairs && tokenData.pairs.length > 0) {
        const pair = tokenData.pairs[0];
        tokenName = pair.baseToken.name;
        tokenSymbol = pair.baseToken.symbol;
        log(`Token Confirmed: ${tokenName} (${tokenSymbol})`, 'yellow');

        sessionTimestamp = new Date().toISOString().replace(/[-:.]/g, '');

        // Fetch market ID and pool keys
        try {
          const marketId = await getMarketIdForTokenAddress(connection, tokenAddress);
          if (!marketId) {
            log('Market ID not found.', 'red');
            return;
          }

          log('Fetching pool keys...', 'blueBright');
          poolKeys = await getPoolKeysForTokenAddress(connection, tokenAddress);
          if (poolKeys) {
            log('Pool keys confirmed', 'green');
          } else {
            log('Pool keys not found', 'red');
          }
        } catch (error) {
          log(`Error fetching pool keys: ${error.message}`, 'red');
          return;
        }

        // Save session immediately after token discovery
        if (!(await saveSession(Keypair.generate(), [], SESSION_DIR, tokenName, sessionTimestamp, tokenAddress, poolKeys))) {
          log('Error saving session after token discovery. Exiting...', 'red');
          return;
        }

        console.log(chalk.blue('Would you like to view additional token information? [yes/no]'));
        const viewInfo = prompt('').toLowerCase();
        if (viewInfo === 'yes') {
          console.log(chalk.blue(`Price: ${pair.priceUsd} USD`));
          console.log(chalk.blue(`24h Volume: ${pair.volume.h24}`));
          console.log(chalk.blue(`24h Price Change: ${pair.priceChange.h24}%`));
          console.log(chalk.blue(`24h Buys: ${pair.txns.h24.buys}`));
          console.log(chalk.blue(`24h Sells: ${pair.txns.h24.sells}`));
        }
      } else {
        log('Token not found or invalid response from Dexscreener. Please check the address and try again.', 'red');
        return;
      }
    } else if (sessionOpt === 2) {
      const sessionFiles = fs.readdirSync(SESSION_DIR).filter(file => file.endsWith('_session.json'));
      if (sessionFiles.length === 0) {
        log('No session files found.', 'red');
        return;
      }

      console.log(chalk.blue('Select a session file to restart:'));
      sessionFiles.forEach((file, index) => {
        console.log(chalk.blue(`[${index + 1}] ${file}`));
      });

      const fileOpt = parseInt(prompt('Choose Number: '), 10);
      const selectedFile = sessionFiles[fileOpt - 1];

      const session = await loadSession(SESSION_DIR, selectedFile);
      if (session) {
        ({ adminWallet, wallets: allWallets, tokenAddress, poolKeys } = session);
        sessionTimestamp = selectedFile.match(/_(\d+)_session\.json$/)?.[1] || new Date().toISOString().replace(/[-:.]/g, '');

        console.log(chalk.blue('Select a point to restart:'));
        console.log(chalk.blue('[1] After token discovery\n[2] After admin wallet creation\n[3] After wallet generation\n[4] After wallet funding'));
        const restartOpt = parseInt(prompt('Choose Number: '), 10);

        if (restartOpt === 1) {
          // Continue to admin wallet creation
        } else if (restartOpt === 2) {
          log('Deposit funds to the admin wallet and press enter...', 'blueBright');
          prompt('');
          const solBalance = await getSolBalance(adminWallet);
          log(`Deposit Successful\nAdmin Wallet SOL: ${solBalance.toFixed(6)}, Tokens: 0`, 'yellow');
        } else if (restartOpt === 3) {
          console.log(chalk.blue('How many wallets do you want to create?'));
          const numWallets = parseInt(prompt('Number of wallets: '), 10);
          console.log(chalk.blue('How much SOL do you want to send?'));
          const solToSend = parseFloat(prompt('Enter amount in SOL: '));

          const newWallets = Array.from({ length: numWallets }, () => createKeypair());
          tradingWallets = newWallets.map(kp => Keypair.fromSecretKey(kp.secretKey));
          allWallets.push(...tradingWallets);

          log(`Generated ${numWallets} wallets.`, 'green');

          if (!(await saveSession(adminWallet, allWallets, SESSION_DIR, tokenName, sessionTimestamp, tokenAddress, poolKeys))) {
            log('Error saving session after wallet generation. Exiting...', 'red');
            return;
          }

          const amountToDisperse = solToSend / numWallets;
          log(`Dispersing ${amountToDisperse.toFixed(6)} SOL to ${numWallets} wallets...`, 'yellow');
          const { successWallets } = await distributeSol(adminWallet, tradingWallets, solToSend);
          tradingWallets = successWallets;

          log(`Successfully loaded ${successWallets.length} wallets.`, 'yellow');
        } else if (restartOpt === 4) {
          try {
            const adminTokenBalance = await getTokenBalance(adminWallet.publicKey);
            const adminSolBalance = await getSolBalance(adminWallet);
            log(`Admin Wallet SOL: ${adminSolBalance.toFixed(6)}, Tokens: ${adminTokenBalance ? adminTokenBalance.amount : '0'}`, 'yellow');

            for (const wallet of allWallets) {
              const walletSolBalance = await getSolBalance(wallet);
              const walletTokenBalance = await getTokenBalance(wallet.publicKey);
              log(`Trading Wallet ${wallet.publicKey.toBase58()} SOL: ${walletSolBalance.toFixed(6)}, Tokens: ${walletTokenBalance ? walletTokenBalance.amount : '0'}`, 'yellow');
            }

            if (!(await saveSession(adminWallet, allWallets, SESSION_DIR, tokenName, sessionTimestamp, tokenAddress, poolKeys))) {
              log('Error saving session after wallet funding. Exiting...', 'red');
              return;
            }

            // Proceed to trading strategy selection
            console.log(chalk.blue('Choose trading strategy:\n[1] Increase Makers + Volume\n[2] Increase Volume Only\n[3] Deplete Liquidity'));
            const tradeStrategyOpt = parseInt(prompt('Choose Number: '), 10);
            const tradeStrategy = tradeStrategyOpt === 1 ? 'INCREASE_MAKERS_VOLUME' :
              tradeStrategyOpt === 2 ? 'INCREASE_VOLUME_ONLY' : 'DEPLETE_LIQUIDITY';

            await initializeRaydiumSwap(adminWallet.secretKey);
            log('Trading initiated .....', 'cyanBright');

            if (tradeStrategyOpt === 1) {
              while (true) {
                await dynamicTrade(tradingWallets, tokenAddress, tradeStrategy);
                const totalSolReturned = await getSolBalance(adminWallet);

                if (totalSolReturned < minSolBalance) { // Threshold for ending session
                  log('Insufficient funds to continue trading', 'red');
                  break;
                }

                const numWallets = tradingWallets.length;
                const newWallets = Array.from({ length: numWallets }, () => createKeypair());
                tradingWallets = newWallets.map(kp => Keypair.fromSecretKey(kp.secretKey));
                allWallets.push(...tradingWallets);

                log(`Generated ${numWallets} new wallets for next trading round.`, 'green');

                if (!(await saveSession(adminWallet, allWallets, SESSION_DIR, tokenName, sessionTimestamp, tokenAddress, poolKeys))) {
                  log('Error saving session after new wallet generation. Exiting...', 'red');
                  return;
                }

                const solToSend = totalSolReturned - minSolBalance;
                const { successWallets } = await distributeSol(adminWallet, tradingWallets, solToSend);
                tradingWallets = successWallets;

                log(`Successfully distributed SOL to ${successWallets.length} wallets for the next round.`, 'yellow');
              }
            } else if (tradeStrategyOpt === 2) {
              await dynamicTrade(tradingWallets, tokenAddress, tradeStrategy);
            }
          } catch (error) {
            log(`Error in restart point 4: ${error.message}`, 'red');
            return;
          }
        }
      } else {
        log('Failed to load session. Exiting...', 'red');
        return;
      }
    }

    adminWallet = Keypair.generate();
    log(`Admin wallet generated\nPrivate Key: ${Buffer.from(adminWallet.secretKey).toString('base64')}\nPublic Key: ${adminWallet.publicKey.toBase58()}`, 'yellow');

    if (!(await saveSession(adminWallet, allWallets, SESSION_DIR, tokenName, sessionTimestamp, tokenAddress, poolKeys))) {
      log('Error saving session after admin wallet creation. Exiting...', 'red');
      return;
    }

    log('Deposit funds to the admin wallet and press enter...', 'blueBright');
    prompt('');

    const solBalance = await getSolBalance(adminWallet);
    log(`Deposit Successful\nAdmin Wallet SOL: ${solBalance.toFixed(6)}, Tokens: 0`, 'yellow');

    console.log(chalk.blue('How many wallets do you want to create?'));
    const numWallets = parseInt(prompt('Number of wallets: '), 10);

    console.log(chalk.blue('How much SOL do you want to send?'));
    const solToSend = parseFloat(prompt('Enter amount in SOL: '));

    const newWallets = Array.from({ length: numWallets }, () => createKeypair());
    tradingWallets = newWallets.map(kp => Keypair.fromSecretKey(kp.secretKey));
    allWallets.push(...tradingWallets); // Track all wallets

    log(`Generated ${numWallets} wallets.`, 'green');

    // Save session after wallet generation
    if (!(await saveSession(adminWallet, allWallets, SESSION_DIR, tokenName, sessionTimestamp, tokenAddress, poolKeys))) {
      log('Error saving session after wallet generation. Exiting...', 'red');
      return;
    }

    const amountToDisperse = solToSend / numWallets;
    log(`Dispersing ${amountToDisperse.toFixed(6)} SOL to ${numWallets} wallets...`, 'yellow');
    const { successWallets } = await distributeSol(adminWallet, tradingWallets, solToSend);

    log(`Successfully loaded ${successWallets.length} wallets.`, 'yellow');
    tradingWallets = successWallets;

    const tokenAccountPubkey = new PublicKey(tokenAddress);
    const adminTokenBalance = await getTokenBalance(tokenAccountPubkey);

    if (parseFloat(adminTokenBalance.amount) > 0) {
      console.log(chalk.blue(`Do you want to transfer ${tokenSymbol} to the wallets?`));
      console.log(chalk.blue('[1] Yes\n[2] No'));
      const transferTokensOpt = parseInt(prompt('Choose Number: '), 10);
      if (transferTokensOpt === 1) {
        for (const wallet of tradingWallets) {
          const amountPerWallet = parseFloat(adminTokenBalance.amount) / tradingWallets.length;
          await transferToken(adminWallet, new PublicKey(tokenAddress), wallet.publicKey, new PublicKey(tokenAddress), amountPerWallet, adminTokenBalance.decimals);
        }
        log('Tokens transferred to wallets', 'green');
      }
    } else {
      log('Admin wallet has 0 tokens', 'yellow');
    }

    if (!(await saveSession(adminWallet, allWallets, SESSION_DIR, tokenName, sessionTimestamp, tokenAddress, poolKeys))) {
      log('Error saving session after wallet funding. Exiting...', 'red');
      return;
    }

    console.log(chalk.blue('Choose trading strategy:\n[1] Increase Makers + Volume\n[2] Increase Volume Only\n[3] Deplete Liquidity'));
    const tradeStrategyOpt = parseInt(prompt('Choose Number: '), 10);

    const tradeStrategy = tradeStrategyOpt === 1 ? 'INCREASE_MAKERS_VOLUME' :
      tradeStrategyOpt === 2 ? 'INCREASE_VOLUME_ONLY' : 'DEPLETE_LIQUIDITY';

    await initializeRaydiumSwap(adminWallet.secretKey);

    log('Trading initiated .....', 'cyanBright');

    if (tradeStrategyOpt === 1) {
      while (true) {
        await dynamicTrade(tradingWallets, tokenAddress, tradeStrategy);
        const totalSolReturned = await getSolBalance(adminWallet);

        if (totalSolReturned < minSolBalance) { // Threshold for ending session
          log('Insufficient funds to continue trading', 'red');
          break;
        }

        const numWallets = tradingWallets.length;
        const newWallets = Array.from({ length: numWallets }, () => createKeypair());
        tradingWallets = newWallets.map(kp => Keypair.fromSecretKey(kp.secretKey));
        allWallets.push(...tradingWallets);

        log(`Generated ${numWallets} new wallets for next trading round.`, 'green');

        if (!(await saveSession(adminWallet, allWallets, SESSION_DIR, tokenName, sessionTimestamp, tokenAddress, poolKeys))) {
          log('Error saving session after new wallet generation. Exiting...', 'red');
          return;
        }

        const solToSend = totalSolReturned - minSolBalance;
        const { successWallets } = await distributeSol(adminWallet, tradingWallets, solToSend);
        tradingWallets = successWallets;

        log(`Successfully distributed SOL to ${successWallets.length} wallets for the next round.`, 'yellow');
      }
    } else if ( tradeStrategyOpt === 2 ) {
      await dynamicTrade(tradingWallets, tokenAddress, tradeStrategy);
    }
  } catch ( error ) {
    log('Unhandled error in main function', 'redBright');
    log(error, 'redBright');
  }
}

main().catch(error => {
  log('Unhandled error in main function', 'redBright');
  log(error, 'redBright');
});

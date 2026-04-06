import {
  Connection,
  PublicKey,
  Keypair,
  Transaction,
  sendAndConfirmTransaction,
} from '@solana/web3.js';
import { createFreezeAccountInstruction, createAssociatedTokenAccountInstruction, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { appendFileSync } from 'fs';
import * as dotenv from 'dotenv';
import chalk from 'chalk';
import bs58 from 'bs58';
import axios from 'axios';
import { queue } from 'async';

dotenv.config({ path: './freeze.env' });

// Load environment variables
const RPC_ENDPOINT = process.env.RPC_ENDPOINT!;
const ADMIN_WALLET_PRIVATE_KEY = process.env.ADMIN_WALLET_PRIVATE_KEY!;
const TOKEN_ADDRESS = process.env.TOKEN_ADDRESS!;
const FREEZE_THRESHOLD = parseInt(process.env.FREEZE_THRESHOLD!, 10);
const BITQUERY_API_KEY = process.env.BITQUERY_API_KEY!;
const ADMIN_WALLET_PUBLIC_KEY = process.env.ADMIN_WALLET_PUBLIC_KEY!;
const AUTH_TOKEN = process.env.AUTH_TOKEN!;

const connection = new Connection(RPC_ENDPOINT, { commitment: 'confirmed' });
const payer = Keypair.fromSecretKey(bs58.decode(ADMIN_WALLET_PRIVATE_KEY));
const tokenMint = new PublicKey(TOKEN_ADDRESS);

let WHITELIST: Set<string> = new Set();

// Set to track processed transactions
const processedTransactions = new Set<string>();

function getAllWalletKeys(): string[] {
  const walletKeys: string[] = [];
  let index = 1;
  let key = process.env[`WALLET_PUBLIC_KEY_${index}`];
  while (key) {
    walletKeys.push(key);
    index++;
    key = process.env[`WALLET_PUBLIC_KEY_${index}`];
  }
  return walletKeys;
}

function logFrozenAccountSync(pubkey: PublicKey, balance: number): void {
  const logEntry = `${chalk.greenBright('Frozen account:')} ${chalk.white(
    pubkey.toString()
  )} with balance: ${chalk.white(balance)}\n`;
  try {
    appendFileSync('frozen_accounts.log', logEntry);
  } catch (error) {
    console.error(
      chalk.redBright(
        `Error logging frozen account: ${chalk.yellow(pubkey.toString())}`
      ),
      error
    );
  }
}

async function getOrCreateTokenAccountsForWhitelistedWallets(): Promise<Set<string>> {
  const tokenAccountsSet = new Set<string>();

  const createAccount = async (walletKey: string) => {
    const walletPublicKey = new PublicKey(walletKey);
    const [associatedTokenAddress] = PublicKey.findProgramAddressSync(
      [
        walletPublicKey.toBuffer(),
        TOKEN_PROGRAM_ID.toBuffer(),
        tokenMint.toBuffer(),
      ],
      ASSOCIATED_TOKEN_PROGRAM_ID
    );

    const tokenAccount = await connection.getAccountInfo(associatedTokenAddress);

    if (tokenAccount === null) {
      const transaction = new Transaction().add(
        createAssociatedTokenAccountInstruction(
          payer.publicKey, // payer (admin wallet)
          associatedTokenAddress, // associated token account address
          walletPublicKey, // owner of the token account
          tokenMint // token mint address
        )
      );

      transaction.feePayer = payer.publicKey;
      await sendAndConfirmTransaction(connection, transaction, [payer]);
    }

    tokenAccountsSet.add(associatedTokenAddress.toString());
    await new Promise((resolve) => setTimeout(resolve, 100)); // 100ms delay between transactions
  };

  const walletKeys = getAllWalletKeys();
  await Promise.all(walletKeys.map((walletKey) => createAccount(walletKey)));

  // Add admin's token account
  await createAccount(ADMIN_WALLET_PUBLIC_KEY);

  return tokenAccountsSet;
}

async function freezeAccount(
  tokenAccountPubkey: PublicKey,
  balance: number
): Promise<void> {
  const transaction = new Transaction().add(
    createFreezeAccountInstruction(tokenAccountPubkey, tokenMint, payer.publicKey, [])
  );

  try {
    await sendAndConfirmTransactionWithRetry(transaction, [payer]);
    logFrozenAccountSync(tokenAccountPubkey, balance);
    console.log(
      chalk.green(
        `Frozen account: ${chalk.greenBright(tokenAccountPubkey.toString())}`
      )
    );
  } catch (error) {
    const errorMessage =
      (error as Error).message.split('\n').find((line) =>
        line.includes('Program log: Error')
      ) || (error as Error).message;
    console.error(
      chalk.gray(`Failed to freeze account ${chalk.gray(tokenAccountPubkey.toString())}`)
    );
  }
}

async function sendAndConfirmTransactionWithRetry(
  transaction: Transaction,
  signers: Keypair[]
): Promise<string> {
  let attempt = 0;
  const maxRetries = 1;
  const baseDelay = 5000;

  while (attempt < maxRetries) {
    attempt++;
    try {
      const signature = await sendAndConfirmTransaction(
        connection,
        transaction,
        signers,
        {
          commitment: 'confirmed',
          preflightCommitment: 'processed',
        }
      );
      console.log(chalk.green(`Transaction confirmed: ${chalk.gray(signature)}`));
      return signature;
    } catch (error) {
      const errorMessage =
        (error as Error).message.split('\n').find((line) =>
          line.includes('Program log: Error')
        ) || (error as Error).message;
      console.error(
        chalk.red(`Error sending transaction (attempt ${chalk.white(attempt)}): ${errorMessage}`)
      );
      if (attempt >= maxRetries) {
        throw new Error(
          chalk.redBright(`Failed to send transaction after ${chalk.white(maxRetries)} attempts`)
        );
      }
      const delay = baseDelay * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  throw new Error('Failed to send transaction');
}

const processQueue = queue(async (trade: any, callback: Function) => {
  const buyAmount = parseFloat(trade.Trade.Buy.Amount);
  const buyAddress = trade.Trade.Buy.Account.Address;
  const sellAddress = trade.Trade.Sell.Account.Address;

  const transactionKeyBuy = `${buyAddress}-${buyAmount}-${trade.Transaction.Signature}`;
  const transactionKeySell = `${sellAddress}-${buyAmount}-${trade.Transaction.Signature}`;

  // Process buy address
  if (!processedTransactions.has(transactionKeyBuy) && buyAmount > FREEZE_THRESHOLD) {
    console.log(
      chalk.cyan(
        `Trade detected: Buyer = ${chalk.cyanBright(buyAddress)}, Amount = ${chalk.white(
          buyAmount
        )}`
      )
    );
    if (!WHITELIST.has(buyAddress)) {
      console.log(chalk.yellow(`Account ${buyAddress} not whitelisted, freezing...`));
      await freezeAccount(new PublicKey(buyAddress), buyAmount);
    } else {
      console.log(chalk.blueBright('Buy account is whitelisted or is admin, skipping freeze.'));
    }
    processedTransactions.add(transactionKeyBuy);
  }

  // Process sell address using buy amount
  if (!processedTransactions.has(transactionKeySell) && buyAmount > FREEZE_THRESHOLD) {
    console.log(
      chalk.cyan(
        `Trade detected: Seller = ${chalk.cyanBright(sellAddress)}, Amount = ${chalk.white(
          buyAmount
        )}`
      )
    );
    if (!WHITELIST.has(sellAddress)) {
      console.log(chalk.yellow(`Account ${sellAddress} not whitelisted, freezing...`));
      await freezeAccount(new PublicKey(sellAddress), buyAmount);
    } else {
      console.log(chalk.blueBright('Sell account is whitelisted or is admin, skipping freeze.'));
    }
    processedTransactions.add(transactionKeySell);
  }

  callback();
}, 5);

async function subscribeToTrades() {
  console.log(chalk.magentaBright('Monitoring token trades has started.'));
  console.log(chalk.blue(`Token address being monitored: ${chalk.white(TOKEN_ADDRESS)}`));

  const query = `
    subscription {
      Solana {
        Buyside: DEXTrades(
          where: {
            Trade: {
              Buy: { Currency: { MintAddress: { is: "${TOKEN_ADDRESS}" }}},
              Dex: { ProgramAddress: { is: "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8" }}
            }
          }
        ) {
          Trade {
            Dex {
              ProgramAddress
              ProtocolFamily
              ProtocolName
            }
            Buy {
              Account {
                Address
              }
              Amount
              Currency {
                Decimals
                Symbol
                MintAddress
                Name
              }
              PriceAgaistSellCurrency: Price
            }
            Sell {
              Account {
                Address
              }
              Amount
              Currency {
                Decimals
                Symbol
                MintAddress
                Name
              }
              PriceAgaistBuyCurrency: Price
            }
          }
          Block {
            Time
            Height
          }
          Transaction {
            Signature
            FeePayer
            Signer
          }
        }
      }
    }
  `;

  const config = {
    method: 'post',
    maxBodyLength: Infinity,
    url: 'https://streaming.bitquery.io/eap',
    headers: {
      'Content-Type': 'application/json',
      'X-API-KEY': BITQUERY_API_KEY,
      'Authorization': `Bearer ${AUTH_TOKEN}`,
    },
    data: JSON.stringify({
      query,
      variables: '{}',
    }),
  };

  try {
    while (true) {
      const response = await axios.request(config);
      const buyside = response.data?.data?.Solana?.Buyside;

      if (!buyside || !Array.isArray(buyside)) {
        console.error(chalk.red('Buyside data is not iterable:', buyside));
        continue;
      }

      buyside.forEach((trade) => {
        processQueue.push(trade);
      });

      await new Promise((resolve) => setTimeout(resolve, 10000)); // Wait for 5 seconds before the next request
    }
  } catch (error) {
    console.error(chalk.red('Error monitoring buyside trades:'), error);
    setTimeout(subscribeToTrades, 5000); // Retry after 5 seconds on error
  }
}

async function initializeAndStartMonitoring() {
  console.log(chalk.magentaBright('Initializing token accounts for whitelisted wallets...'));
  WHITELIST = await getOrCreateTokenAccountsForWhitelistedWallets();
  console.log(chalk.greenBright('All token accounts have been created and loaded into the dataset.'));
  subscribeToTrades();
}

initializeAndStartMonitoring();

import { VersionedTransaction, PublicKey } from '@solana/web3.js';
import chalk from 'chalk';
import { getPoolKeysForTokenAddress } from './pool-keys';
import { swapConfig } from './swapConfig';
import RaydiumSwap from './RaydiumSwap';
import * as fs from 'fs';
import * as path from 'path';

const SESSION_DIR = swapConfig.SESSION_DIR;

let sessionData: any;
let adminWalletKey: string;
let poolInfoCache: any = null;
let poolInfoReady = false;
let tokenAddress: string = '';

if (fs.existsSync(path.join(SESSION_DIR, 'session.json'))) {
  sessionData = JSON.parse(fs.readFileSync(path.join(SESSION_DIR, 'session.json'), 'utf8'));
  adminWalletKey = sessionData.admin.privateKey;
  tokenAddress = sessionData.tokenAddress;
  poolInfoCache = sessionData.poolKeys;
  poolInfoReady = !!poolInfoCache;
}

const performSwap = async (raydiumSwap: RaydiumSwap, direction: 'buy' | 'sell', amount: number, walletNumber: number) => {
  try {
    if (!poolInfoReady) {
      if (!poolInfoCache) {
        console.log(chalk.yellow(`Admin Is Initializing Swapping...`));
        console.log(chalk.magenta(`Admin Searching for Pool...`));

        let retries = 0;
        while (retries < swapConfig.poolSearchMaxRetries) {
          poolInfoCache = await getPoolKeysForTokenAddress(raydiumSwap.connection, tokenAddress);

          if (poolInfoCache) {
            console.log(chalk.green(`Admin Has Found Pool`));
            poolInfoReady = true;
            await new Promise(resolve => setTimeout(resolve, 3000)); // Wait for 3 seconds before starting trading
            break;
          }

          retries++;
          console.log(chalk.yellow(`Pool not found, retrying... (${retries}/${swapConfig.poolSearchMaxRetries})`));
          await new Promise(resolve => setTimeout(resolve, swapConfig.poolSearchRetryInterval));
        }

        if (!poolInfoCache) {
          throw new Error('Pool info not found after maximum retries');
        }
      } else {
        await new Promise(resolve => setTimeout(resolve, 1000)); // Wait for pool info to be ready
      }
    }

    const tx = await raydiumSwap.getSwapTransaction(
      direction === 'buy' ? tokenAddress : swapConfig.WSOL_ADDRESS,
      amount,
      poolInfoCache,
      swapConfig.maxLamports,
      direction === 'buy' ? 'in' : 'out'
    );

    const txid = await raydiumSwap.sendVersionedTransaction(tx as VersionedTransaction, swapConfig.maxRetries);
    return txid;
  } catch (error) {
    console.error(chalk.cyan(`Error performing swap for wallet ${walletNumber}: ${error.message}`));
    return null;
  }
};

export { performSwap };

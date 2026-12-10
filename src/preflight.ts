import 'dotenv/config';

import assert from 'assert';
import bs58 from 'bs58';
import chalk from 'chalk';
import { Connection, Keypair, PublicKey } from '@solana/web3.js';

import RaydiumSwap, { createConnection } from './RaydiumSwap';
import { getPoolInfoForToken } from './pool-keys';
import { swapConfig } from './swapConfig';

type CheckResult = {
  name: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
};

const results: CheckResult[] = [];

const addResult = (name: string, status: CheckResult['status'], detail: string) => {
  results.push({ name, status, detail });
  const color = status === 'pass' ? 'green' : status === 'warn' ? 'yellow' : 'red';
  console.log(chalk[color](`${status.toUpperCase().padEnd(4)} ${name} - ${detail}`));
};

const getWalletKeys = (): string[] => {
  const walletKeys: string[] = [];
  let walletKeyIndex = 1;
  let walletKey = process.env[`WALLET_PRIVATE_KEY_${walletKeyIndex}`];

  while (walletKey) {
    walletKeys.push(walletKey);
    walletKeyIndex++;
    walletKey = process.env[`WALLET_PRIVATE_KEY_${walletKeyIndex}`];
  }

  return walletKeys;
};

const validateSecretKey = (label: string, secret: string) => {
  const decoded = bs58.decode(secret);
  assert(decoded.length === 64, `${label} must decode to 64 bytes, got ${decoded.length}`);
  const keypair = Keypair.fromSecretKey(decoded);
  addResult(label, 'pass', `valid bs58 secret for ${keypair.publicKey.toBase58()}`);
  return keypair;
};

async function main() {
  let failed = false;

  try {
    assert(swapConfig.RPC_URL, 'RPC_URL is missing');
    addResult('RPC_URL', 'pass', 'present in environment');
  } catch (error) {
    addResult('RPC_URL', 'fail', (error as Error).message);
    failed = true;
  }

  const connection = await createConnection();

  try {
    const version = await connection.getVersion();
    addResult('RPC connectivity', 'pass', `connected to solana-core ${version['solana-core']}`);
  } catch (error) {
    addResult('RPC connectivity', 'fail', (error as Error).message);
    failed = true;
  }

  try {
    const blockhash = await connection.getLatestBlockhash('confirmed');
    addResult('Recent blockhash', 'pass', `slot-valid blockhash ${blockhash.blockhash.slice(0, 12)}...`);
  } catch (error) {
    addResult('Recent blockhash', 'fail', (error as Error).message);
    failed = true;
  }

  let adminKeypair: Keypair | null = null;
  const adminWalletKey = process.env.ADMIN_WALLET_PRIVATE_KEY;

  if (adminWalletKey) {
    try {
      adminKeypair = validateSecretKey('ADMIN_WALLET_PRIVATE_KEY', adminWalletKey);
      const adminBalance = await connection.getBalance(adminKeypair.publicKey, 'confirmed');
      addResult('Admin wallet balance', 'pass', `${adminBalance / 1e9} SOL`);
    } catch (error) {
      addResult('ADMIN_WALLET_PRIVATE_KEY', 'fail', (error as Error).message);
      failed = true;
    }
  } else {
    addResult('ADMIN_WALLET_PRIVATE_KEY', 'warn', 'not set; swap wallet checks skipped');
  }

  const walletKeys = getWalletKeys();
  if (walletKeys.length === 0) {
    addResult('WALLET_PRIVATE_KEY_N', 'warn', 'no trading wallet keys configured');
  } else {
    for (const [index, walletKey] of walletKeys.entries()) {
      try {
        validateSecretKey(`WALLET_PRIVATE_KEY_${index + 1}`, walletKey);
      } catch (error) {
        addResult(`WALLET_PRIVATE_KEY_${index + 1}`, 'fail', (error as Error).message);
        failed = true;
      }
    }
  }

  const tokenAddress = process.env.TOKEN_ADDRESS;
  if (tokenAddress) {
    try {
      const tokenMint = new PublicKey(tokenAddress);
      addResult('TOKEN_ADDRESS format', 'pass', tokenMint.toBase58());

      const mintInfo = await connection.getParsedAccountInfo(tokenMint, 'confirmed');
      if (!mintInfo.value) {
        throw new Error('mint account not found on chain');
      }
      addResult('Token mint account', 'pass', 'mint exists on chain');

      const poolState = await getPoolInfoForToken(tokenAddress);
      if (!poolState) {
        throw new Error('no Raydium pool found for token/WSOL');
      }
      addResult('Raydium pool discovery', 'pass', `${poolState.poolType} ${poolState.poolId}`);

      if (adminWalletKey) {
        // Use the same configured primary/fallback selection as the RPC preflight.
        // Instantiating directly from RPC_URL silently bypassed configured backups.
        const raydiumSwap = await RaydiumSwap.create(adminWalletKey);
        const decimals = await raydiumSwap.getTokenDecimals(tokenAddress);
        addResult('Token decimals lookup', 'pass', `${decimals} decimals`);
      }
    } catch (error) {
      addResult('TOKEN_ADDRESS checks', 'fail', (error as Error).message);
      failed = true;
    }
  } else {
    addResult('TOKEN_ADDRESS', 'warn', 'not set; token and pool checks skipped');
  }

  const summary = results.reduce(
    (acc, result) => {
      acc[result.status] += 1;
      return acc;
    },
    { pass: 0, warn: 0, fail: 0 }
  );

  console.log('');
  console.log(
    chalk.white(
      `Summary: ${summary.pass} passed, ${summary.warn} warnings, ${summary.fail} failed`
    )
  );

  if (failed) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(chalk.red(`FATAL preflight error: ${error.message}`));
  process.exit(1);
});
import { Connection } from '@solana/web3.js';
import { getMarketIdForTokenAddress, getPoolKeysForTokenAddress } from './pool-keys';
import readline from 'readline';

// Hardcoded RPC URL
const RPC_URL = 'https://polished-necessary-sheet.solana-mainnet.quiknode.pro/012b796c3f9180c9e901a90745459effec1bcaeb/';

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

const prompt = (query: string) => new Promise<string>(resolve => rl.question(query, resolve));

const main = async () => {
    const tokenAddress = await prompt('Enter the token address: ');

    const connection = new Connection(RPC_URL, 'confirmed');

    try {
        console.log('Fetching market ID...');
        const marketId = await getMarketIdForTokenAddress(connection, tokenAddress);
        if (marketId) {
            console.log(`Market ID: ${marketId.toString()}`);
        } else {
            console.log('Market ID not found.');
        }

        console.log('Fetching pool keys...');
        const poolKeys = await getPoolKeysForTokenAddress(connection, tokenAddress);
        if (poolKeys) {
            console.log('Pool Keys:', poolKeys);
        } else {
            console.log('Pool keys not found.');
        }
    } catch (error) {
        console.error('Error:', error);
    } finally {
        rl.close();
    }
};

main();

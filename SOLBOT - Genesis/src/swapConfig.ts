export const swapConfig = {
  executeSwap: true, // Execute swap transaction
  useVersionedTransaction: true,
  RPC_URL: "https://polished-necessary-sheet.solana-mainnet.quiknode.pro/012b796c3f9180c9e901a90745459effec1bcaeb/",
  WSOL_ADDRESS: "So11111111111111111111111111111111111111112", // WSOL address
  RAYDIUM_LIQUIDITY_POOL_V4_ADDRESS: "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8", // Raydium liquidity pool address
  SLIPPAGE_PERCENT: 5, // Slippage percentage for swaps
  MAX_RETRIES: 5, // Maximum number of retries for failed transactions
  SESSION_DIR: "./sessions", // Directory to save session data
  TRADE_DURATION: 300000, // Duration for time-limited strategies (e.g., 5 minutes)
  poolSearchMaxRetries: 5, // Maximum number of retries for pool search
  poolSearchRetryInterval: 2000, // Retry interval for pool search in milliseconds
  maxLamports: 5000, // Maximum lamports for transaction
  maxRetries: 3, // Maximum retries for sending transactions
  minPercentage: 20, // Minimum percentage for buy amounts
  maxPercentage: 35, // Maximum percentage for buy amounts
  loopInterval: 8000, // Loop interval in milliseconds
  initialAdminSol: 1, // Initial SOL amount for the admin wallet
  minSolBalance: 0.001, // Minimum SOL balance to consider for trading
};

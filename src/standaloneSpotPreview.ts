/**
 * User-facing standalone Solana spot preview — no signing or submission.
 * Jupiter chooses the underlying supported liquidity route automatically.
 * Direct Raydium/Pump adapters are retained in the bot but not compared until
 * they supply verified, amount-matched executable quotes.
 *
 * The exact quote is short-lived and never constitutes trading authorization.
 */
import { Connection, PublicKey } from '@solana/web3.js';
import { TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } from '@solana/spl-token';
import { getJupiterRouteQuote, JUPITER_SOL_MINT, JupiterRouteQuote } from './jupiterQuote';

const SOL_DECIMALS = 9;
const MAX_U64 = (1n << 64n) - 1n;
const MAX_PREVIEW_SOL_LAMPORTS = 5_000_000_000n;
const PROGRAMS = new Set([TOKEN_PROGRAM_ID.toBase58(), TOKEN_2022_PROGRAM_ID.toBase58()]);

export interface StandaloneSpotPreviewInput {
  tokenMint: string;
  direction: 'buy' | 'sell';
  amount: string;
}
export interface StandaloneMintInfo {
  decimals: number;
  ownerProgram: string;
  initialized: boolean;
}
export interface StandaloneSpotPreview {
  tokenMint: string;
  direction: 'buy' | 'sell';
  amount: string;
  inputMint: string;
  outputMint: string;
  inputAmountBaseUnits: string;
  estimatedOutputAmountBaseUnits: string;
  estimatedOutput: string;
  estimatedSymbol: 'SOL' | 'tokens';
  tokenDecimals: number;
  tokenProgram: 'SPL Token' | 'Token-2022';
  route: {
    label: 'Automatic';
    engine: string;
    venues: string[];
  };
  feeBps: number | null;
  priceImpactPct: string | null;
  fetchedAt: string;
  expiresAt: string;
  executionEnabled: false;
  estimateOnly: true;
}

export function decimalToUnits(raw: string, decimals: number): bigint {
  if (!Number.isSafeInteger(decimals) || decimals < 0 || decimals > 18) {
    throw Error('SPOT_INVALID_DECIMALS');
  }
  if (typeof raw !== 'string' || !/^(0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(raw) ||
      raw.length > 64) {
    throw Error('SPOT_INVALID_AMOUNT');
  }
  const [whole,fraction=''] = raw.split('.');
  if (fraction.length > decimals || (decimals === 0 && fraction)) {
    throw Error('SPOT_TOO_MANY_DECIMALS');
  }
  const value=BigInt(whole)*10n**BigInt(decimals)+BigInt((fraction.padEnd(decimals,'0')||'0'));
  if (value<=0n || value>MAX_U64) throw Error('SPOT_AMOUNT_OUT_OF_RANGE');
  return value;
}

export function unitsToDecimal(raw: string, decimals: number): string {
  if (!Number.isSafeInteger(decimals) || decimals < 0 || decimals > 18 ||
      !/^(0|[1-9][0-9]*)$/.test(raw)) throw Error('SPOT_INVALID_TOKEN_UNITS');
  const size=10n**BigInt(decimals);
  const value=BigInt(raw);
  const whole=value/size;
  const fraction=decimals===0 ? '' : (value%size).toString().padStart(decimals,'0').replace(/0+$/,'');
  return fraction ? whole.toString()+'.'+fraction : whole.toString();
}

/** No public-RPC substitution. Never expose provider URLs in thrown errors. */
export async function readStandaloneTokenMint(
  address: string,
  options: { rpcUrls?: string[]; connectionFactory?: (url:string)=>Pick<Connection,'getParsedAccountInfo'> } = {},
): Promise<StandaloneMintInfo> {
  const mint=new PublicKey(address);
  const urls=[...new Set((options.rpcUrls ?? [
    process.env.RPC_URL, process.env.RPC_URL_2,process.env.RPC_URL_3,
    process.env.RPC_URL_FALLBACK_1,process.env.RPC_URL_FALLBACK_2,
  ]).filter((url):url is string=>typeof url==='string' && url.startsWith('https://')))];
  if (!urls.length) throw Error('SPOT_RPC_NOT_CONFIGURED');
  for (const url of urls) {
    try {
      const c=options.connectionFactory?.(url) ??
        new Connection(url,{commitment:'confirmed',disableRetryOnRateLimit:true});
      const account=await c.getParsedAccountInfo(mint,'confirmed');
      if (!account.value) throw Error('SPOT_MINT_NOT_FOUND');
      if (!PROGRAMS.has(account.value.owner.toBase58()) ||
          !('parsed' in account.value.data) ||
          account.value.data.parsed?.type!=='mint') {
        throw Error('SPOT_ADDRESS_NOT_TOKEN_MINT');
      }
      const info=account.value.data.parsed.info;
      const decimals=info?.decimals;
      if (!Number.isSafeInteger(decimals) || decimals<0 || decimals>18) {
        throw Error('SPOT_MINT_INVALID_DECIMALS');
      }
      if (info.isInitialized!==true) throw Error('SPOT_MINT_UNINITIALIZED');
      return {
        decimals,initialized:true,ownerProgram:account.value.owner.toBase58(),
      };
    } catch (err) {
      if (err instanceof Error && /^(SPOT_MINT_|SPOT_ADDRESS_)/.test(err.message)) throw err;
      // A stale or throttled RPC is not token proof. Try the next configured URL.
    }
  }
  throw Error('SPOT_ALL_CONFIGURED_RPCS_UNAVAILABLE');
}

type Dependencies = {
  readMint?: (mint:string)=>Promise<StandaloneMintInfo>;
  quote?: typeof getJupiterRouteQuote;
  now?: ()=>Date;
};

export async function previewStandaloneSpotSwap(
  request: StandaloneSpotPreviewInput,
  dependencies: Dependencies = {},
): Promise<StandaloneSpotPreview> {
  let tokenMint:string;
  try {
    tokenMint=new PublicKey(request.tokenMint).toBase58();
    if(tokenMint!==request.tokenMint || tokenMint===JUPITER_SOL_MINT) throw Error();
  } catch { throw Error('SPOT_INVALID_TOKEN_MINT'); }
  if (request.direction!=='buy' && request.direction!=='sell') {
    throw Error('SPOT_INVALID_DIRECTION');
  }
  // Resolve real token decimals from Solana, never assume that every token has 9.
  const mint=await (dependencies.readMint ?? readStandaloneTokenMint)(tokenMint);
  if (!mint.initialized || !PROGRAMS.has(mint.ownerProgram) ||
      !Number.isSafeInteger(mint.decimals) || mint.decimals<0 || mint.decimals>18) {
    throw Error('SPOT_UNSUPPORTED_TOKEN');
  }
  const inputDecimals=request.direction==='buy' ? SOL_DECIMALS : mint.decimals;
  const exactInput=decimalToUnits(request.amount,inputDecimals);
  if (request.direction==='buy' && exactInput>MAX_PREVIEW_SOL_LAMPORTS) {
    throw Error('SPOT_BUY_PREVIEW_MAX_5_SOL');
  }
  const inputMint=request.direction==='buy' ? JUPITER_SOL_MINT : tokenMint;
  const outputMint=request.direction==='buy' ? tokenMint : JUPITER_SOL_MINT;
  const quote:JupiterRouteQuote=await (dependencies.quote ?? getJupiterRouteQuote)({
    inputMint,outputMint,amountBaseUnits:exactInput.toString(),
  });
  if (quote.inputMint!==inputMint || quote.outputMint!==outputMint ||
      quote.inputAmount!==exactInput.toString() ||
      quote.canExecute!==false || quote.transaction!==null ||
      !/^[1-9][0-9]*$/.test(quote.outputAmount)) {
    throw Error('SPOT_QUOTE_IDENTITY_MISMATCH');
  }
  const now=(dependencies.now ?? (()=>new Date()))();
  const fetchedAt=now.toISOString();
  return {
    tokenMint,direction:request.direction,amount:request.amount,
    inputMint,outputMint,inputAmountBaseUnits:exactInput.toString(),
    estimatedOutputAmountBaseUnits:quote.outputAmount,
    estimatedOutput:unitsToDecimal(quote.outputAmount,
      request.direction==='buy'?mint.decimals:SOL_DECIMALS),
    estimatedSymbol:request.direction==='buy'?'tokens':'SOL',
    tokenDecimals:mint.decimals,
    tokenProgram:mint.ownerProgram===TOKEN_2022_PROGRAM_ID.toBase58()?'Token-2022':'SPL Token',
    route:{label:'Automatic',engine:quote.router,venues:quote.venues},
    feeBps:quote.feeBps,priceImpactPct:quote.priceImpactPct,
    fetchedAt,expiresAt:new Date(now.getTime()+15000).toISOString(),
    executionEnabled:false,estimateOnly:true,
  };
}

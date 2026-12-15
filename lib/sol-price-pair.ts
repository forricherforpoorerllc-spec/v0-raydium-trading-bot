/** Read-only DexScreener display-price source.
 * Never use a token/USDC pair or SOL/token reverse quote as SOL-native pricing.
 * When an executable on-chain pool is known, a DIFFERENT SOL pool is not
 * proof of that pool's price; wait for its own verified index.
 */
export interface SolDisplayPair {
  chainId?:string;pairAddress?:string;dexId?:string;url?:string;
  baseToken?:{address?:string;name?:string;symbol?:string};
  quoteToken?:{address?:string;name?:string;symbol?:string};
  priceNative?:string;priceUsd?:string;
  liquidity?:{usd?:number};volume?:{h24?:number};fdv?:number;
  txns?:{h24?:{buys?:number;sells?:number}};
  info?:{imageUrl?:string};
}
export const SOL_PRICE_QUOTE_MINT='So11111111111111111111111111111111111111112';

export function selectVerifiedSolDisplayPair(
  pairs:readonly SolDisplayPair[],tokenMint:string,knownPoolId?:string,
):SolDisplayPair|null {
  if(!Array.isArray(pairs)||typeof tokenMint!=='string'||!tokenMint)
    return null;
  const solPairs=pairs.filter(p=>p?.chainId==='solana'&&
    p.baseToken?.address===tokenMint &&
    p.quoteToken?.address===SOL_PRICE_QUOTE_MINT);
  if(knownPoolId)
    return solPairs.find(p=>p.pairAddress===knownPoolId)??null;
  return solPairs.reduce<SolDisplayPair|null>((best,p)=>{
    const liq=Number(p.liquidity?.usd);
    const b=Number(best?.liquidity?.usd);
    return !best||(Number.isFinite(liq)?liq:0)>(Number.isFinite(b)?b:0)
      ?p:best;
  },null);
}

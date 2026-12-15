import {selectVerifiedSolDisplayPair,SOL_PRICE_QUOTE_MINT} from '../../lib/sol-price-pair';
const TOKEN='TestTokenMint111111111111111111111111111111111';
const OTHER='OtherQuoteMint11111111111111111111111111111111';
const make=(quote:string,pool:string,extra:Record<string,unknown>={})=>({
  chainId:'solana',pairAddress:pool,
  baseToken:{address:TOKEN},quoteToken:{address:quote},
  priceNative:'10',priceUsd:'100',liquidity:{usd:1000},...extra,
});
describe('token display price uses the requested SOL pair and pool only',()=>{
  test('rejects high-liquidity USDC and wrong-base price sources',()=>{
    const wrong=make(OTHER,'other',{liquidity:{usd:900000}});
    const reversed=make(TOKEN,'reversed',{baseToken:{address:SOL_PRICE_QUOTE_MINT}});
    const correct=make(SOL_PRICE_QUOTE_MINT,'correct',{priceNative:'0.002'});
    expect(selectVerifiedSolDisplayPair([wrong,reversed,correct],TOKEN))
      .toEqual(correct);
  });
  test('matches known executable pool, not a higher-volume unrelated SOL pool',()=>{
    const different=make(SOL_PRICE_QUOTE_MINT,'unrelated',{liquidity:{usd:900000}});
    const exact=make(SOL_PRICE_QUOTE_MINT,'expected',{liquidity:{usd:100}});
    expect(selectVerifiedSolDisplayPair([different,exact],TOKEN,'expected'))
      .toEqual(exact);
    expect(selectVerifiedSolDisplayPair([different],TOKEN,'expected'))
      .toBeNull();
  });
  test('never displays a non-SOL pair as SOL market pricing',()=>{
    expect(selectVerifiedSolDisplayPair([make(OTHER,'usdc')],TOKEN)).toBeNull();
    expect(selectVerifiedSolDisplayPair([],TOKEN)).toBeNull();
    expect(selectVerifiedSolDisplayPair([make(SOL_PRICE_QUOTE_MINT,'wrongchain',{chainId:'ethereum'})],TOKEN))
      .toBeNull();
  });
  test('selects highest-liquidity SOL market when no pool is known',()=>{
    const small=make(SOL_PRICE_QUOTE_MINT,'small',{liquidity:{usd:200}});
    const large=make(SOL_PRICE_QUOTE_MINT,'large',{liquidity:{usd:900}});
    expect(selectVerifiedSolDisplayPair([small,large],TOKEN)).toEqual(large);
  });
});

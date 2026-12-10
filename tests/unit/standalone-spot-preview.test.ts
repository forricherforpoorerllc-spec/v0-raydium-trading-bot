import {PublicKey} from '@solana/web3.js';
import {TOKEN_PROGRAM_ID,TOKEN_2022_PROGRAM_ID} from '@solana/spl-token';
import {
  decimalToUnits,unitsToDecimal,
  previewStandaloneSpotSwap,readStandaloneTokenMint,
} from '../../src/standaloneSpotPreview';
import {JUPITER_SOL_MINT,JupiterRouteQuote} from '../../src/jupiterQuote';

const mint='J8xJDFv4WL4JaFqWqiEwmE5NY44mYcCH7ZxjxmeJJXbU';
const token2022={decimals:6,ownerProgram:TOKEN_2022_PROGRAM_ID.toBase58(),initialized:true};
const spl={decimals:9,ownerProgram:TOKEN_PROGRAM_ID.toBase58(),initialized:true};
const baseQuote:JupiterRouteQuote={
  source:'jupiter-v2-quote-only',inputMint:JUPITER_SOL_MINT,outputMint:mint,
  inputAmount:'1000000',outputAmount:'207163533',router:'metis',feeBps:10,
  priceImpactPct:'-0.003',venues:['Meteora DLMM','Raydium CP'],
  fetchedAt:'2026-12-10T19:00:00.000Z',canExecute:false,transaction:null,
};
const deps={
  readMint:jest.fn(async()=>token2022),
  quote:jest.fn(async()=>baseQuote),
  now:()=>new Date('2026-12-10T19:30:00.000Z'),
};

describe('standalone user-facing automatic Solana swap preview',()=>{
  beforeEach(()=>{deps.readMint.mockClear();deps.quote.mockClear();});
  test('exact Token-2022 decimal conversions do not use JS floating-point amounts',()=>{
    expect(decimalToUnits('0.001',9).toString()).toBe('1000000');
    expect(decimalToUnits('1.000001',6).toString()).toBe('1000001');
    expect(unitsToDecimal('207163533',6)).toBe('207.163533');
    expect(unitsToDecimal('1000000',9)).toBe('0.001');
    expect(decimalToUnits('18446744073709551615',0).toString()).toBe('18446744073709551615');
    expect(()=>decimalToUnits('18446744073709551616',0)).toThrow('SPOT_AMOUNT_OUT_OF_RANGE');
  });
  test.each(['-1','1e-3','NaN','Infinity','1,000','0','0.0000000001','1.0000000000'])(
    'refuses invalid or unrepresentable 9-decimal SOL input: %s',
    amount=>{
      expect(()=>decimalToUnits(amount,9)).toThrow();
    },
  );
  test('valid buy preview auto-routes through Jupiter and respects onchain mint decimals',async()=>{
    const res=await previewStandaloneSpotSwap({
      tokenMint:mint,direction:'buy',amount:'0.001',
    },deps);
    expect(res).toMatchObject({
      tokenMint:mint,direction:'buy',amount:'0.001',
      inputMint:JUPITER_SOL_MINT,outputMint:mint,
      inputAmountBaseUnits:'1000000',
      estimatedOutputAmountBaseUnits:'207163533',
      estimatedOutput:'207.163533',estimatedSymbol:'tokens',
      tokenDecimals:6,tokenProgram:'Token-2022',
      route:{label:'Automatic',engine:'metis',venues:['Meteora DLMM','Raydium CP']},
      feeBps:10,expiresAt:'2026-12-10T19:30:15.000Z',
      executionEnabled:false,estimateOnly:true,
    });
    expect(deps.readMint).toHaveBeenCalledWith(mint);
    expect(deps.quote).toHaveBeenCalledWith({
      inputMint:JUPITER_SOL_MINT,outputMint:mint,amountBaseUnits:'1000000',
    });
  });
  test('sell preview uses exact token decimals and estimates SOL output',async()=>{
    const testDeps={
      readMint:jest.fn(async()=>token2022),
      quote:jest.fn(async()=>({...baseQuote,
        inputMint:mint,outputMint:JUPITER_SOL_MINT,inputAmount:'12500000',
        outAmount:undefined,outputAmount:'1480000',
      })),
    };
    const result=await previewStandaloneSpotSwap({
      tokenMint:mint,direction:'sell',amount:'12.5',
    },testDeps as any);
    expect(testDeps.quote).toHaveBeenCalledWith({
      inputMint:mint,outputMint:JUPITER_SOL_MINT,amountBaseUnits:'12500000',
    });
    expect(result.estimatedOutput).toBe('0.00148');
    expect(result.estimatedSymbol).toBe('SOL');
  });
  test('normal SPL mint remains supported',async()=>{
    const result=await previewStandaloneSpotSwap({
      tokenMint:mint,direction:'buy',amount:'0.001',
    },{...deps,readMint:async()=>spl});
    expect(result.tokenProgram).toBe('SPL Token');
    expect(result.estimatedOutput).toBe('0.207163533');
  });
  test('read-only preview has a hard cap on SOL input',async()=>{
    await expect(previewStandaloneSpotSwap({
      tokenMint:mint,direction:'buy',amount:'5.000000001',
    },deps)).rejects.toThrow('SPOT_BUY_PREVIEW_MAX_5_SOL');
    expect(deps.quote).not.toHaveBeenCalled();
  });
  test('rejects corrupt Jupiter quote token pair and input amount',async()=>{
    await expect(previewStandaloneSpotSwap({
      tokenMint:mint,direction:'buy',amount:'0.001',
    },{...deps,quote:async()=>({...baseQuote,outputMint:JUPITER_SOL_MINT})}))
      .rejects.toThrow('SPOT_QUOTE_IDENTITY_MISMATCH');
    await expect(previewStandaloneSpotSwap({
      tokenMint:mint,direction:'buy',amount:'0.001',
    },{...deps,quote:async()=>({...baseQuote,inputAmount:'999999'})}))
      .rejects.toThrow('SPOT_QUOTE_IDENTITY_MISMATCH');
  });
  test('rejects returned execution or transaction data as not a preview',async()=>{
    await expect(previewStandaloneSpotSwap({
      tokenMint:mint,direction:'buy',amount:'0.001',
    },{...deps,quote:async()=>({...baseQuote,canExecute:true,transaction:'unsafe'} as any)}))
      .rejects.toThrow('SPOT_QUOTE_IDENTITY_MISMATCH');
  });
  test('rejects invalid token mint without requesting RPC or Jupiter',async()=>{
    await expect(previewStandaloneSpotSwap({
      tokenMint:'bad-token-address',direction:'buy',amount:'0.001',
    },deps)).rejects.toThrow('SPOT_INVALID_TOKEN_MINT');
    expect(deps.readMint).not.toHaveBeenCalled();
    expect(deps.quote).not.toHaveBeenCalled();
  });
  test('rejects unsupported mint program and uninitialized token',async()=>{
    await expect(previewStandaloneSpotSwap({
      tokenMint:mint,direction:'buy',amount:'0.001',
    },{...deps,readMint:async()=>({...token2022,initialized:false})}))
      .rejects.toThrow('SPOT_UNSUPPORTED_TOKEN');
    await expect(previewStandaloneSpotSwap({
      tokenMint:mint,direction:'buy',amount:'0.001',
    },{...deps,readMint:async()=>({...token2022,ownerProgram:JUPITER_SOL_MINT})}))
      .rejects.toThrow('SPOT_UNSUPPORTED_TOKEN');
  });
  test('configured RPC fallback returns verified mint after transient first provider error',async()=>{
    const make=jest.fn((url:string)=>({
      getParsedAccountInfo:jest.fn(async()=> {
        if(url==='https://first.invalid')throw Error('429 rate limited');
        return {value:{
          owner:TOKEN_2022_PROGRAM_ID,
          data:{parsed:{type:'mint',info:{decimals:6,isInitialized:true}}},
        }};
      }),
    }));
    const out=await readStandaloneTokenMint(mint,{
      rpcUrls:['https://first.invalid','https://second.invalid'],
      connectionFactory:make as any,
    });
    expect(make).toHaveBeenCalledTimes(2);
    expect(out).toEqual(token2022);
  });
  test('configured RPC missing never silently switches to public endpoint',async()=>{
    await expect(readStandaloneTokenMint(mint,{rpcUrls:[]}))
      .rejects.toThrow('SPOT_RPC_NOT_CONFIGURED');
  });
  test('a valid public key that is not a token mint fails closed',async()=>{
    const make=()=>({
      getParsedAccountInfo:async()=>({value:{
        owner:new PublicKey(JUPITER_SOL_MINT),data:{parsed:{type:'account',info:{}}}
      }}),
    });
    await expect(readStandaloneTokenMint(mint,{
      rpcUrls:['https://first.invalid'],connectionFactory:make as any,
    })).rejects.toThrow('SPOT_ADDRESS_NOT_TOKEN_MINT');
  });
  test('a nonexistent mint address is not presented as tradable',async()=>{
    const make=()=>({getParsedAccountInfo:async()=>({value:null})});
    await expect(readStandaloneTokenMint(mint,{
      rpcUrls:['https://first.invalid'],connectionFactory:make as any,
    })).rejects.toThrow('SPOT_MINT_NOT_FOUND');
  });
});

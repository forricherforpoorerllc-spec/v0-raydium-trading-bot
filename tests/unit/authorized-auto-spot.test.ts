import {Connection} from '@solana/web3.js';
import {
  prepareAuthorizedAutoSpot,AuthorizedSpotRequest,PreparedAutoSpotDeps
} from '../../src/authorizedAutoSpot';
import type {JupiterPreparedSpotOrder} from '../../src/jupiterOrder';
import {selectSolQuotedRaydiumPool} from '../../src/pool-keys';
import {swapConfig} from '../../src/swapConfig';

const OWNER='J2jT394dEdrNyM4HWdctzwv9UMcFk1ziNqsZVteEmRdb';
const RAY='4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R';
const SOL='So11111111111111111111111111111111111111112';
const POOL='HcRKPTNnd6av9CUYAPmDZFvxFNdGQQXTxqa7ysYHG12o';
const PROGRAM='CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C';
const req:AuthorizedSpotRequest={owner:OWNER,tokenMint:RAY,
  direction:'buy',inputAmountBaseUnits:'1000000'};
const conn={} as Connection;
const market={kind:'raydium-direct' as const,pool:{
  id:POOL,programId:PROGRAM,mintA:{address:SOL},mintB:{address:RAY}},
  poolId:POOL,poolType:'CPMM' as const};
const order=(patch:Record<string,unknown>={})=>({
  source:'jupiter-v2-unexecuted-order',inputMint:SOL,outputMint:RAY,
  taker:OWNER,feePayer:OWNER,inputAmountBaseUnits:'1000000',
  expectedOutputAmountBaseUnits:'110000',quotedFeeBps:0,router:'metis',
  requestId:'test-request',transactionBase64:'A'.repeat(200),
  transactionBytes:150,messageVersion:'v0',requiredSigners:[OWNER],
  lastValidBlockHeight:1000,expiresAt:null,fetchedAt:new Date().toISOString(),
  readyForAutomaticExecution:false,signed:false,broadcast:false,
  ...patch,
}) as JupiterPreparedSpotOrder;
const direct=(output='100000',pool=market)=>async()=>({
  market:pool,expectedOutputBaseUnits:output,feeLamports:'35000'});
const jupiter=(output='110000',candidate=order())=>async()=>({
  order:candidate,expectedOutputBaseUnits:output,feeLamports:'9000'});
const make=(overrides:Partial<PreparedAutoSpotDeps>={}):PreparedAutoSpotDeps=>({
  directQuote:direct(),jupiterQuote:jupiter(),now:()=>Date.now(),...overrides,
});

describe('authorized spot engine: actual adapter routing boundary',()=>{
  test('Jupiter selected when it offers the better net output',async()=>{
    const result=await prepareAuthorizedAutoSpot(req,conn,make());
    expect(result.selection.chosen).toBe('jupiter');
    expect(result.selection.compared).toBe(true);
    expect(result.candidate.kind).toBe('jupiter');
    expect(result.quotes).toHaveLength(2);
  });
  test('direct Raydium selected when it offers higher net value',async()=>{
    const result=await prepareAuthorizedAutoSpot(req,conn,make({
      directQuote:direct('120000'),jupiterQuote:jupiter('110000'),
    }));
    expect(result.selection.chosen).toBe('raydium-direct');
    expect(result.candidate.kind).toBe('raydium-direct');
  });
  test('direct does not accept wrong AMM program or pool mint; uses valid Jupiter order',async()=>{
    const invalid={...market,pool:{...market.pool,programId:OWNER}};
    const result=await prepareAuthorizedAutoSpot(req,conn,make({
      directQuote:direct('999999',invalid),
    }));
    expect(result.selection.chosen).toBe('jupiter');
    expect(result.selection.compared).toBe(false);
    expect(result.unavailable.join(' ')).toMatch(/DIRECT_POOL_PROGRAM_MISMATCH/);
  });
  test('malformed Jupiter destination never falls into direct adapter',async()=>{
    const result=await prepareAuthorizedAutoSpot(req,conn,make({
      jupiterQuote:jupiter('999999',order({outputMint:OWNER})),
    }));
    expect(result.selection.chosen).toBe('raydium-direct');
    expect(result.selection.compared).toBe(false);
    expect(result.unavailable.join(' ')).toMatch(/JUPITER_ORDER_INTENT_MISMATCH/);
  });
  test('only Jupiter available does not invent a direct venue',async()=>{
    const result=await prepareAuthorizedAutoSpot(req,conn,make({
      directQuote:async()=>{throw Error('RPC 429');}
    }));
    expect(result.selection.chosen).toBe('jupiter');
    expect(result.unavailable.join(' ')).toMatch(/RPC 429/);
  });
  test('temporary all-provider RPC 429 re-quotes before signing and recovers',async()=>{
    let directCalls=0;
    const result=await prepareAuthorizedAutoSpot(req,conn,make({
      directQuote:async()=>{
        directCalls++;
        if(directCalls===1)throw Error('RPC_ERROR, 429 Too Many Requests');
        return {market,expectedOutputBaseUnits:'100000',feeLamports:'35000'};
      },
      jupiterQuote:async()=>{throw Error('JUPITER_INSTRUCTION_LOOKUP_RPC_FAILED');},
    }));
    expect(directCalls).toBe(2);
    expect(result.selection.chosen).toBe('raydium-direct');
    expect(result.unavailable.join(' ')).toMatch(/LOOKUP_RPC_FAILED/);
  });
  test('only direct Raydium available does not invent a Jupiter venue',async()=>{
    const result=await prepareAuthorizedAutoSpot(req,conn,make({
      jupiterQuote:async()=>{throw Error('JUPITER_ORDER_HTTP_400');}
    }));
    expect(result.selection.chosen).toBe('raydium-direct');
  });
  test('no valid executable venue fails without signing or broadcast',async()=>{
    await expect(prepareAuthorizedAutoSpot(req,conn,make({
      directQuote:async()=>{throw Error('RPC 429');},
      jupiterQuote:async()=>{throw Error('Jupiter 429');},
    }))).rejects.toThrow(/NO_EXECUTABLE_ROUTE/);
  });
  test('separate requests reselect independently; no sticky venue',async()=>{
    let output=85000;
    const deps=make({jupiterQuote:async()=>({
      order:order(),expectedOutputBaseUnits:String(output),feeLamports:'9000',
    })});
    const one=await prepareAuthorizedAutoSpot(req,conn,deps);
    output=130000;
    const two=await prepareAuthorizedAutoSpot(req,conn,deps);
    expect(one.selection.chosen).toBe('raydium-direct');
    expect(two.selection.chosen).toBe('jupiter');
  });
  test('CPMM discovery does not mistake a higher-liquidity AMM for a CPMM',()=>{
    const pools=[
      {id:POOL,programId:swapConfig.RAYDIUM_AMM_V4,type:'Standard',
        mintA:{address:SOL},mintB:{address:RAY}},
      {id:POOL,programId:PROGRAM,type:'Standard',
        mintA:{address:SOL},mintB:{address:RAY}},
    ];
    expect(selectSolQuotedRaydiumPool(pools,RAY)?.poolType).toBe('AMM');
    const cpmm=selectSolQuotedRaydiumPool(pools,RAY,'CPMM');
    expect(cpmm?.poolType).toBe('CPMM');
    expect(cpmm?.poolId).toBe(POOL);
  });
  test('exact sell mint orientation is bound to validated Jupiter order',async()=>{
    const sell={...req,direction:'sell' as const,inputAmountBaseUnits:'50000'};
    const orderSell=order({inputMint:RAY,outputMint:SOL,inputAmountBaseUnits:'50000'});
    const result=await prepareAuthorizedAutoSpot(sell,conn,make({
      directQuote:async()=>{throw Error('unsupported direct pool');},
      jupiterQuote:async()=>({order:orderSell,
        expectedOutputBaseUnits:'980000',feeLamports:'8000'}),
    }));
    expect(result.selection.chosen).toBe('jupiter');
  });
});

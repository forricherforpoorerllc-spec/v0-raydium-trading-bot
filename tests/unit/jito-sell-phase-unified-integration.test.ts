/** Actual session sell-phase orchestration delegates to grouped Jito router.
 * Real source and fee-settlement entrypoints are tested separately; only
 * their external sender is mocked here. Never broadcasts or funds wallets.
 */
import {Keypair} from '@solana/web3.js';
import bs58 from 'bs58';
import {swapConfig} from '../../src/swapConfig';
import {executeApprovedUnifiedJitoSellBundle} from '../../src/unifiedSpotRouter';
import {loadTradingConfig,routedJitoSellPhase,setTradingEventCallback} from '../../src/startTrading';
import type RaydiumSwap from '../../src/RaydiumSwap';

jest.mock('../../src/unifiedSpotRouter',()=>({
  executeApprovedUnifiedSpotOrder:jest.fn(),
  executeApprovedUnifiedJitoBuyBundle:jest.fn(),
  executeApprovedUnifiedJitoSellBundle:jest.fn(),
}));
const grouped=executeApprovedUnifiedJitoSellBundle as jest.Mock;
const admin=Keypair.generate(),mint=Keypair.generate().publicKey.toBase58();
const signers=Array.from({length:4},()=>Keypair.generate());
const wallets=signers.map((key,i)=>({swap:{
  keypair:key,connection:{},
  getTokenBalance:jest.fn(async()=>2),getTokenDecimals:jest.fn(async()=>6),
  swap:jest.fn(async()=>{throw Error('LEGACY_DIRECT_SELL_PROHIBITED')}),
} as unknown as RaydiumSwap,number:i+1}));

describe('session Jito sell loop dispatch and independent fee-verified events',()=>{
  const saved=new Map<string,string|undefined>();
  const old={jito:swapConfig.JITO_ENABLED,dry:swapConfig.DRY_RUN,
    sell:swapConfig.sellDuration,holder:swapConfig.HOLDER_SELL_DURATION_MS,
    loop:swapConfig.loopInterval,jitter:swapConfig.LAP_DURATION_JITTER_PERCENT,
    min:swapConfig.minSellPercentage,max:swapConfig.maxSellPercentage};
  const keys=['TOKEN_ADDRESS','ADMIN_WALLET_PRIVATE_KEY','BOT_SESSION_ID',
    ...signers.map((_,i)=>'WALLET_PRIVATE_KEY_'+(i+1))];
  let events:any[]=[];
  beforeEach(()=>{
    jest.clearAllMocks();grouped.mockReset();events=[];
    for(const key of keys)saved.set(key,process.env[key]);
    process.env.TOKEN_ADDRESS=mint;
    process.env.ADMIN_WALLET_PRIVATE_KEY=bs58.encode(admin.secretKey);
    process.env.BOT_SESSION_ID='jito-sell-loop';
    signers.forEach((key,i)=>{
      process.env['WALLET_PRIVATE_KEY_'+(i+1)]=bs58.encode(key.secretKey);
    });
    swapConfig.JITO_ENABLED=true;swapConfig.DRY_RUN=false;
    swapConfig.sellDuration=5000;swapConfig.loopInterval=1;
    swapConfig.LAP_DURATION_JITTER_PERCENT=0;
    swapConfig.minSellPercentage=50;swapConfig.maxSellPercentage=50;
    loadTradingConfig();setTradingEventCallback((type,data)=>events.push({type,...data}));
  });
  afterEach(()=>{
    setTradingEventCallback(()=>{});
    Object.assign(swapConfig,{
      JITO_ENABLED:old.jito,DRY_RUN:old.dry,sellDuration:old.sell,
      HOLDER_SELL_DURATION_MS:old.holder,loopInterval:old.loop,
      LAP_DURATION_JITTER_PERCENT:old.jitter,
      minSellPercentage:old.min,maxSellPercentage:old.max,
    });
    for(const [key,value] of saved){
      if(value===undefined)delete process.env[key];else process.env[key]=value;
    }
    saved.clear();
  });
  test('four sells share one admin-funded bundle; no legacy sell is called',async()=>{
    const flag={value:true};
    grouped.mockImplementation(async(legs:any[],_conn:any,tip:Keypair,approval:any)=>{
      expect(legs).toHaveLength(4);
      expect(tip).toBe(admin);
      expect(approval).toEqual({
        approvedFeeBps:50,sessionId:'jito-sell-loop',settlementMode:'lap',
      });
      flag.value=false;
      return {bundleId:'one-bundled-sell',trades:legs.map((leg:any,i:number)=>({
        owner:leg.request.owner,
        receipt:{signature:'verified_jito_sell_'+i,netSolDeltaLamports:'1200000'},
        platformFee:{rateBps:50,state:'accrued',feeLamports:'6000',signature:''},
      }))};
    });
    await routedJitoSellPhase(wallets,admin,flag);
    expect(grouped).toHaveBeenCalledTimes(1);
    expect(grouped.mock.calls[0][0].every((leg:any)=>
      leg.request.direction==='sell'&&leg.request.inputAmountBaseUnits==='1000000')).toBe(true);
    expect(events).toHaveLength(4);
    expect(events.every(e=>e.type==='sell')).toBe(true);
    wallets.forEach(w=>expect(w.swap.swap).not.toHaveBeenCalled());
  });
  test('signed unknown Jito sell stops the phase; no fallback and no success feed',async()=>{
    const flag={value:true};
    const original=Object.assign(new Error('JITO_SUBMISSION_OUTCOME_UNKNOWN'),{
      jitoGroupSwapSignatures:['original-1','original-2'],
    });
    grouped.mockRejectedValue(original);
    await expect(routedJitoSellPhase(wallets,admin,flag)).rejects.toBe(original);
    expect(grouped).toHaveBeenCalledTimes(1);
    expect(events).toHaveLength(0);
    wallets.forEach(w=>expect(w.swap.swap).not.toHaveBeenCalled());
  });
});

/** Jito grouped SELL legs use the actual unified router, mocked network adapters. */
import {Connection,Keypair} from '@solana/web3.js';
import {swapConfig} from '../../src/swapConfig';
import {
  executeApprovedUnifiedJitoSellBundle,ApprovedJitoBuyGroupDeps,
} from '../../src/unifiedSpotRouter';
import type {ForwardSpotIntent,ForwardJupiterCandidate} from '../../src/spotForwardAdapters';
import {accrueFinalizedLapTradeFee} from '../../src/lapTradeFeeLedger';

jest.mock('../../src/authorizedSpotForward',()=>({
  ...jest.requireActual('../../src/authorizedSpotForward'),
  executeUnderForwardWalletLock:jest.fn(async (_o:string,fn:()=>Promise<any>)=>fn()),
  executeUnderForwardWalletGroupLocks:jest.fn(async (_o:string[],fn:()=>Promise<any>)=>fn()),
}));
jest.mock('../../src/lapTradeFeeLedger',()=>({
  sumOutstandingLapFees:jest.fn(()=>0n),
  accrueFinalizedLapTradeFee:jest.fn(async (trade:{swapSignature:string})=>({
    feeLamports:'6150',payee:swapConfig.PLATFORM_FEE_WALLET,
    swapSignature:trade.swapSignature,
  })),
}));
const mint=Keypair.generate().publicKey.toBase58();
const admin=Keypair.generate(),signers=Array.from({length:4},()=>Keypair.generate());
const legs=signers.map(signer=>({request:{
  owner:signer.publicKey.toBase58(),tokenMint:mint,
  direction:'sell' as const,inputAmountBaseUnits:'1000',tokenDecimals:6,
},signer}));
const getBalance=jest.fn(async()=>100_000_000);
const conn={getBalance} as unknown as Connection;
const approval={approvedFeeBps:50 as const,sessionId:'jito-sells',settlementMode:'lap' as const};
function candidate(intent:ForwardSpotIntent):ForwardJupiterCandidate{
  const now=Date.now();
  return {venue:'jupiter-build',router:'metis',intent,checkedAt:now,
    quote:{venue:'jupiter-build',router:'metis',inputMint:intent.inputMint,
      outputMint:intent.outputMint,inputAmountBaseUnits:intent.inputAmountBaseUnits,
      expectedOutputBaseUnits:'1234567',estimatedNativeFeeLamports:'5000',
      observedAtMs:now},order:{} as ForwardJupiterCandidate['order']};
}
function harness(){
  const prep=jest.fn(async (intent:ForwardSpotIntent)=>candidate(intent));
  const sign=jest.fn(async (c:ForwardJupiterCandidate)=>({
    candidate:c,signature:'sell_sig_'+c.intent.owner,
    transaction:{} as any,signedMessage:Buffer.from('sell'),signedTransactionBase64:'signed',
  }));
  const reserve=jest.fn(),unknown=jest.fn();
  const submit=jest.fn(async (txs:any[])=>({
    status:'landed' as const,bundleId:'one_sell_bundle_one_tip',
    signatures:legs.slice(0,txs.length).map(l=>'sell_sig_'+l.request.owner),
  }));
  const finalize=jest.fn(async (item:{signature:string})=>({
    venue:'jupiter-build',router:'metis',direction:'sell',signature:item.signature,
    slot:888,feeLamports:5000,tokenDeltaBaseUnits:'-1000',
    netSolDeltaLamports:'1230000',explorerUrl:'https://solscan.io/tx/'+item.signature,
  }));
  const deps={prepareJitoBuild:prep,signGroupBuild:sign,reserveGroupBuild:reserve,
    markGroupUnknown:unknown,submitGroupBundle:submit,finalizeGroupBuild:finalize,
    reconcilePendingFee:jest.fn(async()=>undefined),assertNoPendingFee:jest.fn(),
  } as unknown as ApprovedJitoBuyGroupDeps;
  return {deps,prep,sign,reserve,unknown,submit,finalize};
}
describe('Jito sell group: same signed receipt, separate 50bps accrual, one admin tip',()=>{
  const oldTip=swapConfig.JITO_TIP_LAMPORTS,oldDry=swapConfig.DRY_RUN;
  const oldEnv=process.env.DRY_RUN;
  beforeEach(()=>{
    jest.clearAllMocks();getBalance.mockResolvedValue(100_000_000);
    swapConfig.JITO_TIP_LAMPORTS=10000;swapConfig.DRY_RUN=false;
    process.env.DRY_RUN='false';
  });
  afterAll(()=>{
    swapConfig.JITO_TIP_LAMPORTS=oldTip;swapConfig.DRY_RUN=oldDry;
    if(oldEnv===undefined)delete process.env.DRY_RUN;
    else process.env.DRY_RUN=oldEnv;
  });
  test('four sells, one bundle and one admin-paid tip, four independent fee accruals',async()=>{
    const h=harness();
    const result=await executeApprovedUnifiedJitoSellBundle(legs,conn,admin,approval,h.deps);
    expect(h.prep).toHaveBeenCalledTimes(4);
    expect(h.prep.mock.calls.every(c=>c[0].direction==='sell')).toBe(true);
    expect(h.sign).toHaveBeenCalledTimes(4);
    expect(h.reserve).toHaveBeenCalledTimes(4);
    expect(h.submit).toHaveBeenCalledTimes(1);
    expect(h.submit.mock.calls[0][0]).toHaveLength(4);
    expect(h.submit.mock.calls[0][2]).toBe(admin);
    expect(h.finalize).toHaveBeenCalledTimes(4);
    expect(accrueFinalizedLapTradeFee).toHaveBeenCalledTimes(4);
    expect(result.bundleId).toBe('one_sell_bundle_one_tip');
    expect(result.trades.map(r=>r.owner)).toEqual(legs.map(l=>l.request.owner));
    expect(result.trades.every(r=>r.platformFee.state==='accrued'&&
      r.platformFee.rateBps===50&&r.receipt.direction==='sell')).toBe(true);
  });
  test('network-fee reserve failure blocks the entire sell group before signing',async()=>{
    const h=harness();getBalance.mockResolvedValue(40000);
    await expect(executeApprovedUnifiedJitoSellBundle(legs,conn,admin,approval,h.deps))
      .rejects.toThrow('UNIFIED_SPOT_LAP_SELL_NETWORK_SOL_INSUFFICIENT');
    expect(h.sign).not.toHaveBeenCalled();expect(h.submit).not.toHaveBeenCalled();
  });
  test('unknown Jito submission locks all sells, never retries or falsely accrues fees',async()=>{
    const h=harness();h.submit.mockRejectedValue(Error('JITO_SUBMISSION_OUTCOME_UNKNOWN'));
    await expect(executeApprovedUnifiedJitoSellBundle(legs,conn,admin,approval,h.deps))
      .rejects.toThrow('JITO_SUBMISSION_OUTCOME_UNKNOWN');
    expect(h.submit).toHaveBeenCalledTimes(1);
    expect(h.unknown).toHaveBeenCalledTimes(4);
    expect(h.finalize).not.toHaveBeenCalled();
    expect(accrueFinalizedLapTradeFee).not.toHaveBeenCalled();
  });
  test('receipt signature mismatch blocks settlement for the affected sell',async()=>{
    const h=harness();h.finalize.mockResolvedValue({
      venue:'jupiter-build',router:'metis',direction:'sell',signature:'NOT_THE_BUNDLED_SIGNATURE',
      slot:888,feeLamports:5000,tokenDeltaBaseUnits:'-1000',
      netSolDeltaLamports:'1230000',explorerUrl:'https://solscan.io/tx/invalid',
    });
    await expect(executeApprovedUnifiedJitoSellBundle(legs,conn,admin,approval,h.deps))
      .rejects.toThrow('RECEIPT_SIGNATURE_MISMATCH');
    expect(accrueFinalizedLapTradeFee).not.toHaveBeenCalled();
  });
  test('buy legs and duplicate sell wallets cannot be passed as sell group',async()=>{
    const h=harness();
    await expect(executeApprovedUnifiedJitoSellBundle([
      {...legs[0],request:{...legs[0].request,direction:'buy'}},
    ],conn,admin,approval,h.deps)).rejects.toThrow('SIGNER_OR_DIRECTION_MISMATCH');
    await expect(executeApprovedUnifiedJitoSellBundle([
      legs[0],legs[0],
    ],conn,admin,approval,h.deps)).rejects.toThrow('DUPLICATE_WALLET');
    expect(h.submit).not.toHaveBeenCalled();
  });
});

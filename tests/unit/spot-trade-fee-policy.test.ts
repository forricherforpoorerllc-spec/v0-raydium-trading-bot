import {SPOT_TRADE_FEE_BPS,quoteSpotTradeFee,
  grossSpotSellProceedsFromReceipt} from '../../src/spotTradeFeePolicy';
import {swapConfig} from '../../src/swapConfig';

describe('0.5% per finalized swap alongside original 1.5% distribution fee',()=>{
  it('uses 50 bps per swap and preserves the distinct original 150 bps distribution rate',()=>{
    expect(SPOT_TRADE_FEE_BPS).toBe(50);
    expect(swapConfig.PLATFORM_FEE_BPS).toBe(150);
    expect(swapConfig.PLATFORM_FEE_WALLET).toMatch(/^[1-9A-HJ-NP-Za-km-z]+$/);
  });
  it('quotes a 0.5% buy fee in lamports without charging it',()=>{
    const f=quoteSpotTradeFee('buy','1000000000');
    expect(f).toEqual({
      rateBps:50,notionalSolLamports:'1000000000',
      feeLamports:'5000000',basis:'buy-input-sol',
      status:'calculated-not-collected',
    });
  });
  it('quotes a 0.5% sell fee on gross SOL proceeds',()=>{
    const f=quoteSpotTradeFee('sell','2500000000');
    expect(f.feeLamports).toBe('12500000');
    expect(f.basis).toBe('sell-gross-output-sol');
  });
  it('exact integer math does not lose large positions',()=>{
    const f=quoteSpotTradeFee('buy','18446744073709551615');
    expect(f.feeLamports).toBe('92233720368547759');
  });
  it('rounds up only to an indivisible lamport',()=>{
    expect(quoteSpotTradeFee('buy','1').feeLamports).toBe('1');
    expect(quoteSpotTradeFee('sell','201').feeLamports).toBe('2');
    expect(quoteSpotTradeFee('buy','200').feeLamports).toBe('1');
  });
  it('rejects zero, decimals, negatives, excessive and unknown notionals',()=>{
    for(const raw of ['0','', '-1','1.5','1e9','01','18446744073709551616']){
      expect(()=>quoteSpotTradeFee('buy',raw)).toThrow();
    }
    expect(()=>quoteSpotTradeFee('bad' as any,'1000')).toThrow('INVALID_DIRECTION');
  });
  it('sale receipt net SOL + chain network fee derives gross before fees',()=>{
    expect(grossSpotSellProceedsFromReceipt('100000000','5000'))
      .toBe('100005000');
  });
  it('rejects receipts with negative output or overflow',()=>{
    expect(()=>grossSpotSellProceedsFromReceipt('-1','5000')).toThrow();
    expect(()=>grossSpotSellProceedsFromReceipt('18446744073709551615','5000')).toThrow('GROSS_OVERFLOW');
  });
});

import {confirmedSessionTransactionCounts} from '../../lib/wallet-transaction-count';
const item=(payer:string,signature:string,state:string,kind='swap')=>({payer,signature,state,kind} as any);
describe('real per-wallet session transaction counts',()=>{
  test('counts finalized direct and Jupiter/Jito wallet trades per wallet',()=>{
    const v=confirmedSessionTransactionCounts([
      item('walletA','sig1','confirmed'),item('walletA','sig2','confirmed'),
      item('walletB','sig3','confirmed','jito-bundle'),
      item('walletA','sig1','confirmed'), // duplicate receipt never double-counted
    ]);
    expect(v.get('walletA')).toBe(2);
    expect(v.get('walletB')).toBe(1);
  });
  test('does not present prepared, unresolved or failed trades as confirmed',()=>{
    const v=confirmedSessionTransactionCounts([
      item('walletA','sig4','prepared'),item('walletA','sig5','submitted'),
      item('walletA','sig6','unknown'),item('walletA','sig7','failed'),
      item('walletA','sig8','confirmed','pool-create'),
    ]);
    expect(v.get('walletA')).toBeUndefined();
  });
  test('an empty session has no trade count and does not invent activity',()=>{
    expect(confirmedSessionTransactionCounts([]).size).toBe(0);
  });
});

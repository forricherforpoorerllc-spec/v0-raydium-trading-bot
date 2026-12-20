import {Connection} from '@solana/web3.js';
import {prepareFreshCpmmBuy} from '../../src/automation/sniperPlan';
const owner='DQeSuTR5MnvYNXEdoU5vtnY6x6BoA1mxJFyKuxvN7ibs';
const pool='EAqrN4FAYuK7GK8n69uwx3d8mLzRmsLN9GMm2sMDyrPo';
const mint='8GTcgY7pN7Wm9tk8rMobsk6AX2GLWbdUgWkL4NtWPkDC';
const sol='So11111111111111111111111111111111111111112';
const proof={pool,mint,creationSignature:'3CPFXffHTo7WTotSK2uRZbQroAmVWCbPd4fTPmVDJpFXoqkfPxTTGYPDx8PXdJTQGoUM6rHgcTrLjcPxiEm2Wkr8',
  creationSlot:500,observedSlot:500,vaultA:owner,vaultB:sol,verifiedAt:10000,
  decimals:6,
  noTransactionSubmitted:true as const};
const conn={} as Connection;
const deps={verify:jest.fn(async()=>proof),now:()=>10000,
  quote:jest.fn((()=>({outputAmount:{lte:()=>false,gt:()=>false}})) as any),
  load:jest.fn(async()=>({poolInfo:{id:pool,programId:'CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C',
    mintA:{address:mint},mintB:{address:sol}},rpcData:{}}))};
test('prepares a bounded direct buy without signing or submitting',async()=>{
  const plan=await prepareFreshCpmmBuy(conn,pool,500,owner,'1000000',deps);
  expect(plan).toMatchObject({kind:'direct-fallback',
    request:{owner,tokenMint:mint,direction:'buy',inputAmountBaseUnits:'1000000',tokenDecimals:6},
    selectedVenue:'raydium-cpmm',estimatedPlatformFeeLamports:'5000'});
  expect(deps.verify).toHaveBeenCalledTimes(1);
  expect(deps.load).toHaveBeenCalledTimes(1);
});
test('over-cap request fails before any RPC read',async()=>{
  deps.verify.mockClear();deps.load.mockClear();
  await expect(prepareFreshCpmmBuy(conn,pool,500,owner,'5000001',deps))
    .rejects.toThrow('SNIPER_BUY_CAP_OR_OWNER_INVALID_NO_SEND');
  expect(deps.verify).not.toHaveBeenCalled();
  expect(deps.load).not.toHaveBeenCalled();
});
test('an SDK pool different from on-chain proof fails closed',async()=>{
  deps.load.mockResolvedValueOnce({poolInfo:{id:pool,programId:'CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C',
    mintA:{address:owner},mintB:{address:sol}},rpcData:{}});
  await expect(prepareFreshCpmmBuy(conn,pool,500,owner,'1000000',deps))
    .rejects.toThrow('SNIPER_EXECUTABLE_POOL_IDENTITY_MISMATCH_NO_SEND');
});

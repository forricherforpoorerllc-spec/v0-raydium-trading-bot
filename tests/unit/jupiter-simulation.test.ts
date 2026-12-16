import {Keypair,SystemProgram,TransactionMessage,VersionedTransaction} from '@solana/web3.js';
import {simulateStandaloneJupiterOrder} from '../../src/jupiterOrderSimulation';
import {JupiterPreparedSpotOrder} from '../../src/jupiterOrder';

const taker=Keypair.generate();
const mint='J8xJDFv4WL4JaFqWqiEwmE5NY44mYcCH7ZxjxmeJJXbU';
const tx=new VersionedTransaction(new TransactionMessage({
 payerKey:taker.publicKey,
 recentBlockhash:Keypair.generate().publicKey.toBase58(),
 instructions:[SystemProgram.transfer({
   fromPubkey:taker.publicKey,toPubkey:Keypair.generate().publicKey,lamports:1,
 })],
}).compileToV0Message());
const txBytes=Buffer.from(tx.serialize());
const order:JupiterPreparedSpotOrder={
 source:'jupiter-v2-unexecuted-order',inputMint:'So11111111111111111111111111111111111111112',
 outputMint:mint,taker:taker.publicKey.toBase58(),inputAmountBaseUnits:'1000000',
 expectedOutputAmountBaseUnits:'200000000',quotedFeeBps:10,router:'metis',
 requestId:'test-order',transactionBase64:txBytes.toString('base64'),
 transactionBytes:txBytes.length,messageVersion:'v0',
 feePayer:taker.publicKey.toBase58(),requiredSigners:[taker.publicKey.toBase58()],
 lastValidBlockHeight:457899999,expiresAt:null,
 fetchedAt:'2026-12-10T19:00:00Z',readyForAutomaticExecution:false,
 signed:false,broadcast:false,
};
const okValue={
 err:null,unitsConsumed:145000,
 logs:['Program success'],preTokenBalances:[],
 postTokenBalances:[{
   mint,owner:taker.publicKey.toBase58(),
   accountIndex:3,uiTokenAmount:{amount:'190000000',decimals:6,uiAmount:190,uiAmountString:'190'},
 }],
};
function conn(value:any=okValue){
 return {simulateTransaction:jest.fn(async()=>({context:{slot:100},value}))};
}
describe('actual Jupiter order read-only RPC simulation',()=>{
 test('evaluates assembled v0 bytes without sign/send and reads output token delta',async()=>{
   const c=conn();
   const result=await simulateStandaloneJupiterOrder(order,c as any);
   expect(result).toMatchObject({
     status:'simulated-success',transactionSimulationOnly:true,
     signed:false,broadcast:false,unitsConsumed:145000,
     estimatedTokenOutputBaseUnits:null,outputMint:mint,slot:100,
   });
   expect(c.simulateTransaction).toHaveBeenCalledTimes(1);
   const [actual,opts]=(c.simulateTransaction as jest.Mock).mock.calls[0];
   // Root Jest and trading subprocess install web3.js separately; their
   // constructors differ even when the serialized v0 transaction is identical.
   expect(actual.message.staticAccountKeys[0].toBase58()).toBe(taker.publicKey.toBase58());
   expect(Buffer.from(actual.serialize())).toEqual(txBytes);
   expect(opts).toMatchObject({
     sigVerify:false,replaceRecentBlockhash:true,commitment:'confirmed',
   });
 });
 test('reports an on-chain execution error as failure, not success',async()=>{
   const c=conn({...okValue,err:{InstructionError:[2,{Custom:6001}]}});
   const result=await simulateStandaloneJupiterOrder(order,c as any);
   expect(result.status).toBe('simulated-failure');
   expect(result.err).toEqual({InstructionError:[2,{Custom:6001}]});
 });
 test('does not infer token output from quote when RPC omits post balances',async()=>{
   const c=conn({...okValue,postTokenBalances:[]});
   const result=await simulateStandaloneJupiterOrder(order,c as any);
   expect(result.estimatedTokenOutputBaseUnits).toBeNull();
 });
 test('never infers token delta from unofficial simulated balance fields',async()=>{
   const pre={mint,owner:taker.publicKey.toBase58(),accountIndex:3,
     uiTokenAmount:{amount:'5000000',decimals:6,uiAmount:5,uiAmountString:'5'}};
   const c=conn({...okValue,preTokenBalances:[pre]});
   const result=await simulateStandaloneJupiterOrder(order,c as any);
   expect(result.estimatedTokenOutputBaseUnits).toBeNull();
 });
 test('refuses tampered fee payer and does not call RPC',async()=>{
   const c=conn();
   await expect(simulateStandaloneJupiterOrder({...order,feePayer:Keypair.generate().publicKey.toBase58()},c as any))
     .rejects.toThrow('JUPITER_SIMULATION_SIGNER_MISMATCH');
   expect(c.simulateTransaction).not.toHaveBeenCalled();
 });
 test('refuses a prepared order marked as signed or executable',async()=>{
   const c=conn();
   await expect(simulateStandaloneJupiterOrder({...order,signed:true} as any,c as any))
     .rejects.toThrow('JUPITER_SIMULATION_UNSAFE_ORDER_STATE');
   expect(c.simulateTransaction).not.toHaveBeenCalled();
 });
 test('refuses a transaction with inconsistent serialized length',async()=>{
   await expect(simulateStandaloneJupiterOrder({...order,transactionBytes:order.transactionBytes+1},conn() as any))
     .rejects.toThrow('JUPITER_SIMULATION_SIZE_MISMATCH');
 });
 test('normalizes RPC errors without leaking provider URLs',async()=>{
   const c={simulateTransaction:jest.fn(async()=>{throw Error('https://rpc-url?api-key=secret')})};
   await expect(simulateStandaloneJupiterOrder(order,c as any))
     .rejects.toThrow('JUPITER_SIMULATION_RPC_FAILED');
 });
 test('refuses malformed RPC response',async()=>{
   const c=conn({err:null});
   const fake={simulateTransaction:jest.fn(async()=>({value:{err:null}}))};
   await expect(simulateStandaloneJupiterOrder(order,fake as any))
     .rejects.toThrow('JUPITER_SIMULATION_INVALID_RPC_RESULT');
 });
});

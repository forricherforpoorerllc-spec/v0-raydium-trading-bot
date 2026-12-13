import {chooseForwardSpotRoute,ForwardQuote} from '../../src/spotForwardRoutes';
import {prepareForwardSpotPlan} from '../../src/authorizedSpotForward';
import type {ForwardSpotIntent,ForwardJupiterCandidate} from '../../src/spotForwardAdapters';
import {inspectForwardTransaction} from '../../src/spotForwardAdapters';
import {
  Connection,Keypair,PublicKey,TransactionMessage,TransactionInstruction,
  SystemProgram,VersionedTransaction,
} from '@solana/web3.js';
const SOL='So11111111111111111111111111111111111111112';
const RAY='4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R';
const OWNER='J2jT394dEdrNyM4HWdctzwv9UMcFk1ziNqsZVteEmRdb';
const NOW=1765555500000;
const buy={inputMint:SOL,outputMint:RAY,inputAmountBaseUnits:'1000000'};
const sell={inputMint:RAY,outputMint:SOL,inputAmountBaseUnits:'25000'};
function q(venue:ForwardQuote['venue'],output:string,fee='5000',req=buy):ForwardQuote{
  return {...req,venue,router:venue==='raydium-direct'?'cpmm':
    venue==='jupiter-build'?'metis':'dflow',
    expectedOutputBaseUnits:output,estimatedNativeFeeLamports:fee,observedAtMs:NOW};
}
describe('forward spot three-way selector',()=>{
  test('Order wins when it actually offers the best fee-adjusted buy',()=>{
    const result=chooseForwardSpotRoute(buy,[
      q('raydium-direct','100000'),q('jupiter-order','110000'),
      q('jupiter-build','105000')],{nowMs:NOW});
    expect(result).toMatchObject({venue:'jupiter-order',router:'dflow',comparedCount:3});
  });
  test('Build wins with a better executable route',()=>{
    const r=chooseForwardSpotRoute(buy,[
      q('raydium-direct','101000'),q('jupiter-order','102000'),
      q('jupiter-build','104000')],{nowMs:NOW});
    expect(r.venue).toBe('jupiter-build');
  });
  test('Direct CPMM wins with better net output',()=>{
    const r=chooseForwardSpotRoute(buy,[
      q('raydium-direct','120000'),q('jupiter-order','100000'),
      q('jupiter-build','103000')],{nowMs:NOW});
    expect(r.venue).toBe('raydium-direct');
  });
  test('For SOL sell output, deduct native network costs from output',()=>{
    const r=chooseForwardSpotRoute(sell,[
      q('raydium-direct','100000','35000',sell),
      q('jupiter-order','98000','10000',sell),
      q('jupiter-build','97000','5000',sell)],{nowMs:NOW});
    expect(r.venue).toBe('jupiter-build'); // 92k vs 88k vs 65k.
  });
  test('fee-adjusted route score deducts the 0.5% platform fee on sells',()=>{
    const r=chooseForwardSpotRoute(sell,[
      q('jupiter-build','1000000','5000',sell),
    ],{nowMs:NOW});
    expect(r.venue).toBe('jupiter-build');
    // 1,000,000 proceeds - 5,000 network - 5,000 platform = 990,000.
    expect(r.score).toBe('990000');
  });
  test('buy score accounts for 0.5% on SOL input without charging it',()=>{
    const r=chooseForwardSpotRoute(buy,[
      q('jupiter-build','100000','5000',buy),
    ],{nowMs:NOW});
    expect(r.score).toBe('99009');
  });
  test('No route fails before signing',()=>{
    expect(()=>chooseForwardSpotRoute(buy,[],{nowMs:NOW}))
      .toThrow('FORWARD_SPOT_NO_ELIGIBLE_EXECUTABLE_ROUTE');
  });
  test('Wrong mint, input, duplicate venue or stale quote fails closed',()=>{
    expect(()=>chooseForwardSpotRoute(buy,[q('jupiter-order','10000','5000',{...buy,outputMint:SOL})],{nowMs:NOW}))
      .toThrow('INVALID_ROUTE');
    expect(()=>chooseForwardSpotRoute(buy,[q('jupiter-order','10000'),q('jupiter-order','12000')],{nowMs:NOW}))
      .toThrow('INVALID_ROUTE');
    expect(()=>chooseForwardSpotRoute(buy,[{...q('jupiter-build','10000'),observedAtMs:NOW-30001}],{nowMs:NOW}))
      .toThrow('STALE_QUOTE');
  });
  test('Unfunded JupiterZ/OKX signer envelope cannot be marked eligible',()=>{
    expect(()=>chooseForwardSpotRoute(buy,[{...q('jupiter-order','150000'),router:'jupiterz'}],{nowMs:NOW}))
      .toThrow('UNTESTED_ROUTER');
    expect(()=>chooseForwardSpotRoute(buy,[{...q('jupiter-order','150000'),router:'okx'}],{nowMs:NOW}))
      .toThrow('UNTESTED_ROUTER');
  });
});
const request={owner:OWNER,tokenMint:RAY,direction:'buy' as const,
  inputAmountBaseUnits:'1000000'};
const intent:ForwardSpotIntent={...buy,owner:OWNER,direction:'buy'};
const bogusConn={} as Connection;
function fakeJupiter(venue:'jupiter-order'|'jupiter-build',out:string):ForwardJupiterCandidate{
  const quote=q(venue,out);
  return {venue,intent,router:venue==='jupiter-build'?'metis':'dflow',
    quote,order:{} as ForwardJupiterCandidate['order'],checkedAt:NOW};
}
describe('forward spot coordinator dispatch',()=>{
  test('when direct unavailable both funded Jupiter paths are eligible',async()=>{
    const p=await prepareForwardSpotPlan(request,bogusConn,{
      now:()=>NOW,
      direct:async()=>{throw Error('DIRECT_CPMM_NOT_AVAILABLE');},
      order:async()=>fakeJupiter('jupiter-order','100000'),
      build:async()=>fakeJupiter('jupiter-build','110000'),
    });
    expect(p.selection.venue).toBe('jupiter-build');
    expect(p.selection.comparedCount).toBe(2);
    expect(p.candidate.venue).toBe('jupiter-build');
    expect(p.unavailable.join(' ')).toMatch(/DIRECT_CPMM_NOT_AVAILABLE/);
  });
  test('unavailable Build does not silently impersonate an Order route',async()=>{
    const p=await prepareForwardSpotPlan(request,bogusConn,{
      now:()=>NOW,
      direct:async()=>{throw Error('CPMM_UNAVAILABLE');},
      order:async()=>fakeJupiter('jupiter-order','100000'),
      build:async()=>{throw Error('BUILD_RPC_UNAVAILABLE');},
    });
    expect(p.selection.venue).toBe('jupiter-order');
    expect(p.selection.comparedCount).toBe(1);
    expect(p.unavailable.join(' ')).toMatch(/BUILD_RPC_UNAVAILABLE/);
  });
  test('cross-venue candidate identity mismatch aborts the plan',async()=>{
    await expect(prepareForwardSpotPlan(request,bogusConn,{
      now:()=>NOW,
      direct:async()=>{throw Error('CPMM_UNAVAILABLE');},
      order:async()=>({...fakeJupiter('jupiter-order','100000'),
        intent:{...intent,outputMint:OWNER}}),
      build:async()=>{throw Error('BUILD_UNAVAILABLE');},
    })).rejects.toThrow('FORWARD_QUOTE_WRONG_EXECUTION_ADAPTER');
  });
});

describe('funded-tested DFlow and Metis signing envelopes',()=>{
  const key=new PublicKey(OWNER);
  const dflow=new PublicKey('DF1ow4tspfHX9JwWJsAb9epbkA8hmpSEAtxXy1V27QBH');
  const metis=new PublicKey('JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4');
  const account={pubkey:key,isSigner:true,isWritable:true};
  const makeTx=(program:PublicKey,n:number)=>new VersionedTransaction(
    new TransactionMessage({payerKey:key,
      recentBlockhash:Keypair.generate().publicKey.toBase58(),
      instructions:Array.from({length:n},()=>new TransactionInstruction({
        programId:program,keys:[account],data:Buffer.from([1]),
      }))}).compileToV0Message());
  test('DFlow accepts the 2-instruction envelope actually seen in funded QA',async()=>{
    const r=await inspectForwardTransaction(bogusConn,makeTx(dflow,2),intent,'dflow');
    expect(r.programIds).toEqual([dflow.toBase58(),dflow.toBase58()]);
    expect(BigInt(r.priorityLamports)).toBe(0n);
  });
  test('DFlow rejects extra third router instruction',async()=>{
    await expect(inspectForwardTransaction(bogusConn,makeTx(dflow,3),intent,'dflow'))
      .rejects.toThrow('FORWARD_ROUTER_INSTRUCTION_ENVELOPE_REJECTED');
  });
  test('Metis still requires exactly one swap instruction',async()=>{
    await expect(inspectForwardTransaction(bogusConn,makeTx(metis,2),intent,'metis'))
      .rejects.toThrow('FORWARD_ROUTER_INSTRUCTION_ENVELOPE_REJECTED');
  });
  test('One unauthorized SOL transfer to an outside account is rejected',async()=>{
    const outside=Keypair.generate().publicKey;
    const tx=new VersionedTransaction(new TransactionMessage({payerKey:key,
      recentBlockhash:Keypair.generate().publicKey.toBase58(),
      instructions:[
        new TransactionInstruction({programId:dflow,keys:[account],data:Buffer.from([1])}),
        SystemProgram.transfer({fromPubkey:key,toPubkey:outside,lamports:1000}),
      ]}).compileToV0Message());
    await expect(inspectForwardTransaction(bogusConn,tx,intent,'dflow'))
      .rejects.toThrow('FORWARD_UNAUTHORIZED_SOL_TRANSFER');
  });
});

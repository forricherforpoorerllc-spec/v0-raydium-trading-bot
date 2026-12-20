import {PublicKey,ParsedTransactionWithMeta} from '@solana/web3.js';
import {classifyCopySignal,planCopyIntent} from '../../src/automation/copySignal';

const wallet='DQeSuTR5MnvYNXEdoU5vtnY6x6BoA1mxJFyKuxvN7ibs';
const mint='8GTcgY7pN7Wm9tk8rMobsk6AX2GLWbdUgWkL4NtWPkDC';
const signature='3CPFXffHTo7WTotSK2uRZbQroAmVWCbPd4fTPmVDJpFXoqkfPxTTGYPDx8PXdJTQGoUM6rHgcTrLjcPxiEm2Wkr8';
const cpmm='CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C';
const balance=(amount:string,m=mint)=>({accountIndex:1,mint:m,owner:wallet,
  uiTokenAmount:{amount,decimals:6,uiAmount:null,uiAmountString:amount}});
function tx(pre='0',post='1000000',solBefore=100000000,solAfter=98000000){
  return {slot:500,blockTime:10,transaction:{signatures:[signature],message:{accountKeys:[
    {pubkey:new PublicKey(wallet),signer:true,writable:true}],
    instructions:[{programId:new PublicKey(cpmm),accounts:[],data:''}]}},
    meta:{err:null,fee:5000,preBalances:[solBefore],postBalances:[solAfter],
      preTokenBalances:[balance(pre)],postTokenBalances:[balance(post)],
      innerInstructions:[]}} as unknown as ParsedTransactionWithMeta;
}
describe('conservative copy signal',()=>{
  test('attributes an actual SOL/token buy and bounds follower principal',()=>{
    const s=classifyCopySignal(tx(),wallet,10000)!;
    expect(s).toMatchObject({direction:'buy',source:wallet,mint,
      sourceTokenDelta:'1000000',sourceSolDeltaLamports:'-2000000'});
    expect(planCopyIntent(s,0n,{maxBuyLamports:100000n,maxSignalAgeMs:1000},10500))
      .toMatchObject({direction:'buy',inputAmountBaseUnits:'100000'});
  });
  test('copies only the source sell fraction of follower inventory',()=>{
    const s=classifyCopySignal(tx('1000000','600000',98000000,99000000),wallet,10000)!;
    expect(planCopyIntent(s,250000n,{maxBuyLamports:100000n,maxSignalAgeMs:1000},10500))
      .toMatchObject({direction:'sell',inputAmountBaseUnits:'100000'});
  });
  test('classifies the funded Jupiter buy with an existing WSOL account closure',()=>{
    const actual=tx('0','60326',117490701,118190096);
    const wrapped='B8cqxmwQBRefvbzLUvyFCvosr6dabtDZgqjKQmyXhXos';
    actual.transaction.message.accountKeys.push({pubkey:new PublicKey(wrapped),
      signer:false,writable:true},{pubkey:new PublicKey(mint),signer:false,writable:true});
    actual.meta!.preBalances.push(1704806,2039280);
    actual.meta!.postBalances.push(0,2039280);
    actual.meta!.preTokenBalances![0].accountIndex=2;
    actual.meta!.postTokenBalances![0].accountIndex=2;
    actual.meta!.preTokenBalances!.push({accountIndex:1,mint:'So11111111111111111111111111111111111111112',
      owner:wallet,uiTokenAmount:{amount:'950331',decimals:9,uiAmount:0.000950331,
        uiAmountString:'0.000950331'}});
    const top=actual.transaction.message.instructions;
    top.push({programId:new PublicKey('11111111111111111111111111111111'),
      parsed:{type:'transfer',info:{source:wallet,destination:wrapped,lamports:1000000}}} as any);
    top.push({programId:new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA'),
      parsed:{type:'closeAccount',info:{account:wrapped,destination:wallet,owner:wallet}}} as any);
    const classified=classifyCopySignal(actual,wallet,10000)!;
    expect(classified).toMatchObject({direction:'buy',sourceInputLamports:'1000000',
      sourceSolDeltaLamports:'-1005411',sourceTokenDelta:'60326'});
    expect(planCopyIntent(classified,0n,{maxBuyLamports:2000000n,maxSignalAgeMs:1000},10500))
      .toMatchObject({direction:'buy',inputAmountBaseUnits:'1000000'});
    top.pop();
    expect(classifyCopySignal(actual,wallet,10000)).toBeNull();
  });
  test('rejects missing signer, non-DEX transfer, failed tx and multi-token ambiguity',()=>{
    const unsigned=tx();unsigned.transaction.message.accountKeys[0].signer=false;
    expect(classifyCopySignal(unsigned,wallet)).toBeNull();
    const transfer=tx();transfer.transaction.message.instructions=[];
    expect(classifyCopySignal(transfer,wallet)).toBeNull();
    const failed=tx();failed.meta!.err={InstructionError:[0,'InvalidArgument']};
    expect(classifyCopySignal(failed,wallet)).toBeNull();
    const multi=tx();multi.meta!.postTokenBalances!.push(balance('1','CjBy4cKvSqbkXxjK2nWQJGzND7oGvkhbnSWZ1RK3n92Z'));
    expect(classifyCopySignal(multi,wallet)).toBeNull();
  });
  test('stale signals and unverified sell inventory never create an order',()=>{
    const s=classifyCopySignal(tx(),wallet,10000)!;
    expect(()=>planCopyIntent(s,0n,{maxBuyLamports:100000n,maxSignalAgeMs:1000},12000))
      .toThrow('COPY_SIGNAL_STALE_NO_SEND');
    const sell=classifyCopySignal(tx('1000000','0',98000000,99000000),wallet,10000)!;
    expect(()=>planCopyIntent(sell,0n,{maxBuyLamports:100000n,maxSignalAgeMs:1000},10000))
      .toThrow('COPY_SELL_INVENTORY_UNVERIFIED_NO_SEND');
  });
});

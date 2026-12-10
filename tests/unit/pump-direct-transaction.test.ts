import {Keypair, PublicKey, TransactionMessage, TransactionInstruction, VersionedTransaction, SystemProgram} from '@solana/web3.js';
import BN from 'bn.js';
import {assertDirectPumpTransaction, DirectPumpIntent} from '../../src/pumpCurveDirect';

const PUMP=new PublicKey('6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P');
const trader=Keypair.generate();
const mint=Keypair.generate().publicKey;
const curve=PublicKey.findProgramAddressSync([Buffer.from('bonding-curve'),mint.toBuffer()],PUMP)[0];
function intent(direction:'buy'|'sell'='buy'):DirectPumpIntent {
  return {
    direction,mint:mint.toBase58(),user:trader.publicKey,amount:.01,
    slippageFraction:.05,priorityFeeSol:.00005,
  };
}
function u64(v:bigint){const b=Buffer.alloc(8);b.writeBigUInt64LE(v);return b}
function trade(side:'buy'|'sell'='buy',data?:Buffer) {
  return new TransactionInstruction({
    programId:PUMP,
    keys:[mint,curve,trader.publicKey].map(pubkey=>({pubkey,isSigner:pubkey.equals(trader.publicKey),isWritable:true})),
    data:data||Buffer.concat([Buffer.from(side==='buy'?'66063d1201daebea':'33e685a4017f83ad','hex'),u64(side==='buy'?100n:1000n),u64(side==='buy'?10_000_000n:1_040_000n)]),
  });
}
function tx(ixs:TransactionInstruction[],payer=trader.publicKey){
  return new VersionedTransaction(new TransactionMessage({
    payerKey:payer,recentBlockhash:Keypair.generate().publicKey.toBase58(),instructions:ixs,
  }).compileToV0Message());
}
const quote=new BN(1_100_000);
const sold=new BN(1_000);

describe('first-party bonding-curve instruction verification',()=>{
  test('normal direct buy passes exact on-chain program and amount',()=>{
    expect(()=>assertDirectPumpTransaction(tx([trade()]),intent(),quote,sold)).not.toThrow();
  });
  test('normal direct sell passes with slippage-protected minimum output',()=>{
    expect(()=>assertDirectPumpTransaction(tx([trade('sell')]),intent('sell'),quote,sold)).not.toThrow();
  });
  test('rejects wrong signer, wrong direction and multiple trades',()=>{
    expect(()=>assertDirectPumpTransaction(tx([trade()],Keypair.generate().publicKey),intent(),quote,sold)).toThrow('WRONG_SIGNER');
    expect(()=>assertDirectPumpTransaction(tx([trade('sell')]),intent('buy'),quote,sold)).toThrow('WRONG_TRADE_INSTRUCTION');
    expect(()=>assertDirectPumpTransaction(tx([trade(),trade()]),intent(),quote,sold)).toThrow('EXACTLY_ONE');
  });
  test('rejects arbitrary program, extra SOL and token drain',()=>{
    const evil = new TransactionInstruction({programId:Keypair.generate().publicKey,keys:[],data:Buffer.from([1])});
    expect(()=>assertDirectPumpTransaction(tx([evil,trade()]),intent(),quote,sold)).toThrow('UNAPPROVED_PROGRAM');
    const drain = SystemProgram.transfer({fromPubkey:trader.publicKey,toPubkey:Keypair.generate().publicKey,lamports:500000000});
    expect(()=>assertDirectPumpTransaction(tx([drain,trade()]),intent(),quote,sold)).toThrow('UNEXPECTED_SOL_DEBIT');
  });
  test('rejects unexpected token mint and derived curve',()=>{
    const bad={...intent(),mint:Keypair.generate().publicKey.toBase58()};
    expect(()=>assertDirectPumpTransaction(tx([trade()]),bad,quote,sold)).toThrow('MISMATCHED_MINT_OR_CURVE');
  });
  test('rejects higher-than-authorized buy cost and sell amount',()=>{
    const high=Buffer.concat([Buffer.from('66063d1201daebea','hex'),u64(100n),u64(200_000_000n)]);
    expect(()=>assertDirectPumpTransaction(tx([trade('buy',high)]),intent(),quote,sold)).toThrow('BUY_SPEND_OVER_BUDGET');
    const tooMany=Buffer.concat([Buffer.from('33e685a4017f83ad','hex'),u64(1001n),u64(1_000_000n)]);
    expect(()=>assertDirectPumpTransaction(tx([trade('sell',tooMany)]),intent('sell'),quote,sold)).toThrow('SELL_AMOUNT_EXCEEDS_INTENT');
    const tooLittle=Buffer.concat([Buffer.from('33e685a4017f83ad','hex'),u64(1000n),u64(1n)]);
    expect(()=>assertDirectPumpTransaction(tx([trade('sell',tooLittle)]),intent('sell'),quote,sold)).toThrow('SELL_OUTPUT_UNDER_MINIMUM');
  });
});

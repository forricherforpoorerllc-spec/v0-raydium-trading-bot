import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import bs58 from 'bs58';
import {Keypair,TransactionMessage,VersionedTransaction,SystemProgram} from '@solana/web3.js';
import {prepareTradeJournal,markTradeJournal,listTradeJournal,reconcileTradeJournal} from '../../src/tradeJournal';

function signedTrade(){
  const payer=Keypair.generate();
  const tx=new VersionedTransaction(new TransactionMessage({
    payerKey:payer.publicKey,
    recentBlockhash:Keypair.generate().publicKey.toBase58(),
    instructions:[SystemProgram.transfer({
      fromPubkey:payer.publicKey,toPubkey:Keypair.generate().publicKey,lamports:100,
    })],
  }).compileToV0Message());
  tx.sign([payer]);
  return {tx,signature:bs58.encode(Buffer.from(tx.signatures[0]))};
}
describe('durable signature journal / restart fail-closed, no broadcast',()=>{
  let dir:string;
  const session='synthetic_cash_settlement';
  const old=process.env.TRADE_JOURNAL_DIR;
  beforeEach(()=>{
    dir=fs.mkdtempSync(path.join(os.tmpdir(),'trade-journal-safe-'));
    process.env.TRADE_JOURNAL_DIR=dir;
  });
  afterEach(()=>{
    fs.rmSync(dir,{recursive:true,force:true});
    if(old===undefined)delete process.env.TRADE_JOURNAL_DIR;
    else process.env.TRADE_JOURNAL_DIR=old;
  });
  test('writes exact signed identity before submission, never repeats signature',()=>{
    const {tx,signature}=signedTrade();
    const initial=prepareTradeJournal(tx,signature,'swap',session);
    expect(initial.state).toBe('prepared');
    expect(initial.payer).toBe(tx.message.staticAccountKeys[0].toBase58());
    expect(initial.sha256).toMatch(/^[a-f0-9]{64}$/);
    const data=listTradeJournal(session);
    expect(data).toHaveLength(1);
    expect(data[0].signature).toBe(signature);
    expect(()=>prepareTradeJournal(tx,signature,'swap',session)).toThrow();
    markTradeJournal(signature,'confirmed',session,'verified receipt',414001111);
    expect(listTradeJournal(session)[0].slot).toBe(414001111);
    expect(()=>markTradeJournal(signature,'unknown',session)).toThrow('terminal');
  });
  test('acknowledgement lost, chain status absent: remains UNKNOWN across restart',async()=>{
    const {tx,signature}=signedTrade();
    prepareTradeJournal(tx,signature,'swap',session);
    markTradeJournal(signature,'unknown',session,'request timed out');
    const rpc:any={getSignatureStatuses:jest.fn(async()=>({value:[null]}))};
    const outcome=await reconcileTradeJournal(rpc,session);
    expect(outcome).toEqual({checked:1,confirmed:0,failed:0,unresolved:1});
    expect(listTradeJournal(session)[0].state).toBe('unknown');
  });
  test('later confirmed receipt recovers the EXACT prior signed signature',async()=>{
    const {tx,signature}=signedTrade();
    prepareTradeJournal(tx,signature,'swap',session);
    const rpc:any={getSignatureStatuses:jest.fn(async(sigs:string[])=>{
      expect(sigs).toEqual([signature]);
      return {value:[{slot:414001111,confirmationStatus:'confirmed',err:null}]};
    })};
    const result=await reconcileTradeJournal(rpc,session);
    expect(result).toEqual({checked:1,confirmed:1,failed:0,unresolved:0});
    expect(listTradeJournal(session)[0].state).toBe('confirmed');
  });
  test('bundle receipts in separate slots trigger replay warning instead of resume',async()=>{
    const a=signedTrade(),b=signedTrade();
    prepareTradeJournal(a.tx,a.signature,'jito-bundle',session,'synthetic-jito-bundle');
    prepareTradeJournal(b.tx,b.signature,'jito-bundle',session,'synthetic-jito-bundle');
    const rpc:any={getSignatureStatuses:jest.fn(async()=>({value:[
      {slot:100,confirmationStatus:'confirmed',err:null},
      {slot:101,confirmationStatus:'confirmed',err:null},
    ]}))};
    await expect(reconcileTradeJournal(rpc,session)).rejects.toThrow('JITO_BUNDLE_CROSS_SLOT_REPLAY');
  });
  test('RPC outage is never treated as zero or as a failed transaction',async()=>{
    const a=signedTrade();
    prepareTradeJournal(a.tx,a.signature,'swap',session);
    const rpc:any={getSignatureStatuses:jest.fn(async()=>{throw new Error('RPC 429')})};
    await expect(reconcileTradeJournal(rpc,session)).rejects.toThrow('TRADE_JOURNAL_RPC_UNAVAILABLE');
    expect(listTradeJournal(session)[0].state).toBe('prepared');
  });
  test('onchain program error recorded as failed requiring explicit reconciliation',async()=>{
    const a=signedTrade();
    prepareTradeJournal(a.tx,a.signature,'swap',session);
    const rpc:any={getSignatureStatuses:jest.fn(async()=>({value:[
      {err:{InstructionError:[0,'Custom']},slot:500,confirmationStatus:'confirmed'},
    ]}))};
    const result=await reconcileTradeJournal(rpc,session);
    expect(result.failed).toBe(1);
    expect(result.unresolved).toBe(0);
    expect(listTradeJournal(session)[0].state).toBe('failed');
  });
  test('unsigned transaction cannot produce a prepared receipt',()=>{
    const {tx,signature}=signedTrade();
    tx.signatures[0].fill(0);
    expect(()=>prepareTradeJournal(tx,signature,'swap',session)).toThrow('Unsigned');
    expect(listTradeJournal(session)).toHaveLength(0);
  });
});

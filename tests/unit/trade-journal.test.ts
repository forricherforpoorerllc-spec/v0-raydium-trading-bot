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
  test('unknown signed trade cannot regress to prepared or submitted on restart',()=>{
    const {tx,signature}=signedTrade();
    prepareTradeJournal(tx,signature,'swap',session);
    markTradeJournal(signature,'submitted',session,'broadcast attempted');
    markTradeJournal(signature,'unknown',session,'acknowledgement missing');
    expect(()=>markTradeJournal(signature,'prepared',session))
      .toThrow('TRADE_JOURNAL_ILLEGAL_STATE_REGRESSION');
    expect(()=>markTradeJournal(signature,'submitted',session))
      .toThrow('TRADE_JOURNAL_ILLEGAL_STATE_REGRESSION');
    expect(listTradeJournal(session)[0].state).toBe('unknown');
    expect(()=>prepareTradeJournal(tx,signature,'swap',session))
      .toThrow();
  });
  test('submitted signed trade cannot downgrade to prepared even before a receipt',()=>{
    const {tx,signature}=signedTrade();
    prepareTradeJournal(tx,signature,'swap',session);
    markTradeJournal(signature,'submitted',session,'RPC accepted');
    expect(()=>markTradeJournal(signature,'prepared',session))
      .toThrow('TRADE_JOURNAL_ILLEGAL_STATE_REGRESSION');
    expect(listTradeJournal(session)[0].state).toBe('submitted');
  });
  test('confirmed state requires a verifiable slot, immutable across future writes',()=>{
    const {tx,signature}=signedTrade();
    prepareTradeJournal(tx,signature,'swap',session);
    expect(()=>markTradeJournal(signature,'confirmed',session,'no slot'))
      .toThrow('TRADE_JOURNAL_CONFIRMED_SLOT_REQUIRED');
    markTradeJournal(signature,'unknown',session,'lost response');
    markTradeJournal(signature,'confirmed',session,'finalized original signature',100);
    expect(()=>markTradeJournal(signature,'confirmed',session,'different slot',101))
      .toThrow('TRADE_JOURNAL_SLOT_IMMUTABLE');
    expect(listTradeJournal(session)[0]).toMatchObject({state:'confirmed',slot:100});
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
  test('nonfinal receipt blocks restart; finalized original signature alone unlocks it',async()=>{
    const {tx,signature}=signedTrade();
    prepareTradeJournal(tx,signature,'swap',session);
    const rpc:any={getSignatureStatuses:jest.fn(async(sigs:string[])=>{
      expect(sigs).toEqual([signature]);
      return {value:[{slot:414001111,confirmationStatus:'confirmed',err:null}]};
    })};
    const pending=await reconcileTradeJournal(rpc,session);
    expect(pending).toEqual({checked:1,confirmed:0,failed:0,unresolved:1});
    expect(listTradeJournal(session)[0].state).toBe('unknown');
    rpc.getSignatureStatuses.mockResolvedValue({value:[{
      slot:414001111,confirmationStatus:'finalized',err:null,
    }]});
    const result=await reconcileTradeJournal(rpc,session);
    expect(result).toEqual({checked:1,confirmed:1,failed:0,unresolved:0});
    expect(listTradeJournal(session)[0].state).toBe('confirmed');
  });
  test('bundle receipts in separate slots trigger replay warning instead of resume',async()=>{
    const a=signedTrade(),b=signedTrade();
    prepareTradeJournal(a.tx,a.signature,'jito-bundle',session,'synthetic-jito-bundle',2);
    prepareTradeJournal(b.tx,b.signature,'jito-bundle',session,'synthetic-jito-bundle',2);
    const rpc:any={getSignatureStatuses:jest.fn(async()=>({value:[
      {slot:100,confirmationStatus:'finalized',err:null},
      {slot:101,confirmationStatus:'finalized',err:null},
    ]}))};
    await expect(reconcileTradeJournal(rpc,session)).rejects.toThrow('JITO_BUNDLE_CROSS_SLOT_REPLAY');
  });
  test('reversible confirmed error stays unresolved rather than terminally failed',async()=>{
    const a=signedTrade();
    prepareTradeJournal(a.tx,a.signature,'swap',session);
    const rpc:any={getSignatureStatuses:jest.fn(async()=>({value:[{
      slot:101,confirmationStatus:'confirmed',err:{InstructionError:[0,'Custom']},
    }]}))};
    const result=await reconcileTradeJournal(rpc,session);
    expect(result).toEqual({checked:1,confirmed:0,failed:0,unresolved:1});
    expect(listTradeJournal(session)[0].state).toBe('unknown');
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
      {err:{InstructionError:[0,'Custom']},slot:500,confirmationStatus:'finalized'},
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
  test('refuses a journal entry whose index signature differs from the signed bytes',()=>{
    const a=signedTrade();
    const fake=bs58.encode(Buffer.from(Keypair.generate().publicKey.toBytes()));
    expect(()=>prepareTradeJournal(a.tx,fake,'swap',session)).toThrow('TRADE_JOURNAL_SIGNATURE_MISMATCH');
    expect(listTradeJournal(session)).toHaveLength(0);
  });
  test('power loss after writing only one of three Jito entries fails closed',async()=>{
    const a=signedTrade();
    prepareTradeJournal(a.tx,a.signature,'jito-bundle',session,'bundle-crashed-before-submit',3);
    const rpc:any={getSignatureStatuses:jest.fn(async()=>({value:[null]}))};
    await expect(reconcileTradeJournal(rpc,session)).rejects.toThrow('JITO_BUNDLE_INCOMPLETE_JOURNAL');
    expect(listTradeJournal(session)[0].state).toBe('unknown');
    expect(rpc.getSignatureStatuses).toHaveBeenCalledTimes(1);
  });
  test('two landed Jito trades with one unknown tip are partial, even in one slot',async()=>{
    const a=signedTrade(),b=signedTrade(),tip=signedTrade();
    for(const t of [a,b,tip]){
      prepareTradeJournal(t.tx,t.signature,'jito-bundle',session,'bundle-partial',3);
    }
    const rpc:any={getSignatureStatuses:jest.fn(async()=>({value:[
      {slot:777,confirmationStatus:'finalized',err:null},
      {slot:777,confirmationStatus:'finalized',err:null},
      null,
    ]}))};
    await expect(reconcileTradeJournal(rpc,session)).rejects.toThrow('JITO_BUNDLE_PARTIAL_SETTLEMENT');
    expect(listTradeJournal(session).filter(x=>x.state==='confirmed')).toHaveLength(2);
    expect(listTradeJournal(session).filter(x=>x.state==='unknown')).toHaveLength(1);
  });
  test('mixed confirmed and failed Jito receipts block even when none are unknown',async()=>{
    const a=signedTrade(),b=signedTrade();
    prepareTradeJournal(a.tx,a.signature,'jito-bundle',session,'bundle-mixed',2);
    prepareTradeJournal(b.tx,b.signature,'jito-bundle',session,'bundle-mixed',2);
    const rpc:any={getSignatureStatuses:jest.fn(async()=>({value:[
      {slot:991,confirmationStatus:'finalized',err:null},
      {slot:991,confirmationStatus:'finalized',err:{InstructionError:[0,'Custom']}},
    ]}))};
    await expect(reconcileTradeJournal(rpc,session)).rejects.toThrow('JITO_BUNDLE_PARTIAL_SETTLEMENT');
    expect(listTradeJournal(session).filter(x=>x.state==='failed')).toHaveLength(1);
  });
  test('fully confirmed group and same slot is accepted across successive restarts',async()=>{
    const a=signedTrade(),b=signedTrade(),tip=signedTrade();
    for(const t of [a,b,tip])prepareTradeJournal(t.tx,t.signature,'jito-bundle',session,'bundle-complete',3);
    const rpc:any={getSignatureStatuses:jest.fn(async(signatures:string[])=>({
      value:signatures.map(()=>({slot:1200,confirmationStatus:'finalized',err:null})),
    }))};
    const first=await reconcileTradeJournal(rpc,session);
    expect(first).toEqual({checked:3,confirmed:3,failed:0,unresolved:0});
    const second=await reconcileTradeJournal(rpc,session);
    expect(second).toEqual({checked:0,confirmed:3,failed:0,unresolved:0});
    expect(rpc.getSignatureStatuses).toHaveBeenCalledTimes(1);
  });
  test('old bundle lacking expected member count cannot prove safe recovery',async()=>{
    const a=signedTrade();
    prepareTradeJournal(a.tx,a.signature,'jito-bundle',session,'bundle-legacy',2);
    const name=fs.readdirSync(dir).find(n=>n.endsWith(a.signature+'.json'))!;
    const location=path.join(dir,name);
    const obj=JSON.parse(fs.readFileSync(location,'utf8'));
    delete obj.bundleSize;
    fs.writeFileSync(location,JSON.stringify(obj));
    const rpc:any={getSignatureStatuses:jest.fn(async()=>({value:[null]}))};
    await expect(reconcileTradeJournal(rpc,session)).rejects.toThrow('JITO_BUNDLE_MISSING_MEMBER_COUNT');
  });

});

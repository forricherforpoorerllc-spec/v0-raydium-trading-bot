/**
 * Confirm direct Raydium AMM, CLMM and CPMM execution takes the same
 * signed-build -> durable journal -> single raw-send -> exact receipt path.
 * No SDK execute or Solana RPC network call is permitted by these mocks.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import bs58 from 'bs58';
import {Keypair,SystemProgram,TransactionMessage,VersionedTransaction} from '@solana/web3.js';
import RaydiumSwap, {type PoolType} from '../../src/RaydiumSwap';
import {swapConfig} from '../../src/swapConfig';
import {listTradeJournal} from '../../src/tradeJournal';

const mint=Keypair.generate().publicKey.toBase58();
const poolTypes:PoolType[]=['AMM','CLMM','CPMM'];

function signed(payer:Keypair) {
  const transaction=new VersionedTransaction(new TransactionMessage({
    payerKey:payer.publicKey,
    recentBlockhash:Keypair.generate().publicKey.toBase58(),
    instructions:[SystemProgram.transfer({
      fromPubkey:payer.publicKey,toPubkey:Keypair.generate().publicKey,lamports:1000,
    })],
  }).compileToV0Message());
  transaction.sign([payer]);
  return transaction;
}
describe('all six direct Raydium execution routes use signed-and-journaled transport',()=>{
  let dir:string,prevDry:boolean,prevJournal:string|undefined,prevSession:string|undefined;
  beforeEach(()=>{
    dir=fs.mkdtempSync(path.join(os.tmpdir(),'raydium-offline-receipts-'));
    prevDry=swapConfig.DRY_RUN;
    prevJournal=process.env.TRADE_JOURNAL_DIR;
    prevSession=process.env.BOT_SESSION_ID;
    swapConfig.DRY_RUN=false;
    process.env.TRADE_JOURNAL_DIR=dir;
    process.env.BOT_SESSION_ID='synthetic_direct_raydium';
  });
  afterEach(()=>{
    swapConfig.DRY_RUN=prevDry;
    if(prevJournal===undefined)delete process.env.TRADE_JOURNAL_DIR;
    else process.env.TRADE_JOURNAL_DIR=prevJournal;
    if(prevSession===undefined)delete process.env.BOT_SESSION_ID;
    else process.env.BOT_SESSION_ID=prevSession;
    fs.rmSync(dir,{recursive:true,force:true});
  });
  test.each(poolTypes.flatMap(p=>['buy','sell'].map(d=>[p,d] as const)))(
    '%s %s uses signed transaction, one send and a confirmed receipt',
    async(poolType,direction)=>{
      const kp=Keypair.generate();
      const swap=new RaydiumSwap('https://offline.invalid',bs58.encode(kp.secretKey));
      const tx=signed(kp);
      const sig=bs58.encode(Buffer.from(tx.signatures[0]));
      const build=jest.spyOn(swap,'buildTx').mockResolvedValue(tx as any);
      const sendRawTransaction=jest.fn(async(_raw:Uint8Array,_options:any)=>sig);
      const getSignatureStatus=jest.fn(async()=>({
        value:{confirmationStatus:'confirmed',slot:404001123,err:null},
      }));
      (swap as any).connection={sendRawTransaction,getSignatureStatus};
      const returned=await swap.swap(direction,0.001,mint,{id:'synthetic-pool'},poolType,0.05);
      expect(returned).toBe(sig);
      expect(build).toHaveBeenCalledTimes(1);
      expect(build).toHaveBeenCalledWith(direction,0.001,mint,{id:'synthetic-pool'},poolType,0.05);
      expect(sendRawTransaction).toHaveBeenCalledTimes(1);
      expect(Buffer.from(sendRawTransaction.mock.calls[0][0]).equals(Buffer.from(tx.serialize()))).toBe(true);
      expect(getSignatureStatus).toHaveBeenCalledWith(sig,{searchTransactionHistory:true});
      const journal=listTradeJournal('synthetic_direct_raydium');
      expect(journal).toHaveLength(1);
      expect(journal[0]).toMatchObject({
        payer:kp.publicKey.toBase58(),signature:sig,kind:'swap',state:'confirmed',
        slot:404001123,
      });
    },
  );
  test('on-chain execution error is not treated as a confirmed swap and cannot retry',async()=>{
    const kp=Keypair.generate(),swap=new RaydiumSwap('https://offline.invalid',bs58.encode(kp.secretKey));
    const tx=signed(kp),sig=bs58.encode(Buffer.from(tx.signatures[0]));
    jest.spyOn(swap,'buildTx').mockResolvedValue(tx as any);
    const sendRawTransaction=jest.fn(async(_raw:Uint8Array,_options:any)=>sig);
    (swap as any).connection={sendRawTransaction,getSignatureStatus:jest.fn(async()=>({
      value:{confirmationStatus:'confirmed',slot:404001124,err:{InstructionError:[0,'Custom']}},
    }))};
    await expect(swap.swap('sell',1,mint,{},'CPMM')).rejects.toThrow('SWAP_ONCHAIN_FAILED');
    expect(sendRawTransaction).toHaveBeenCalledTimes(1);
    expect(listTradeJournal('synthetic_direct_raydium')[0].state).toBe('failed');
  });
});

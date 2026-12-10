/**
 * Jito transport acceptance, using the REAL src/jito.ts with a local,
 * deterministic JSON-RPC mock. NO live bundle submission or funded wallets.
 * Includes the regression cases that earlier constant-only tests missed.
 */
import {
  Keypair, TransactionMessage, SystemProgram, VersionedTransaction, PublicKey,
  SystemInstruction, TransactionInstruction,
} from '@solana/web3.js';
import bs58 from 'bs58';

process.env.RPC_URL = process.env.RPC_URL || 'https://solana-rpc.publicnode.com';
jest.mock('node-fetch',()=>jest.fn());
const fetchMock = require('node-fetch') as jest.Mock;
const {swapConfig} = require('../../src/swapConfig');
const {sendJitoBundle, chunkArray, jitoStatusError} = require('../../src/jito');

const TIP_ACCOUNTS = [
  '96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5',
  'HFqU5x63VTqvQss8hp11i4wVV8bD44PvwucfZ2bU7gRe',
  'Cw8CFyM9FkoMi7K7Crf6HNQqf4uEMzpKw6QNghXLvLkY',
  'ADaUMid9yfUytqMBgopwjb2DTLSokTSzL1zt6iGPaS49',
  'DfXygSm4jCyNCybVYYK6DwvWqjKee8pbDmJGcLWNDXjh',
  'ADuUkR4vqLUMWXxW9gh6D6L8pMSawimctcNZ5pGwDcEt',
  'DttWaMuVvTiduZRnguLF7jNxTgiMBZ1hyAumKUiL2KRL',
  '3AVi9Tg9Uo68tJfuvoKvqKNWKkC5wPdSSdeBnizKZ6jT',
];
const blockhash = Keypair.generate().publicKey.toBase58();
const message = (payer:Keypair, recentBlockhash=blockhash) => new TransactionMessage({
  payerKey:payer.publicKey,
  recentBlockhash,
  instructions:[SystemProgram.transfer({
    fromPubkey:payer.publicKey,toPubkey:Keypair.generate().publicKey,lamports:1,
  })],
}).compileToV0Message();
function signed(payer=Keypair.generate(),hash=blockhash):VersionedTransaction {
  const tx=new VersionedTransaction(message(payer,hash));
  tx.sign([payer]);
  return tx;
}
const rpc = () => ({
  getBalance: jest.fn().mockResolvedValue(1e9),
  getLatestBlockhash:jest.fn().mockResolvedValue({blockhash}),
  getSignatureStatuses:jest.fn().mockResolvedValue({value:[]}),
  sendTransaction:jest.fn().mockResolvedValue('SHOULD_NOT_BE_USED'),
});
function response(result:any,status=200) {
  return {ok:status===200,status,
    json:async()=>({jsonrpc:'2.0',id:1,result}),
    text:async()=>status===200?'':'mock upstream unavailable',
  };
}
describe('Jito bundle transaction transport',()=>{
  beforeEach(()=>{
    swapConfig.JITO_BLOCK_ENGINE_URL='https://mock-jito.local';
    swapConfig.JITO_TIP_LAMPORTS=10_000;
    fetchMock.mockReset();
  });
  test('real source correctly interprets Jito {Ok:null} and actual errors',()=>{
    expect(jitoStatusError(null)).toBe(false);
    expect(jitoStatusError({Ok:null})).toBe(false);
    expect(jitoStatusError({Err:{InstructionError:[0,'Custom']}})).toBe(true);
    expect(jitoStatusError({InstructionError:[1,'Custom']})).toBe(true);
  });
  test('chunking of 1-4 trade transactions, rejects zero and negative sizes',()=>{
    expect(chunkArray([1,2,3,4,5],4)).toEqual([[1,2,3,4],[5]]);
    expect(chunkArray([],4)).toEqual([]);
    expect(()=>chunkArray([1,2],0)).toThrow('INVALID_CHUNK_SIZE');
    expect(()=>chunkArray([1,2],-1)).toThrow('INVALID_CHUNK_SIZE');
  });
  test('requires one nonzero signature from a unique payer on each trade',async()=>{
    const c=rpc(), admin=Keypair.generate();
    const tooMany=[1,2,3,4,5].map(()=>signed());
    await expect(sendJitoBundle(tooMany,c as any,admin)).rejects.toThrow('INVALID_BUNDLE_SIZE');
    const same=Keypair.generate();
    await expect(sendJitoBundle([signed(same),signed(same)],c as any,admin)).rejects.toThrow('DUPLICATE_TRADING_WALLET');
    const unsigned=new VersionedTransaction(message(Keypair.generate()));
    await expect(sendJitoBundle([unsigned],c as any,admin)).rejects.toThrow('MISSING_SIGNATURE');
    expect(fetchMock).not.toHaveBeenCalled();
  });
  test('rejects unsafe tip amounts before any API request',async()=>{
    const c=rpc(),admin=Keypair.generate(),tx=signed();
    swapConfig.JITO_TIP_LAMPORTS=0;
    await expect(sendJitoBundle([tx],c as any,admin)).rejects.toThrow('TIP_OUT_OF_SAFE_RANGE');
    swapConfig.JITO_TIP_LAMPORTS=10_000_000;
    await expect(sendJitoBundle([tx],c as any,admin)).rejects.toThrow('TIP_OUT_OF_SAFE_RANGE');
    expect(fetchMock).not.toHaveBeenCalled();
  });
  test('real transport sends 4 signed transactions + signed tip in base64, returns individual verified signatures',async()=>{
    const txs=[signed(),signed(),signed(),signed()];
    const admin=Keypair.generate(),c=rpc();
    let submitted:VersionedTransaction[]=[];
    let statusSeen=false;
    fetchMock.mockImplementation(async(_url:string,init:any)=>{
      const req=JSON.parse(init.body);
      if(req.method==='getTipAccounts'){
        expect(_url).toContain('/api/v1/getTipAccounts');
        return response(TIP_ACCOUNTS);
      }
      if(req.method==='sendBundle'){
        expect(_url).toContain('/api/v1/bundles');
        expect(req.params[1]).toEqual({encoding:'base64'});
        expect(req.params[0]).toHaveLength(5);
        submitted=req.params[0].map((text:string)=>VersionedTransaction.deserialize(Buffer.from(text,'base64')));
        const tipTx=submitted[4];
        expect(tipTx.message.header.numRequiredSignatures).toBe(1);
        expect(tipTx.message.staticAccountKeys[0].equals(admin.publicKey)).toBe(true);
        const instruction=tipTx.message.compiledInstructions[0];
        const account=tipTx.message.staticAccountKeys[instruction.accountKeyIndexes[1]];
        expect(TIP_ACCOUNTS).toContain(account.toBase58());
        expect(tipTx.signatures[0].some((byte:number)=>byte!==0)).toBe(true);
        return response('mock-bundle-id');
      }
      if(req.method==='getInflightBundleStatuses'){
        expect(_url).toContain('/api/v1/getInflightBundleStatuses');
        statusSeen=true;
        return response({value:[{bundle_id:'mock-bundle-id',status:'Landed'}]});
      }
      if(req.method==='getBundleStatuses'){
        expect(_url).toContain('/api/v1/getBundleStatuses');
        const sigs=submitted.map(tx=>bs58.encode(Buffer.from(tx.signatures[0])));
        return response({value:[{bundle_id:'mock-bundle-id',err:{Ok:null},confirmation_status:'confirmed',transactions:sigs}]});
      }
      throw Error('unexpected JSON-RPC method '+req.method);
    });
    let statusPoll=0;
    c.getSignatureStatuses.mockImplementation(async(signatures:string[])=>{
      expect(signatures).toHaveLength(5);
      statusPoll++;
      return {value:signatures.map(()=>statusPoll>1?{err:null,slot:400000001,confirmationStatus:'confirmed'}:null)};
    });
    const result=await sendJitoBundle(txs,c as any,admin);
    expect(statusSeen).toBe(true);
    expect(result.status).toBe('landed');
    expect(result.bundleId).toBe('mock-bundle-id');
    expect(result.signatures).toEqual(txs.map(tx=>bs58.encode(Buffer.from(tx.signatures[0]))));
    expect(c.sendTransaction).not.toHaveBeenCalled();
  },20000);
  test('network failure after bundle may have reached Jito is fail-closed, no direct send',async()=>{
    const c=rpc(),admin=Keypair.generate();
    fetchMock.mockImplementation(async(_url:string,init:any)=>{
      const request=JSON.parse(init.body);
      if(request.method==='getTipAccounts')return response(TIP_ACCOUNTS);
      if(request.method==='sendBundle')return response(null,503);
      throw Error('Unexpected '+request.method);
    });
    await expect(sendJitoBundle([signed()],c as any,admin))
      .rejects.toThrow('JITO_SUBMISSION_OUTCOME_UNKNOWN');
    expect(c.sendTransaction).not.toHaveBeenCalled();
  },20000);
});

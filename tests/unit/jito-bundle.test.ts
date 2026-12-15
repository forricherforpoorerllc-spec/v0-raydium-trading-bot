/**
 * REAL src/jito.ts transport exercised against an in-process HTTP JSON-RPC server.
 * No production Jito send, no real wallet funding and no chain broadcasts.
 */
import * as http from 'http';
import {
  Keypair, PublicKey, TransactionInstruction, TransactionMessage, SystemProgram, VersionedTransaction,
} from '@solana/web3.js';
import bs58 from 'bs58';

process.env.RPC_URL = process.env.RPC_URL || 'https://solana-rpc.publicnode.com';
const {swapConfig} = require('../../src/swapConfig');
const {sendJitoBundle,chunkArray,jitoStatusError} = require('../../src/jito');

const tips=[
  '96gYZGLnJYVFmbjzopPSU6QiEV5fGqZNyN9nmNhvrZU5',
  'HFqU5x63VTqvQss8hp11i4wVV8bD44PvwucfZ2bU7gRe',
  'Cw8CFyM9FkoMi7K7Crf6HNQqf4uEMzpKw6QNghXLvLkY',
  'ADaUMid9yfUytqMBgopwjb2DTLSokTSzL1zt6iGPaS49',
  'DfXygSm4jCyNCybVYYK6DwvWqjKee8pbDmJGcLWNDXjh',
  'ADuUkR4vqLUMWXxW9gh6D6L8pMSawimctcNZ5pGwDcEt',
  'DttWaMuVvTiduZRnguLF7jNxTgiMBZ1hyAumKUiL2KRL',
  '3AVi9Tg9Uo68tJfuvoKvqKNWKkC5wPdSSdeBnizKZ6jT',
];
const blockhash=Keypair.generate().publicKey.toBase58();
function signed(payer=Keypair.generate(),recentBlockhash=blockhash):VersionedTransaction {
  const tx=new VersionedTransaction(new TransactionMessage({
    payerKey:payer.publicKey,recentBlockhash,
    instructions:[SystemProgram.transfer({
      fromPubkey:payer.publicKey,toPubkey:Keypair.generate().publicKey,lamports:1,
    })],
  }).compileToV0Message());
  tx.sign([payer]);
  return tx;
}
function unsigned():VersionedTransaction {
  const payer=Keypair.generate();
  return new VersionedTransaction(new TransactionMessage({
    payerKey:payer.publicKey,recentBlockhash:blockhash,
    instructions:[SystemProgram.transfer({
      fromPubkey:payer.publicKey,toPubkey:Keypair.generate().publicKey,lamports:1,
    })],
  }).compileToV0Message());
}
function rpc(){
  return {
    getBalance:jest.fn().mockResolvedValue(1e9),
    getLatestBlockhash:jest.fn().mockResolvedValue({blockhash}),
    getSignatureStatuses:jest.fn().mockResolvedValue({value:[]}),
    sendTransaction:jest.fn().mockResolvedValue('PROHIBITED_DIRECT_FALLBACK'),
  };
}

type MockReply={status?:number;result?:any;error?:any};
let server:http.Server,port=0;
let calls:Array<{method:string;path:string;params:any}>=[];
let reply:(method:string,path:string,params:any)=>MockReply=()=>({status:500});
function mock(method:string,path:string,params:any):MockReply {
  if(method==='getTipAccounts') return {result:tips};
  return reply(method,path,params);
}
beforeAll(async()=>{
  server=http.createServer((req,res)=>{
    let body='';
    req.on('data',chunk=>body+=chunk);
    req.on('end',()=>{
      try{
        const data=JSON.parse(body);
        calls.push({method:data.method,path:req.url||'',params:data.params});
        const answer=mock(data.method,req.url||'',data.params);
        const status=answer.status||200;
        res.writeHead(status,{'content-type':'application/json'});
        res.end(JSON.stringify({jsonrpc:'2.0',id:1,result:answer.result,error:answer.error}));
      }catch(err){
        res.writeHead(500);
        res.end('mock failure: '+String(err));
      }
    });
  });
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',()=>resolve()));
  const addr=server.address();
  port=typeof addr==='object'&&addr?addr.port:0;
});
afterAll(async()=>{
  await new Promise<void>(resolve=>server.close(()=>resolve()));
});
describe('Jito real-source HTTP and signed bundle regression',()=>{
  const previousDryRun=process.env.DRY_RUN;
  beforeEach(()=>{
    // The test hosts a loopback JSON-RPC endpoint only; no real Jito transport.
    process.env.DRY_RUN='false';
    calls=[];
    reply=()=>({status:500});
    swapConfig.JITO_BLOCK_ENGINE_URL='http://127.0.0.1:'+port;
    swapConfig.JITO_TIP_LAMPORTS=10_000;
  });
  afterAll(()=>{
    if(previousDryRun===undefined)delete process.env.DRY_RUN;
    else process.env.DRY_RUN=previousDryRun;
  });
  test('DRY_RUN blocks Jito before any RPC, tip signing, or bundle transport',async()=>{
    process.env.DRY_RUN='true';
    const conn=rpc();
    await expect(sendJitoBundle([signed()],conn as any,Keypair.generate()))
      .rejects.toThrow('JITO_DRY_RUN_BROADCAST_FORBIDDEN');
    expect(calls).toHaveLength(0);
    expect(conn.sendTransaction).not.toHaveBeenCalled();
  });
  test('status response recognizes {Ok:null} and actual error',()=>{
    expect(jitoStatusError(null)).toBe(false);
    expect(jitoStatusError({Ok:null})).toBe(false);
    expect(jitoStatusError({Err:{InstructionError:[0,'Custom']}})).toBe(true);
    expect(jitoStatusError({InstructionError:[0,'InsufficientFunds']})).toBe(true);
  });
  test('bundle chunking works and rejects zero and negative sizes',()=>{
    expect(chunkArray([1,2,3,4,5],4)).toEqual([[1,2,3,4],[5]]);
    expect(chunkArray([],4)).toEqual([]);
    expect(()=>chunkArray([1],0)).toThrow('INVALID_CHUNK_SIZE');
    expect(()=>chunkArray([1],-1)).toThrow('INVALID_CHUNK_SIZE');
  });
  test('rejects missing signatures, duplicate wallets and excessive bundle sizes before HTTP',async()=>{
    const c=rpc(),admin=Keypair.generate(),payer=Keypair.generate();
    await expect(sendJitoBundle([signed(),signed(),signed(),signed(),signed()],c as any,admin))
      .rejects.toThrow('INVALID_BUNDLE_SIZE');
    await expect(sendJitoBundle([signed(payer),signed(payer)],c as any,admin))
      .rejects.toThrow('DUPLICATE_TRADING_WALLET');
    await expect(sendJitoBundle([unsigned()],c as any,admin))
      .rejects.toThrow('MISSING_SIGNATURE');
    expect(calls).toHaveLength(0);
  });
  test('rejects unauthorized tip before HTTP',async()=>{
    const c=rpc(),admin=Keypair.generate();
    swapConfig.JITO_TIP_LAMPORTS=0;
    await expect(sendJitoBundle([signed()],c as any,admin))
      .rejects.toThrow('TIP_OUT_OF_SAFE_RANGE');
    swapConfig.JITO_TIP_LAMPORTS=99999999;
    await expect(sendJitoBundle([signed()],c as any,admin))
      .rejects.toThrow('TIP_OUT_OF_SAFE_RANGE');
    expect(calls).toHaveLength(0);
  });
  test('sends four signed trades with different blockhashes and one verified tip; finalizes each signature in same slot',async()=>{
    const txs=[signed(),signed(Keypair.generate(),Keypair.generate().publicKey.toBase58()),
      signed(),signed()];
    const c=rpc(),admin=Keypair.generate();
    let submitted:VersionedTransaction[]=[];
    let inflightSeen=false,bundleStatusesSeen=false;
    reply=(method,path,params)=>{
      if(method==='sendBundle'){
        expect(path).toBe('/api/v1/bundles');
        expect(params[1]).toEqual({encoding:'base64'});
        expect(params[0]).toHaveLength(5);
        submitted=params[0].map((b64:string)=>VersionedTransaction.deserialize(Buffer.from(b64,'base64')));
        const tip=submitted[4];
        expect(tip.message.staticAccountKeys[0].equals(admin.publicKey)).toBe(true);
        const instruction=tip.message.compiledInstructions[0];
        const destination=tip.message.staticAccountKeys[instruction.accountKeyIndexes[1]];
        expect(tips).toContain(destination.toBase58());
        expect(tip.signatures[0].some(byte=>byte!==0)).toBe(true);
        return {result:'fake-jito-bundle-id'};
      }
      if(method==='getInflightBundleStatuses'){
        expect(path).toBe('/api/v1/getInflightBundleStatuses');
        inflightSeen=true;
        return {result:{value:[{bundle_id:'fake-jito-bundle-id',status:'Landed'}]}};
      }
      if(method==='getBundleStatuses'){
        expect(path).toBe('/api/v1/getBundleStatuses');
        bundleStatusesSeen=true;
        const signatures=submitted.map(tx=>bs58.encode(Buffer.from(tx.signatures[0])));
        return {result:{value:[{
          bundle_id:'fake-jito-bundle-id',
          confirmation_status:'confirmed',err:{Ok:null},transactions:signatures,
        }]}};
      }
      return {status:500};
    };
    let rpcPoll=0;
    c.getSignatureStatuses.mockImplementation(async(signatures:string[])=>{
      expect(signatures).toHaveLength(5);
      rpcPoll++;
      return {value:signatures.map(()=>rpcPoll===1?null:{
        slot:400000001,err:null,confirmationStatus:'finalized',
      })};
    });
    const result=await sendJitoBundle(txs,c as any,admin);
    expect(result.status).toBe('landed');
    expect(inflightSeen).toBe(true);
    expect(bundleStatusesSeen).toBe(true);
    expect(result.signatures).toEqual(txs.map(tx=>bs58.encode(Buffer.from(tx.signatures[0]))));
    expect(calls.some(x=>x.method==='getTipAccounts'&&x.path==='/api/v1/getTipAccounts')).toBe(true);
    expect(c.sendTransaction).not.toHaveBeenCalled();
  },25000);
  test('staggered finalized RPC signatures do not cause false partial failure',async()=>{
    const c=rpc(),admin=Keypair.generate(),txs=[signed(),signed()];
    let polls=0;
    reply=(method)=>{
      if(method==='sendBundle')return {result:'rpc-propagation-bundle'};
      if(method==='getInflightBundleStatuses')return {result:{value:[{
        bundle_id:'rpc-propagation-bundle',status:'Landed',
      }]}};
      if(method==='getBundleStatuses')return {result:{value:[{
        bundle_id:'rpc-propagation-bundle',err:{Ok:null},
      }]}};
      return {status:500};
    };
    c.getSignatureStatuses.mockImplementation(async(signatures:string[])=>{
      polls++;
      // Jito's actual on-chain receipts propagate unevenly among RPC nodes.
      // Seeing the first finalized signature is not evidence of an uncle.
      const allFinalized=polls>=2;
      return {value:signatures.map((_:string,index:number)=>
        allFinalized||index===0?{
          slot:777,err:null,confirmationStatus:'finalized',
        }:null)};
    });
    const result=await sendJitoBundle(txs,c as any,admin);
    expect(result.status).toBe('landed');
    expect(polls).toBeGreaterThanOrEqual(2);
    expect(c.sendTransaction).not.toHaveBeenCalled();
  },20000);

  test('HTTP 503 after attempted submission is unknown outcome, never direct fallback',async()=>{
    const c=rpc(),admin=Keypair.generate();
    reply=(method)=>method==='sendBundle'?{status:503}:{status:500};
    await expect(sendJitoBundle([signed()],c as any,admin))
      .rejects.toThrow('JITO_SUBMISSION_OUTCOME_UNKNOWN');
    expect(c.sendTransaction).not.toHaveBeenCalled();
    expect(calls.some(x=>x.method==='sendBundle')).toBe(true);
  },20000);
  test('uncled partial replay with different confirmation slots is rejected, not called a landed bundle',async()=>{
    const c=rpc(),admin=Keypair.generate();
    reply=(method)=>method==='sendBundle'?{result:'fake-jito-replay'}:{result:{value:[{status:'Landed'}]}};
    c.getSignatureStatuses.mockImplementation(async(signatures:string[])=>({
      value:signatures.map((_:string,index:number)=>({
        slot:400000001+(index===0?1:0),err:null,confirmationStatus:'finalized',
      })),
    }));
    await expect(sendJitoBundle([signed()],c as any,admin))
      .rejects.toThrow('JITO_ONCHAIN_INCONSISTENT_BUNDLE_RECEIPTS');
    expect(c.sendTransaction).not.toHaveBeenCalled();
  },20000);

  test('AMM v4 verified launch submits only the exact signed ordered create+buyer+same-blockhash tip',async()=>{
    // Real sender and signed bytes go to a loopback JSON-RPC server only.
    // This is a transport test, NOT a landed Jito-mainnet or onchain test.
    const program=new PublicKey('675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8');
    const pool=Keypair.generate().publicKey,feeRecipient=Keypair.generate().publicKey;
    const owner=Keypair.generate();
    const buyers=[Keypair.generate(),Keypair.generate(),Keypair.generate()];
    const instruction=()=>new TransactionInstruction({
      programId:program,
      keys:[{pubkey:pool,isSigner:false,isWritable:true}],
      data:Buffer.from([1]),
    });
    const signedLaunch=(payer:Keypair,isCreate=false)=>{
      const ix=[instruction()];
      if(isCreate)ix.push(SystemProgram.transfer({
        fromPubkey:payer.publicKey,toPubkey:feeRecipient,lamports:123456,
      }));
      const tx=new VersionedTransaction(new TransactionMessage({
        payerKey:payer.publicKey,recentBlockhash:blockhash,
        instructions:ix,
      }).compileToV0Message());
      tx.sign([payer]);return tx;
    };
    const txs=[signedLaunch(owner,true),...buyers.map(k=>signedLaunch(k))];
    const c=rpc();
    c.getSignatureStatuses.mockImplementation(async(sigs:string[])=>({
      value:sigs.map(()=>({slot:420,err:null,confirmationStatus:'finalized'})),
    }));
    let submitted:VersionedTransaction[]=[];
    reply=(method,path,params)=>{
      if(method==='sendBundle'){
        expect(path).toBe('/api/v1/bundles');
        submitted=params[0].map((x:string)=>
          VersionedTransaction.deserialize(Buffer.from(x,'base64')));
        expect(submitted).toHaveLength(5);
        submitted.slice(0,4).forEach((tx,i)=>
          expect(Buffer.from(tx.serialize()).equals(Buffer.from(txs[i].serialize()))).toBe(true));
        submitted.forEach(tx=>expect(tx.message.recentBlockhash).toBe(blockhash));
        const tip=submitted[4];
        expect(tip.message.staticAccountKeys[0].equals(owner.publicKey)).toBe(true);
        expect(tip.signatures[0].some(b=>b!==0)).toBe(true);
        return {result:'verified-ammv4-loopback-transport'};
      }
      return {result:{value:[{status:'Landed'}]}};
    };
    const strict={venue:'raydium-amm-v4' as const,poolId:pool,
      platformFee:{recipient:feeRecipient,lamports:123456}};
    const result=await sendJitoBundle(txs,c as any,owner,10_000,undefined,strict);
    expect(result.status).toBe('landed');
    expect(submitted).toHaveLength(5);
    expect(c.getLatestBlockhash).not.toHaveBeenCalled();
    expect(c.sendTransaction).not.toHaveBeenCalled();
    calls=[];
    await expect(sendJitoBundle(txs,c as any,owner,10_000,undefined,{
      ...strict,platformFee:{recipient:feeRecipient,lamports:123457}
    })).rejects.toThrow('JITO_LAUNCH_ATOMIC_PLATFORM_FEE_NOT_EXACTLY_ONCE');
    expect(calls.some(x=>x.method==='sendBundle')).toBe(false);
    calls=[];
    await expect(sendJitoBundle(txs,c as any,owner,10_000,undefined,{
      ...strict,poolId:Keypair.generate().publicKey
    })).rejects.toThrow('JITO_LAUNCH_WRONG_POOL_OR_VENUE');
    expect(calls.some(x=>x.method==='sendBundle')).toBe(false);
  },30000);

  function oneBuyerLaunch(){
    const program=new PublicKey('675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8');
    const pool=Keypair.generate().publicKey,feeRecipient=Keypair.generate().publicKey;
    const owner=Keypair.generate(),buyer=Keypair.generate();
    const tx=(payer:Keypair,create=false)=>{
      const instructions=[new TransactionInstruction({
        programId:program,
        keys:[{pubkey:pool,isSigner:false,isWritable:true}],
        data:Buffer.from([1]),
      })];
      if(create)instructions.push(SystemProgram.transfer({
        fromPubkey:payer.publicKey,toPubkey:feeRecipient,lamports:123456,
      }));
      const t=new VersionedTransaction(new TransactionMessage({
        payerKey:payer.publicKey,recentBlockhash:blockhash,instructions,
      }).compileToV0Message());
      t.sign([payer]);return t;
    };
    return {owner,txs:[tx(owner,true),tx(buyer)],
      strict:{venue:'raydium-amm-v4' as const,poolId:pool,
        platformFee:{recipient:feeRecipient,lamports:123456}}};
  }

  test('AMM v4 recovers a transient pre-journal RPC tip read with ONE Jito send',async()=>{
    const {owner,txs,strict}=oneBuyerLaunch();
    const c=rpc();
    c.getBalance.mockRejectedValueOnce(Error('temporary read-only RPC failure'));
    let sends=0;
    reply=(method)=>{
      if(method==='sendBundle'){sends++;return {result:'recovered-qa-bundle'};}
      return {result:{value:[]}};
    };
    c.getSignatureStatuses.mockImplementation(async(signatures:string[])=>({
      value:signatures.map(()=>({slot:741,err:null,confirmationStatus:'finalized'})),
    }));
    const result=await sendJitoBundle(txs,c as any,owner,10_000,
      'ammv4-once-'+Keypair.generate().publicKey.toBase58(),strict);
    expect(result.status).toBe('landed');
    expect(c.getBalance).toHaveBeenCalledTimes(2);
    expect(sends).toBe(1);
    expect(c.sendTransaction).not.toHaveBeenCalled();
  },25000);

  test('persistent AMM v4 pre-journal failure proves ZERO broadcasts and no signature journals',async()=>{
    const {owner,txs,strict}=oneBuyerLaunch();
    const c=rpc();c.getBalance.mockRejectedValue(Error('RPC unavailable'));
    const session='ammv4-nosend-'+Keypair.generate().publicKey.toBase58();
    await expect(sendJitoBundle(txs,c as any,owner,10_000,session,strict))
      .rejects.toMatchObject({name:'JitoLaunchPreSubmissionError',
        message:'JITO_AMMV4_PRE_SUBMISSION_NO_BROADCAST'});
    expect(c.getBalance).toHaveBeenCalledTimes(3);
    expect(calls.some(x=>x.method==='sendBundle')).toBe(false);
    const {listTradeJournal}=require('../../src/tradeJournal');
    expect(listTradeJournal(session)).toEqual([]);
    expect(c.sendTransaction).not.toHaveBeenCalled();
  },25000);

  test('Pump creator CreateV2 fee + first buy use one ordered Jito request with same owner payer only in verified scope',async()=>{
    const pump=new PublicKey('6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P');
    const owner=Keypair.generate(),mint=Keypair.generate(),
      fee=Keypair.generate().publicKey;
    const createIx=new TransactionInstruction({
      programId:pump,
      keys:[{pubkey:mint.publicKey,isSigner:true,isWritable:true}],
      data:Buffer.from([1])
    });
    const buyIx=new TransactionInstruction({
      programId:pump,
      keys:[{pubkey:mint.publicKey,isSigner:false,isWritable:true}],
      data:Buffer.from([2])
    });
    const create=new VersionedTransaction(new TransactionMessage({
      payerKey:owner.publicKey,recentBlockhash:blockhash,
      instructions:[createIx,SystemProgram.transfer({
        fromPubkey:owner.publicKey,toPubkey:fee,lamports:123456
      })]
    }).compileToV0Message());
    create.sign([owner,mint]);
    const buy=new VersionedTransaction(new TransactionMessage({
      payerKey:owner.publicKey,recentBlockhash:blockhash,
      instructions:[buyIx]
    }).compileToV0Message());
    buy.sign([owner]);
    const ctx={
      venue:'pumpfun-creator-buy' as const,
      mint:mint.publicKey,
      platformFee:{recipient:fee,lamports:123456}
    };
    const c=rpc();
    c.getSignatureStatuses.mockImplementation(async(signatures:string[])=>({
      value:signatures.map(()=>({slot:2026,err:null,confirmationStatus:'finalized'}))
    }));
    let bundleCount=0,submitted:VersionedTransaction[]=[];
    reply=(method,path,params)=>{
      if(method==='sendBundle'){
        bundleCount++;
        submitted=params[0].map((encoded:string)=>
          VersionedTransaction.deserialize(Buffer.from(encoded,'base64')));
        return {result:'pump-creator-local-jito-capture'};
      }
      return {result:{value:[]}};
    };
    const response=await sendJitoBundle([create,buy],c as any,owner,10000,
      'pump-creator-'+Keypair.generate().publicKey.toBase58(),ctx);
    expect(response.status).toBe('landed');
    expect(bundleCount).toBe(1);
    expect(submitted).toHaveLength(3);
    expect(submitted[0].serialize()).toEqual(create.serialize());
    expect(submitted[1].serialize()).toEqual(buy.serialize());
    expect(submitted[2].message.recentBlockhash).toBe(blockhash);
    expect(c.sendTransaction).not.toHaveBeenCalled();
    calls=[];
    await expect(sendJitoBundle([create,buy],c as any,owner,10000))
      .rejects.toThrow('JITO_DUPLICATE_TRADING_WALLET');
    expect(calls.some(x=>x.method==='sendBundle')).toBe(false);
    await expect(sendJitoBundle([create,buy],c as any,owner,10000,
      undefined,{...ctx,platformFee:{recipient:fee,lamports:123457}}))
      .rejects.toThrow('PUMP_CREATOR_BUNDLE_PLATFORM_FEE_AMOUNT_MISMATCH');
    expect(calls.some(x=>x.method==='sendBundle')).toBe(false);
  },25000);

});

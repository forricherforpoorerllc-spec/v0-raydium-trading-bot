import { Keypair, SystemProgram, TransactionMessage, VersionedTransaction } from '@solana/web3.js';
import { prepareStandaloneJupiterOrder, prepareCompatibleStandaloneJupiterOrder } from '../../src/jupiterOrder';
import { JUPITER_SOL_MINT } from '../../src/jupiterQuote';

const inputMint = JUPITER_SOL_MINT;
const outputMint = 'J8xJDFv4WL4JaFqWqiEwmE5NY44mYcCH7ZxjxmeJJXbU';
const taker = Keypair.generate();
const request = {
  inputMint, outputMint, taker:taker.publicKey.toBase58(),
  inputAmountBaseUnits:'1000000', maxInputAmountBaseUnits:'5000000',
  slippageBps:100, maxFeeBps:100,
};

function fixtureTx(payer=taker, from=taker): string {
  const tx = new VersionedTransaction(new TransactionMessage({
    payerKey:payer.publicKey,
    recentBlockhash:Keypair.generate().publicKey.toBase58(),
    instructions:[SystemProgram.transfer({
      fromPubkey:from.publicKey,
      toPubkey:Keypair.generate().publicKey,
      lamports:1,
    })],
  }).compileToV0Message());
  return Buffer.from(tx.serialize()).toString('base64');
}

function response(payload:any={},status=200):typeof fetch {
  const body={
    inAmount:'1000000',outAmount:'192695342',feeBps:10,
    router:'metis',requestId:'test-order-123',
    transaction:fixtureTx(),lastValidBlockHeight:1000000,
    ...payload,
  };
  return jest.fn(async()=>({ok:status>=200&&status<300,status,json:async()=>body})) as unknown as typeof fetch;
}

describe('standalone Jupiter /order preparation (never signs or broadcasts)',()=>{
  test('validates the Jupiter v0 transaction signer, amount and caps',async()=>{
    const f=response();
    const prepared=await prepareStandaloneJupiterOrder(request,{
      fetchImpl:f,now:()=>new Date('2026-12-10T19:00:00Z'),
    });
    expect(prepared).toMatchObject({
      source:'jupiter-v2-unexecuted-order',inputMint,outputMint,
      taker:taker.publicKey.toBase58(),
      inputAmountBaseUnits:'1000000',expectedOutputAmountBaseUnits:'192695342',
      router:'metis',quotedFeeBps:10,requestId:'test-order-123',messageVersion:'v0',
      feePayer:taker.publicKey.toBase58(),
      signed:false,broadcast:false,readyForAutomaticExecution:false,
    });
    expect(prepared.transactionBytes).toBeGreaterThan(80);
    expect(prepared.requiredSigners).toContain(taker.publicKey.toBase58());
    const [url,opts]=(f as jest.Mock).mock.calls[0];
    const params=new URL(url).searchParams;
    expect(params.get('taker')).toBe(taker.publicKey.toBase58());
    expect(params.get('slippageBps')).toBe('100');
    expect(params.get('amount')).toBe('1000000');
    expect(params.get('maxSupportedTransactionVersion')).toBe('0');
    expect(opts.method).toBe('GET');
    expect(url).not.toContain('execute');
  });
  test('forwards an exact 50k-lamport Jupiter maxCap order fee to the provider',async()=>{
    const f=response();
    const o=await prepareStandaloneJupiterOrder({
      ...request,priorityFeeLamports:50000,broadcastFeeType:'maxCap',
      excludeRouters:'jupiterz,dflow,okx',
    },{fetchImpl:f});
    expect(o.router).toBe('metis');
    const query=new URL((f as jest.Mock).mock.calls[0][0]).searchParams;
    expect(query.get('priorityFeeLamports')).toBe('50000');
    expect(query.get('broadcastFeeType')).toBe('maxCap');
    expect(query.get('excludeRouters')).toBe('jupiterz,dflow,okx');
  });
  test('rejects unsafe priority-fee caps and non-max-cap modes before any network call',async()=>{
    const f=response();
    for(const input of [
      {priorityFeeLamports:50001,broadcastFeeType:'maxCap'},
      {priorityFeeLamports:-1,broadcastFeeType:'maxCap'},
      {priorityFeeLamports:1.5,broadcastFeeType:'maxCap'},
    ]as const){
      await expect(prepareStandaloneJupiterOrder({...request,...input},{fetchImpl:f}))
        .rejects.toThrow('JUPITER_ORDER_INVALID_PRIORITY_FEE_LAMPORTS');
    }
    await expect(prepareStandaloneJupiterOrder({
      ...request,priorityFeeLamports:50000,broadcastFeeType:'exactFee' as any,
    },{fetchImpl:f})).rejects.toThrow('JUPITER_ORDER_UNSAFE_BROADCAST_FEE_TYPE');
    await expect(prepareStandaloneJupiterOrder({
      ...request,broadcastFeeType:'maxCap',
    },{fetchImpl:f})).rejects.toThrow('JUPITER_ORDER_UNSAFE_BROADCAST_FEE_TYPE');
    expect(f).not.toHaveBeenCalled();
  });
  test('does not request an order when amount exceeds explicit cap',async()=>{
    const f=response();
    await expect(prepareStandaloneJupiterOrder({...request,inputAmountBaseUnits:'5000001'},
      {fetchImpl:f})).rejects.toThrow('JUPITER_ORDER_AMOUNT_EXCEEDS_CAP');
    expect(f).not.toHaveBeenCalled();
  });
  test('invalid public address is rejected before request',async()=>{
    const f=response();
    await expect(prepareStandaloneJupiterOrder({...request,taker:'not-solana-address'},
      {fetchImpl:f})).rejects.toThrow('JUPITER_ORDER_INVALID_TAKER');
    expect(f).not.toHaveBeenCalled();
  });
  test.each([0,-1,1001,1.5])('bad slippage %s blocks preparation',async slippageBps=>{
    await expect(prepareStandaloneJupiterOrder({...request,slippageBps},{fetchImpl:response()}))
      .rejects.toThrow('JUPITER_ORDER_INVALID_SLIPPAGE_BPS');
  });
  test('rejects missing or empty assembled transaction',async()=>{
    await expect(prepareStandaloneJupiterOrder(request,{
      fetchImpl:response({transaction:''}),
    })).rejects.toThrow('JUPITER_ORDER_TRANSACTION_UNAVAILABLE');
    await expect(prepareStandaloneJupiterOrder(request,{
      fetchImpl:response({transaction:null}),
    })).rejects.toThrow('JUPITER_ORDER_TRANSACTION_UNAVAILABLE');
  });
  test('accepts exact decimal-string block height but rejects malformed or unsafe values',async()=>{
    const order=await prepareStandaloneJupiterOrder(request,{
      fetchImpl:response({lastValidBlockHeight:'457899999'}),
    });
    expect(order.lastValidBlockHeight).toBe(457899999);
    await expect(prepareStandaloneJupiterOrder(request,{
      fetchImpl:response({lastValidBlockHeight:'457899999.5'}),
    })).rejects.toThrow('JUPITER_ORDER_INVALID_LAST_VALID_HEIGHT');
    await expect(prepareStandaloneJupiterOrder(request,{
      fetchImpl:response({lastValidBlockHeight:'9007199254740992'}),
    })).rejects.toThrow('JUPITER_ORDER_INVALID_LAST_VALID_HEIGHT');
  });
  test('enforces quoted fee cap',async()=>{
    await expect(prepareStandaloneJupiterOrder(request,{
      fetchImpl:response({feeBps:150}),
    })).rejects.toThrow('JUPITER_ORDER_FEE_EXCEEDS_CAP');
  });
  test('enforces exact input amount',async()=>{
    await expect(prepareStandaloneJupiterOrder(request,{
      fetchImpl:response({inAmount:'999999'}),
    })).rejects.toThrow('JUPITER_ORDER_INPUT_MISMATCH');
  });
  test('rejects malformed serialized transactions',async()=>{
    await expect(prepareStandaloneJupiterOrder(request,{
      fetchImpl:response({transaction:Buffer.from('not a transaction').toString('base64')}),
    })).rejects.toThrow('JUPITER_ORDER_INVALID_V0_TRANSACTION');
  });
  test('rejects a transaction that does not require taker signature',async()=>{
    await expect(prepareStandaloneJupiterOrder(request,{
      fetchImpl:response({transaction:fixtureTx(Keypair.generate(),Keypair.generate())}),
    })).rejects.toThrow('JUPITER_ORDER_TAKER_NOT_REQUIRED_SIGNER');
  });
  test('rejects different fee-payer even if taker is a required signer',async()=>{
    await expect(prepareStandaloneJupiterOrder(request,{
      fetchImpl:response({transaction:fixtureTx(Keypair.generate(),taker)}),
    })).rejects.toThrow('JUPITER_ORDER_EXTERNAL_FEE_PAYER_UNSUPPORTED');
  });
  test('refuses an order with invalid requestId',async()=>{
    await expect(prepareStandaloneJupiterOrder(request,{
      fetchImpl:response({requestId:''}),
    })).rejects.toThrow('JUPITER_ORDER_INVALID_REQUEST_ID');
  });
  test('reports HTTP error without returning provider body or token',async()=>{
    await expect(prepareStandaloneJupiterOrder(request,{
      fetchImpl:response({error:'https://private-key-url'},429),
      apiKey:'secret-test-api-key',
    })).rejects.toThrow('JUPITER_ORDER_HTTP_429');
  });
  test('sanitizes exceptions that may include secret-bearing request URLs',async()=>{
    const f=jest.fn(async()=>{throw Error('https://sensitive-URL?key=private')}) as unknown as typeof fetch;
    await expect(prepareStandaloneJupiterOrder(request,{fetchImpl:f,apiKey:'private'}))
      .rejects.toThrow('JUPITER_ORDER_NETWORK_ERROR');
    expect(f).toHaveBeenCalledTimes(1);
  });
  test('does not claim program-level instruction safety or execution readiness',async()=>{
    // This fixture is not a swap. Mere signer/mint/size checks cannot prove
    // the transaction's instructions correspond to Jupiter's quoted pair.
    const prepared=await prepareStandaloneJupiterOrder(request,{
      fetchImpl:response(),});
    expect(prepared.readyForAutomaticExecution).toBe(false);
    expect(prepared.signed).toBe(false);
    expect(prepared.broadcast).toBe(false);
  });
});

describe('automatic fallback when Jupiter chooses an unsupported co-signer',()=>{
  test('re-quotes exactly once with JupiterZ excluded for an alternate fee payer',async()=>{
    const f=jest.fn()
      .mockImplementationOnce(response({
        router:'jupiterz',requestId:'rfq-first',
        transaction:fixtureTx(Keypair.generate(),taker),
      }))
      .mockImplementationOnce(response({
        router:'metis',requestId:'compatible-second',
        transaction:fixtureTx(),
      })) as unknown as typeof fetch;
    const order=await prepareCompatibleStandaloneJupiterOrder(request,{fetchImpl:f});
    expect(order.router).toBe('metis');
    expect(order.requestId).toBe('compatible-second');
    expect((f as jest.Mock).mock.calls).toHaveLength(2);
    expect(new URL((f as jest.Mock).mock.calls[0][0]).searchParams.has('excludeRouters')).toBe(false);
    expect(new URL((f as jest.Mock).mock.calls[1][0]).searchParams.get('excludeRouters')).toBe('jupiterz');
    expect(order.broadcast).toBe(false);
  });
  test('no retry if normal Jupiter order is already wallet compatible',async()=>{
    const f=response();
    const order=await prepareCompatibleStandaloneJupiterOrder(request,{fetchImpl:f});
    expect(order.router).toBe('metis');
    expect(f).toHaveBeenCalledTimes(1);
  });
  test('no retry for provider HTTP error, quote mismatch or malformed transaction',async()=>{
    for(const mock of [response({},429),response({inAmount:'2'}),response({transaction:'bad'})]){
      await expect(prepareCompatibleStandaloneJupiterOrder(request,{fetchImpl:mock})).rejects.toThrow();
      expect(mock).toHaveBeenCalledTimes(1);
    }
  });
  test('explicit exclusion does not recurse on unsupported fee payer',async()=>{
    const f=response({router:'jupiterz',transaction:fixtureTx(Keypair.generate(),taker)});
    await expect(prepareCompatibleStandaloneJupiterOrder(
      {...request,excludeRouters:'jupiterz'},{fetchImpl:f},
    )).rejects.toThrow('JUPITER_ORDER_EXTERNAL_FEE_PAYER_UNSUPPORTED');
    expect(f).toHaveBeenCalledTimes(1);
  });
  test('rejected re-quote remains unavailable, never signs or sends',async()=>{
    const f=jest.fn()
      .mockImplementationOnce(response({router:'jupiterz',
        transaction:fixtureTx(Keypair.generate(),taker)}))
      .mockImplementationOnce(response({transaction:''})) as unknown as typeof fetch;
    await expect(prepareCompatibleStandaloneJupiterOrder(request,{fetchImpl:f}))
      .rejects.toThrow('JUPITER_ORDER_TRANSACTION_UNAVAILABLE');
    expect((f as jest.Mock).mock.calls).toHaveLength(2);
  });
  test('rejects incompatible transactionVersion even when bytes decode to v0',async()=>{
    await expect(prepareStandaloneJupiterOrder(request,{
      fetchImpl:response({transactionVersion:1}),
    })).rejects.toThrow('JUPITER_ORDER_RESPONSE_VERSION_MISMATCH');
    const order=await prepareStandaloneJupiterOrder(request,{
      fetchImpl:response({transactionVersion:0}),
    });
    expect(order.messageVersion).toBe('v0');
  });
  test('refuses unrecognized router exclusion before networking',async()=>{
    const f=response();
    await expect(prepareCompatibleStandaloneJupiterOrder(
      {...request,excludeRouters:'metis' as any},{fetchImpl:f},
    )).rejects.toThrow('JUPITER_ORDER_UNSUPPORTED_ROUTER_EXCLUSION');
    expect(f).not.toHaveBeenCalled();
  });
});

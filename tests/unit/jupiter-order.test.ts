import { Keypair, SystemProgram, TransactionMessage, VersionedTransaction } from '@solana/web3.js';
import { prepareStandaloneJupiterOrder } from '../../src/jupiterOrder';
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
    expect(opts.method).toBe('GET');
    expect(url).not.toContain('execute');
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

import { getJupiterRouteQuote, JUPITER_SOL_MINT } from '../../src/jupiterQuote';

const TARGET = 'J8xJDFv4WL4JaFqWqiEwmE5NY44mYcCH7ZxjxmeJJXbU';
const PARAMS = {
  inputMint: JUPITER_SOL_MINT,
  outputMint: TARGET,
  amountBaseUnits: '1000000',
};
const QUOTE = {
  inAmount: '1000000',
  outAmount: '207163533',
  router: 'metis',
  feeBps: 10,
  priceImpactPct: '-0.008282788095569309',
  routePlan: [
    { swapInfo: { label: 'HumidiFi' } },
    { swapInfo: { label: 'Meteora DLMM' } },
    { swapInfo: { label: 'Raydium CP' } },
  ],
  transaction: null,
};
function respond(body: unknown, status = 200): typeof fetch {
  return jest.fn(async () => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  })) as unknown as typeof fetch;
}

describe('Jupiter Swap V2 independent read-only route adapter', () => {
  test('validates real response shape and reports multi-DEX venues without building transactions', async () => {
    const f = respond(QUOTE);
    const result = await getJupiterRouteQuote(PARAMS, {
      fetchImpl: f, apiKey: 'unused-test-key', now: () => new Date('2026-12-10T19:00:00.000Z'),
    });
    expect(result).toMatchObject({
      source: 'jupiter-v2-quote-only',
      inputMint: JUPITER_SOL_MINT,
      outputMint: TARGET,
      inputAmount: '1000000',
      outputAmount: '207163533',
      router: 'metis',
      feeBps: 10,
      venues: ['HumidiFi','Meteora DLMM','Raydium CP'],
      canExecute: false,
      transaction: null,
    });
    const [url, opts] = (f as jest.Mock).mock.calls[0];
    const parsed = new URL(url);
    expect(parsed.origin).toBe('https://api.jup.ag');
    expect(parsed.pathname).toBe('/swap/v2/order');
    expect(parsed.searchParams.get('taker')).toBeNull();
    expect(parsed.searchParams.get('amount')).toBe('1000000');
    expect(opts.method).toBe('GET');
    expect(opts.headers['x-api-key']).toBe('unused-test-key');
  });
  test('refuses bad mints before any network call', async () => {
    const f = respond(QUOTE);
    await expect(getJupiterRouteQuote({...PARAMS,outputMint:'invalid'}, {fetchImpl:f}))
      .rejects.toThrow('JUPITER_INVALID_OUTPUT_MINT');
    expect(f).not.toHaveBeenCalled();
  });
  test('refuses identical input/output tokens', async () => {
    const f=respond(QUOTE);
    await expect(getJupiterRouteQuote({...PARAMS,outputMint:JUPITER_SOL_MINT}, {fetchImpl:f}))
      .rejects.toThrow('JUPITER_IDENTICAL_MINTS');
    expect(f).not.toHaveBeenCalled();
  });
  test.each(['0','-1000','1e3','10.2','18446744073709551616','abc'])(
    'rejects invalid base-unit input %s before requesting a quote',
    async amountBaseUnits => {
      const f=respond(QUOTE);
      await expect(getJupiterRouteQuote({...PARAMS,amountBaseUnits},{fetchImpl:f}))
        .rejects.toThrow('JUPITER_INVALID_INPUT_AMOUNT');
      expect(f).not.toHaveBeenCalled();
    }
  );
  test('rejects a transaction embedded in quote-only API response', async () => {
    await expect(getJupiterRouteQuote(PARAMS,{fetchImpl:respond({...QUOTE, transaction:'SIGNED_TX'})}))
      .rejects.toThrow('JUPITER_UNEXPECTED_TRANSACTION_QUOTE_ONLY');
  });
  test('rejects fabricated or mismatched input amounts', async () => {
    await expect(getJupiterRouteQuote(PARAMS,{fetchImpl:respond({...QUOTE,inAmount:'999999'})}))
      .rejects.toThrow('JUPITER_INPUT_AMOUNT_MISMATCH');
  });
  test('refuses zero output and invalid fee', async () => {
    await expect(getJupiterRouteQuote(PARAMS,{fetchImpl:respond({...QUOTE,outAmount:'0'})}))
      .rejects.toThrow('JUPITER_INVALID_RESPONSE_OUTPUT');
    await expect(getJupiterRouteQuote(PARAMS,{fetchImpl:respond({...QUOTE,feeBps:-1})}))
      .rejects.toThrow('JUPITER_INVALID_FEE');
  });
  test('reports provider failures using status only, without exposing response or API keys', async () => {
    const fetchImpl=respond({error:'https://api.jup.ag/secret-url?key=topsecret'},429);
    await expect(getJupiterRouteQuote(PARAMS,{fetchImpl,apiKey:'topsecret'}))
      .rejects.toThrow('JUPITER_QUOTE_HTTP_429');
  });
  test('requires valid JSON from the quote endpoint', async () => {
    const fetchImpl = jest.fn(async()=>({ok:true,status:200,json:async()=>{throw Error('parse');}})) as unknown as typeof fetch;
    await expect(getJupiterRouteQuote(PARAMS,{fetchImpl})).rejects.toThrow('JUPITER_QUOTE_MALFORMED_JSON');
  });
  test('deduplicates venue labels and handles empty quote routes', async () => {
    const f=respond({...QUOTE,routePlan:[{swapInfo:{label:'Meteora DLMM'}},{swapInfo:{label:'Meteora DLMM'}},{}]});
    expect((await getJupiterRouteQuote(PARAMS,{fetchImpl:f})).venues).toEqual(['Meteora DLMM']);
    expect((await getJupiterRouteQuote(PARAMS,{fetchImpl:respond({...QUOTE,routePlan:[]})})).venues).toEqual([]);
  });
  test('does not retry an unknown network outcome or make any submission calls', async () => {
    const f=jest.fn(async()=>{throw Object.assign(Error('url contains API key'),{name:'TypeError'});}) as unknown as typeof fetch;
    await expect(getJupiterRouteQuote(PARAMS,{fetchImpl:f,apiKey:'private'}))
      .rejects.toThrow('JUPITER_QUOTE_NETWORK_FAILURE: TypeError');
    expect(f).toHaveBeenCalledTimes(1);
  });
});

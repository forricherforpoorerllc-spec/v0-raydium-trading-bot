import {NextRequest} from 'next/server';
import {isSameOriginSpotJson} from '../../lib/spot-origin';

describe('spot browser same-origin behind Render proxy',()=>{
  const req=(origin?:string,extra:Record<string,string>={})=>
    new NextRequest('http://localhost:3000/api/spot/order',{
      method:'POST',
      headers:{
        host:'solanalaunchtools.com',
        ...(origin?{origin}:{}),
        'content-type':'application/json',
        ...extra,
      },
      body:'{}',
    });
  test('accepts browser origin matching public host even when Next URL is internal',()=>{
    expect(isSameOriginSpotJson(req('https://solanalaunchtools.com'))).toBe(true);
  });
  test('also accepts a direct localhost request on the actual host',()=>{
    const direct=new NextRequest('http://localhost:3000/api/spot/execute',{
      method:'POST',headers:{host:'localhost:3000',origin:'http://localhost:3000',
        'content-type':'application/json;charset=utf-8'},body:'{}'
    });
    expect(isSameOriginSpotJson(direct)).toBe(true);
  });
  test('rejects cross-origin and cross-site for money-moving APIs',()=>{
    expect(isSameOriginSpotJson(req('https://attacker.example'))).toBe(false);
    expect(isSameOriginSpotJson(req('https://solanalaunchtools.com',
      {'sec-fetch-site':'cross-site'}))).toBe(false);
  });
  test('rejects missing Origin and missing content-type',()=>{
    expect(isSameOriginSpotJson(req())).toBe(false);
    expect(isSameOriginSpotJson(req('https://solanalaunchtools.com',
      {'content-type':'text/plain'}))).toBe(false);
  });
});

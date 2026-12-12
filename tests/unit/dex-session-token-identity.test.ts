import * as fs from 'fs';
import * as path from 'path';
import {selectVerifiedDexTokenMetadata} from '../../src/pool-keys';

const MINT='So11111111111111111111111111111111111111112';
const OTHER='4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R';
function pair(chainId:string,mint:string,name:string,symbol:string,usd:number) {
  return {chainId,baseToken:{address:mint,name,symbol},liquidity:{usd}};
}
describe('existing session token metadata integrity',()=>{
  test('refuses unrelated first pair even with extreme liquidity',()=>{
    expect(selectVerifiedDexTokenMetadata([
      pair('ethereum',MINT,'Wrong chain','WRONG',999999999),
      pair('solana',OTHER,'Wrong mint','WRONG',999999999),
      pair('solana',MINT,'Correct token','GOOD',12000),
    ],MINT)).toEqual({name:'Correct token',symbol:'GOOD'});
  });
  test('selects highest-liquidity valid Solana base-mint identity',()=>{
    expect(selectVerifiedDexTokenMetadata([
      pair('solana',MINT,'Low', 'L',500),
      pair('solana',MINT,'High','H',1200),
    ],MINT)).toEqual({name:'High',symbol:'H'});
  });
  test.each([
    [null],
    [{}],
    [[pair('solana',OTHER,'Other','O',10)]],
    [[pair('ethereum',MINT,'Wrong','W',10)]],
    [[pair('solana',MINT,'','W',10)]],
    [[pair('solana',MINT,'M','',10)]],
  ])('rejects unavailable or unverified metadata %p',(rows)=>{
    expect(selectVerifiedDexTokenMetadata(rows,MINT)).toBeNull();
  });
  test('rejects invalid requested mint before any metadata assignment',()=>{
    expect(selectVerifiedDexTokenMetadata([pair('solana',MINT,'Name','SYM',100)],
      'bad mint')).toBeNull();
  });
  test('original trading-session identity lookup uses verified helper, not pairs[0]',()=>{
    const source=fs.readFileSync(path.resolve(__dirname,'../../src/startTrading.ts'),'utf8');
    expect(source).toContain('selectVerifiedDexTokenMetadata(data?.pairs, tokenAddress)');
    expect(source).not.toContain('const { baseToken } = data.pairs[0]');
  });
});

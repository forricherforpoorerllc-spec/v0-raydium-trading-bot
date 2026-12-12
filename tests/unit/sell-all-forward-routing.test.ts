/**
 * Actual startTrading.sellAllTokens entrypoint, with only RPC and venue
 * submission mocked. This proves exact-amount selection, dispatch and the
 * no-second-transaction rule after ambiguous Jupiter settlement.
 */
import bs58 from 'bs58';
import {Keypair} from '@solana/web3.js';
import RaydiumSwap from '../../src/RaydiumSwap';
import {getPoolInfoForToken} from '../../src/pool-keys';
import {prepareForwardSpotPlan,executeForwardSpotPlan} from '../../src/authorizedSpotForward';
import {sellAllTokens} from '../../src/startTrading';
import {swapConfig} from '../../src/swapConfig';
jest.mock('../../src/authorizedSpotForward',()=>({
  prepareForwardSpotPlan:jest.fn(),
  executeForwardSpotPlan:jest.fn(),
}));
jest.mock('../../src/pool-keys',()=>{
  const original=jest.requireActual('../../src/pool-keys');
  return {...original,getPoolInfoForToken:jest.fn()};
});
const token=Keypair.generate().publicKey.toBase58();
const admin=Keypair.generate(),child=Keypair.generate();
const prep=prepareForwardSpotPlan as jest.Mock;
const exec=executeForwardSpotPlan as jest.Mock;
const pool=getPoolInfoForToken as jest.Mock;
const fakePlan:any={selection:{venue:'jupiter-build',router:'metis'}};
describe('Sell All actual entrypoint uses funded spot adapters without unsafe fallback',()=>{
  const previous=new Map<string,string|undefined>();
  let existingDir:string,existingDry:boolean;
  beforeEach(()=>{
    jest.restoreAllMocks();
    prep.mockReset();exec.mockReset();pool.mockReset();
    for(const name of ['ADMIN_WALLET_PRIVATE_KEY','WALLET_PRIVATE_KEY_1','TOKEN_ADDRESS',
      'BOT_SESSION_ID','JUPITER_SPOT_PERSISTENT_JOURNAL_DIR']){
      previous.set(name,process.env[name]);
      delete process.env[name];
    }
    process.env.ADMIN_WALLET_PRIVATE_KEY=bs58.encode(admin.secretKey);
    process.env.WALLET_PRIVATE_KEY_1=bs58.encode(child.secretKey);
    process.env.TOKEN_ADDRESS=token;
    process.env.BOT_SESSION_ID='unit_test_explicit_sell_all';
    existingDir=swapConfig.SESSION_DIR;
    existingDry=swapConfig.DRY_RUN;
    swapConfig.SESSION_DIR='/data/sessions';
    swapConfig.DRY_RUN=false;
    // A raw 0.5 token balance (6 decimal places) is supplied by RPC.
    jest.spyOn(RaydiumSwap.prototype,'getTokenBalance').mockImplementation(
      async function(this:RaydiumSwap){
        if(this.keypair.publicKey.toBase58()!==admin.publicKey.toBase58())return 0;
        const self=this as any;
        self._mockBalanceReads=(self._mockBalanceReads||0)+1;
        return self._mockBalanceReads===1?0.5:0;
      });
    // RaydiumSwap resolves web3.js from src/node_modules; root Jest imports
    // can resolve a separate web3.js installation. Mock the REAL adapter's
    // connection prototype so no HTTP RPC escapes this zero-broadcast test.
    const actualConnectionPrototype=Object.getPrototypeOf(
      new RaydiumSwap('https://offline.invalid',bs58.encode(admin.secretKey)).connection);
    let adminRawQueries=0;
    jest.spyOn(actualConnectionPrototype,'getParsedTokenAccountsByOwner').mockImplementation(
      async(owner:any)=>{
        if(owner.toBase58()!==admin.publicKey.toBase58())
          return {value:[]} as any;
        // Initial exact input is 500000; finalized post-sale is ZERO.
        // Unlike a display balance, this is the authoritative raw unit count.
        adminRawQueries++;
        return {value:[{account:{data:{parsed:{info:{
          owner:admin.publicKey.toBase58(),mint:token,
          tokenAmount:{amount:adminRawQueries===1?'500000':'0'},
        }}}}}]} as any;
      });
    jest.spyOn(RaydiumSwap.prototype,'swap').mockResolvedValue('direct_only_sig');
    prep.mockResolvedValue(fakePlan);
    exec.mockResolvedValue({plan:fakePlan,receipt:{signature:'jupiter_verified_sig'}});
  });
  afterEach(()=>{
    swapConfig.SESSION_DIR=existingDir;
    swapConfig.DRY_RUN=existingDry;
    for(const [name,value] of previous) {
      if(value===undefined)delete process.env[name];
      else process.env[name]=value;
    }
    previous.clear();
    jest.restoreAllMocks();
  });
  test('routes the admin exact 500000 base units through Jupiter Build and session journal',async()=>{
    await sellAllTokens();
    expect(prep).toHaveBeenCalledTimes(1);
    expect(prep.mock.calls[0][0]).toEqual({
      owner:admin.publicKey.toBase58(),tokenMint:token,direction:'sell',
      inputAmountBaseUnits:'500000',
    });
    expect(exec).toHaveBeenCalledTimes(1);
    expect(exec.mock.calls[0][0]).toBe(fakePlan);
    expect(exec.mock.calls[0][1].publicKey.toBase58()).toBe(admin.publicKey.toBase58());
    expect(exec.mock.calls[0][3]).toBe('unit_test_explicit_sell_all');
    expect(RaydiumSwap.prototype.swap).not.toHaveBeenCalled();
    expect(pool).not.toHaveBeenCalled();
  });
  test('if no executable forward quote exists, keeps validated legacy direct sale',async()=>{
    prep.mockRejectedValue(Error('FORWARD_SPOT_NO_ELIGIBLE_EXECUTABLE_ROUTE'));
    pool.mockResolvedValue({poolType:'AMM',poolId:'verified',poolInfo:{id:'verified'}});
    await sellAllTokens();
    expect(exec).not.toHaveBeenCalled();
    expect(pool).toHaveBeenCalledTimes(1);
    expect(RaydiumSwap.prototype.swap).toHaveBeenCalledTimes(1);
  });
  test('never claims liquidation complete if even a dust token amount remains',async()=>{
    jest.spyOn(RaydiumSwap.prototype,'getTokenBalance').mockResolvedValue(0.0005);
    await expect(sellAllTokens()).rejects.toThrow(
      'SELL_ALL_RESIDUAL_TOKEN_BASE_UNITS_UNSOLD');
    expect(prep).not.toHaveBeenCalled();
    expect(exec).not.toHaveBeenCalled();
    expect(RaydiumSwap.prototype.swap).not.toHaveBeenCalled();
  });
  test('cannot claim completed liquidation when finalized balance RPC fails',async()=>{
    jest.spyOn(RaydiumSwap.prototype,'getTokenBalance').mockResolvedValue(0);
    const proto=Object.getPrototypeOf(
      new RaydiumSwap('https://offline.invalid',bs58.encode(admin.secretKey)).connection);
    jest.spyOn(proto,'getParsedTokenAccountsByOwner')
      .mockRejectedValue(Error('RPC_DOWN_NO_FINALIZED_BALANCE'));
    await expect(sellAllTokens()).rejects.toThrow('RPC_DOWN_NO_FINALIZED_BALANCE');
    expect(prep).not.toHaveBeenCalled();
    expect(exec).not.toHaveBeenCalled();
  });
  test('DRY_RUN never requests live Jupiter quotes or signs a forwarded spot order',async()=>{
    swapConfig.DRY_RUN=true;
    pool.mockResolvedValue({poolType:'AMM',poolId:'offline',poolInfo:{}});
    await sellAllTokens();
    expect(prep).not.toHaveBeenCalled();
    expect(exec).not.toHaveBeenCalled();
    expect(RaydiumSwap.prototype.swap).toHaveBeenCalledTimes(1);
  });
  test('ambiguous forwarded signature stops; NEVER switches to a second direct trade',async()=>{
    exec.mockRejectedValue(Error('FORWARD_UNKNOWN_FINALITY_NO_RESUBMISSION_original'));
    await expect(sellAllTokens()).rejects.toThrow('NO_RESUBMISSION');
    expect(exec).toHaveBeenCalledTimes(1);
    expect(RaydiumSwap.prototype.swap).not.toHaveBeenCalled();
    expect(pool).not.toHaveBeenCalled();
  });
});

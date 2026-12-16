/**
 * Actual dynamicTrade wallet collection, entirely in-memory.
 * Exercises 100 wallets with holder dust and exact combined conservation.
 * No RPC, Jito, network access or signed transactions.
 */
import bs58 from 'bs58';
import {Keypair} from '@solana/web3.js';
import WalletWithNumber from '../../src/wallet';
import {swapConfig} from '../../src/swapConfig';
import {
  getSimSolBalance,setSimSolBalance,getSimTokenBalance,setSimTokenBalance,
} from '../../src/RaydiumSwap';
import {collectSolAndTokensFromTradingWallets} from '../../src/dynamicTrade';

function syntheticWallet(number:number) {
  return WalletWithNumber.fromPrivateKey(bs58.encode(Keypair.generate().secretKey),number);
}

describe('100-wallet trading custody recovery, full in-memory function',()=>{
  let originalDry:boolean;
  let log:jest.SpyInstance;
  beforeEach(()=>{
    originalDry=swapConfig.DRY_RUN;
    swapConfig.DRY_RUN=true;
    log=jest.spyOn(console,'log').mockImplementation(()=>{});
  });
  afterEach(()=>{
    swapConfig.DRY_RUN=originalDry;
    log.mockRestore();
  });

  test('100 wallets: return funds, retain only designated token dust and conserve total supply',async()=>{
    const mint=Keypair.generate().publicKey.toBase58();
    const admin=syntheticWallet(0);
    const wallets=Array.from({length:100},(_,i)=>syntheticWallet(i+1));
    const holders=new Set(wallets.slice(0,10).map(w=>w.publicKey));
    setSimSolBalance(admin.publicKey,1);
    setSimTokenBalance(admin.publicKey,mint,0);
    for(const w of wallets){
      setSimSolBalance(w.publicKey,0.025);
      setSimTokenBalance(w.publicKey,mint,1000);
    }
    const deniedRpc:any=new Proxy({},{
      get(){throw Error('NO_NETWORK_ALLOWED_IN_CUSTODY_SIMULATION')},
    });
    const result=await collectSolAndTokensFromTradingWallets(
      admin,wallets,mint,deniedRpc,holders,5,
    );
    expect(result).toEqual({tokenTransfersCompleted:true,solTransfersCompleted:true});
    const remainingTokens=wallets.reduce((sum,w)=>
      sum+getSimTokenBalance(w.publicKey,mint),0);
    const recoveredTokens=getSimTokenBalance(admin.publicKey,mint);
    expect(remainingTokens).toBeCloseTo(500,8);
    expect(recoveredTokens).toBeCloseTo(99_500,8);
    expect(remainingTokens+recoveredTokens).toBeCloseTo(100_000,8);
    for(const w of wallets.slice(0,10)){
      expect(getSimTokenBalance(w.publicKey,mint)).toBeCloseTo(50,8);
    }
    for(const w of wallets.slice(10)){
      expect(getSimTokenBalance(w.publicKey,mint)).toBeCloseTo(0,8);
    }
    const remainingSol=wallets.reduce((sum,w)=>sum+getSimSolBalance(w.publicKey),0);
    const recoveredSol=getSimSolBalance(admin.publicKey);
    expect(remainingSol).toBeCloseTo(100*(swapConfig.maxLamports+swapConfig.RENT_EXEMPT_FEE)/1e9,8);
    expect(recoveredSol+remainingSol).toBeCloseTo(1+100*0.025,8);
  });

  test('zero-balance wallets do not cause negative amounts or phantom fees',async()=>{
    const admin=syntheticWallet(0),mint=Keypair.generate().publicKey.toBase58();
    const wallets=Array.from({length:20},(_,i)=>syntheticWallet(i+1));
    setSimSolBalance(admin.publicKey,0.5);
    setSimTokenBalance(admin.publicKey,mint,10);
    for(const w of wallets){
      setSimSolBalance(w.publicKey,0);
      setSimTokenBalance(w.publicKey,mint,0);
    }
    const result=await collectSolAndTokensFromTradingWallets(
      admin,wallets,mint,{} as any,new Set(),0,
    );
    expect(result.tokenTransfersCompleted).toBe(true);
    expect(result.solTransfersCompleted).toBe(true);
    expect(getSimSolBalance(admin.publicKey)).toBeCloseTo(0.5,9);
    expect(getSimTokenBalance(admin.publicKey,mint)).toBeCloseTo(10,9);
  });
});

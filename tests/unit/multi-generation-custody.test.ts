/**
 * Multi-generation wallet-custody lifecycle with real saved session files.
 * No swap, wash volume, token mint, RPC call or mainnet broadcast.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import bs58 from 'bs58';
import {Keypair,PublicKey} from '@solana/web3.js';
import WalletWithNumber from '../../src/wallet';
import {swapConfig} from '../../src/swapConfig';
import {getSimSolBalance,setSimSolBalance} from '../../src/RaydiumSwap';
import {
  appendWalletsToSession,advanceWalletRotationStage,distributeSol,sendSol,
} from '../../src/utility';

const randomWallet=(i:number)=>WalletWithNumber.fromPrivateKey(bs58.encode(Keypair.generate().secretKey),i);

describe('five-generation synthetic custody handoff without trades',()=>{
  let dir:string,file:string,admin:WalletWithNumber,initial:WalletWithNumber[];
  let previous:{dry:boolean,fee:string,bps:number,jitter:number,enc:string};
  let logger:jest.SpyInstance;
  beforeEach(()=>{
    dir=fs.mkdtempSync(path.join(os.tmpdir(),'multi-generation-custody-'));
    file=path.join(dir,'custody_rounds_session.json');
    admin=randomWallet(0);
    initial=[randomWallet(1),randomWallet(2)];
    previous={
      dry:swapConfig.DRY_RUN,fee:swapConfig.PLATFORM_FEE_WALLET,
      bps:swapConfig.PLATFORM_FEE_BPS,jitter:swapConfig.DIST_JITTER_PERCENT,
      enc:swapConfig.SESSION_ENCRYPTION_KEY,
    };
    swapConfig.DRY_RUN=true;
    swapConfig.PLATFORM_FEE_WALLET='';
    swapConfig.PLATFORM_FEE_BPS=0;
    swapConfig.DIST_JITTER_PERCENT=0;
    swapConfig.SESSION_ENCRYPTION_KEY='';
    setSimSolBalance(admin.publicKey,1);
    for(const w of initial)setSimSolBalance(w.publicKey,0);
    fs.writeFileSync(file,JSON.stringify({
      admin:{number:0,address:admin.publicKey,privateKey:admin.privateKey},
      wallets:initial.map(w=>({number:w.number,address:w.publicKey,privateKey:w.privateKey})),
      tokenAddress:Keypair.generate().publicKey.toBase58(),
      tokenName:'SYNTHETIC_CUSTODY',timestamp:new Date().toISOString(),
    }));
    logger=jest.spyOn(console,'log').mockImplementation(()=>{});
  });
  afterEach(()=>{
    logger.mockRestore();
    swapConfig.DRY_RUN=previous.dry;
    swapConfig.PLATFORM_FEE_WALLET=previous.fee;
    swapConfig.PLATFORM_FEE_BPS=previous.bps;
    swapConfig.DIST_JITTER_PERCENT=previous.jitter;
    swapConfig.SESSION_ENCRYPTION_KEY=previous.enc;
    fs.rmSync(dir,{recursive:true,force:true});
  });

  test('five wallet generations retain all keys and conserve SOL across every checkpoint',async()=>{
    const inventories=[initial.map(w=>w.publicKey)];
    const stubRPC:any=new Proxy({}, {get:()=>{throw Error('NO_NETWORK_ALLOWED')}});
    for(let generation=1;generation<=5;generation++){
      const wallets=Array.from({length:4},(_,i)=>randomWallet(i+1));
      for(const w of wallets)setSimSolBalance(w.publicKey,0);
      expect(await appendWalletsToSession(wallets,file)).toBe(true);
      let state=JSON.parse(fs.readFileSync(file,'utf8'));
      const addresses=wallets.map(w=>w.publicKey);
      expect(state.rotation).toMatchObject({stage:'prepared',addresses});
      expect(state.archivedWallets.map((w:any)=>w.address).sort()).toEqual(inventories.flat().sort());

      // A previous generation is never hidden by starting another rotation.
      const replacement=[randomWallet(99)];
      const immutable=fs.readFileSync(file,'utf8');
      expect(await appendWalletsToSession(replacement,file)).toBe(false);
      expect(fs.readFileSync(file,'utf8')).toBe(immutable);

      const amountLamports=80_000_000;
      const funded=await distributeSol(
        admin,wallets,amountLamports/1e9,stubRPC,{
          exactTotalLamports:amountLamports,requireUnfunded:true,
        },
      );
      expect(funded.successWallets).toHaveLength(wallets.length);
      const fundedLamports=wallets.reduce((sum,w)=>sum+
        Math.round(getSimSolBalance(w.publicKey)*1e9),0);
      expect(fundedLamports).toBe(amountLamports);
      await advanceWalletRotationStage(file,addresses,'prepared','sol-funded');

      // Even after funding, no new generation can be written until it is
      // explicitly completed. A failed write preserves all prior keys.
      const saved=fs.readFileSync(file,'utf8');
      expect(await appendWalletsToSession(replacement,file)).toBe(false);
      expect(fs.readFileSync(file,'utf8')).toBe(saved);
      await advanceWalletRotationStage(file,addresses,'sol-funded','complete');

      // Synthetic custody return: exact lamports, no pool trades or swaps.
      for(const wallet of wallets){
        const lamports=Math.round(getSimSolBalance(wallet.publicKey)*1e9);
        await sendSol(wallet,new PublicKey(admin.publicKey),lamports/1e9,stubRPC,lamports);
        expect(getSimSolBalance(wallet.publicKey)).toBeCloseTo(0,9);
      }
      expect(getSimSolBalance(admin.publicKey)).toBeCloseTo(1,9);
      inventories.push(addresses);
    }
    const final=JSON.parse(fs.readFileSync(file,'utf8'));
    expect(final.rotation.stage).toBe('complete');
    expect(final.archivedWallets).toHaveLength(2+4*4);
    expect(final.wallets).toHaveLength(4);
    const everyAddress=[...final.archivedWallets,...final.wallets].map((w:any)=>w.address);
    expect(new Set(everyAddress).size).toBe(22);
  },30000);
});

/**
 * Actual wallet rotation math, custody distribution and persisted stage gates.
 * All transactions are simulated locally or injected as synthetic receipts.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import bs58 from 'bs58';
import {Keypair} from '@solana/web3.js';

jest.mock('../../src/custodySettlement',()=>({
  submitCustodyTransfer:jest.fn(),
}));
import {submitCustodyTransfer} from '../../src/custodySettlement';
import WalletWithNumber from '../../src/wallet';
import {swapConfig} from '../../src/swapConfig';
import {getSimSolBalance,setSimSolBalance,getSimTokenBalance,setSimTokenBalance} from '../../src/RaydiumSwap';
import {distributeSol,advanceWalletRotationStage,appendWalletsToSession,distributeTokens} from '../../src/utility';
import {
  planNextLapFunding,planExactSolDistribution,MIN_FUNDED_WALLET_LAMPORTS,
  ADMIN_RESERVE_LAMPORTS,PER_TRANSFER_FEE_MARGIN_LAMPORTS,
  PER_WALLET_ATA_RESERVE_LAMPORTS,
} from '../../src/rotationFunding';

const mockedSend=submitCustodyTransfer as jest.Mock;
const randomWallet=(n:number)=>WalletWithNumber.fromPrivateKey(
  bs58.encode(Keypair.generate().secretKey),n,
);
describe('full-funding plan, including ATA rent and network margins',()=>{
  test.each([1,20,50,100])('fundable %i-wallet plan conserves every lamport',count=>{
    const plan=planNextLapFunding({
      adminBalanceLamports:2_000_000_000,
      collectedLamports:1_000_000_000,
      walletCount:count,feeBps:150,needsTokenAccounts:true,
    });
    const exact=planExactSolDistribution({
      grossLamports:plan.grossLamports,walletCount:count,
      feeBps:150,jitterPercent:25,random:()=>0.73,
    });
    expect(exact.amountLamports).toHaveLength(count);
    expect(exact.amountLamports.every(x=>x>=MIN_FUNDED_WALLET_LAMPORTS)).toBe(true);
    expect(exact.amountLamports.reduce((a,b)=>a+b,0)+exact.feeLamports).toBe(plan.grossLamports);
    expect(plan.grossLamports+plan.reserveLamports).toBeLessThanOrEqual(2_000_000_000);
    expect(plan.reserveLamports).toBe(
      ADMIN_RESERVE_LAMPORTS+count*PER_WALLET_ATA_RESERVE_LAMPORTS+
      (count+1)*PER_TRANSFER_FEE_MARGIN_LAMPORTS
    );
  });
  test('insufficient combined SOL and rent reserve blocks before generation or transfer',()=>{
    expect(()=>planNextLapFunding({
      adminBalanceLamports:100_000_000,collectedLamports:50_000_000,
      walletCount:50,feeBps:150,needsTokenAccounts:true,
    })).toThrow('ROTATION_UNFUNDABLE');
  });
  test('tokens absent: no unnecessary ATA funding reserve',()=>{
    const a=planNextLapFunding({
      adminBalanceLamports:100_000_000,collectedLamports:95_000_000,
      walletCount:5,feeBps:0,needsTokenAccounts:true,
    });
    const b=planNextLapFunding({
      adminBalanceLamports:100_000_000,collectedLamports:95_000_000,
      walletCount:5,feeBps:0,needsTokenAccounts:false,
    });
    expect(a.reserveLamports-b.reserveLamports).toBe(5*PER_WALLET_ATA_RESERVE_LAMPORTS);
    expect(b.grossLamports).toBeGreaterThan(a.grossLamports);
  });
  test('exact allocation never silently drops recipients when distribution is barely fundable',()=>{
    const plan=planExactSolDistribution({
      grossLamports:10_000_000,walletCount:5,feeBps:0,
      jitterPercent:99,random:(()=>{let v=0;return ()=>(v++%2?0.999:0);})(),
    });
    expect(plan.amountLamports).toEqual(Array(5).fill(2_000_000));
    expect(plan.amountLamports.reduce((a,b)=>a+b,0)).toBe(10_000_000);
  });
  test('insufficient gross, bad fee and invalid random draws all fail before send',()=>{
    expect(()=>planExactSolDistribution({
      grossLamports:9_999_999,walletCount:5,feeBps:0,jitterPercent:25,
    })).toThrow('ROTATION_UNFUNDABLE');
    expect(()=>planExactSolDistribution({
      grossLamports:100_000_000,walletCount:1,feeBps:10_000,jitterPercent:25,
    })).toThrow('ROTATION_INVALID_FEE_BPS');
    expect(()=>planExactSolDistribution({
      grossLamports:100_000_000,walletCount:1,feeBps:0,jitterPercent:20,random:()=>1,
    })).toThrow('ROTATION_INVALID_RANDOM_DRAW');
  });
  test('exact allocations conserve lamports at varying jitter samples',()=>{
    for(let k=0;k<100;k++){
      const plan=planExactSolDistribution({
        grossLamports:251_234_567,walletCount:19,feeBps:150,
        jitterPercent:99,random:()=>Math.random(),
      });
      expect(plan.amountLamports.every(x=>Number.isSafeInteger(x)&&x>=2_000_000)).toBe(true);
      expect(plan.amountLamports.reduce((a,b)=>a+b,0)+plan.feeLamports).toBe(251_234_567);
    }
  });
});

describe('actual SOL distribution refuses incomplete or duplicate batches',()=>{
  const saved:{
    dry?:boolean;fee?:number;feeWallet?:string;jitter?:number;
  }={};
  let admin:WalletWithNumber,wallets:WalletWithNumber[],feeAddress:string;
  beforeEach(()=>{
    jest.clearAllMocks();
    saved.dry=swapConfig.DRY_RUN;saved.fee=swapConfig.PLATFORM_FEE_BPS;
    saved.feeWallet=swapConfig.PLATFORM_FEE_WALLET;saved.jitter=swapConfig.DIST_JITTER_PERCENT;
    admin=randomWallet(0);wallets=[randomWallet(1),randomWallet(2)];
    feeAddress=Keypair.generate().publicKey.toBase58();
    swapConfig.PLATFORM_FEE_WALLET=feeAddress;
    swapConfig.PLATFORM_FEE_BPS=150;
    swapConfig.DIST_JITTER_PERCENT=0;
    setSimSolBalance(admin.publicKey,1);
    setSimSolBalance(feeAddress,0);
    for(const w of wallets)setSimSolBalance(w.publicKey,0);
    mockedSend.mockResolvedValue('SYNTHETIC_ONLY_NO_CHAIN');
  });
  afterEach(()=>{
    swapConfig.DRY_RUN=saved.dry!;
    swapConfig.PLATFORM_FEE_BPS=saved.fee!;
    swapConfig.PLATFORM_FEE_WALLET=saved.feeWallet!;
    swapConfig.DIST_JITTER_PERCENT=saved.jitter!;
  });
  test('DRY_RUN funds every recipient and charges exact fee, no on-chain RPC',async()=>{
    swapConfig.DRY_RUN=true;
    const rpc:any={getBalance:jest.fn(()=>{throw Error('Unexpected RPC')})};
    const funded=await distributeSol(admin,wallets,0.055000001,rpc,{
      requireUnfunded:true,exactTotalLamports:55_000_001,
    });
    expect(funded.successWallets).toEqual(wallets);
    expect(mockedSend).not.toHaveBeenCalled();
    expect(rpc.getBalance).not.toHaveBeenCalled();
    const lamports=Math.round(wallets.reduce((a,w)=>a+getSimSolBalance(w.publicKey),0)*1e9);
    const platform=Math.round(getSimSolBalance(feeAddress)*1e9);
    expect(lamports+platform).toBe(55_000_001);
  },10000);
  test('previously funded recipient blocks the batch before ANY send',async()=>{
    swapConfig.DRY_RUN=true;
    setSimSolBalance(wallets[1].publicKey,0.05);
    const adminBefore=getSimSolBalance(admin.publicKey);
    await expect(distributeSol(admin,wallets,0.06,{} as any,{
      requireUnfunded:true,
    })).rejects.toThrow('SOL_DISTRIBUTION_RECIPIENT_NOT_EMPTY');
    expect(getSimSolBalance(admin.publicKey)).toBe(adminBefore);
    expect(getSimSolBalance(wallets[0].publicKey)).toBe(0);
  });
  test('a partial confirmed/unknown batch stops with no platform fee or automatic replacement',async()=>{
    swapConfig.DRY_RUN=false;
    const adminPub=admin.publicKey;
    const rpc:any={getBalance:jest.fn(async (pub:any)=>pub.toBase58()===adminPub?1e9:0)};
    let count=0;
    mockedSend.mockImplementation(async()=>{
      count++;
      if(count===2)throw Error('CUSTODY_OUTCOME_UNKNOWN');
      return 'FAKE_SIGNED_RECEIPT';
    });
    await expect(distributeSol(admin,wallets,0.05,rpc,{
      requireUnfunded:true,exactTotalLamports:50_000_000,
    })).rejects.toThrow('SOL_DISTRIBUTION_INCOMPLETE');
    expect(count).toBe(2); // 2 recipients, no platform fee
    expect(mockedSend).toHaveBeenCalledTimes(2);
  },10000);
  test('invalid recipient key is rejected before RPC or transfers',async()=>{
    swapConfig.DRY_RUN=false;
    wallets[1].privateKey=bs58.encode(Keypair.generate().secretKey);
    const rpc:any={getBalance:jest.fn()};
    await expect(distributeSol(admin,wallets,0.05,rpc,{requireUnfunded:true}))
      .rejects.toThrow('SOL_DISTRIBUTION_WALLET_KEY_MISMATCH');
    expect(rpc.getBalance).not.toHaveBeenCalled();
    expect(mockedSend).not.toHaveBeenCalled();
  });
});

describe('encrypted wallet-rotation durable checkpoints',()=>{
  let dir:string,file:string,addresses:string[];
  beforeEach(()=>{
    dir=fs.mkdtempSync(path.join(os.tmpdir(),'rotation-stage-'));
    file=path.join(dir,'synthetic_session.json');
    addresses=[Keypair.generate().publicKey.toBase58(),Keypair.generate().publicKey.toBase58()];
    fs.writeFileSync(file,JSON.stringify({
      wallets:addresses.map(address=>({address,privateKey:'ENCRYPTED_RECOVERY_ONLY'})),
      rotation:{stage:'prepared',addresses,updatedAt:'previous'},
    }));
  });
  afterEach(()=>fs.rmSync(dir,{force:true,recursive:true}));
  test('append keeps old encrypted wallets recoverable and writes prepared checkpoint',async()=>{
    const oldDry=swapConfig.DRY_RUN;
    const oldKey=swapConfig.SESSION_ENCRYPTION_KEY;
    const oldAdmin=process.env.ADMIN_WALLET_PRIVATE_KEY;
    const oldFirst=process.env.WALLET_PRIVATE_KEY_1;
    swapConfig.DRY_RUN=true;
    swapConfig.SESSION_ENCRYPTION_KEY='';
    const old=randomWallet(8),newer=randomWallet(9),admin=randomWallet(0);
    fs.writeFileSync(file,JSON.stringify({
      admin:{number:0,address:admin.publicKey,privateKey:admin.privateKey},
      wallets:[{address:old.publicKey,privateKey:old.privateKey,number:8}],
      tokenAddress:Keypair.generate().publicKey.toBase58(),
      tokenName:'TEST',timestamp:new Date().toISOString(),poolKeys:null,
    }));
    try {
      const ok=await appendWalletsToSession([newer],file);
      expect(ok).toBe(true);
      const state=JSON.parse(fs.readFileSync(file,'utf8'));
      expect(state.wallets.map((w:any)=>w.address)).toEqual([newer.publicKey]);
      expect(state.archivedWallets.map((w:any)=>w.address)).toContain(old.publicKey);
      expect(state.rotation.stage).toBe('prepared');
      expect(state.rotation.addresses).toEqual([newer.publicKey]);
    } finally {
      swapConfig.DRY_RUN=oldDry;
      swapConfig.SESSION_ENCRYPTION_KEY=oldKey;
      if(oldAdmin===undefined)delete process.env.ADMIN_WALLET_PRIVATE_KEY;
      else process.env.ADMIN_WALLET_PRIVATE_KEY=oldAdmin;
      if(oldFirst===undefined)delete process.env.WALLET_PRIVATE_KEY_1;
      else process.env.WALLET_PRIVATE_KEY_1=oldFirst;
    }
  });
  test('token distribution error leaves a funded checkpoint incomplete',async()=>{
    const oldDry=swapConfig.DRY_RUN;
    swapConfig.DRY_RUN=true;
    const admin=randomWallet(0),newer=randomWallet(1);
    const mint=Keypair.generate().publicKey;
    try{
      setSimTokenBalance(admin.publicKey,mint.toBase58(),0);
      await advanceWalletRotationStage(file,addresses,'prepared','sol-funded');
      await expect(distributeTokens(
        admin,Keypair.generate().publicKey,[newer],mint,
        25,6,{} as any,
      )).rejects.toThrow('Insufficient simulated token balance');
      expect(JSON.parse(fs.readFileSync(file,'utf8')).rotation.stage).toBe('sol-funded');
    }finally{swapConfig.DRY_RUN=oldDry;}
  });
  test('cannot skip the SOL funding stage',async()=>{
    await expect(advanceWalletRotationStage(file,addresses,'prepared','complete'))
      .rejects.toThrow('ROTATION_INVALID_STAGE_TRANSITION');
    expect(JSON.parse(fs.readFileSync(file,'utf8')).rotation.stage).toBe('prepared');
  });
  test('full staged handoff persists prepared → sol-funded → complete',async()=>{
    await advanceWalletRotationStage(file,addresses,'prepared','sol-funded');
    expect(JSON.parse(fs.readFileSync(file,'utf8')).rotation.stage).toBe('sol-funded');
    await advanceWalletRotationStage(file,addresses,'sol-funded','complete');
    expect(JSON.parse(fs.readFileSync(file,'utf8')).rotation.stage).toBe('complete');
  });
  test('wrong recipient inventory blocks checkpoint rather than advancing',async()=>{
    const wrong=[addresses[0],Keypair.generate().publicKey.toBase58()];
    await expect(advanceWalletRotationStage(file,wrong,'prepared','sol-funded'))
      .rejects.toThrow('ROTATION_CHECKPOINT_MISMATCH');
    expect(JSON.parse(fs.readFileSync(file,'utf8')).rotation.stage).toBe('prepared');
  });
});

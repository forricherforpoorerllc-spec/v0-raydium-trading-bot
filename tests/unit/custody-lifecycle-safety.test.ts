/**
 * Money-custody release invariants. All RPC and submissions are synthetic;
 * the suite cannot broadcast or spend SOL.
 */
import { Keypair, PublicKey } from '@solana/web3.js';
import { TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } from '@solana/spl-token';
jest.mock('../../src/utility', () => ({
  getSolBalance:jest.fn(),
  sendSol:jest.fn(),
}));
jest.mock('../../src/alerts', () => ({
  alertSweep:jest.fn().mockResolvedValue(undefined),
}));

import { readCustodyTokenInventory, requireEmptyCustodyTokenInventory } from '../../src/custodyInventory';
import { sweepToColdWallet } from '../../src/coldSweep';
import { swapConfig } from '../../src/swapConfig';
import { getSolBalance, sendSol } from '../../src/utility';

const getSol=getSolBalance as jest.Mock;
const send=sendSol as jest.Mock;

describe('SPL and Token-2022 immutable custody inventory', () => {
  beforeEach(()=>jest.resetAllMocks());

  function snapshot({amount=0n,secondProgram=false,failOnSecond=false,wrongOwner=false}:
    {amount?:bigint;secondProgram?:boolean;failOnSecond?:boolean;wrongOwner?:boolean}={}) {
    const owner=Keypair.generate().publicKey;
    const mint=Keypair.generate().publicKey;
    const pubkey=Keypair.generate().publicKey;
    const tokenOwner=wrongOwner?Keypair.generate().publicKey:owner;
    // Construct an actual 165-byte SPL/Token-2022 account wire layout.
    // Do not mock unpackAccount: the trading engine has its own installed
    // @solana/spl-token copy, so root Jest module mocks can miss it.
    const data=Buffer.alloc(165);
    mint.toBuffer().copy(data,0);
    tokenOwner.toBuffer().copy(data,32);
    data.writeBigUInt64LE(amount,64);
    data.writeUInt8(1,108); // AccountState.Initialized
    const calls: string[]=[];
    const conn:any={
      getTokenAccountsByOwner:jest.fn(async (_:PublicKey,filter:any)=>{
        const is2022=filter.programId.equals(TOKEN_2022_PROGRAM_ID);
        calls.push(is2022?'2022':'classic');
        if(is2022&&failOnSecond)throw new Error('RPC outage');
        return {value: (is2022===secondProgram) ? [{pubkey,account:{owner:filter.programId,data}}] : []};
      }),
    };
    return {conn,owner,mint,tokenAccount:pubkey,calls};
  }

  test('reads both token program inventories and retains exact integer balances',async()=>{
    const {conn,owner,mint,tokenAccount,calls}=snapshot({amount:9_007_199_254_740_993n,secondProgram:true});
    const entries=await readCustodyTokenInventory(conn,owner);
    expect(calls).toEqual(['classic','2022']);
    expect(entries).toHaveLength(1);
    expect(entries[0].amount).toBe(9_007_199_254_740_993n);
    expect(entries[0].programId.equals(TOKEN_2022_PROGRAM_ID)).toBe(true);
    expect(entries[0].address.equals(tokenAccount)).toBe(true);
    // Both engine and dashboard install web3.js separately; compare public
    // key values, not constructor identity across package instances.
    expect(entries[0].mint.equals(mint)).toBe(true);
  });
  test('cannot drain SOL while ANY Token-2022 account has tokens',async()=>{
    const {conn,owner}=snapshot({amount:1n,secondProgram:true});
    await expect(requireEmptyCustodyTokenInventory(conn,owner)).rejects.toThrow('CUSTODY_TOKENS_REMAIN');
  });
  test('cannot drain SOL if token program RPC fails after an empty first result',async()=>{
    const {conn,owner}=snapshot({amount:0n,failOnSecond:true});
    await expect(requireEmptyCustodyTokenInventory(conn,owner)).rejects.toThrow('RPC outage');
  });
  test('validates owner on all returned token accounts',async()=>{
    const {conn,owner}=snapshot({wrongOwner:true});
    await expect(readCustodyTokenInventory(conn,owner)).rejects.toThrow('CUSTODY_TOKEN_OWNER_MISMATCH');
  });
  test('allows truly zero-balance accounts for rent closure only after both RPC queries',async()=>{
    const {conn,owner,calls}=snapshot();
    const entries=await requireEmptyCustodyTokenInventory(conn,owner);
    expect(entries).toHaveLength(1);
    expect(calls).toEqual(['classic','2022']);
  });
});

describe('next-lap reserve prevents premature cold SOL sweeping',()=>{
  const cold=Keypair.generate().publicKey.toBase58();
  const admin=Keypair.generate();
  const wallet:any={publicKey:admin.publicKey.toBase58(),privateKey:'OFFLINE_FAKE_KEY'};
  let oldAddress:string,oldKeep:number,oldDry:boolean;
  beforeEach(()=>{
    jest.clearAllMocks();
    oldAddress=swapConfig.COLD_WALLET_ADDRESS;
    oldKeep=swapConfig.COLD_WALLET_MIN_KEEP_SOL;
    oldDry=swapConfig.DRY_RUN;
    swapConfig.COLD_WALLET_ADDRESS=cold;
    swapConfig.COLD_WALLET_MIN_KEEP_SOL=0.5;
    swapConfig.DRY_RUN=false;
    getSol.mockResolvedValue(2);
    send.mockResolvedValue('OFFLINE_NO_BROADCAST_SIGNATURE');
    (require('../../src/alerts').alertSweep as jest.Mock).mockResolvedValue(undefined);
  });
  afterEach(()=>{
    swapConfig.COLD_WALLET_ADDRESS=oldAddress;
    swapConfig.COLD_WALLET_MIN_KEEP_SOL=oldKeep;
    swapConfig.DRY_RUN=oldDry;
  });

  test('retains 1.8 SOL for next lap rather than sweeping down to 0.5 SOL',async()=>{
    const swept=await sweepToColdWallet(wallet,{} as any,1.8);
    expect(swept).toBeGreaterThan(0.19);
    expect(swept).toBeLessThan(0.2);
    expect(send).toHaveBeenCalledTimes(1);
    const amount=send.mock.calls[0][2] as number;
    expect(2-amount).toBeGreaterThanOrEqual(1.8);
  });
  test('refuses sweep if reserve consumes available balance',async()=>{
    const swept=await sweepToColdWallet(wallet,{} as any,1.995);
    expect(swept).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });
  test('invalid reserve fails before any custody submission',async()=>{
    await expect(sweepToColdWallet(wallet,{} as any,-1)).rejects.toThrow('Invalid next-lap');
    expect(send).not.toHaveBeenCalled();
  });
});

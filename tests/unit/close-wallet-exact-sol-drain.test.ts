/**
 * Final SOL sweep after SPL token-account closure.
 * All Solana RPC methods and transfer helpers are mocks; NEVER broadcasts.
 * Regresses live run #48720654234, which left 45,000 lamports and failed
 * preflight with InsufficientFundsForRent.
 */
import bs58 from 'bs58';
import {Keypair,PublicKey} from '@solana/web3.js';
import WalletWithNumber from '../../src/wallet';
import {swapConfig} from '../../src/swapConfig';

jest.mock('../../src/utility',()=>({
  sendSol:jest.fn(),
  getOrCreateAssociatedTokenAccount:jest.fn(),
}));
jest.mock('../../src/custodyInventory',()=>({
  readCustodyTokenInventory:jest.fn(async()=>[]),
}));
jest.mock('../../src/walletTokenCustody',()=>({
  readTokenCustodySnapshot:jest.fn(),
}));
jest.mock('../../src/custodySettlement',()=>({
  submitCustodyTransfer:jest.fn(),
}));

import {sendSol} from '../../src/utility';
import {readCustodyTokenInventory} from '../../src/custodyInventory';
import {
  calculateExactClosingSolLamports,closeTokenAccountsAndSendBalance,
} from '../../src/addedOptions';

const mockedSend=sendSol as jest.Mock;
const inventory=readCustodyTokenInventory as jest.Mock;
function wallet(n:number):WalletWithNumber {
  return WalletWithNumber.fromPrivateKey(bs58.encode(Keypair.generate().secretKey),n);
}
describe('rent-safe last wallet SOL transfer (never broadcasts)',()=>{
  const origDry=swapConfig.DRY_RUN;
  const admin=wallet(0),child=wallet(1);
  const mint=Keypair.generate().publicKey.toBase58();
  afterAll(()=>{swapConfig.DRY_RUN=origDry});
  beforeEach(()=>{
    swapConfig.DRY_RUN=false;
    jest.clearAllMocks();
    inventory.mockResolvedValue([]);
  });
  function setup(initial:number, fee:number|null=5000, finalOverride?:number){
    let sourceBalance=initial;
    const conn:any={
      getBalance:jest.fn(async(k:PublicKey)=>{
        return k.toBase58()===child.publicKey?sourceBalance:10_000_000;
      }),
      getLatestBlockhash:jest.fn(async()=>({
        blockhash:Keypair.generate().publicKey.toBase58(),lastValidBlockHeight:123456,
      })),
      getFeeForMessage:jest.fn(async()=>({value:fee})),
    };
    mockedSend.mockImplementation(async(_from:any,_to:any,_amount:any,_conn:any,lamports:number)=>{
      sourceBalance=finalOverride??(sourceBalance-lamports-(fee??0));
      return 'OFFLINE_MOCK_SIGNED_RECEIPT';
    });
    return {conn,getBalance:()=>sourceBalance};
  }
  test('pure planner drains exactly 950000-5000 without leaving 45000 rent-invalid lamports',()=>{
    expect(calculateExactClosingSolLamports(950000,5000)).toBe(945000);
    expect(calculateExactClosingSolLamports(950000,10000)).toBe(940000);
    expect(calculateExactClosingSolLamports(5000,5000)).toBe(0);
    expect(calculateExactClosingSolLamports(3000,5000)).toBe(0);
    expect(()=>calculateExactClosingSolLamports(-1,5000)).toThrow('CUSTODY_CLOSE_INVALID_SOL_BALANCE');
    expect(()=>calculateExactClosingSolLamports(950000,0)).toThrow('CUSTODY_CLOSE_INVALID_NETWORK_FEE');
    expect(()=>calculateExactClosingSolLamports(950000,200001)).toThrow('CUSTODY_CLOSE_INVALID_NETWORK_FEE');
  });
  test('production close sends exactly 945000 and verifies zero while paying 5000 fee',async()=>{
    const {conn,getBalance}=setup(950000,5000);
    await closeTokenAccountsAndSendBalance(admin,[child],mint,conn);
    expect(mockedSend).toHaveBeenCalledTimes(1);
    const args=mockedSend.mock.calls[0];
    expect(args[0].publicKey).toBe(child.publicKey);
    expect(args[1].toBase58()).toBe(admin.publicKey);
    expect(args[2]).toBe(0.000945);
    expect(args[4]).toBe(945000);
    expect(conn.getFeeForMessage).toHaveBeenCalledTimes(1);
    expect(getBalance()).toBe(0);
    expect(inventory).toHaveBeenCalledTimes(3); // initial, emptied, final
  });
  test('lagging RPC balance view is polled read-only until zero without resubmitting',async()=>{
    const {conn}=setup(950000,5000);
    let childBalanceReads=0;
    conn.getBalance.mockImplementation(async(_pub:PublicKey)=>{
      childBalanceReads++;
      return childBalanceReads<=3?950000:0;
    });
    await closeTokenAccountsAndSendBalance(admin,[child],mint,conn);
    expect(mockedSend).toHaveBeenCalledTimes(1);
    expect(mockedSend.mock.calls[0][4]).toBe(945000);
    expect(childBalanceReads).toBe(4);
  });
  test('another positive fee drains exactly to zero, no hardcoded 50000 buffer',async()=>{
    const {conn,getBalance}=setup(1_100_000,10000);
    await closeTokenAccountsAndSendBalance(admin,[child],mint,conn);
    expect(mockedSend.mock.calls[0][4]).toBe(1090000);
    expect(getBalance()).toBe(0);
  });
  test('an empty wallet does not submit SOL transfer or need network fee',async()=>{
    const {conn}=setup(0);
    await closeTokenAccountsAndSendBalance(admin,[child],mint,conn);
    expect(mockedSend).not.toHaveBeenCalled();
    expect(conn.getFeeForMessage).not.toHaveBeenCalled();
  });
  test('dust no larger than fee is reported and not submitted',async()=>{
    const {conn}=setup(3000,5000);
    await closeTokenAccountsAndSendBalance(admin,[child],mint,conn);
    expect(mockedSend).not.toHaveBeenCalled();
  });
  test('unknown network fee fails closed with no transfer',async()=>{
    const {conn}=setup(950000,null);
    await expect(closeTokenAccountsAndSendBalance(admin,[child],mint,conn))
      .rejects.toThrow('CUSTODY_CLOSE_FEE_UNAVAILABLE');
    expect(mockedSend).not.toHaveBeenCalled();
  });
  test('unverified partial drain cannot be reported as complete',async()=>{
    const {conn}=setup(950000,5000,45000);
    await expect(closeTokenAccountsAndSendBalance(admin,[child],mint,conn))
      .rejects.toThrow('CUSTODY_CLOSE_SOL_NOT_EXACTLY_ZERO');
    expect(mockedSend).toHaveBeenCalledTimes(1);
  });
  test('RPC inventory failure blocks SOL drain',async()=>{
    const {conn}=setup(950000,5000);
    inventory.mockRejectedValueOnce(Error('RPC_UNAVAILABLE'));
    await expect(closeTokenAccountsAndSendBalance(admin,[child],mint,conn))
      .rejects.toThrow('RPC_UNAVAILABLE');
    expect(mockedSend).not.toHaveBeenCalled();
  });
});

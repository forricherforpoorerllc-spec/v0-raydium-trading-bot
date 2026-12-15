import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import bs58 from 'bs58';
import {Keypair, SystemProgram} from '@solana/web3.js';

jest.mock('@/lib/auth',()=>({requireAuth:jest.fn(()=>null)}));
jest.mock('@/lib/user',()=>({getUserId:jest.fn(()=> 'custody-test-user')}));
jest.mock('@/lib/crypto',()=>({decryptKey:jest.fn((text:string)=>text)}));
jest.mock('@/lib/session-manager',()=>({getSessionManager:jest.fn()}));
jest.mock('@/lib/rpc',()=>({getConnectionWithFallback:jest.fn()}));
jest.mock('@/lib/analytics',()=>({recordFeeCollection:jest.fn()}));
jest.mock('@/src/custodySettlement',()=>({submitCustodyTransfer:jest.fn()}));
jest.mock('@/src/custodyJournal',()=>({reconcileCustodyJournal:jest.fn()}));
// Owner sweep also checks the exact journal entries after reconciliation.
// Missing entries must fail CLOSED, not trigger an unrelated test TypeError.
jest.mock('@/src/tradeJournal',()=>({reconcileTradeJournal:jest.fn(),listTradeJournal:jest.fn(()=>[])}));
jest.mock('@/src/walletTokenCustody',()=>({
  resolveTokenProgram:jest.fn(),readTokenCustodySnapshot:jest.fn(),
}));
jest.mock('@/src/custodyInventory',()=>({
  requireEmptyCustodyTokenInventory:jest.fn(),readCustodyTokenInventory:jest.fn(),
}));
jest.mock('@solana/spl-token',()=>{
  const actual=jest.requireActual('@solana/spl-token');
  return {...actual,getMint:jest.fn(),getAccount:jest.fn()};
});

import {getSessionManager} from '@/lib/session-manager';
import {getConnectionWithFallback} from '@/lib/rpc';
import {submitCustodyTransfer} from '@/src/custodySettlement';
import {reconcileCustodyJournal} from '@/src/custodyJournal';
import {reconcileTradeJournal} from '@/src/tradeJournal';
import {requireEmptyCustodyTokenInventory,readCustodyTokenInventory} from '@/src/custodyInventory';
import {resolveTokenProgram,readTokenCustodySnapshot} from '@/src/walletTokenCustody';
import {TOKEN_PROGRAM_ID,getAccount,getMint} from '@solana/spl-token';
import {POST as walletPost} from '@/app/api/sessions/[id]/wallets/route';
import {POST as closePost} from '@/app/api/sessions/[id]/close/route';
import {POST as sweepPost} from '@/app/api/sessions/[id]/sweep/route';
import {DELETE as deleteSession} from '@/app/api/sessions/[id]/route';

const mgrFactory=getSessionManager as jest.Mock;
const rpcFactory=getConnectionWithFallback as jest.Mock;
const submit=submitCustodyTransfer as jest.Mock;
const journal=reconcileCustodyJournal as jest.Mock;
const tradeJournal=reconcileTradeJournal as jest.Mock;
const empty=requireEmptyCustodyTokenInventory as jest.Mock;
const inventory=readCustodyTokenInventory as jest.Mock;
const mintProgram=resolveTokenProgram as jest.Mock;
const snapshot=readTokenCustodySnapshot as jest.Mock;
const getAccountMock=getAccount as jest.Mock;
const getMintMock=getMint as jest.Mock;

describe('dashboard funds route safety, completely synthetic no broadcast',()=>{
  let dir:string;
  const id='custody_route_synthetic_01';
  const originalSession=process.env.SESSION_DIR;
  const originalDry=process.env.DRY_RUN;
  let admin:Keypair,w1:Keypair,w2:Keypair,mint:Keypair,manager:any,conn:any;
  const signer=(kp:Keypair)=>bs58.encode(kp.secretKey);
  const request=(action:string,extra:Record<string,unknown>={})=>({json:async()=>({action,...extra})} as any);
  const params={params:Promise.resolve({id})};
  const sessionPath=()=>path.join(dir,id+'_session.json');

  beforeEach(()=>{
    jest.clearAllMocks();
    dir=fs.mkdtempSync(path.join(os.tmpdir(),'dashboard-custody-no-broadcast-'));
    process.env.SESSION_DIR=dir;
    process.env.DRY_RUN='false';
    admin=Keypair.generate();w1=Keypair.generate();w2=Keypair.generate();mint=Keypair.generate();
    fs.writeFileSync(sessionPath(),JSON.stringify({
      userId:'custody-test-user',tokenAddress:mint.publicKey.toBase58(),
      solToDistribute:0.05,
      admin:{address:admin.publicKey.toBase58(),privateKey:signer(admin)},
      wallets:[w1,w2].map((kp,i)=>({number:i+1,address:kp.publicKey.toBase58(),privateKey:signer(kp)})),
      archivedWallets:[],holderWallets:[],
    }));
    manager={
      checkOwnership:jest.fn(()=>true),getStatus:jest.fn(()=> 'idle'),
      withCustodyLock:jest.fn(async (_:string,fn:()=>Promise<any>)=>fn()),
      retireClosedSession:jest.fn(),
    };
    mgrFactory.mockReturnValue(manager);
    conn={
      getBalance:jest.fn(async(pubkey:any)=>pubkey.equals(admin.publicKey)?1_000_000_000:0),
      getAccountInfo:jest.fn(async()=>({owner:TOKEN_PROGRAM_ID})),
      getLatestBlockhash:jest.fn(async()=>({blockhash:Keypair.generate().publicKey.toBase58(),lastValidBlockHeight:100})),
      getFeeForMessage:jest.fn(async()=>({value:5000})),
    };
    rpcFactory.mockResolvedValue(conn);
    journal.mockResolvedValue({checked:0,confirmed:0,failed:0,unresolved:0});
    tradeJournal.mockResolvedValue({checked:0,confirmed:0,failed:0,unresolved:0});
    empty.mockResolvedValue([]);
    inventory.mockResolvedValue([]);
    mintProgram.mockResolvedValue(TOKEN_PROGRAM_ID);
    getMintMock.mockResolvedValue({decimals:6});
    getAccountMock.mockImplementation(async (_:any)=>({owner:admin.publicKey,mint:mint.publicKey,isFrozen:false}));
    snapshot.mockResolvedValue({programId:TOKEN_PROGRAM_ID,decimals:6,accounts:[],totalAmount:0n});
    let sendCount=0;
    submit.mockImplementation(async()=> 'SYNTHETIC_CONFIRMED_'+(++sendCount));
  });
  afterEach(()=>{
    fs.rmSync(dir,{force:true,recursive:true});
    if(originalSession===undefined)delete process.env.SESSION_DIR;
    else process.env.SESSION_DIR=originalSession;
    if(originalDry===undefined)delete process.env.DRY_RUN;
    else process.env.DRY_RUN=originalDry;
  });

  test('refuses any funding while paused and does not send a single transaction',async()=>{
    manager.getStatus.mockReturnValue('paused');
    const response=await walletPost(request('distribute'),params);
    expect(response.status).toBe(409);
    expect(submit).not.toHaveBeenCalled();
  });

  test('refuses duplicate funding when even one destination already has SOL',async()=>{
    conn.getBalance.mockImplementation(async (key:any)=>
      key.equals(admin.publicKey)?1_000_000_000:key.equals(w1.publicKey)?12_000_000:0);
    const response=await walletPost(request('distribute'),params);
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(submit).not.toHaveBeenCalled();
  });

  test('partial funded wallet response returns failure, never automatic retry or platform fee',async()=>{
    submit.mockImplementation(async (_conn:any,tx:any)=>{
      const to=tx.instructions[0].keys[1].pubkey;
      if(to.equals(w2.publicKey))throw new Error('CUSTODY_OUTCOME_UNKNOWN: response lost');
      return 'SYNTHETIC_CONFIRMED';
    });
    const response=await walletPost(request('distribute'),params);
    expect(response.status).toBe(409);
    const data=await response.json();
    expect(data.ok).toBe(false);
    expect(data.data.successfulWallets).toBe(1);
    expect(data.data.failedWallets).toHaveLength(1);
    expect(submit).toHaveBeenCalledTimes(2);
    for(const call of submit.mock.calls){
      expect(call[1].instructions[0].programId.equals(SystemProgram.programId)).toBe(true);
      expect(call[4].sessionId).toBe(id);
    }
  });

  test('unresolved prior signature blocks both distribution and collection',async()=>{
    journal.mockResolvedValue({checked:1,confirmed:0,failed:0,unresolved:1});
    for(const action of ['distribute','collect']){
      const response=await walletPost(request(action),params);
      expect(response.status).toBe(409);
    }
    expect(submit).not.toHaveBeenCalled();
  });

  test('unresolved swap/Jito receipt blocks wallet collection and closing',async()=>{
    tradeJournal.mockResolvedValue({checked:1,confirmed:0,failed:0,unresolved:1});
    const walletResponse=await walletPost(request('collect'),params);
    expect(walletResponse.status).toBe(409);
    const closeResponse=await closePost(request('close'),params);
    expect(closeResponse.status).toBe(409);
    expect(submit).not.toHaveBeenCalled();
    expect(fs.existsSync(sessionPath())).toBe(true);
  });

  test('confirmed failed Jito swap blocks all dashboard recovery paths despite zero unresolved',async()=>{
    tradeJournal.mockResolvedValue({checked:0,confirmed:2,failed:1,unresolved:0});
    for(const [action,fn] of [
      ['collect',walletPost],['close',closePost],['sweep',sweepPost],
    ] as const) {
      const response=await fn(request(action),params);
      expect(response.status).toBe(409);
    }
    expect(submit).not.toHaveBeenCalled();
    expect(fs.existsSync(sessionPath())).toBe(true);
  });
  test('persistently failed custody receipt blocks recovery until explicit reconciliation',async()=>{
    journal.mockResolvedValue({checked:0,confirmed:0,failed:1,unresolved:0});
    for(const [action,fn] of [
      ['collect',walletPost],['close',closePost],['sweep',sweepPost],
    ] as const) {
      const response=await fn(request(action),params);
      expect(response.status).toBe(409);
    }
    expect(submit).not.toHaveBeenCalled();
  });

  test('token transfer failure cannot become a successful collect or a SOL sweep',async()=>{
    const tokenAccount=Keypair.generate().publicKey;
    snapshot.mockResolvedValue({
      programId:TOKEN_PROGRAM_ID,decimals:6,totalAmount:2_000_000n,
      accounts:[{address:tokenAccount,amount:2_000_000n,isFrozen:false}],
    });
    submit.mockRejectedValue(new Error('CUSTODY_OUTCOME_UNKNOWN: signed transfer not reconciled'));
    const response=await walletPost(request('collect'),params);
    expect(response.status).toBe(409);
    expect((await response.json()).ok).toBe(false);
    // Admin ATA already exists, only attempted token TransferChecked calls.
    for(const call of submit.mock.calls){
      expect(call[1].instructions[0].programId.equals(TOKEN_PROGRAM_ID)).toBe(true);
    }
  });

  test('close refuses a wallet with tokens; preserves original encrypted-key file and sends nothing',async()=>{
    empty.mockRejectedValueOnce(new Error('CUSTODY_TOKENS_REMAIN: uncollected session token'));
    const response=await closePost(request('close'),params);
    expect(response.status).toBe(409);
    expect(fs.existsSync(sessionPath())).toBe(true);
    expect(manager.retireClosedSession).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  test('close of verified EMPTY wallets archives keys instead of burning/deleting them',async()=>{
    const response=await closePost(request('close'),params);
    expect(response.status).toBe(200);
    const data=await response.json();
    expect(data.data.tokensBurned).toBe(0);
    expect(submit).not.toHaveBeenCalled();
    expect(fs.existsSync(sessionPath())).toBe(false);
    const archived=path.join(dir,'.closed',id+'_session.json');
    expect(fs.existsSync(archived)).toBe(true);
    expect(JSON.parse(fs.readFileSync(archived,'utf8')).wallets).toHaveLength(2);
    expect(manager.retireClosedSession).toHaveBeenCalledWith(id);
  });

  test('SOL-only sweep refuses nonzero tokens across any inventory before transfer',async()=>{
    empty.mockRejectedValue(new Error('CUSTODY_TOKENS_REMAIN: mint not drained'));
    const response=await sweepPost(request('',{}),params);
    expect(response.status).toBe(409);
    expect(submit).not.toHaveBeenCalled();
    expect(fs.existsSync(sessionPath())).toBe(true);
  });
  test('session delete blocks an admin wallet with recoverable SOL and preserves all keys',async()=>{
    const response=await deleteSession({} as any,params);
    expect(response.status).toBe(409);
    expect(fs.existsSync(sessionPath())).toBe(true);
    expect(manager.retireClosedSession).not.toHaveBeenCalled();
    expect(inventory).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  test('session delete verifies Token and Token-2022 inventories; even zero-unit accounts retain rent',async()=>{
    conn.getBalance.mockResolvedValue(0);
    inventory.mockResolvedValue([{address:Keypair.generate().publicKey,amount:0n}]);
    const response=await deleteSession({} as any,params);
    expect(response.status).toBe(409);
    expect(fs.existsSync(sessionPath())).toBe(true);
    expect(manager.retireClosedSession).not.toHaveBeenCalled();
  });

  test('session delete refuses to discard the only durable record with unresolved prior receipts',async()=>{
    tradeJournal.mockResolvedValue({checked:1,confirmed:0,failed:0,unresolved:1});
    conn.getBalance.mockResolvedValue(0);
    const response=await deleteSession({} as any,params);
    expect(response.status).toBe(409);
    expect(fs.existsSync(sessionPath())).toBe(true);
    expect(inventory).not.toHaveBeenCalled();
  });

  test('only proven-empty saved wallets can be archived; no wallet key is destroyed',async()=>{
    conn.getBalance.mockResolvedValue(0);
    const response=await deleteSession({} as any,params);
    expect(response.status).toBe(200);
    expect(fs.existsSync(sessionPath())).toBe(false);
    const archived=path.join(dir,'.removed',id+'_session.json');
    expect(fs.existsSync(archived)).toBe(true);
    expect(JSON.parse(fs.readFileSync(archived,'utf8')).wallets).toHaveLength(2);
    expect(inventory).toHaveBeenCalledTimes(3);
    expect(manager.retireClosedSession).toHaveBeenCalledWith(id);
    expect(submit).not.toHaveBeenCalled();
  });

});

/** Direct LaunchLab Jito packet signer tests exercise the REAL signing code.
 * Raydium SDK building and RPC are substituted with a valid signed V0
 * transaction and a fake Connection; NO on-chain transmission occurs.
 */
import {
  Keypair,TransactionMessage,TransactionInstruction,
  PublicKey,VersionedTransaction,
} from '../../src/node_modules/@solana/web3.js';
import {
  signLaunchLabJitoTrade,finalizeLaunchLabJitoTrade,
} from '../../src/launch/launchLabJitoTrade';
import {buildVerifiedLaunchLabTrade,verifiedLaunchLabPool} from '../../src/launch/verifiedLaunchLabDirectSwap';
import {
  checkFinalizedDirectReceipt,approvedDirectSlippageFraction,
} from '../../src/authorizedDirectFallback';
jest.mock('../../src/launch/verifiedLaunchLabDirectSwap',()=>({
  ...jest.requireActual('../../src/launch/verifiedLaunchLabDirectSwap'),
  buildVerifiedLaunchLabTrade:jest.fn(),
  verifiedLaunchLabPool:jest.fn(),
}));
jest.mock('../../src/authorizedDirectFallback',()=>({
  ...jest.requireActual('../../src/authorizedDirectFallback'),
  checkFinalizedDirectReceipt:jest.fn(),
}));
const build=buildVerifiedLaunchLabTrade as jest.Mock;
const readCurve=verifiedLaunchLabPool as jest.Mock;
const finalize=checkFinalizedDirectReceipt as jest.Mock;
const owner=Keypair.generate(),mint=Keypair.generate().publicKey.toBase58();
const pool=Keypair.generate().publicKey.toBase58();
const blockhash=Keypair.generate().publicKey.toBase58();
const conn={
  isBlockhashValid:jest.fn(async()=>({value:true})),
  simulateTransaction:jest.fn(async()=>({value:{err:null}})),
  sendRawTransaction:jest.fn(),
  sendTransaction:jest.fn(),
} as any;
const p=()=>({
  owner:owner.publicKey.toBase58(),tokenMint:mint,direction:'buy' as const,
  inputAmountBaseUnits:'1000000',tokenDecimals:9,checkedAt:Date.now(),
  venue:'launchlab-curve' as const,
  pool:{poolType:'LaunchLab' as const,poolId:pool,poolInfo:{id:pool,mint}},
  slippageFraction:approvedDirectSlippageFraction('launchlab-curve',mint),
});
function realSigned():VersionedTransaction{
  const tx=new VersionedTransaction(new TransactionMessage({
    payerKey:owner.publicKey,recentBlockhash:blockhash,instructions:[
      new TransactionInstruction({
        programId:new PublicKey('LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj'),
        keys:[{pubkey:owner.publicKey,isSigner:true,isWritable:true}],
        data:Buffer.from([1]),
      }),
    ],
  }).compileToV0Message());
  tx.sign([owner]);
  return tx;
}
describe('LaunchLab signed direct market packet for original Jito transport',()=>{
  const saved=new Map<string,string|undefined>();
  beforeEach(()=>{
    jest.clearAllMocks();
    for(const k of ['BOT_SESSION_POOL_TYPE','TOKEN_ADDRESS','DRY_RUN'])
      saved.set(k,process.env[k]);
    process.env.BOT_SESSION_POOL_TYPE='LaunchLab';
    process.env.TOKEN_ADDRESS=mint;
    process.env.DRY_RUN='false';
    build.mockImplementation(async()=>realSigned());
    readCurve.mockResolvedValue({poolType:'LaunchLab'});
    finalize.mockImplementation(async(_c:any,_p:any,sig:string)=>({
      venue:'launchlab-curve',direction:'buy',signature:sig,slot:888,
      tokenDeltaBaseUnits:'10000',netSolDeltaLamports:'-900000',
      feeLamports:5000,explorerUrl:'https://solscan.io/tx/'+sig,
    }));
  });
  afterEach(()=>{
    for(const[k,v]of saved){
      if(v===undefined)delete process.env[k];else process.env[k]=v;
    } saved.clear();
  });
  test('uses current SDK creator curve, exact bytes, signer and current blockhash',async()=>{
    const plan=p();
    const prepared=await signLaunchLabJitoTrade(plan,owner,conn);
    expect(prepared.directPlan).toBe(plan);
    expect(prepared.transaction.signatures[0].every(x=>x===0)).toBe(false);
    expect(prepared.signedMessage.equals(Buffer.from(prepared.transaction.message.serialize())))
      .toBe(true);
    expect(build).toHaveBeenCalledTimes(1);
    const passed=build.mock.calls[0];
    expect(passed[2]).toBe('buy');
    expect(passed[4]).toBe(1000000n*10000n/10900n);
    expect(conn.isBlockhashValid).toHaveBeenCalledTimes(1);
    expect(conn.simulateTransaction).toHaveBeenCalledTimes(1);
    expect(conn.sendRawTransaction).not.toHaveBeenCalled();
    expect(conn.sendTransaction).not.toHaveBeenCalled();
    const receipt=await finalizeLaunchLabJitoTrade(prepared,conn);
    expect(receipt.signature).toBe(prepared.signature);
    expect(finalize).toHaveBeenCalledWith(conn,plan,
      prepared.signature,prepared.signedMessage);
  });
  test('unverified original curve signer cannot prepare a Jito packet',async()=>{
    await expect(signLaunchLabJitoTrade(p(),Keypair.generate(),conn))
      .rejects.toThrow('LAUNCHLAB_JITO_UNAPPROVED_SIGNER_OR_POOL');
    expect(build).not.toHaveBeenCalled();
  });
  test('signed current-hash simulation is mandatory, no network send on error',async()=>{
    conn.simulateTransaction.mockResolvedValueOnce({value:{err:{InstructionError:[0,1]}}});
    await expect(signLaunchLabJitoTrade(p(),owner,conn))
      .rejects.toThrow('LAUNCHLAB_JITO_SIGNED_PREFLIGHT_REJECTED');
    expect(conn.sendRawTransaction).not.toHaveBeenCalled();
  });
  test('migration between signed SDK build and simulation triggers safe re-quote',async()=>{
    conn.simulateTransaction.mockResolvedValueOnce({value:{err:{InstructionError:[0,6005]}}});
    readCurve.mockRejectedValueOnce(Error(
      'LAUNCHLAB_CURVE_NOT_ACTIVE_NEEDS_MIGRATION_VERIFICATION'));
    await expect(signLaunchLabJitoTrade(p(),owner,conn))
      .rejects.toThrow('LAUNCHLAB_CURVE_NOT_ACTIVE_NEEDS_MIGRATION_VERIFICATION');
    expect(readCurve).toHaveBeenCalledTimes(1);
    expect(conn.sendRawTransaction).not.toHaveBeenCalled();
  });
  test('expired signed quote cannot silently mutate into new order',async()=>{
    const plan={...p(),checkedAt:Date.now()-14000};
    await expect(signLaunchLabJitoTrade(plan,owner,conn))
      .rejects.toThrow('LAUNCHLAB_JITO_EXPIRED_PLAN');
    expect(build).not.toHaveBeenCalled();
  });
  test('changed signer envelope fails before any Jito transport',async()=>{
    build.mockImplementation(async()=>{
      const stranger=Keypair.generate();
      const tx=new VersionedTransaction(new TransactionMessage({
        payerKey:stranger.publicKey,recentBlockhash:blockhash,instructions:[],
      }).compileToV0Message());
      tx.sign([stranger]);
      return tx;
    });
    await expect(signLaunchLabJitoTrade(p(),owner,conn))
      .rejects.toThrow('LAUNCHLAB_JITO_INVALID_SIGNING_ENVELOPE');
    expect(conn.sendRawTransaction).not.toHaveBeenCalled();
  });
});

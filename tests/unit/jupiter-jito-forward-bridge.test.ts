/**
 * Real Jupiter Build signer -> Jito bundle adapter (single owner-approved swap)
 * -> exact signed-message and balance receipt. No network broadcasting.
 */
import bs58 from 'bs58';
import {
  Connection,Keypair,PublicKey,VersionedTransaction,TransactionMessage,
  TransactionInstruction,
  SystemProgram,
} from '@solana/web3.js';
import {getAssociatedTokenAddressSync,TOKEN_PROGRAM_ID} from '@solana/spl-token';
import {executeForwardJupiter,ForwardJupiterCandidate} from '../../src/spotForwardAdapters';
import {sendJitoBundle} from '../../src/jito';
import {prepareStandaloneSpotJournal,markStandaloneSpotJournal} from '../../src/jupiterSpotJournal';

jest.mock('../../src/jito',()=>({sendJitoBundle:jest.fn()}));
jest.mock('../../src/jupiterSpotJournal',()=>({
  prepareStandaloneSpotJournal:jest.fn(),markStandaloneSpotJournal:jest.fn(),
}));
const jito=sendJitoBundle as jest.Mock;
const saved=prepareStandaloneSpotJournal as jest.Mock;
const mark=markStandaloneSpotJournal as jest.Mock;
const SOL='So11111111111111111111111111111111111111112';
const METIS='JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4';
const TOKEN='4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R';
function candidate(owner:Keypair,venue:'jupiter-build'|'jupiter-order'='jupiter-build'){
  const tx=new VersionedTransaction(new TransactionMessage({
    payerKey:owner.publicKey,
    recentBlockhash:Keypair.generate().publicKey.toBase58(),
    instructions:[new TransactionInstruction({
      programId:new PublicKey(METIS),
      keys:[{pubkey:owner.publicKey,isSigner:true,isWritable:true}],
      data:Buffer.from([1]),
    })],
  }).compileToV0Message());
  const now=Date.now();
  const intent={owner:owner.publicKey.toBase58(),direction:'buy' as const,
    inputMint:SOL,outputMint:TOKEN,inputAmountBaseUnits:'1000000'};
  const order:any={source:'jupiter-v2-unexecuted-order',
    inputMint:SOL,outputMint:TOKEN,inputAmountBaseUnits:'1000000',
    taker:intent.owner,feePayer:intent.owner,
    expectedOutputAmountBaseUnits:'100',router:'metis',
    requestId:'jito-approved-builder',transactionBase64:Buffer.from(tx.serialize()).toString('base64'),
    requiredSigners:[intent.owner],messageVersion:'v0',signed:false,broadcast:false};
  const result:ForwardJupiterCandidate={
    venue,router:'metis',intent,order,checkedAt:now,
    quote:{venue,router:'metis',inputMint:SOL,outputMint:TOKEN,
      inputAmountBaseUnits:'1000000',expectedOutputBaseUnits:'100',
      estimatedNativeFeeLamports:'5000',observedAtMs:now},
  };
  return result;
}
function connection(receivedTokenUnits='100'):any {
  let signed:VersionedTransaction|null=null;
  const conn:any={
    isBlockhashValid:jest.fn(async()=>({value:true})),
    simulateTransaction:jest.fn(async()=>({value:{err:null}})),
    sendRawTransaction:jest.fn(),
    getTransaction:jest.fn(async(signature:string)=>{
      if(!signed)throw Error('NO_SIGNED_JITO_PAYLOAD');
      return {slot:97654321,
        transaction:{signatures:[signature],message:signed.message},
        meta:{err:null,fee:5000,
          preBalances:[2000000],postBalances:[1000000],
          preTokenBalances:[{mint:TOKEN,owner:signed.message.staticAccountKeys[0].toBase58(),
            accountIndex:1,uiTokenAmount:{amount:'0'}}],
          postTokenBalances:[{mint:TOKEN,owner:signed.message.staticAccountKeys[0].toBase58(),
            accountIndex:1,uiTokenAmount:{amount:receivedTokenUnits}}],
        }};
    }),
  };
  jito.mockImplementation(async (txs:VersionedTransaction[],rpc:any,payer:Keypair)=>{
    expect(rpc).toBe(conn);
    expect(txs).toHaveLength(1);
    expect(txs[0].message.staticAccountKeys[0].equals(payer.publicKey)).toBe(true);
    signed=txs[0];
    return {bundleId:'jito-accepted-and-finalized',status:'landed',
      signatures:[bs58.encode(Buffer.from(signed.signatures[0]))]};
  });
  return conn;
}
describe('funded-tested Jupiter Build through existing Jito one-swap bundle transport',()=>{
  beforeEach(()=>{jest.clearAllMocks();process.env.DRY_RUN='false';});
  test('signs and sends ONLY the original Jupiter Build through Jito, then verifies exact finalized receipt',async()=>{
    const owner=Keypair.generate(),build=candidate(owner),conn=connection();
    const receipt=await executeForwardJupiter(build,owner,conn as Connection,undefined,'jito');
    expect(receipt).toMatchObject({venue:'jupiter-build',router:'metis',
      direction:'buy',slot:97654321,tokenDeltaBaseUnits:'100',
      netSolDeltaLamports:'-1000000'});
    expect(conn.sendRawTransaction).not.toHaveBeenCalled();
    expect(jito).toHaveBeenCalledTimes(1);
    expect(saved).toHaveBeenCalledTimes(1);
    expect(mark).toHaveBeenCalledWith(receipt.signature,'finalized-verified','EXACT_MESSAGE_AND_BALANCES_MATCH');
  });
  test('accepts the exact finalized buy when closing pre-existing WSOL returns SOL',async()=>{
    const owner=Keypair.generate(),build=candidate(owner);
    const wrapped=getAssociatedTokenAddressSync(new PublicKey(SOL),owner.publicKey);
    const tx=new VersionedTransaction(new TransactionMessage({
      payerKey:owner.publicKey,
      recentBlockhash:Keypair.generate().publicKey.toBase58(),
      instructions:[
        SystemProgram.transfer({fromPubkey:owner.publicKey,toPubkey:wrapped,lamports:1000000}),
        new TransactionInstruction({programId:new PublicKey(METIS),
          keys:[{pubkey:owner.publicKey,isSigner:true,isWritable:true}],data:Buffer.from([1])}),
        new TransactionInstruction({programId:TOKEN_PROGRAM_ID,
          keys:[{pubkey:wrapped,isSigner:false,isWritable:true},
            {pubkey:owner.publicKey,isSigner:false,isWritable:true},
            {pubkey:owner.publicKey,isSigner:true,isWritable:false}],data:Buffer.from([9])}),
      ],
    }).compileToV0Message());
    build.order.transactionBase64=Buffer.from(tx.serialize()).toString('base64');
    let signed:VersionedTransaction|null=null;
    const conn:any={
      isBlockhashValid:jest.fn(async()=>({value:true})),
      simulateTransaction:jest.fn(async()=>({value:{err:null}})),
      getTransaction:jest.fn(async(signature:string)=>{
        const message=(signed as VersionedTransaction).message;
        const wrappedIndex=message.staticAccountKeys.findIndex(k=>k.equals(wrapped));
        const pre=message.staticAccountKeys.map(()=>0),post=[...pre];
        pre[0]=117490701;post[0]=118190096;
        pre[wrappedIndex]=1704806;post[wrappedIndex]=0;
        return {slot:483888613,transaction:{signatures:[signature],message},
          meta:{err:null,fee:5411,preBalances:pre,postBalances:post,
            preTokenBalances:[{accountIndex:wrappedIndex,mint:SOL,
              owner:owner.publicKey.toBase58(),uiTokenAmount:{amount:'950331'}},
              {accountIndex:20,mint:TOKEN,owner:owner.publicKey.toBase58(),
                uiTokenAmount:{amount:'0'}}],
            postTokenBalances:[{accountIndex:20,mint:TOKEN,
              owner:owner.publicKey.toBase58(),uiTokenAmount:{amount:'60326'}}]}};
      }),
    };
    jito.mockImplementation(async(txs:VersionedTransaction[])=>{
      signed=txs[0];return {status:'landed',
        signatures:[bs58.encode(Buffer.from(signed.signatures[0]))]};
    });
    const result=await executeForwardJupiter(build,owner,conn as Connection,undefined,'jito');
    expect(result).toMatchObject({direction:'buy',slot:483888613,
      tokenDeltaBaseUnits:'60326',netSolDeltaLamports:'699395',
      effectiveNativeDeltaLamports:'-1005411'});
    const original=conn.getTransaction.getMockImplementation();
    conn.getTransaction.mockImplementationOnce(async(signature:string)=>{
      const receipt=await original(signature);
      receipt.meta.preTokenBalances=[];
      return receipt;
    });
    await expect(executeForwardJupiter(build,owner,conn as Connection,undefined,'jito'))
      .rejects.toThrow('FORWARD_FINALIZED_BUY_BALANCE_POLICY');
    conn.getTransaction.mockImplementationOnce(async(signature:string)=>{
      const receipt=await original(signature);
      receipt.meta.postBalances[0]+=100000;
      return receipt;
    });
    await expect(executeForwardJupiter(build,owner,conn as Connection,undefined,'jito'))
      .rejects.toThrow('FORWARD_FINALIZED_BUY_BALANCE_POLICY');
  });
  test('Jito landed RTSE swap at 4% price movement uses the protected quoted floor, not the old 2% cutoff',async()=>{
    const owner=Keypair.generate(),build=candidate(owner),conn=connection('96');
    build.minOutputBaseUnits='94';
    const receipt=await executeForwardJupiter(build,owner,conn as Connection,undefined,'jito');
    expect(receipt.tokenDeltaBaseUnits).toBe('96');
    expect(jito).toHaveBeenCalledTimes(1);
    expect(conn.sendRawTransaction).not.toHaveBeenCalled();
    expect(mark).toHaveBeenCalledWith(receipt.signature,'finalized-verified','EXACT_MESSAGE_AND_BALANCES_MATCH');
  });
  test('Jito RTSE receipt output below signed threshold remains unresolved, never resends',async()=>{
    const owner=Keypair.generate(),build=candidate(owner),conn=connection('93');
    build.minOutputBaseUnits='94';
    await expect(executeForwardJupiter(build,owner,conn as Connection,undefined,'jito'))
      .rejects.toThrow('FORWARD_FINALIZED_BUY_BALANCE_POLICY');
    expect(jito).toHaveBeenCalledTimes(1);
    expect(conn.sendRawTransaction).not.toHaveBeenCalled();
    expect(mark.mock.calls.some(x=>x[1]==='finalized-verified')).toBe(false);
  });
  test('a falsely loose minimum below the 6% policy cap cannot settle a Jito swap',async()=>{
    const owner=Keypair.generate(),build=candidate(owner),conn=connection('90');
    build.minOutputBaseUnits='90';
    await expect(executeForwardJupiter(build,owner,conn as Connection,undefined,'jito'))
      .rejects.toThrow('FORWARD_JITO_RECEIPT_OUTPUT_FLOOR_INVALID');
    expect(conn.sendRawTransaction).not.toHaveBeenCalled();
    expect(mark.mock.calls.some(x=>x[1]==='finalized-verified')).toBe(false);
  });

  test('passes the single approved Jupiter swap and session identity into Jito bundle journal',async()=>{
    const owner=Keypair.generate(),build=candidate(owner),conn=connection();
    const receipt=await executeForwardJupiter(build,owner,conn as Connection,'approved-one-wallet','jito');
    // src installs its own @solana/web3.js; root Jest can load a separate
    // constructor. Verify the exact signed message, not an unrelated JS realm.
    expect(jito).toHaveBeenCalledTimes(1);
    const [sent,rpc,payer,tip,session]=jito.mock.calls[0] as [
      VersionedTransaction[],Connection,Keypair,number|undefined,string
    ];
    expect(sent).toHaveLength(1);
    expect(sent[0].message.staticAccountKeys[0].toBase58())
      .toBe(owner.publicKey.toBase58());
    expect(sent[0].signatures[0].some(byte=>byte!==0)).toBe(true);
    expect(rpc).toBe(conn);
    expect(payer).toBe(owner);
    expect(tip).toBeUndefined();
    expect(session).toBe('approved-one-wallet');
    expect(conn.sendRawTransaction).not.toHaveBeenCalled();
    expect(receipt.signature.length).toBeGreaterThan(70);
  });
  test('never submits Jupiter Order through Jito without an independently executable Build',async()=>{
    const owner=Keypair.generate(),order=candidate(owner,'jupiter-order'),conn=connection();
    await expect(executeForwardJupiter(order,owner,conn as Connection,undefined,'jito'))
      .rejects.toThrow('FORWARD_JITO_REQUIRES_INDEPENDENT_METIS_BUILD');
    expect(jito).not.toHaveBeenCalled();
    expect(saved).not.toHaveBeenCalled();
    expect(conn.sendRawTransaction).not.toHaveBeenCalled();
  });
  test('provider-executed Jupiter Order/DFlow cannot be submitted as independent Jito transaction',async()=>{
    const owner=Keypair.generate(),order=candidate(owner,'jupiter-order'),conn=connection();
    order.router='dflow';
    order.order.router='dflow';
    order.quote.router='dflow';
    await expect(executeForwardJupiter(order,owner,conn as Connection,undefined,'jito'))
      .rejects.toThrow('FORWARD_JITO_REQUIRES_INDEPENDENT_METIS_BUILD');
    expect(jito).not.toHaveBeenCalled();
    expect(saved).not.toHaveBeenCalled();
    expect(conn.sendRawTransaction).not.toHaveBeenCalled();
  });
  test('ambiguous Jito submission retains durable lock and never falls back to RPC',async()=>{
    const owner=Keypair.generate(),build=candidate(owner),conn=connection();
    jito.mockRejectedValue(Error('JITO_SUBMISSION_OUTCOME_UNKNOWN'));
    await expect(executeForwardJupiter(build,owner,conn as Connection,undefined,'jito'))
      .rejects.toThrow('FORWARD_JITO_OUTCOME_UNRESOLVED');
    expect(jito).toHaveBeenCalledTimes(1);
    expect(conn.sendRawTransaction).not.toHaveBeenCalled();
    expect(mark.mock.calls.some(c=>c[1]==='unknown')).toBe(true);
    expect(mark.mock.calls.some(c=>c[1]==='finalized-verified')).toBe(false);
  });
  test('unverified bundle status never declares finalized spot result or retries',async()=>{
    const owner=Keypair.generate(),build=candidate(owner),conn=connection();
    jito.mockResolvedValue({bundleId:'not-landed',status:'timeout',signatures:[]});
    await expect(executeForwardJupiter(build,owner,conn as Connection,undefined,'jito'))
      .rejects.toThrow('FORWARD_JITO_OUTCOME_UNRESOLVED');
    expect(conn.sendRawTransaction).not.toHaveBeenCalled();
    expect(conn.getTransaction).not.toHaveBeenCalled();
  });
});

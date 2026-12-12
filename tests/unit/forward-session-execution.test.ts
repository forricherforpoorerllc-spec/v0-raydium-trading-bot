/**
 * Execute the actual funded-tested Jupiter Build signer/submission/receipt
 * code with an in-memory Solana RPC. Tests the SAME session trade journal the
 * dashboard worker reconciles on restart. No real broadcasts or credentials.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import bs58 from 'bs58';
import {
  Connection,Keypair,PublicKey,VersionedTransaction,TransactionMessage,
  TransactionInstruction,
} from '@solana/web3.js';
import {executeForwardJupiter,ForwardJupiterCandidate} from '../../src/spotForwardAdapters';
import {listTradeJournal} from '../../src/tradeJournal';

jest.mock('../../src/jupiterSpotJournal',()=>({
  prepareStandaloneSpotJournal:jest.fn(),
  markStandaloneSpotJournal:jest.fn(),
}));

const SOL='So11111111111111111111111111111111111111112';
const METIS='JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4';
const TOKEN='4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R';

function example(owner:Keypair){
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
  const order:any={
    source:'jupiter-v2-unexecuted-order',inputMint:SOL,outputMint:TOKEN,
    inputAmountBaseUnits:'1000000',taker:intent.owner,feePayer:intent.owner,
    expectedOutputAmountBaseUnits:'100',router:'metis',
    requestId:'build-synthetic',transactionBase64:Buffer.from(tx.serialize()).toString('base64'),
    requiredSigners:[intent.owner],messageVersion:'v0',signed:false,broadcast:false,
  };
  const candidate:ForwardJupiterCandidate={
    venue:'jupiter-build',router:'metis',intent,order,checkedAt:now,
    quote:{venue:'jupiter-build',router:'metis',
      inputMint:SOL,outputMint:TOKEN,inputAmountBaseUnits:'1000000',
      expectedOutputBaseUnits:'100',estimatedNativeFeeLamports:'5000',observedAtMs:now},
  };
  return candidate;
}

describe('bot-session Jupiter Build exact-signer and recovery journal',()=>{
  let dir:string,previousJournal:string|undefined,previousDry:string|undefined;
  const session='session_jupiter_live_path_mock';
  beforeEach(()=>{
    dir=fs.mkdtempSync(path.join(os.tmpdir(),'bot-jupiter-session-'));
    previousJournal=process.env.TRADE_JOURNAL_DIR;
    previousDry=process.env.DRY_RUN;
    process.env.TRADE_JOURNAL_DIR=dir;
    process.env.DRY_RUN='false';
  });
  afterEach(()=>{
    if(previousJournal===undefined)delete process.env.TRADE_JOURNAL_DIR;
    else process.env.TRADE_JOURNAL_DIR=previousJournal;
    if(previousDry===undefined)delete process.env.DRY_RUN;
    else process.env.DRY_RUN=previousDry;
    fs.rmSync(dir,{recursive:true,force:true});
  });
  test('signs one exact Build transaction and journals its finalized slot',async()=>{
    const owner=Keypair.generate(),candidate=example(owner);
    let signedTx:VersionedTransaction|null=null;
    const conn:any={
      isBlockhashValid:jest.fn(async()=>({value:true})),
      simulateTransaction:jest.fn(async()=>({value:{err:null}})),
      sendRawTransaction:jest.fn(async(bytes:Buffer)=>{
        signedTx=VersionedTransaction.deserialize(Buffer.from(bytes));
        return bs58.encode(Buffer.from(signedTx.signatures[0]));
      }),
      getTransaction:jest.fn(async(signature:string)=>{
        if(!signedTx)throw Error('Receipt requested before submission');
        expect(signature).toBe(bs58.encode(Buffer.from(signedTx.signatures[0])));
        return {
          slot:987654321,
          transaction:{signatures:[signature],message:signedTx.message},
          meta:{err:null,fee:5000,preBalances:[2000000],postBalances:[1000000],
            preTokenBalances:[{mint:TOKEN,owner:candidate.intent.owner,accountIndex:1,
              uiTokenAmount:{amount:'0'}}],
            postTokenBalances:[{mint:TOKEN,owner:candidate.intent.owner,accountIndex:1,
              uiTokenAmount:{amount:'100'}}],
          },
        };
      }),
    };
    const result=await executeForwardJupiter(candidate,owner,conn as Connection,session);
    expect(result).toMatchObject({
      venue:'jupiter-build',router:'metis',direction:'buy',slot:987654321,
      tokenDeltaBaseUnits:'100',netSolDeltaLamports:'-1000000',
    });
    expect(conn.sendRawTransaction).toHaveBeenCalledTimes(1);
    expect(conn.getTransaction).toHaveBeenCalledTimes(1);
    const ledger=listTradeJournal(session);
    expect(ledger).toHaveLength(1);
    expect(ledger[0]).toMatchObject({
      signature:result.signature,kind:'swap',state:'confirmed',slot:987654321,
      payer:owner.publicKey.toBase58(),
    });
  });
  test('signed simulation failure cannot broadcast or create a session journal',async()=>{
    const owner=Keypair.generate(),candidate=example(owner);
    const conn:any={
      isBlockhashValid:jest.fn(async()=>({value:true})),
      simulateTransaction:jest.fn(async()=>({value:{err:{InstructionError:[0,'Custom']}}})),
      sendRawTransaction:jest.fn(),
    };
    await expect(executeForwardJupiter(candidate,owner,conn as Connection,session))
      .rejects.toThrow('FORWARD_SIGNED_SIMULATION_FAILED');
    expect(conn.sendRawTransaction).not.toHaveBeenCalled();
    expect(listTradeJournal(session)).toHaveLength(0);
  });
  test('session journal persistence failure blocks the ONLY broadcast',async()=>{
    const owner=Keypair.generate(),candidate=example(owner);
    const blocker=path.join(dir,'not-a-directory');
    fs.writeFileSync(blocker,'block', {mode:0o600});
    process.env.TRADE_JOURNAL_DIR=blocker;
    const conn:any={
      isBlockhashValid:jest.fn(async()=>({value:true})),
      simulateTransaction:jest.fn(async()=>({value:{err:null}})),
      sendRawTransaction:jest.fn(),
    };
    await expect(executeForwardJupiter(candidate,owner,conn as Connection,session)).rejects.toThrow();
    expect(conn.sendRawTransaction).not.toHaveBeenCalled();
  });
});

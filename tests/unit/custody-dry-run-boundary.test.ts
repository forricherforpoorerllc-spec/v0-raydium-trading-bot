import {Keypair,Transaction,SystemProgram} from '@solana/web3.js';
import {submitCustodyTransfer} from '../../src/custodySettlement';

describe('the shared signing boundary guarantees no custody broadcasts in DRY_RUN',()=>{
  const old=process.env.DRY_RUN;
  beforeEach(()=>{process.env.DRY_RUN='true'});
  afterAll(()=>{
    if(old===undefined)delete process.env.DRY_RUN;
    else process.env.DRY_RUN=old;
  });
  test('rejects before any RPC, signing, journaling, or transfer',async()=>{
    const payer=Keypair.generate();
    const tx=new Transaction().add(SystemProgram.transfer({
      fromPubkey:payer.publicKey,
      toPubkey:Keypair.generate().publicKey,
      lamports:12345,
    }));
    const rpc={
      getLatestBlockhashAndContext:jest.fn(),
      getBlockHeight:jest.fn(),
      sendRawTransaction:jest.fn(),
      getSignatureStatuses:jest.fn(),
    } as any;
    await expect(submitCustodyTransfer(rpc,tx,payer,[],{
      sessionId:'explicit-no-send',
    })).rejects.toThrow('CUSTODY_DRY_RUN_BROADCAST_FORBIDDEN');
    expect(rpc.getLatestBlockhashAndContext).not.toHaveBeenCalled();
    expect(rpc.sendRawTransaction).not.toHaveBeenCalled();
    expect(tx.signature).toBeNull();
  });
});

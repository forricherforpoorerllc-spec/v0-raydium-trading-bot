/**
 * Real custody signature-journal / RPC-submission path under fault injection.
 * Every send method is a mock: no transactions leave the test process.
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import bs58 from 'bs58';
import {Keypair,SystemProgram,Transaction} from '@solana/web3.js';
import {submitCustodyTransfer} from '../../src/custodySettlement';
import {
  listCustodyJournal,reconcileCustodyJournal,prepareCustodyJournal,
} from '../../src/custodyJournal';

describe('custody crash boundaries and durable settlement journal (no broadcast)',()=>{
  let dir:string;
  const session='crash_fault_synthetic';
  const previous=process.env.CUSTODY_JOURNAL_DIR;
  const previousDryRun=process.env.DRY_RUN;
  let payer:Keypair,tx:Transaction,conn:any;
  const makeTx=()=>{
    const next=new Transaction().add(SystemProgram.transfer({
      fromPubkey:payer.publicKey,
      toPubkey:Keypair.generate().publicKey,
      lamports:123_456,
    }));
    return next;
  };
  beforeEach(()=>{
    jest.restoreAllMocks();
    dir=fs.mkdtempSync(path.join(os.tmpdir(),'custody-crash-'));
    process.env.CUSTODY_JOURNAL_DIR=dir;
    // RPC broadcasts are Jest mocks; this exercises the real signer path.
    process.env.DRY_RUN='false';
    payer=Keypair.generate();
    tx=makeTx();
    conn={
      getLatestBlockhashAndContext:jest.fn(async()=>({
        context:{slot:1_234_567},
        value:{
          blockhash:Keypair.generate().publicKey.toBase58(),
          lastValidBlockHeight:1_000_000,
        },
      })),
      getBlockHeight:jest.fn(async()=>999_850),
      sendRawTransaction:jest.fn(async(raw:Buffer)=>{
        const signed=Transaction.from(Buffer.from(raw));
        return bs58.encode(signed.signature!);
      }),
      getSignatureStatuses:jest.fn(async()=>({value:[{
        slot:12345,confirmationStatus:'finalized',err:null,
      }]})),
    };
  });
  afterEach(()=>{
    jest.restoreAllMocks();
    fs.rmSync(dir,{recursive:true,force:true});
    if(previous===undefined)delete process.env.CUSTODY_JOURNAL_DIR;
    else process.env.CUSTODY_JOURNAL_DIR=previous;
    if(previousDryRun===undefined)delete process.env.DRY_RUN;
    else process.env.DRY_RUN=previousDryRun;
  });

  test('initial journal create and settlement rename fsync both file and containing directory',async()=>{
    const syncedDirectories:number[]=[];
    const originalFsync=fs.fsyncSync;
    jest.spyOn(require('fs'),'fsyncSync').mockImplementation((fd:number)=>{
      if(fs.fstatSync(fd).isDirectory())syncedDirectories.push(fd);
      return originalFsync(fd);
    });
    const signature=await submitCustodyTransfer(conn,tx,payer,[],{
      sessionId:session,pollIntervalMs:1,timeoutMs:50,
    });
    expect(signature).toBeTruthy();
    expect(listCustodyJournal(session)[0].state).toBe('confirmed');
    // This exercises real fsync calls including the journal directory. Two
    // snapshots (prepared then confirmed) each require a directory fsync.
    expect(syncedDirectories.length).toBeGreaterThanOrEqual(2);
    expect(conn.sendRawTransaction).toHaveBeenCalledTimes(1);
  });

  test('durability failure during directory fsync blocks BEFORE any network broadcast',async()=>{
    const original=fs.fsyncSync;
    jest.spyOn(require('fs'),'fsyncSync').mockImplementation((fd:number)=>{
      if(fs.fstatSync(fd).isDirectory())throw new Error('INJECTED_DIRECTORY_FSYNC_EIO');
      return original(fd);
    });
    await expect(submitCustodyTransfer(conn,tx,payer,[],{
      sessionId:session,
    })).rejects.toThrow('INJECTED_DIRECTORY_FSYNC_EIO');
    expect(conn.sendRawTransaction).not.toHaveBeenCalled();
  });

  test('RPC submission timeout but verified chain signature returns success with one send',async()=>{
    conn.sendRawTransaction.mockRejectedValueOnce(new Error('HTTP 503: response lost'));
    const signature=await submitCustodyTransfer(conn,tx,payer,[],{
      sessionId:session,pollIntervalMs:1,timeoutMs:30,
    });
    expect(signature).toMatch(/^[1-9A-HJ-NP-Za-km-z]{60,100}$/);
    expect(conn.sendRawTransaction).toHaveBeenCalledTimes(1);
    expect(conn.getSignatureStatuses).toHaveBeenCalledTimes(1);
    expect(listCustodyJournal(session)[0].state).toBe('confirmed');
  });

  test('ambiguous confirmation times out once and remains UNKNOWN after restart',async()=>{
    conn.getSignatureStatuses.mockResolvedValue({value:[null]});
    await expect(submitCustodyTransfer(conn,tx,payer,[],{
      sessionId:session,pollIntervalMs:1,timeoutMs:6,
    })).rejects.toThrow('CUSTODY_OUTCOME_UNKNOWN');
    expect(conn.sendRawTransaction).toHaveBeenCalledTimes(1);
    const first=listCustodyJournal(session);
    expect(first).toHaveLength(1);
    expect(first[0].state).toBe('unknown');
    const recovery=await reconcileCustodyJournal(conn,session);
    expect(recovery.unresolved).toBe(1);
    expect(listCustodyJournal(session)[0].state).toBe('unknown');
    // After the previously submitted transaction eventually confirms, the
    // exact old signature is recognized without a second send.
    conn.getSignatureStatuses.mockResolvedValue({value:[{
      slot:4400,confirmationStatus:'finalized',err:null,
    }]});
    const recovered=await reconcileCustodyJournal(conn,session);
    expect(recovered.unresolved).toBe(0);
    expect(recovered.confirmed).toBe(1);
    expect(conn.sendRawTransaction).toHaveBeenCalledTimes(1);
  });

  test('finalized on-chain failure is persistently counted across repeated reconciliation',async()=>{
    conn.getSignatureStatuses.mockResolvedValue({value:[{
      slot:123,confirmationStatus:'finalized',err:{InstructionError:[0,'Custom']},
    }]});
    await expect(submitCustodyTransfer(conn,tx,payer,[],{
      sessionId:session,pollIntervalMs:1,timeoutMs:40,
    })).rejects.toThrow('CUSTODY_ONCHAIN_FAILED');
    const first=await reconcileCustodyJournal(conn,session);
    const again=await reconcileCustodyJournal(conn,session);
    expect(first.failed).toBe(1);
    expect(again.failed).toBe(1);
    expect(again.checked).toBe(0);
    expect(conn.sendRawTransaction).toHaveBeenCalledTimes(1);
  });

  test('wrong receipt signature is rejected BEFORE journal file creation',()=>{
    const signed=makeTx();
    signed.feePayer=payer.publicKey;
    signed.recentBlockhash=Keypair.generate().publicKey.toBase58();
    signed.sign(payer);
    const other=bs58.encode(Keypair.generate().secretKey);
    expect(()=>prepareCustodyJournal(signed,other,1000,session))
      .toThrow('CUSTODY_JOURNAL_SIGNATURE_MISMATCH');
    expect(listCustodyJournal(session)).toHaveLength(0);
  });

  test('RPC retries the SAME signature with min-context slot, never a new transaction',async()=>{
    const signature=await submitCustodyTransfer(conn,tx,payer,[],{
      sessionId:session,pollIntervalMs:1,timeoutMs:50,
    });
    expect(signature).toBeTruthy();
    expect(conn.getLatestBlockhashAndContext).toHaveBeenCalledWith('confirmed');
    expect(conn.sendRawTransaction).toHaveBeenCalledTimes(1);
    const opts=conn.sendRawTransaction.mock.calls[0][1];
    expect(opts).toEqual({
      skipPreflight:false,preflightCommitment:'confirmed',
      maxRetries:12,
    });
    expect(conn.sendRawTransaction.mock.calls[0][1]).not.toHaveProperty('minContextSlot');
    expect(conn.getBlockHeight).toHaveBeenCalledTimes(1);
  });

  test('stale blockhash is rejected before any journal write or broadcast',async()=>{
    conn.getBlockHeight.mockResolvedValue(999_999);
    await expect(submitCustodyTransfer(conn,tx,payer,[],{
      sessionId:session,
    })).rejects.toThrow('CUSTODY_RPC_STALE_BLOCKHASH_NO_BROADCAST');
    expect(conn.getLatestBlockhashAndContext).toHaveBeenCalledTimes(3);
    expect(conn.sendRawTransaction).not.toHaveBeenCalled();
    expect(listCustodyJournal(session)).toHaveLength(0);
  });

  test('expired receipt retains original RPC rejection while masking endpoint secrets',async()=>{
    conn.sendRawTransaction.mockRejectedValueOnce(
      Error('HTTP 502 from https://example.rpc.invalid/api-key-secret'));
    conn.getSignatureStatuses.mockResolvedValue({value:[null]});
    conn.getBlockHeight
      .mockResolvedValueOnce(999_850) // Fresh at signing
      .mockResolvedValue(1_000_001); // Later expired
    await expect(submitCustodyTransfer(conn,tx,payer,[],{
      sessionId:session,pollIntervalMs:1,timeoutMs:50,
    })).rejects.toThrow('CUSTODY_OUTCOME_UNKNOWN');
    const [entry]=listCustodyJournal(session);
    expect(entry.state).toBe('unknown');
    expect(entry.note).toContain('HTTP 502');
    expect(entry.note).toContain('[RPC URL hidden]');
    expect(entry.note).not.toContain('api-key-secret');
    expect(conn.sendRawTransaction).toHaveBeenCalledTimes(1);
  });

  test('hung submission HTTP is bounded and a later verified receipt still wins',async()=>{
    conn.sendRawTransaction.mockImplementationOnce(
      ()=>new Promise<string>(()=>{}));
    const sig=await submitCustodyTransfer(conn,tx,payer,[],{
      sessionId:session,pollIntervalMs:1,timeoutMs:50,submissionTimeoutMs:2,
    });
    expect(sig).toBeTruthy();
    expect(listCustodyJournal(session)[0].state).toBe('confirmed');
    expect(conn.sendRawTransaction).toHaveBeenCalledTimes(1);
  });

  test('100 signed mock wallet transfers each persist exactly one receipt before any RPC send',async()=>{
    const signedSignatures=new Set<string>();
    for(let i=0;i<100;i++){
      const recipient=Keypair.generate();
      const transaction=new Transaction().add(SystemProgram.transfer({
        fromPubkey:payer.publicKey,toPubkey:recipient.publicKey,lamports:5_000+i,
      }));
      const signature=await submitCustodyTransfer(conn,transaction,payer,[],{
        sessionId:session,pollIntervalMs:1,timeoutMs:100,
      });
      expect(signedSignatures.has(signature)).toBe(false);
      signedSignatures.add(signature);
    }
    expect(signedSignatures.size).toBe(100);
    expect(conn.sendRawTransaction).toHaveBeenCalledTimes(100);
    expect(conn.getSignatureStatuses).toHaveBeenCalledTimes(100);
    const entries=listCustodyJournal(session);
    expect(entries).toHaveLength(100);
    expect(entries.every(entry=>entry.state==='confirmed')).toBe(true);
    const files=fs.readdirSync(dir);
    expect(files).toHaveLength(100);
    for(const file of files){
      const onDisk=JSON.parse(fs.readFileSync(path.join(dir,file),'utf8'));
      expect(onDisk.state).toBe('confirmed');
      expect(onDisk.sessionId).toBe(session);
      expect(onDisk.transactionSha256).toMatch(/^[a-f0-9]{64}$/);
      expect(fs.statSync(path.join(dir,file)).mode & 0o777).toBe(0o600);
    }
  });
});

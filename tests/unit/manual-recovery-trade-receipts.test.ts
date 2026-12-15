import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import bs58 from 'bs58'
import {Keypair, SystemProgram, TransactionMessage, VersionedTransaction} from '@solana/web3.js'
import {prepareTradeJournal, markTradeJournal, listTradeJournal, recordDirectPreflightRejection} from '../../src/tradeJournal'
import {reviewManualRecoveryTradeReceipts} from '../../lib/manual-recovery-trade-receipts'

const session = 'manual_recovery_test'
function signedReceipt(kind: 'swap' | 'pool-create' = 'swap') {
  const payer = Keypair.generate()
  const tx = new VersionedTransaction(new TransactionMessage({
    payerKey: payer.publicKey,
    recentBlockhash: Keypair.generate().publicKey.toBase58(),
    instructions: [SystemProgram.transfer({fromPubkey: payer.publicKey, toPubkey: Keypair.generate().publicKey, lamports: 1})],
  }).compileToV0Message())
  tx.sign([payer])
  const sig = bs58.encode(Buffer.from(tx.signatures[0]))
  prepareTradeJournal(tx, sig, kind, session)
  return {sig,tx}
}
function receipt(kind: 'swap' | 'pool-create' = 'swap') { return signedReceipt(kind).sig }
const failure = {confirmationStatus:'finalized',slot:31,err:{InstructionError:[0,'Custom']}}
describe('stopped owner withdrawal receipt gate (no broadcast)', () => {
  let dir: string
  const old = process.env.TRADE_JOURNAL_DIR
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(),'manual-recovery-'))
    process.env.TRADE_JOURNAL_DIR = dir
  })
  afterEach(() => {
    fs.rmSync(dir,{recursive:true,force:true})
    if (old === undefined) delete process.env.TRADE_JOURNAL_DIR
    else process.env.TRADE_JOURNAL_DIR = old
  })
  test('allows owner withdrawal only after rechecking the same finalized failed signature', async () => {
    const sig = receipt()
    const rpc: any = {getSignatureStatuses:jest.fn(async () => ({value:[failure]}))}
    expect(await reviewManualRecoveryTradeReceipts(rpc,session)).toEqual({allowed:true,unresolved:0,failed:1})
    expect(rpc.getSignatureStatuses).toHaveBeenCalledTimes(2)
    expect(rpc.getSignatureStatuses).toHaveBeenLastCalledWith([sig],{searchTransactionHistory:true})
    expect(listTradeJournal(session)[0].state).toBe('failed')
  })
  test('a simulation rejection note plus missing chain receipt remains unknown', async () => {
    const sig = receipt()
    markTradeJournal(sig,'unknown',session,'Simulation failed; rpcAccepted=false')
    const rpc: any = {getSignatureStatuses:jest.fn(async () => ({value:[null]}))}
    expect(await reviewManualRecoveryTradeReceipts(rpc,session)).toEqual({allowed:false,unresolved:1,failed:0})
    expect(listTradeJournal(session)[0].state).toBe('unknown')
  })
  test.each([null,{...failure,confirmationStatus:'confirmed'},{...failure,err:null}])(
    'terminal local state with no matching finalized chain error is blocked: %j', async status => {
      const sig = receipt()
      markTradeJournal(sig,'failed',session)
      const rpc: any = {getSignatureStatuses:jest.fn(async () => ({value:[status]}))}
      expect((await reviewManualRecoveryTradeReceipts(rpc,session)).allowed).toBe(false)
    },
  )
  test('pool creation failure is not within the manual withdrawal exception', async () => {
    receipt('pool-create')
    const rpc: any = {getSignatureStatuses:jest.fn(async () => ({value:[failure]}))}
    expect((await reviewManualRecoveryTradeReceipts(rpc,session)).allowed).toBe(false)
  })
  test('no pending or failed receipts preserves existing recovery behavior', async () => {
    const sig = receipt()
    markTradeJournal(sig,'confirmed',session,'finalized',31)
    const rpc: any = {getSignatureStatuses:jest.fn()}
    expect(await reviewManualRecoveryTradeReceipts(rpc,session)).toEqual({allowed:true,unresolved:0,failed:0})
    expect(rpc.getSignatureStatuses).not.toHaveBeenCalled()
  })
  test('RPC outage cannot release a failed-receipt exception', async () => {
    const sig = receipt()
    markTradeJournal(sig,'failed',session)
    const rpc: any = {getSignatureStatuses:jest.fn(async () => {throw new Error('RPC unavailable')})}
    await expect(reviewManualRecoveryTradeReceipts(rpc,session)).rejects.toThrow('RPC unavailable')
  })
  function preflightReceipt() {
    const {sig,tx}=signedReceipt()
    markTradeJournal(sig,'unknown',session,'rejected')
    // The bot engine uses its independently installed, pinned SDK package.
    // Construct the same error class it sees in production; do not weaken instanceof.
    const {SendTransactionError}=require('../../src/node_modules/@solana/web3.js')
    const error=new SendTransactionError({
      action:'simulate',signature:'',
      transactionMessage:'Transaction simulation failed: Error processing Instruction 0: custom program error: 0x1',
      logs:['Program 11111111111111111111111111111111 failed: custom program error: 0x1'],
    })
    recordDirectPreflightRejection(tx,sig,error,100,200,session)
    expect(listTradeJournal(session)[0].preflightRejection).toEqual({blockhash:tx.message.recentBlockhash,observedSlot:100,lastValidBlockHeight:200})
    return sig
  }
  function expiredRpc(): any {
    return {
      getSignatureStatuses:jest.fn(async()=>({context:{slot:400},value:[null]})),
      getFirstAvailableBlock:jest.fn(async()=>1),
      getBlockHeight:jest.fn(async()=>400),
      isBlockhashValid:jest.fn(async()=>({context:{slot:400},value:false})),
      getTransaction:jest.fn(async()=>null),
    }
  }
  test('verified expired preflight rejection permits only owner recovery; journal stays unknown',async()=>{
    const sig=preflightReceipt()
    const rpc=expiredRpc()
    expect(await reviewManualRecoveryTradeReceipts(rpc,session)).toEqual({allowed:true,unresolved:1,failed:0})
    expect(listTradeJournal(session)[0].state).toBe('unknown')
    expect(rpc.getTransaction).toHaveBeenCalledWith(sig,{commitment:'finalized',maxSupportedTransactionVersion:0})
  })
  test.each(['valid','height','pruned','stale','landed'])('blocks uncorroborated rejection: %s',async scenario=>{
    preflightReceipt()
    const rpc=expiredRpc()
    if(scenario==='valid')rpc.isBlockhashValid.mockResolvedValue({context:{slot:400},value:true})
    if(scenario==='height')rpc.getBlockHeight.mockResolvedValue(350)
    if(scenario==='pruned')rpc.getFirstAvailableBlock.mockResolvedValue(101)
    if(scenario==='stale')rpc.isBlockhashValid.mockResolvedValue({context:{slot:200},value:false})
    if(scenario==='landed')rpc.getTransaction.mockResolvedValue({slot:150})
    expect((await reviewManualRecoveryTradeReceipts(rpc,session)).allowed).toBe(false)
  })
  test('plain-text transport errors cannot produce preflight evidence',async()=>{
    const {sig,tx}=signedReceipt()
    markTradeJournal(sig,'unknown',session,'rejected')
    recordDirectPreflightRejection(tx,sig,new Error('Transaction simulation failed: custom program error'),100,200,session)
    expect(listTradeJournal(session)[0].preflightRejection).toBeUndefined()
    expect((await reviewManualRecoveryTradeReceipts(expiredRpc(),session)).allowed).toBe(false)
  })

})

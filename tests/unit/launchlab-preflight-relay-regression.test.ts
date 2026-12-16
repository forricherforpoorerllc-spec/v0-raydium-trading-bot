/** Exact-byte RPC LaunchLab sender regression; no external RPC or funds. */
import {Keypair,SystemProgram,TransactionMessage,VersionedTransaction} from '@solana/web3.js'
import bs58 from 'bs58'

jest.mock('../../src/tradeJournal',()=>({
  prepareTradeJournal:jest.fn(),markTradeJournal:jest.fn()
}))
import {prepareTradeJournal,markTradeJournal} from '../../src/tradeJournal'
import {submitVerifiedDirectPoolOnly} from '../../src/launch/verifiedDirectCpmmSettlement'

function fixture(){
  const owner=Keypair.generate(),payee=Keypair.generate()
  const tx=new VersionedTransaction(new TransactionMessage({
    payerKey:owner.publicKey,recentBlockhash:Keypair.generate().publicKey.toBase58(),
    instructions:[SystemProgram.transfer({
      fromPubkey:owner.publicKey,toPubkey:payee.publicKey,lamports:1234
    })]
  }).compileToV0Message())
  tx.sign([owner])
  const signature=bs58.encode(Buffer.from(tx.signatures[0]))
  const conn:any={
    simulateTransaction:jest.fn().mockResolvedValue({value:{err:null}}),
    sendRawTransaction:jest.fn().mockResolvedValue(signature),
    getSignatureStatus:jest.fn().mockResolvedValue({
      value:{confirmationStatus:'finalized',err:null,slot:765}
    })
  }
  return {tx,signature,conn}
}
describe('LaunchLab signed preflight then single transaction broadcast',()=>{
  const previous=process.env.DRY_RUN
  beforeEach(()=>{process.env.DRY_RUN='false';jest.clearAllMocks()})
  afterAll(()=>{if(previous===undefined)delete process.env.DRY_RUN;else process.env.DRY_RUN=previous})
  test('simulates original signed bytes and uses one send without duplicate RPC preflight',async()=>{
    const {tx,signature,conn}=fixture()
    const result=await submitVerifiedDirectPoolOnly(
      tx,conn,'launchlab_minimum_cost',45000,'simulate-before-relay')
    expect(conn.simulateTransaction).toHaveBeenCalledTimes(1)
    expect(conn.simulateTransaction).toHaveBeenCalledWith(tx,{
      sigVerify:true,commitment:'confirmed'
    })
    expect(conn.sendRawTransaction).toHaveBeenCalledTimes(1)
    expect(conn.sendRawTransaction).toHaveBeenCalledWith(tx.serialize(),{
      skipPreflight:true,preflightCommitment:'confirmed',maxRetries:20
    })
    expect(prepareTradeJournal).toHaveBeenCalledTimes(1)
    expect(markTradeJournal).toHaveBeenCalledWith(
      signature,'confirmed','launchlab_minimum_cost',
      expect.stringContaining('finalized'),765
    )
    expect(result.status).toBe('landed')
  })
  test('simulation error blocks signing transport before journaling or submitting',async()=>{
    const {tx,conn}=fixture()
    conn.simulateTransaction.mockResolvedValue({value:{err:'BlockhashNotFound'}})
    await expect(submitVerifiedDirectPoolOnly(
      tx,conn,'launchlab_badblock',45000,'simulate-before-relay'))
      .rejects.toThrow('LAUNCH_DIRECT_SIGNED_SIMULATION_FAILED')
    expect(conn.sendRawTransaction).not.toHaveBeenCalled()
    expect(prepareTradeJournal).not.toHaveBeenCalled()
  })
  test('legacy pool sender keeps its preflight path unchanged',async()=>{
    const {tx,conn}=fixture()
    await submitVerifiedDirectPoolOnly(tx,conn,'cpmm_legacy')
    expect(conn.simulateTransaction).not.toHaveBeenCalled()
    expect(conn.sendRawTransaction).toHaveBeenCalledWith(tx.serialize(),{
      skipPreflight:false,preflightCommitment:'confirmed',maxRetries:20
    })
  })
})

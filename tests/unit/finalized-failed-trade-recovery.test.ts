import {Keypair} from '@solana/web3.js'
import bs58 from 'bs58'
import {verifyFinalizedRejectedSwaps} from '../../src/finalizedFailedTradeGuard'

const sig=()=>bs58.encode(Keypair.generate().secretKey)
const failed=(signature=sig())=>({signature,state:'failed',kind:'swap'})
const finalError=(code:number)=>({slot:44,confirmationStatus:'finalized',
  err:{InstructionError:[5,{Custom:code}]}})
const mockConn=(outcomes:any[])=>({
  getSignatureStatuses:jest.fn(async()=>({value:outcomes})),
}) as any

describe('only finalized original failed swaps can be ignored during 12-hour recovery',()=>{
  test.each([6005,30,1])('independent finalized chain failure %s does not block asset recovery',async code=>{
    const conn=mockConn([finalError(code)])
    expect(await verifyFinalizedRejectedSwaps(conn,[failed()])).toBe(1)
    expect(conn.getSignatureStatuses).toHaveBeenCalledTimes(1)
    expect(conn.getSignatureStatuses.mock.calls[0][1]).toEqual({searchTransactionHistory:true})
  })
  test.each([
    null,
    {slot:55,confirmationStatus:'confirmed',err:{InstructionError:[5,{Custom:6005}]}},
    {slot:55,confirmationStatus:'finalized',err:null},
    {slot:0,confirmationStatus:'finalized',err:{InstructionError:[5,{Custom:6005}]}},
  ])('unknown, unfinalized, succeeded or invalid result is rejected %#',async outcome=>{
    const conn=mockConn([outcome])
    await expect(verifyFinalizedRejectedSwaps(conn,[failed()]))
      .rejects.toThrow('REJECTED_SWAP_ORIGINAL_SIGNATURE_NOT_FINALIZED_FAILED')
  })
  test('known signed pool-create and Jito bundle failures cannot be mistaken for a single failed swap',async()=>{
    const conn=mockConn([finalError(6005)])
    for(const kind of ['pool-create','jito-bundle']){
      await expect(verifyFinalizedRejectedSwaps(conn,[{...failed(),kind}]))
        .rejects.toThrow('REJECTED_SWAP_EVIDENCE_INVALID')
    }
    expect(conn.getSignatureStatuses).not.toHaveBeenCalled()
  })
  test('two failed swaps must each be finalized, not just one',async()=>{
    const conn=mockConn([finalError(6005),null])
    await expect(verifyFinalizedRejectedSwaps(conn,[failed(),failed()]))
      .rejects.toThrow('REJECTED_SWAP_ORIGINAL_SIGNATURE_NOT_FINALIZED_FAILED')
  })
  test('duplicate or malformed signature fails before RPC',async()=>{
    const same=failed(),conn=mockConn([])
    await expect(verifyFinalizedRejectedSwaps(conn,[same,same]))
      .rejects.toThrow('REJECTED_SWAP_EVIDENCE_INVALID')
    await expect(verifyFinalizedRejectedSwaps(conn,[{...same,signature:'no'}]))
      .rejects.toThrow('REJECTED_SWAP_EVIDENCE_INVALID')
    expect(conn.getSignatureStatuses).not.toHaveBeenCalled()
  })
  test('read RPC exceptions block recovery with no broadcast',async()=>{
    const conn={getSignatureStatuses:jest.fn(async()=>{throw Error('429')})} as any
    await expect(verifyFinalizedRejectedSwaps(conn,[failed()]))
      .rejects.toThrow('REJECTED_SWAP_FINALITY_RPC_UNAVAILABLE')
  })
})

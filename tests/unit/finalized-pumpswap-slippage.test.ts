import bs58 from 'bs58'
import {Keypair} from '@solana/web3.js'
import {
  finalizedPumpSwapSlippageReceipt,
  FinalizedPumpSwapSlippageError,
  isFinalizedPumpSwapSlippageError,
} from '../../src/finalizedPumpSwapSlippage'

const signature=bs58.encode(Keypair.generate().secretKey)
const msg=(code:number)=>new Error('SWAP_ONCHAIN_FAILED: signature '+
  signature+': '+JSON.stringify({InstructionError:[4,{Custom:code}]}))
const fakeReceipt=(opts?:{signature?:string;code?:number;logs?:string[];slot?:number})=>({
  slot:opts?.slot??141,
  transaction:{signatures:[opts?.signature??signature]},
  meta:{
    err:{InstructionError:[4,{Custom:opts?.code??6004}]},
    logMessages:opts?.logs??[
      'Program pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA invoke [1]',
      'Program pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA failed: custom program error: 0x1774',
    ],
  },
})
function conn(receipt:any){return {getTransaction:jest.fn(async()=>receipt)} as any}
describe('finalized PumpSwap-only slippage, exact original receipt',()=>{
  test('confirmed pump_amm 6004 classification releases only the proven failed signature',async()=>{
    const rpc=conn(fakeReceipt())
    const classified=await finalizedPumpSwapSlippageReceipt(msg(6004),rpc)
    expect(isFinalizedPumpSwapSlippageError(classified)).toBe(true)
    expect(classified).toBeInstanceOf(FinalizedPumpSwapSlippageError)
    expect(classified?.originalSignature).toBe(signature)
    expect(rpc.getTransaction).toHaveBeenCalledWith(signature,{
      commitment:'finalized',maxSupportedTransactionVersion:0,
    })
  })
  test.each([6003,6005,6040])('another native error %i never looks like a proven 6004',async code=>{
    const rpc=conn(fakeReceipt())
    expect(await finalizedPumpSwapSlippageReceipt(msg(code),rpc)).toBeNull()
    expect(rpc.getTransaction).not.toHaveBeenCalled()
  })
  test('Pump.fun bonding curve 6004 is not a PumpSwap receipt',async()=>{
    const rpc=conn(fakeReceipt({logs:[
      'Program 6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P failed: custom program error: 0x1774',
    ]}))
    expect(await finalizedPumpSwapSlippageReceipt(msg(6004),rpc)).toBeNull()
  })
  test.each([
    fakeReceipt({signature:bs58.encode(Keypair.generate().secretKey)}),
    fakeReceipt({code:6005}),
    fakeReceipt({slot:0}),
    {...fakeReceipt(),meta:{...fakeReceipt().meta,err:null}},
    {...fakeReceipt(),meta:{...fakeReceipt().meta,logMessages:[]}},
  ])('missing independent proof cannot unlock a wallet',async receipt=>{
    expect(await finalizedPumpSwapSlippageReceipt(msg(6004),conn(receipt))).toBeNull()
  })
  test('non-finalized RPC failure cannot be reclassified',async()=>{
    const rpc={getTransaction:jest.fn(async()=>{throw Error('RPC unavailable')})} as any
    jest.useFakeTimers()
    try{
      const p=finalizedPumpSwapSlippageReceipt(msg(6004),rpc)
      await jest.runAllTimersAsync()
      expect(await p).toBeNull()
      expect(rpc.getTransaction).toHaveBeenCalledTimes(10)
    }finally{jest.useRealTimers()}
  })
  test('unrelated errors are never silently dismissed',async()=>{
    const rpc=conn(fakeReceipt())
    expect(await finalizedPumpSwapSlippageReceipt(Error('SWAP_OUTCOME_UNKNOWN'),rpc)).toBeNull()
    expect(await finalizedPumpSwapSlippageReceipt(new Error('SWAP_ONCHAIN_FAILED: signature x: {}'),rpc)).toBeNull()
    expect(rpc.getTransaction).not.toHaveBeenCalled()
  })
})

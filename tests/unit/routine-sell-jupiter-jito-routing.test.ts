/**
 * Existing volume/maker/holder engine: every real buy AND sell must use
 * the same approved unified Jupiter/Jito 50-bps settlement entrypoint.
 * All external venue dispatch is mocked. No signing or network broadcast.
 */
import {Keypair} from '@solana/web3.js'
import bs58 from 'bs58'
import RaydiumSwap from '../../src/RaydiumSwap'
import {swapConfig} from '../../src/swapConfig'
import {
  executeApprovedUnifiedSpotOrder, executeUnifiedSpotOrder,
} from '../../src/unifiedSpotRouter'
import {loadTradingConfig, performSwap} from '../../src/startTrading'

jest.mock('../../src/unifiedSpotRouter', () => ({
  executeApprovedUnifiedSpotOrder: jest.fn(),
  executeUnifiedSpotOrder: jest.fn(),
}))

const approved=executeApprovedUnifiedSpotOrder as jest.Mock
const regular=executeUnifiedSpotOrder as jest.Mock
const signer=Keypair.generate(),mint=Keypair.generate().publicKey.toBase58()
const saved=new Map<string,string|undefined>()
let oldSessionDir:string,oldDry:boolean,oldJito:boolean

function fakeSwap() {
  return {
    keypair:signer,
    connection:{} as any,
    getTokenDecimals:jest.fn(async()=>6),
    swap:jest.fn(async()=>{throw Error('UNEXPECTED_RAW_DEX_SWAP')}),
  } as unknown as RaydiumSwap
}

describe('all ordinary buys and sells use the approved unified Jupiter router',()=>{
  beforeEach(()=>{
    jest.clearAllMocks()
    for(const key of [
      'BOT_SESSION_ID','ADMIN_WALLET_PRIVATE_KEY','WALLET_PRIVATE_KEY_1',
      'TOKEN_ADDRESS','JUPITER_SPOT_PERSISTENT_JOURNAL_DIR',
      'SPOT_TRADE_FEE_JOURNAL_DIR','LAP_TRADE_FEE_JOURNAL_DIR','CUSTODY_JOURNAL_DIR','TRADE_JOURNAL_DIR',
    ]){saved.set(key,process.env[key]);delete process.env[key]}
    process.env.ADMIN_WALLET_PRIVATE_KEY=bs58.encode(signer.secretKey)
    process.env.WALLET_PRIVATE_KEY_1=bs58.encode(Keypair.generate().secretKey)
    process.env.TOKEN_ADDRESS=mint
    process.env.BOT_SESSION_ID='unit_test_volume_sell'
    oldSessionDir=swapConfig.SESSION_DIR
    oldDry=swapConfig.DRY_RUN
    oldJito=swapConfig.JITO_ENABLED
    swapConfig.SESSION_DIR='/data/sessions'
    swapConfig.DRY_RUN=false
    swapConfig.JITO_ENABLED=false
    loadTradingConfig()
    approved.mockResolvedValue({
      plan:{selectedVenue:'jupiter-build'},
      receipt:{signature:'verified-swap-signature'},
      platformFee:{rateBps:50,signature:'verified-fee-signature',feeLamports:'100',recipient:'fee-wallet'},
    })
    regular.mockResolvedValue({
      plan:{selectedVenue:'jupiter-order'},receipt:{signature:'buy-receipt'},
    })
  })
  afterEach(()=>{
    swapConfig.SESSION_DIR=oldSessionDir
    swapConfig.DRY_RUN=oldDry
    swapConfig.JITO_ENABLED=oldJito
    for(const [key,value] of saved){
      if(value===undefined)delete process.env[key]
      else process.env[key]=value
    }
    saved.clear()
  })

  test('normal sale: exact token amount, original owner, 50bps fee, finalized signature',async()=>{
    const swap=fakeSwap()
    const receipt=await performSwap(swap,'sell',1.234567,7)
    expect(receipt).toBe('verified-swap-signature')
    expect(approved).toHaveBeenCalledTimes(1)
    expect(approved.mock.calls[0][0]).toEqual({
      owner:signer.publicKey.toBase58(),tokenMint:mint,direction:'sell',
      inputAmountBaseUnits:'1234567',tokenDecimals:6,
    })
    expect(approved.mock.calls[0][1]).toBe(signer)
    expect(approved.mock.calls[0][2]).toBe(swap.connection)
    expect(approved.mock.calls[0][3]).toEqual({
      approvedFeeBps:50,sessionId:'unit_test_volume_sell',settlementMode:'lap',
    })
    expect(approved.mock.calls[0][5]).toBe('standard')
    expect(regular).not.toHaveBeenCalled()
    expect(swap.swap).not.toHaveBeenCalled()
    expect(process.env.SPOT_TRADE_FEE_JOURNAL_DIR).toBe('/data/sessions/.spot-trade-fees')
    expect(process.env.CUSTODY_JOURNAL_DIR).toBe('/data/sessions/.custody-journal')
    expect(process.env.TRADE_JOURNAL_DIR).toBe('/data/sessions/.trade-journal')
  })

  test('Jito-enabled sale uses independently signed Jupiter Build Jito transport',async()=>{
    swapConfig.JITO_ENABLED=true
    const swap=fakeSwap()
    await performSwap(swap,'sell',0.5,1)
    expect(approved).toHaveBeenCalledTimes(1)
    expect(approved.mock.calls[0][0].inputAmountBaseUnits).toBe('500000')
    expect(approved.mock.calls[0][5]).toBe('jito')
    expect(regular).not.toHaveBeenCalled()
    expect(swap.swap).not.toHaveBeenCalled()
  })

  test('an unresolved separate fee transfer halts with original swap identity; never resends',async()=>{
    const original=Object.assign(new Error('SPOT_FEE_UNRESOLVED_NO_RESUBMISSION'),{
      feeSettlementStatus:'unresolved',swapReceipt:{signature:'already-finalized-swap',slot:101},
    })
    approved.mockRejectedValue(original)
    const swap=fakeSwap()
    await expect(performSwap(swap,'sell',0.1,1)).rejects.toBe(original)
    expect(approved).toHaveBeenCalledTimes(1)
    expect(regular).not.toHaveBeenCalled()
    expect(swap.swap).not.toHaveBeenCalled()
  })

  test('missing Jupiter route fails closed rather than trying direct adapters twice',async()=>{
    approved.mockRejectedValue(Error('FORWARD_SPOT_NO_ELIGIBLE_EXECUTABLE_ROUTE'))
    const swap=fakeSwap()
    await expect(performSwap(swap,'sell',1.0,1))
      .rejects.toThrow('FORWARD_SPOT_NO_ELIGIBLE_EXECUTABLE_ROUTE')
    expect(approved).toHaveBeenCalledTimes(1)
    expect(regular).not.toHaveBeenCalled()
    expect(swap.swap).not.toHaveBeenCalled()
  })

  test('does not silently use an ephemeral journal directory for a real sell',async()=>{
    swapConfig.SESSION_DIR='/tmp/unreliable'
    const swap=fakeSwap()
    await expect(performSwap(swap,'sell',1.0,1))
      .rejects.toThrow('UNIFIED_SPOT_PERSISTENT_SESSION_DIR_REQUIRED')
    expect(approved).not.toHaveBeenCalled()
    expect(regular).not.toHaveBeenCalled()
  })

  test('standard BUY also pays the verified 50-bps fee through the same router',async()=>{
    const swap=fakeSwap()
    await expect(performSwap(swap,'buy',0.2,1)).resolves.toBe('verified-swap-signature')
    expect(approved).toHaveBeenCalledTimes(1)
    expect(approved.mock.calls[0][0]).toEqual({
      owner:signer.publicKey.toBase58(),tokenMint:mint,direction:'buy',
      inputAmountBaseUnits:'200000000',tokenDecimals:9,
    })
    expect(approved.mock.calls[0][3]).toEqual({
      approvedFeeBps:50,sessionId:'unit_test_volume_sell',settlementMode:'lap',
    })
    expect(approved.mock.calls[0][5]).toBe('standard')
    expect(regular).not.toHaveBeenCalled()
    expect(swap.swap).not.toHaveBeenCalled()
  })

  test('Jito BUY goes to the unified Jupiter Build Jito delivery with the fee',async()=>{
    swapConfig.JITO_ENABLED=true
    const swap=fakeSwap()
    await expect(performSwap(swap,'buy',0.05,1)).resolves.toBe('verified-swap-signature')
    expect(approved).toHaveBeenCalledTimes(1)
    expect(approved.mock.calls[0][0].direction).toBe('buy')
    expect(approved.mock.calls[0][0].inputAmountBaseUnits).toBe('50000000')
    expect(approved.mock.calls[0][3].approvedFeeBps).toBe(50)
    expect(approved.mock.calls[0][5]).toBe('jito')
    expect(regular).not.toHaveBeenCalled()
    expect(swap.swap).not.toHaveBeenCalled()
  })

  test('Jito BUY cannot create a second signed trade when swap or fee is unresolved',async()=>{
    swapConfig.JITO_ENABLED=true
    const unresolved=Object.assign(new Error('FEE_UNRESOLVED_DO_NOT_RESUBMIT'),{
      feeSettlementStatus:'unresolved',swapReceipt:{signature:'original-jito-buy-swap',slot:777},
    })
    approved.mockRejectedValue(unresolved)
    const swap=fakeSwap()
    await expect(performSwap(swap,'buy',0.1,1)).rejects.toBe(unresolved)
    expect(approved).toHaveBeenCalledTimes(1)
    expect(regular).not.toHaveBeenCalled()
    expect(swap.swap).not.toHaveBeenCalled()
  })

  test('Jito BUY also rejects an ephemeral journal without signing or broadcast',async()=>{
    swapConfig.JITO_ENABLED=true
    swapConfig.SESSION_DIR='/tmp/jito-not-persistent'
    const swap=fakeSwap()
    await expect(performSwap(swap,'buy',0.1,1))
      .rejects.toThrow('UNIFIED_SPOT_PERSISTENT_SESSION_DIR_REQUIRED')
    expect(approved).not.toHaveBeenCalled()
    expect(regular).not.toHaveBeenCalled()
  })
})

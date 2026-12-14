/**
 * Read-only AMM v4 restart and bundle-receipt acceptance.
 * This is a journal/RPC isolation regression, NOT a live chain landing.
 * Actual AMM v4 initialize and initial buyers are separately executed by
 * the Stance local-validator BPF acceptance.
 */
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import {Keypair,PublicKey} from '@solana/web3.js'
import {TOKEN_PROGRAM_ID,getAccount} from '@solana/spl-token'
import {reserveLaunchAttempt,updateLaunchAttempt,findLaunchAttempt} from '../../lib/launch-attempts'
import {reconcileSavedLaunchAttempt} from '../../lib/launch-reconciliation'
import {listTradeJournal,reconcileTradeJournal} from '../../src/tradeJournal'
import {listCustodyJournal,reconcileCustodyJournal} from '../../src/custodyJournal'
import {verifyFinalizedAtomicLaunchFee} from '../../lib/launch-atomic-fee-receipt'

jest.mock('../../src/tradeJournal',()=>({
  listTradeJournal:jest.fn(),reconcileTradeJournal:jest.fn(),
}))
jest.mock('../../src/custodyJournal',()=>({
  listCustodyJournal:jest.fn(),reconcileCustodyJournal:jest.fn(),
}))
jest.mock('../../lib/launch-atomic-fee-receipt',()=>({
  verifyFinalizedAtomicLaunchFee:jest.fn(),
}))
jest.mock('@solana/spl-token',()=>{
  const actual=jest.requireActual('@solana/spl-token')
  return {...actual,getAccount:jest.fn()}
})

const amm=new PublicKey('675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8')
const newAddress=()=>Keypair.generate().publicKey.toBase58()
const uuid='cc8f19c2-b6d0-4f7e-a645-730e3f123c66'
const user='qa-ammv4-readonly-user'
const sig=(n:number)=>newAddress()+String(n)
describe('AMM v4 bundle recovery only after complete finalized buyer receipts',()=>{
  let root:string,mint:string,pool:string,owner:string,buyers:string[],fee:string
  let entries:any[]
  const tradeList=listTradeJournal as jest.Mock
  const tradeRefresh=reconcileTradeJournal as jest.Mock
  const custodyList=listCustodyJournal as jest.Mock
  const custodyRefresh=reconcileCustodyJournal as jest.Mock
  const feeReceipt=verifyFinalizedAtomicLaunchFee as jest.Mock
  const buyerAccount=getAccount as jest.Mock

  beforeEach(()=>{
    jest.clearAllMocks()
    root=fs.mkdtempSync(path.join(os.tmpdir(),'ammv4-reconcile-'))
    process.env.SESSION_DIR=root
    mint=newAddress();pool=newAddress();owner=newAddress()
    buyers=[newAddress(),newAddress()]
    fee=newAddress()
    const original='original-create-'+newAddress()
    entries=[
      {kind:'jito-bundle',signature:original,payer:owner},
      {kind:'jito-bundle',signature:sig(1),payer:buyers[0]},
      {kind:'jito-bundle',signature:sig(2),payer:buyers[1]},
      {kind:'jito-bundle',signature:sig(3),payer:owner},
    ].map((x,i)=>({
      version:1,sessionId:uuid,signature:x.signature,payer:x.payer,
      kind:x.kind,bundleKey:'one-original-bundle',
      bundleSize:4,sha256:'abc',state:'confirmed',slot:4321,
      createdAt:'2026-12-14T15:00:0'+i+'Z',updatedAt:'2026-12-14T15:01:00Z',
    }))
    reserveLaunchAttempt(user,uuid,owner,'raydium-amm-v4')
    updateLaunchAttempt(user,uuid,{state:'possible_submission',
      mintAddress:mint,poolId:pool,marketSeed:newAddress(),
      buyerWallets:buyers,snipeCount:2,
      platformFeeMode:'atomic-create',
      platformFeeLamports:12345,platformFeeRecipient:fee,
      platformFeeSignature:original,platformFeeStatus:'needs_review'})
    tradeList.mockImplementation(()=>entries)
    tradeRefresh.mockResolvedValue({checked:0,confirmed:4,failed:0,unresolved:0})
    custodyList.mockReturnValue([])
    custodyRefresh.mockResolvedValue({checked:0,confirmed:0,failed:0,unresolved:0})
    feeReceipt.mockImplementation(async()=>({proven:true,signature:original}))
    buyerAccount.mockImplementation(async(_conn:any,_ata:any)=>({
      owner:new PublicKey(buyers[buyerAccount.mock.calls.length-1]||
        buyers[(buyerAccount.mock.calls.length-1)%buyers.length]),
      mint:new PublicKey(mint),amount:50n,
    }))
  })
  afterEach(()=>{
    fs.rmSync(root,{recursive:true,force:true})
  })
  const connection=()=>{
    const c:any={
      getAccountInfo:jest.fn(async(key:PublicKey)=>{
        const addr=key.toBase58()
        if(addr===mint)return {owner:TOKEN_PROGRAM_ID}
        if(addr===pool)return {owner:amm}
        return null
      }),
    }
    return c
  }
  test('complete 4-member same-slot original bundle confirms pool and atomic fee',async()=>{
    const checked=await reconcileSavedLaunchAttempt(connection(),user,
      findLaunchAttempt(user,uuid)!)
    expect(checked.creationProven).toBe(true)
    expect(findLaunchAttempt(user,uuid)).toMatchObject({
      state:'confirmed',operation:'raydium-amm-v4',
      platformFeeStatus:'confirmed',
    })
    expect(feeReceipt).toHaveBeenCalledTimes(1)
  })
  test.each(['unproven','rpc unavailable'])('original atomic fee %s retains lock until receipt is proven',async(failure)=>{
    if(failure==='unproven')
      feeReceipt.mockResolvedValueOnce({proven:false,reason:'Original fee not proven'})
    else feeReceipt.mockRejectedValueOnce(Error('RPC unavailable'))
    const checked=await reconcileSavedLaunchAttempt(connection(),user,
      findLaunchAttempt(user,uuid)!)
    expect(checked.creationProven).toBe(true)
    expect(checked.reason).toContain('retry remains blocked')
    expect(findLaunchAttempt(user,uuid)).toMatchObject({
      state:'needs_review',platformFeeStatus:'needs_review',
    })
    const nextRequest='cc8f19c2-b6d0-4f7e-a645-730e3f123c67'
    expect(()=>reserveLaunchAttempt(user,nextRequest,owner,'raydium-amm-v4')).toThrow()
    const refreshed=await reconcileSavedLaunchAttempt(connection(),user,
      findLaunchAttempt(user,uuid)!)
    expect(refreshed.creationProven).toBe(true)
    expect(findLaunchAttempt(user,uuid)).toMatchObject({
      state:'confirmed',platformFeeStatus:'confirmed',
    })
    expect(feeReceipt).toHaveBeenCalledTimes(2)
    expect(()=>reserveLaunchAttempt(user,nextRequest,owner,'raydium-amm-v4')).not.toThrow()
  })
  test('changed buyer signer never confirms or unlocks retry',async()=>{
    entries[1].payer=newAddress()
    const checked=await reconcileSavedLaunchAttempt(connection(),user,
      findLaunchAttempt(user,uuid)!)
    expect(checked.creationProven).toBe(false)
    expect(findLaunchAttempt(user,uuid)?.state).toBe('possible_submission')
  })
  test('partial or cross-slot bundle never certifies a pool',async()=>{
    entries[3].slot=4322
    const checked=await reconcileSavedLaunchAttempt(connection(),user,
      findLaunchAttempt(user,uuid)!)
    expect(checked.creationProven).toBe(false)
    expect(findLaunchAttempt(user,uuid)?.state).toBe('possible_submission')
  })
  test('missing buyer destination-token account never certifies delivery',async()=>{
    buyerAccount.mockRejectedValueOnce(Error('missing ATA'))
    const checked=await reconcileSavedLaunchAttempt(connection(),user,
      findLaunchAttempt(user,uuid)!)
    expect(checked.creationProven).toBe(false)
    expect(findLaunchAttempt(user,uuid)?.state).toBe('possible_submission')
  })
})

import {Keypair} from '@solana/web3.js'
jest.mock('@/src/tradeJournal',()=>({
  listTradeJournal:jest.fn(),markTradeJournal:jest.fn(),
}))
jest.mock('@/src/custodyJournal',()=>({
  listCustodyJournal:jest.fn(),markCustodyJournal:jest.fn(),
}))
jest.mock('@/src/authorizedSpotForward',()=>({
  requireResolvedForwardWallets:jest.fn(),
}))
import {verifyArchivedWalletReceipts} from '../../lib/archived-wallet-settlement'
import {listTradeJournal,markTradeJournal} from '../../src/tradeJournal'
import {listCustodyJournal,markCustodyJournal} from '../../src/custodyJournal'

describe('retired wallet settled independently of newer trading laps',()=>{
  const wallet=Keypair.generate().publicKey.toBase58()
  const nextLapWallet=Keypair.generate().publicKey.toBase58()
  const cutoff='2026-12-13T12:00:00.000Z'
  const trade=listTradeJournal as jest.Mock
  const custody=listCustodyJournal as jest.Mock
  const markTrade=markTradeJournal as jest.Mock
  const markCustody=markCustodyJournal as jest.Mock
  beforeEach(()=>{
    jest.clearAllMocks()
    trade.mockReturnValue([])
    custody.mockReturnValue([])
  })
  const item=(payer:string,createdAt:string,state='unknown')=>({
    payer,createdAt,state,signature:'1'.repeat(88),
  })
  test('unresolved newer-lap trades for unrelated wallets never block old archive',async()=>{
    trade.mockReturnValue([item(nextLapWallet,'2026-12-13T13:00:00.000Z')])
    const conn:any={getSignatureStatuses:jest.fn()}
    await verifyArchivedWalletReceipts(conn,'session',wallet,cutoff,'/tmp/qa')
    expect(conn.getSignatureStatuses).not.toHaveBeenCalled()
  })
  test('an old unresolved receipt must be finalized before archived wallet movement',async()=>{
    trade.mockReturnValue([item(wallet,'2026-12-13T11:00:00.000Z')])
    const conn:any={getSignatureStatuses:jest.fn(async()=>({value:[null]}))}
    await expect(verifyArchivedWalletReceipts(conn,'session',wallet,cutoff,'/tmp/qa'))
      .rejects.toThrow('ORIGINAL_TRANSACTION_UNRESOLVED')
    expect(markTrade).not.toHaveBeenCalled()
  })
  test('finalized old trade can be reconciled read-only without re-broadcast',async()=>{
    trade.mockReturnValue([item(wallet,'2026-12-13T11:00:00.000Z')])
    const conn:any={getSignatureStatuses:jest.fn(async()=>({value:[{
      confirmationStatus:'finalized',err:null,slot:3456,
    }]}))}
    await verifyArchivedWalletReceipts(conn,'session',wallet,cutoff,'/tmp/qa')
    expect(markTrade).toHaveBeenCalledWith('1'.repeat(88),'confirmed',
      'session','Finalized before archived recovery',3456)
  })
  test('trade using archived wallet AFTER its archivedAt is a retirement violation',async()=>{
    trade.mockReturnValue([item(wallet,'2026-12-13T14:00:00.000Z','confirmed')])
    await expect(verifyArchivedWalletReceipts({} as any,'session',wallet,cutoff,'/tmp/qa'))
      .rejects.toThrow('REUSED_AFTER_RETIREMENT')
  })
  test('unknown post-archive custody recovery signature is reconciled before retry',async()=>{
    custody.mockReturnValue([item(wallet,'2026-12-13T14:00:00.000Z')])
    const conn:any={getSignatureStatuses:jest.fn(async()=>({value:[{
      confirmationStatus:'finalized',err:null,slot:3456,
    }]}))}
    await verifyArchivedWalletReceipts(conn,'session',wallet,cutoff,'/tmp/qa')
    expect(markCustody).toHaveBeenCalledWith('1'.repeat(88),'confirmed',
      'Finalized before archived recovery','session')
  })
})

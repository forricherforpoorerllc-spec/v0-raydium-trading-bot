import {Keypair} from '@solana/web3.js'
import bs58 from 'bs58'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import {
  getSessionTradeCounters,getAnalyticsSummary,recordFeeCollection,
  recordVolumeEvent,recordLapEvent
} from '../../lib/analytics'

describe('durable owner analytics under independent writer processes',()=>{
  let dir:string,previous:string|undefined
  beforeEach(()=>{
    previous=process.env.SESSION_DIR
    dir=fs.mkdtempSync(path.join(os.tmpdir(),'analytics-multiprocess-'))
    process.env.SESSION_DIR=dir
  })
  afterEach(()=>{
    if(previous===undefined)delete process.env.SESSION_DIR
    else process.env.SESSION_DIR=previous
    fs.rmSync(dir,{recursive:true,force:true})
  })
  test('multiple independent events survive without JSON overwrite and duplicate receipt keys',()=>{
    recordVolumeEvent({sessionId:'session-a',swapType:'buy',amountSol:.1,signature:'sig-buy-a'})
    recordVolumeEvent({sessionId:'session-a',swapType:'sell',amountSol:.09,signature:'sig-sell-a'})
    recordVolumeEvent({sessionId:'session-a',swapType:'buy',amountSol:.1,signature:'sig-buy-a'})
    recordVolumeEvent({sessionId:'session-b',swapType:'buy',amountSol:.2,signature:'sig-buy-b'})
    recordLapEvent('session-a',1)
    recordLapEvent('session-a',2)
    recordFeeCollection({
      sessionId:'session-a',adminBalanceLamports:1000000000,
      feeLamports:15000000,walletCount:2,txHash:'sig-fee-a',
    })
    const files=fs.readdirSync(path.join(dir,'.analytics-events'))
    expect(files).toHaveLength(6)
    expect(getSessionTradeCounters('session-a')).toEqual({
      buys:1,sells:1,totalVolumeSol:.19,lap:2,
    })
    expect(getSessionTradeCounters('session-b')).toMatchObject({buys:1,sells:0})
    const report=getAnalyticsSummary()
    expect(report.totalFeeSol).toBe(.015)
    expect(report.totalVolumeSol).toBeCloseTo(.39)
    const after=fs.readdirSync(path.join(dir,'.analytics-events'))
    expect(after).toEqual(files)
  })
  test('confirmed fee journal restores exact buy/sell and SOL volume after event loss',()=>{
    const payer=Keypair.generate().publicKey.toBase58()
    const payee=Keypair.generate().publicKey.toBase58()
    const signature=bs58.encode(Keypair.generate().secretKey)
    const folder=path.join(dir,'.lap-trade-fees')
    fs.mkdirSync(folder)
    fs.writeFileSync(path.join(folder,'f'.repeat(64)+'.json'),JSON.stringify({
      version:1,sessionId:'session-ledger',owner:payer,
      swapSignature:signature,swapSlot:8120,direction:'buy',
      notionalLamports:'200000000',feeLamports:'1000000',
      payee,state:'accrued',createdAt:new Date().toISOString(),
    }))
    expect(getSessionTradeCounters('session-ledger')).toEqual({
      buys:1,sells:0,totalVolumeSol:.2,lap:0,
    })
    recordVolumeEvent({sessionId:'session-ledger',swapType:'buy',
      amountSol:.2,signature})
    expect(getSessionTradeCounters('session-ledger')).toEqual({
      buys:1,sells:0,totalVolumeSol:.2,lap:0,
    })
  })
  test('legacy data remains readable and unreceipted old sell token amounts are not misreported as SOL',()=>{
    fs.writeFileSync(path.join(dir,'_analytics.json'),JSON.stringify({
      events:[{type:'volume',ts:Date.now(),sessionId:'old',
        swapType:'sell',amountSol:999999}],
      lastUpdated:Date.now(),
    }))
    recordVolumeEvent({sessionId:'old',swapType:'buy',amountSol:.25,signature:'new-signature'})
    expect(getSessionTradeCounters('old')).toEqual({
      buys:1,sells:1,totalVolumeSol:.25,lap:0,
    })
  })
})

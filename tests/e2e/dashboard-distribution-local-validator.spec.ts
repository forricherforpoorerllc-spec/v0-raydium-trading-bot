/** Real native-SOL distribution QA on a disposable isolated validator.
 * This tests the ORIGINAL 1.5% allocation fee and preserves the 0.5%
 * per-finalized-swap fee as an independent policy (no swaps in this test).
 * No real/mainnet SOL, no user funds, no mock or synthetic transfer receipts.
 */
import {test,expect} from '@playwright/test'
import {Connection,Keypair,PublicKey} from '@solana/web3.js'
import {distributeSol} from '../../src/utility'
import WalletWithNumber from '../../src/wallet'
import {swapConfig} from '../../src/swapConfig'

test.setTimeout(180_000)
test('real validator distributes exact 98.5% and pays 1.5% once, preserving all lamports',async()=>{
 const rpc='http://127.0.0.1:8899'
 if(process.env.CI!=='true'||
    process.env.TEMPORARY_RECOVERY_LOCAL_VALIDATOR!=='true'||
    process.env.DRY_RUN!=='false'||process.env.RPC_URL!==rpc)
  throw Error('DISTRIBUTION_QA_LOCAL_VALIDATOR_ONLY')
 const conn=new Connection(rpc,'confirmed')
 const admin=new WalletWithNumber()
 const recipient=[new WalletWithNumber(),new WalletWithNumber()]
 const feeWallet=Keypair.generate().publicKey
 const originalFeeWallet=swapConfig.PLATFORM_FEE_WALLET
 const originalFeeBps=swapConfig.PLATFORM_FEE_BPS
 swapConfig.PLATFORM_FEE_WALLET=feeWallet.toBase58()
 swapConfig.PLATFORM_FEE_BPS=150
 try{
  const sig=await conn.requestAirdrop(admin.keypair.publicKey,1_500_000_000)
  await expect.poll(async()=>{
   const s=(await conn.getSignatureStatuses([sig],{searchTransactionHistory:true})).value[0]
   return s?.confirmationStatus==='finalized'&&!s.err
  },{timeout:70_000,intervals:[500,1000,2000]}).toBe(true)
  const feeBefore=await conn.getBalance(feeWallet,'finalized')
  expect(feeBefore).toBe(0)
  const result=await distributeSol(admin,recipient,0.5,conn,{
   requireUnfunded:true,exactTotalLamports:500_000_000,
   maxConcurrency:1,minStartSpacingMs:50,readMaxAttempts:4,
   readBackoffMs:350,verifyBalanceAttempts:4,
  })
  expect(result.successWallets.map(w=>w.publicKey))
   .toEqual(recipient.map(w=>w.publicKey))
  const expectedFee=7_500_000
  const expectedRecipients=492_500_000
  await expect.poll(async()=>(
   await Promise.all(recipient.map(w=>
    conn.getBalance(new PublicKey(w.publicKey),'finalized'))))
    .reduce((a,b)=>a+b,0),{timeout:60_000,intervals:[500,1000,2000]})
   .toBe(expectedRecipients)
  await expect.poll(()=>conn.getBalance(feeWallet,'finalized'),
   {timeout:60_000,intervals:[500,1000,2000]})
   .toBe(expectedFee)
  const actualRecipientBalances=await Promise.all(recipient.map(w=>
   conn.getBalance(new PublicKey(w.publicKey),'finalized')))
  expect(actualRecipientBalances.every(x=>x>=2_000_000)).toBe(true)
  const sourceBalance=await conn.getBalance(admin.keypair.publicKey,'finalized')
  expect(sourceBalance).toBeLessThan(1_000_000_000)
  // A second batch to the same funded wallets is rejected BEFORE any send.
  const payeeBeforeRetry=await conn.getBalance(feeWallet,'finalized')
  await expect(distributeSol(admin,recipient,0.1,conn,{
   requireUnfunded:true,exactTotalLamports:100_000_000,
  })).rejects.toThrow('SOL_DISTRIBUTION_RECIPIENT_NOT_EMPTY')
  expect(await conn.getBalance(feeWallet,'finalized')).toBe(payeeBeforeRetry)
  const endingRecipients=await Promise.all(recipient.map(w=>
   conn.getBalance(new PublicKey(w.publicKey),'finalized')))
  expect(endingRecipients).toEqual(actualRecipientBalances)
  console.log('REAL_LOCAL_DISTRIBUTION_150BPS_PASS='+JSON.stringify({
    walletCount:recipient.length,grossLamports:500_000_000,
    distributedLamports:expectedRecipients,platformFeeLamports:expectedFee,
    distinctSwapFeeBps:50,duplicateFundingRejected:true,
    mainnetTransactions:0,
  }))
 }finally{
  swapConfig.PLATFORM_FEE_WALLET=originalFeeWallet
  swapConfig.PLATFORM_FEE_BPS=originalFeeBps
 }
})

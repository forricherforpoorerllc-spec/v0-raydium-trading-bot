import {test,expect} from '@playwright/test'
import {Connection,Keypair,PublicKey} from '@solana/web3.js'
import bs58 from 'bs58'
import * as fs from 'node:fs'
import * as path from 'node:path'
import {TEMPORARY_SESSION_IDLE_MS} from '../../lib/temporary-session-lease'
import {SystemProgram,TransactionMessage,VersionedTransaction} from '@solana/web3.js'
import {decrypt} from '../../src/sessionEncryption'
import {prepareTradeJournal,reconcileTradeJournal,listTradeJournal} from '../../src/tradeJournal'
import {claimPlatformWalletProof} from '../../lib/platform-wallet-issuance'
import {backupWalletsVerified} from '../../lib/wallet-recovery'
test.setTimeout(300_000)

const RPC='http://127.0.0.1:8899'
const conn=new Connection(RPC,'confirmed')
const dir=process.env.SESSION_DIR||'/tmp/automatic-recovery-validator/sessions'
const proofFile=path.join(dir,'automatic-recovery-qa.json')
const rejectedProofFile=path.join(dir,'rejected-transaction-recovery-qa.json')
const cronHeader={authorization:'Bearer qa-only-automatic-recovery-secret'}
const ownerHeader={'x-owner-token':'raydiumPump-test-admin-token-12345'}
const mint='So11111111111111111111111111111111111111112'
const sourceAt=(id:string)=>JSON.parse(fs.readFileSync(path.join(dir,id+'_session.json'),'utf8'))
const write=(file:string,value:any)=>fs.writeFileSync(file,JSON.stringify(value)+'\n',{mode:0o600})

async function fund(pubkey:string,lamports:number){
  const sig=await conn.requestAirdrop(new PublicKey(pubkey),lamports)
  await expect.poll(async()=>{
    const status=(await conn.getSignatureStatuses([sig],{searchTransactionHistory:true})).value[0]
    return status?.confirmationStatus==='finalized' && !status.err
  },{timeout:70_000,intervals:[500,1000,2000]}).toBe(true)
  expect(await conn.getBalance(new PublicKey(pubkey),'finalized')).toBe(lamports)
}
function ageSession(id:string){
  const leasePath=path.join(dir,id+'.temporary-lease.json')
  const sessionPath=path.join(dir,id+'_session.json')
  const lease=JSON.parse(fs.readFileSync(leasePath,'utf8'))
  const session=JSON.parse(fs.readFileSync(sessionPath,'utf8'))
  const created=new Date(Date.now()-TEMPORARY_SESSION_IDLE_MS-40_000).toISOString()
  const expires=new Date(Date.parse(created)+TEMPORARY_SESSION_IDLE_MS).toISOString()
  lease.createdAt=created;lease.lastActivityAt=created;lease.expiresAt=expires;lease.expiredAt=null
  session.temporaryRecoveryConsent.acceptedAt=created
  write(leasePath,lease);write(sessionPath,session)
}
function agePending(address:string){
  const file=path.join(dir,'.pending-platform-wallets',address+'.json')
  const raw=JSON.parse(fs.readFileSync(file,'utf8'))
  raw.createdAt=new Date(Date.now()-TEMPORARY_SESSION_IDLE_MS-40_000).toISOString()
  raw.temporaryCustodyAuthorization.acceptedAt=raw.createdAt
  write(file,raw)
}
async function autoSweep(request:any){
  const res=await request.post('/api/internal/auto-sweep',{headers:cronHeader})
  const data=await res.json()
  expect(res.status(),JSON.stringify(data)).toBe(200)
  expect(data.ok,JSON.stringify(data)).toBe(true)
  return data.data
}
test('automatic recovery moves actual validator SOL from every eligible generated wallet and leaves imports untouched',async({page})=>{
  await page.goto('/dashboard/sessions')
  const generated=await page.request.post('/api/sessions',{data:{
    tokenAddress:mint,tokenName:'AutoRecoveryQA',tokenSymbol:'QA',
    walletCount:2,strategy:'INCREASE_VOLUME_ONLY',adminKeyMode:'generate',
    solToDistribute:0,poolInfo:null,temporaryRecoveryAccepted:true,
  }})
  expect(generated.status(),await generated.text()).toBe(201)
  const sessionId=(await generated.json()).data.sessionId as string
  const session=sourceAt(sessionId)
  expect(session.admin.keyOrigin).toBe('server_generated')
  expect(session.wallets.every((w:any)=>w.keyOrigin==='server_generated')).toBe(true)
  const generatedAddresses=[session.admin.address,...session.wallets.map((w:any)=>w.address)] as string[]
  // Explicitly validate TWO additional generated-wallet classes:
  //  - an older rotated lap key no longer in the current session snapshot
  //  - a retained holder key still listed in the session's holder inventory.
  // Both are funded and swept by the real internal scheduler after 12h.
  const retired=Keypair.generate(),holder=Keypair.generate()
  const newEntries=[
    {key:retired,lap:2,kind:'retired-rotated'},
    {key:holder,lap:0,kind:'retained-holder'},
  ]
  session.holderWallets=[...(session.holderWallets||[]),{
    address:holder.publicKey.toBase58(),keyOrigin:'server_generated',
    generationTimestamp:new Date().toISOString(),
  }]
  write(path.join(dir,sessionId+'_session.json'),session)
  backupWalletsVerified(newEntries.map(({key,lap})=>({
    sessionId,userId:String(session.userId),lap,role:'trading' as const,
    publicKey:key.publicKey.toBase58(),
    privateKey:bs58.encode(key.secretKey),
    tokenAddress:mint,createdAt:new Date().toISOString(),
  })))
  generatedAddresses.push(...newEntries.map(x=>x.key.publicKey.toBase58()))
  const outside=Keypair.generate()
  const imported=await page.request.post('/api/sessions',{data:{
    tokenAddress:mint,tokenName:'ImportedProtectedQA',tokenSymbol:'QA',
    walletCount:1,strategy:'INCREASE_VOLUME_ONLY',adminKeyMode:'import',
    adminPrivateKey:bs58.encode(outside.secretKey),solToDistribute:0,
    poolInfo:null,temporaryRecoveryAccepted:true,
  }})
  expect(imported.status(),await imported.text()).toBe(201)
  const importedId=(await imported.json()).data.sessionId as string
  expect(sourceAt(importedId).admin.keyOrigin).toBe('imported')
  const pendingResults=await Promise.all(['admin','trading'].map(role=>
    page.request.post('/api/wallet/platform-generate',{data:{
      role,count:1,temporaryRecoveryAccepted:true,
    }})))
  const pending:string[]=[]
  for(const response of pendingResults){
    expect(response.status(),await response.text()).toBe(200)
    pending.push((await response.json()).data.wallets[0].address)
  }
  // Reproduce a process death after a signed one-time claim, but before the
  // session file was created. Recovery must not strand the issued key forever.
  const orphanRes=await page.request.post('/api/wallet/platform-generate',{data:{
    role:'admin',count:1,temporaryRecoveryAccepted:true,
  }})
  expect(orphanRes.status(),await orphanRes.text()).toBe(200)
  const orphan=(await orphanRes.json()).data.wallets[0]
  const orphanVault=JSON.parse(fs.readFileSync(
    path.join(dir,'.pending-platform-wallets',orphan.address+'.json'),'utf8'))
  const abandonedSession='AbandonedClaimValidatorQA'
  claimPlatformWalletProof(orphanVault.userId,'admin',orphan.address,
    orphan.platformProof,abandonedSession,dir)
  expect(fs.existsSync(path.join(dir,abandonedSession+'_session.json'))).toBe(false)
  pending.push(orphan.address)
  const balances=new Map<string,number>()
  for(const address of generatedAddresses){balances.set(address,150_000_000);await fund(address,150_000_000)}
  for(const address of pending){balances.set(address,180_000_000);await fund(address,180_000_000)}
  await fund(outside.publicKey.toBase58(),210_000_000)
  ageSession(sessionId);ageSession(importedId)
  pending.forEach(agePending)
  const claimPath=path.join(dir,'.platform-issued-wallet-claims',orphan.address+'.claimed')
  const staleClaim=JSON.parse(fs.readFileSync(claimPath,'utf8'))
  const agedVault=JSON.parse(fs.readFileSync(path.join(
    dir,'.pending-platform-wallets',orphan.address+'.json'),'utf8'))
  staleClaim.claimedAt=new Date(Date.parse(agedVault.createdAt)+20_000).toISOString()
  write(claimPath,staleClaim)
  const expiry=await page.request.post('/api/internal/session-expiry',{headers:cronHeader})
  expect(expiry.status(),await expiry.text()).toBe(200)
  expect((await expiry.json()).expired).toBeGreaterThanOrEqual(2)
  const first=await autoSweep(page.request)
  expect(first.walletsFailed).toBe(0)
  expect(first.walletsSwept).toBe(generatedAddresses.length+pending.length)
  expect(first.txCount).toBeGreaterThanOrEqual(generatedAddresses.length+pending.length)
  const receiptByAddress:Record<string,string>={}
  const ownerUid=String(session.userId)
  const owner=await page.request.get('/api/admin/wallets?userId='+ownerUid,{headers:ownerHeader})
  expect(owner.status(),await owner.text()).toBe(200)
  const rows=(await owner.json()).data
  for(const address of balances.keys()){
    expect(await conn.getBalance(new PublicKey(address),'finalized')).toBe(0)
    const row=rows.find((r:any)=>r.publicKey===address)
    expect(row?.automaticRecoveryReceipt?.signature).toBeTruthy()
    const sig=row.automaticRecoveryReceipt.signature as string
    const receipt=(await conn.getSignatureStatuses([sig],{searchTransactionHistory:true})).value[0]
    expect(receipt?.confirmationStatus).toBe('finalized')
    expect(receipt?.err).toBeNull()
    receiptByAddress[address]=sig
  }
  expect(await conn.getBalance(outside.publicKey,'finalized')).toBe(210_000_000)
  const payee=process.env.PLATFORM_RECOVERY_PAYEE_WALLET!
  const credited=await conn.getBalance(new PublicKey(payee),'finalized')
  expect(credited).toBeGreaterThan(800_000_000)
  const second=await autoSweep(page.request)
  expect(second.walletsSwept).toBe(0)
  expect(second.walletsFailed).toBe(0)
  expect(await conn.getBalance(new PublicKey(payee),'finalized')).toBe(credited)
  write(proofFile,{addresses:[...balances.keys()],imported:outside.publicKey.toBase58(),
    importedBalance:210_000_000,payee,payeeBalance:credited,receipts:receiptByAddress,userId:ownerUid})
  console.log('REAL_AUTO_RECOVERY_LOCAL_VALIDATOR_PASS='+JSON.stringify({
    generatedWallets:balances.size,importedUntouched:true,swept:first.walletsSwept,
    recoveredSol:first.totalSweptSol,payeeLamports:credited,repeatSwept:second.walletsSwept,
    signatures:Object.values(receiptByAddress),mainnetTransactions:0,
  }))
})

test('failed original signed Solana transaction is finalized before unattended recovery and never retried',async({page})=>{
  if(process.env.TEMPORARY_RECOVERY_LOCAL_VALIDATOR!=='true'||
     process.env.RPC_URL!==RPC||process.env.DRY_RUN!=='false')
    throw Error('FINALIZED_FAILED_TRANSFER_QA_LOCAL_ONLY')
  // Each Playwright invocation has its own browser context. Establish the
  // real ephemeral user cookie before submitting the authenticated API call.
  await page.goto('/dashboard/sessions')
  const created=await page.request.post('/api/sessions',{data:{
    tokenAddress:mint,tokenName:'RejectedSignatureRecoveryQA',tokenSymbol:'RSQA',
    walletCount:1,strategy:'INCREASE_VOLUME_ONLY',adminKeyMode:'generate',
    solToDistribute:0,poolInfo:null,temporaryRecoveryAccepted:true,
  }})
  expect(created.status(),await created.text()).toBe(201)
  const id=(await created.json()).data.sessionId as string
  const session=sourceAt(id)
  const recovered=Keypair.fromSecretKey(bs58.decode(decrypt(session.wallets[0].privateKey)))
  expect(recovered.publicKey.toBase58()).toBe(session.wallets[0].address)
  await fund(recovered.publicKey.toBase58(),100_000_000)
  const untouched=Keypair.generate().publicKey
  const {blockhash}=await conn.getLatestBlockhash('confirmed')
  // A real signed transaction that the validator executes but REJECTS.
  // This is a custody/finality boundary test, not a manufactured DEX fill.
  const tx=new VersionedTransaction(new TransactionMessage({
    payerKey:recovered.publicKey,recentBlockhash:blockhash,
    instructions:[SystemProgram.transfer({
      fromPubkey:recovered.publicKey,toPubkey:untouched,
      lamports:250_000_000, // definitely above its 0.1 test SOL balance
    })],
  }).compileToV0Message())
  tx.sign([recovered])
  const signature=bs58.encode(Buffer.from(tx.signatures[0]))
  prepareTradeJournal(tx,signature,'swap',id)
  const ack=await conn.sendRawTransaction(tx.serialize(),{
    skipPreflight:true,preflightCommitment:'confirmed',maxRetries:12,
  })
  expect(ack).toBe(signature)
  let lastStatus:any
  await expect.poll(async()=>{
    lastStatus=(await conn.getSignatureStatuses(
      [signature],{searchTransactionHistory:true})).value[0]
    return lastStatus?.confirmationStatus
  },{timeout:70_000,intervals:[500,1000,2000]}).toBe('finalized')
  expect(lastStatus?.err).not.toBeNull()
  expect(await conn.getBalance(untouched,'finalized')).toBe(0)
  const reconciled=await reconcileTradeJournal(conn,id)
  expect(reconciled.failed).toBe(1)
  expect(reconciled.unresolved).toBe(0)
  expect(listTradeJournal(id)[0]).toMatchObject({state:'failed',signature})
  const amountBefore=await conn.getBalance(recovered.publicKey,'finalized')
  expect(amountBefore).toBeGreaterThan(90_000_000)
  ageSession(id)
  const expiry=await page.request.post('/api/internal/session-expiry',{headers:cronHeader})
  expect(expiry.status(),await expiry.text()).toBe(200)
  const payee=new PublicKey(process.env.PLATFORM_RECOVERY_PAYEE_WALLET!)
  const before=await conn.getBalance(payee,'finalized')
  const settled=await autoSweep(page.request)
  expect(settled.walletsFailed).toBe(0)
  expect(settled.walletsSwept).toBeGreaterThanOrEqual(1)
  expect(await conn.getBalance(recovered.publicKey,'finalized')).toBe(0)
  expect(await conn.getBalance(untouched,'finalized')).toBe(0)
  const after=await conn.getBalance(payee,'finalized')
  expect(after-before).toBeGreaterThan(0)
  const repeat=await autoSweep(page.request)
  expect(repeat.walletsSwept).toBe(0)
  expect(repeat.walletsFailed).toBe(0)
  expect(await conn.getBalance(payee,'finalized')).toBe(after)
  write(rejectedProofFile,{payee:payee.toBase58(),before,after,delta:after-before,signature})
  console.log('FINALIZED_REJECTED_TRANSACTION_AUTO_RECOVERY_PASS='+JSON.stringify({
    originalFailedSignature:signature,finalized:true,
    rejectedTransactionRecipientEmpty:true,
    recoveredToCustodyLamports:after-before,repeatedSweepCount:repeat.walletsSwept,
    failedSignatureNotResent:true,mainnetTransactions:0,
  }))
})

test('restarted application reconciles stored finalized signatures without duplicate payments',async({page})=>{
  const saved=JSON.parse(fs.readFileSync(proofFile,'utf8'))
  const result=await autoSweep(page.request)
  expect(result.walletsSwept).toBe(0)
  expect(result.walletsFailed).toBe(0)
  const rejected=fs.existsSync(rejectedProofFile)
    ?JSON.parse(fs.readFileSync(rejectedProofFile,'utf8')):null
  if(rejected){
    expect(rejected.payee).toBe(saved.payee)
    expect(rejected.before).toBe(saved.payeeBalance)
    expect(rejected.after).toBe(saved.payeeBalance+rejected.delta)
    expect(rejected.delta).toBeGreaterThan(0)
  }
  const expectedPayeeBalance=rejected?.after??saved.payeeBalance
  expect(await conn.getBalance(new PublicKey(saved.payee),'finalized')).toBe(expectedPayeeBalance)
  expect(await conn.getBalance(new PublicKey(saved.imported),'finalized')).toBe(saved.importedBalance)
  const owner=await page.request.get('/api/admin/wallets?userId='+saved.userId,{headers:ownerHeader})
  expect(owner.status(),await owner.text()).toBe(200)
  const rows=(await owner.json()).data
  for(const address of saved.addresses){
    expect(await conn.getBalance(new PublicKey(address),'finalized')).toBe(0)
    const row=rows.find((r:any)=>r.publicKey===address)
    expect(row?.automaticRecoveryReceipt?.signature).toBe(saved.receipts[address])
  }
  console.log('REAL_AUTO_RECOVERY_RESTART_NO_DUPLICATE_PASS='+JSON.stringify({
    recoveredWallets:saved.addresses.length,payeeBalanceUnchangedAfterRestart:true,
    additionalRejectedSwapRecoveredLamports:rejected?.delta??0,
    finalizedReceiptsStillVisible:true,mainnetTransactions:0,
  }))
})

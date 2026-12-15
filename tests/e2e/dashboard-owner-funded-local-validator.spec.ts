import {test,expect} from '@playwright/test'
import {Connection,Keypair,PublicKey,LAMPORTS_PER_SOL} from '@solana/web3.js'

test.setTimeout(240_000)
const RPC='http://127.0.0.1:8899'
const OWNER='raydiumPump-test-admin-token-12345'
const MINT='So11111111111111111111111111111111111111112'

test('owner browser sweep actually moves test SOL on local validator and shows finalized receipt',async({page})=>{
 const conn=new Connection(RPC,'confirmed')
 await page.addInitScript(()=>localStorage.setItem('rv:recovery-seen','1'))
 await page.goto('/dashboard/sessions')
 const creation=await page.request.post('/api/sessions',{data:{
  tokenAddress:MINT,tokenName:'OwnerFundedValidatorQA',tokenSymbol:'QA',
  walletCount:2,strategy:'INCREASE_VOLUME_ONLY',adminKeyMode:'generate',
  solToDistribute:0,poolInfo:null
 }})
 expect(creation.status(),await creation.text()).toBe(201)
 const sessionId=(await creation.json()).data.sessionId as string
 const detail=await (await page.request.get('/api/sessions/'+sessionId)).json()
 const trading=detail.data.wallets.filter((w:any)=>w.role==='trading')
 expect(trading).toHaveLength(2)
 const from=trading[0].address as string
 const fromKey=new PublicKey(from)
 const destination=Keypair.generate().publicKey
 const deposit=await conn.requestAirdrop(fromKey,400_000_000)
 await expect.poll(async()=>{
  const status=(await conn.getSignatureStatuses([deposit],{searchTransactionHistory:true})).value[0]
  return status?.confirmationStatus==='finalized'&&!status.err
 },{timeout:60_000}).toBe(true)
 expect(await conn.getBalance(fromKey,'finalized')).toBe(400_000_000)
 const cookie=(await page.context().cookies()).find(c=>c.name==='uid')?.value||''
 const uid=/^v1\.([0-9a-f]{32})\./.exec(cookie)?.[1]
 expect(uid).toBeTruthy()
 await page.goto('/test-admin-console-path')
 await page.locator('input[type=password]').fill(OWNER)
 await page.getByRole('button',{name:'Enter'}).click()
 await page.getByRole('button',{name:new RegExp(uid!.slice(0,20))}).click()
 const select=page.locator('select').first()
 await expect(select.locator('option[value="'+sessionId+'"]')).toHaveCount(1,{timeout:25_000})
 await select.selectOption(sessionId)
 const row=page.locator('tr').filter({has:page.locator(
  'a[href="https://solscan.io/account/'+from+'"]'
 )})
 await expect(row).toBeVisible({timeout:30_000})
 await expect(row).toContainText('0.400000')
 await row.locator('input[type=checkbox]').check()
 await page.getByPlaceholder('Destination Solana address').fill(destination.toBase58())
 page.once('dialog',dialog=>void dialog.accept())
 const [response]=await Promise.all([
  page.waitForResponse(r=>r.url().endsWith('/api/admin/sweep')&&r.request().method()==='POST',{timeout:150_000}),
  page.getByRole('button',{name:'Sweep SOL'}).click()
 ])
 const payload=response.request().postDataJSON()
 expect(payload.sessionId).toBe(sessionId)
 expect(payload.userId).toBe(uid)
 expect(payload.publicKeys).toEqual([from])
 expect(response.status(),await response.text()).toBe(200)
 const result=await response.json()
 expect(result.ok).toBe(true)
 expect(result.data.walletsSwept).toBe(1)
 expect(result.data.txCount).toBe(1)
 expect(result.data.txs).toHaveLength(1)
 const signature=result.data.txs[0] as string
 const receipt=(await conn.getSignatureStatuses([signature],{searchTransactionHistory:true})).value[0]
 expect(receipt?.confirmationStatus).toBe('finalized')
 expect(receipt?.err).toBeNull()
 const recovered=await conn.getBalance(destination,'finalized')
 expect(recovered).toBeGreaterThan(390_000_000)
 expect(recovered).toBeLessThan(400_000_000)
 expect(await conn.getBalance(fromKey,'finalized')).toBe(0)
 await expect(page.getByText(/Swept 0\./)).toBeVisible({timeout:15_000})
 console.log('REAL_OWNER_DASHBOARD_FUNDED_LOCAL_PASS='+JSON.stringify({
  source:from,sessionId,recoveredLamports:recovered,signature,
  finalized:true,sourceEmpty:true,mainnetTransactions:0
 }))
})

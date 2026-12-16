import {test,expect} from '@playwright/test';
import {
  Keypair,PublicKey,TransactionInstruction,TransactionMessage,VersionedTransaction,
} from '@solana/web3.js';
import bs58 from 'bs58';

const mint='J8xJDFv4WL4JaFqWqiEwmE5NY44mYcCH7ZxjxmeJJXbU';
const JUP='JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4';
const SOL='So11111111111111111111111111111111111111112';
const keypair=Keypair.generate();
const wallet=keypair.publicKey.toBase58();
function order(){
  const tx=new VersionedTransaction(new TransactionMessage({
    payerKey:keypair.publicKey,
    recentBlockhash:Keypair.generate().publicKey.toBase58(),
    instructions:[new TransactionInstruction({
      programId:new PublicKey(JUP),
      keys:[{pubkey:keypair.publicKey,isSigner:true,isWritable:true}],
      data:Buffer.from([1,2,3]),
    })],
  }).compileToV0Message());
  return {
    source:'jupiter-v2-unexecuted-order',inputMint:SOL,outputMint:mint,
    taker:wallet,inputAmountBaseUnits:'1000000',
    expectedOutputAmountBaseUnits:'2000000',
    quotedFeeBps:10,router:'metis',requestId:'e2e-test-order',
    transactionBase64:Buffer.from(tx.serialize()).toString('base64'),
    transactionBytes:tx.serialize().length,
    messageVersion:'v0',feePayer:wallet,requiredSigners:[wallet],
    lastValidBlockHeight:9999999,expiresAt:null,
    fetchedAt:new Date().toISOString(),readyForAutomaticExecution:false,
    signed:false,broadcast:false,
  };
}
const quote={
  tokenMint:mint,direction:'buy',amount:'0.001',
  inputMint:SOL,outputMint:mint,
  inputAmountBaseUnits:'1000000',estimatedOutputAmountBaseUnits:'2000000',
  estimatedOutput:'2',estimatedSymbol:'tokens',tokenDecimals:6,
  tokenProgram:'SPL Token',
  route:{label:'Automatic',engine:'metis',venues:['Meteora DLMM']},
  feeBps:10,priceImpactPct:'0.01',
  fetchedAt:new Date().toISOString(),
  expiresAt:new Date(Date.now()+600000).toISOString(),
  executionEnabled:false,estimateOnly:true,
};
async function injectedWallet(page:any){
  // The dashboard intentionally presents a first-visit recovery-code modal.
  // Simulate a returning user who already saved that code, rather than
  // bypassing production modal behaviour or forcing clicks through overlays.
  await page.addInitScript(()=>{
    window.localStorage.setItem('rv:recovery-seen','1');
  });
  await page.exposeFunction('__testSignVersionedTx',(data:number[])=>{
    const tx=VersionedTransaction.deserialize(Uint8Array.from(data));
    tx.sign([keypair]);
    return Array.from(tx.serialize());
  });
  await page.addInitScript(({wallet})=>{
    const pub={toString:()=>wallet,toBase58:()=>wallet};
    (window as any).solana={
      publicKey:pub,
      connect:async()=>({publicKey:pub}),
      signTransaction:async(unsigned:any)=>{
        const bytes=Array.from(unsigned.serialize()) as number[];
        const signed=await (window as any).__testSignVersionedTx(bytes) as number[];
        // Only the wallet's public interface is mocked. The test harness
        // produces a genuine Ed25519 signature on the original v0 message.
        return {signatures:[Uint8Array.from(signed.slice(1,65))],
          serialize:()=>Uint8Array.from(signed)};
      },
    };
  },{wallet});
}
async function stubQuote(page:any,enabled=true){
  await page.route('**/api/spot/capabilities',route=>route.fulfill({
    status:200,contentType:'application/json',
    body:JSON.stringify({ok:true,enabled,network:'mainnet-beta',supportedRouters:['metis']}),
  }));
  await page.route('**/api/spot/quote?*',route=>route.fulfill({
    status:200,contentType:'application/json',
    body:JSON.stringify({ok:true,data:quote}),
  }));
}
test('injected wallet signs exact Jupiter order and browser shows finalized receipt',async({page})=>{
  await injectedWallet(page);await stubQuote(page);
  const generated=order();
  let orderCalls=0,executeCalls=0;
  await page.route('**/api/spot/order',route=>{
    const body=route.request().postDataJSON();
    expect(body).toMatchObject({tokenMint:mint,direction:'buy',amount:'0.001',taker:wallet,
      displayedOutputBaseUnits:'2000000',
      displayedQuoteExpiresAt:expect.any(String)});
    orderCalls++;
    return route.fulfill({status:200,contentType:'application/json',
      body:JSON.stringify({ok:true,data:{
        order:generated,permit:'e2e-permit',direction:'buy',
        minOutputBaseUnits:'1800000',
      }})});
  });
  await page.route('**/api/spot/execute',route=>{
    executeCalls++;
    const request=route.request().postDataJSON();
    expect(request.order.requestId).toBe(generated.requestId);
    const signed=VersionedTransaction.deserialize(Buffer.from(request.signedTransactionBase64,'base64'));
    const unsigned=VersionedTransaction.deserialize(Buffer.from(generated.transactionBase64,'base64'));
    expect(Buffer.from(signed.message.serialize()).equals(Buffer.from(unsigned.message.serialize()))).toBe(true);
    expect(signed.message.staticAccountKeys[0].toBase58()).toBe(wallet);
    expect(signed.signatures[0].every((n:number)=>n===0)).toBe(false);
    const signature=bs58.encode(signed.signatures[0]);
    return route.fulfill({status:200,contentType:'application/json',
      body:JSON.stringify({ok:true,data:{signature,state:'finalized-verified',
        reason:'EXACT_MESSAGE_AND_BALANCES_RECONCILED',
        finalizedSlot:1234567,verifiedExactPreparedMessage:true,
        tokenDeltaBaseUnits:'2000000',netSolDebitLamports:'1005000',
        networkFeeLamports:'5000',
        explorerUrl:'https://solscan.io/tx/'+signature,safeToResubmit:false}})});
  });
  await page.route('**/api/spot/status',route=>route.fulfill({
    status:200,contentType:'application/json',
    body:JSON.stringify({ok:true,data:{signature:'pending',state:'pending-or-unknown',
      reason:'SIGNATURE_NOT_FINALIZED',explorerUrl:null,safeToResubmit:false}}),
  }));
  await page.goto('/dashboard/spot');
  await page.locator('#spot-mint').fill(mint);
  await expect(page.getByText('Estimated tokens received')).toBeVisible();
  await expect(page.getByText('Connect Solana wallet')).toBeVisible();
  await page.getByRole('button',{name:'Connect Solana wallet'}).click();
  await expect(page.getByText('Connected wallet')).toBeVisible();
  await page.getByRole('button',{name:'Buy with automatic routing'}).click();
  try {
    await expect(page.getByText('Swap finalized and verified')).toBeVisible({timeout:15000});
  } catch(error) {
    // Print only fake-wallet test UI state; no credentials or secret values.
    console.log('PHASE1_BROWSER_DIAGNOSTICS',JSON.stringify({
      orderCalls,executeCalls,
      alerts:await page.locator('[role="alert"]').allTextContents(),
      statuses:await page.locator('[role="status"]').allTextContents(),
    }));
    throw error;
  }
  await expect(page.getByText('Verified on Solana · Slot 1234567')).toBeVisible();
  await expect(page.getByText('SOL balance change: −0.001005 SOL')).toBeVisible();
  await expect(page.getByText('Token balance change: 2 tokens')).toBeVisible();
  expect(orderCalls).toBe(1);expect(executeCalls).toBe(1);
  await expect(page.getByRole('link',{name:/View transaction/})).toHaveAttribute(
    'rel','noopener noreferrer');
});
test('disabled deployment cannot initiate wallet signing or execution',async({page})=>{
  await injectedWallet(page);await stubQuote(page,false);
  let sent=0;
  await page.route('**/api/spot/execute',route=>{sent++;return route.abort()});
  await page.goto('/dashboard/spot');
  await page.locator('#spot-mint').fill(mint);
  await expect(page.getByText('Swap execution is not enabled on this deployment.')).toBeVisible();
  await expect(page.getByRole('button',{name:'Buy with automatic routing'})).toHaveCount(0);
  expect(sent).toBe(0);
});
test('ambiguous execute response retains original signature and prohibits auto-retry',async({page})=>{
  await injectedWallet(page);await stubQuote(page);
  const generated=order();
  await page.route('**/api/spot/order',route=>route.fulfill({
    status:200,contentType:'application/json',
    body:JSON.stringify({ok:true,data:{order:generated,permit:'e2e-permit',
      direction:'buy',minOutputBaseUnits:'1800000'}}),
  }));
  let posted=0;
  await page.route('**/api/spot/execute',route=>{
    posted++;
    return route.fulfill({status:504,contentType:'application/json',
      body:JSON.stringify({ok:false,error:'Execution outcome unknown.'})});
  });
  await page.route('**/api/spot/status',route=>route.fulfill({
    status:200,contentType:'application/json',
    body:JSON.stringify({ok:true,data:{signature:'pending',state:'pending-or-unknown',
      reason:'SIGNATURE_NOT_FINALIZED',explorerUrl:null,safeToResubmit:false}}),
  }));
  await page.goto('/dashboard/spot');
  await page.locator('#spot-mint').fill(mint);
  await page.getByRole('button',{name:'Connect Solana wallet'}).click();
  await page.getByRole('button',{name:'Buy with automatic routing'}).click();
  await expect(page.getByText(/Check the original signature before trading again/))
    .toBeVisible({timeout:15000});
  await expect(page.getByRole('button',{name:'Settlement check required'})).toBeDisabled();
  const durable=await page.evaluate(
    ()=>window.localStorage.getItem('standalone-jupiter-pending-v2'));
  expect(durable).toBeTruthy();
  const pending=JSON.parse(durable!);
  expect(pending.wallet).toBe(wallet);
  expect(pending.signature).toMatch(/^[1-9A-HJ-NP-Za-km-z]{80,90}$/);
  expect(posted).toBe(1);
  // Simulate closing/reopening the browser tab. localStorage survives, but
  // component React state, pending fetches, and the wallet connection do not.
  await page.reload();
  await expect(page.getByText('Transaction outcome is not yet verified'))
    .toBeVisible({timeout:15000});
  await expect(page.getByRole('button',{name:/Check settlement again|Check original transaction status/}))
    .toBeVisible();
  expect(posted).toBe(1); // No second /execute request after recovery.
});

test('definitively rejected stale signed order clears the pending state without a trade',async({page})=>{
  await injectedWallet(page);await stubQuote(page);
  const prepared=order();
  let posts=0;
  await page.route('**/api/spot/order',route=>route.fulfill({
    status:200,contentType:'application/json',
    body:JSON.stringify({ok:true,data:{order:prepared,permit:'e2e-permit',
      direction:'buy',minOutputBaseUnits:'1800000'}}),
  }));
  await page.route('**/api/spot/execute',route=>{
    posts++;
    return route.fulfill({status:400,contentType:'application/json',
      body:JSON.stringify({ok:false,
        error:'The order is expired, altered, or not approved for execution. Refresh your quote.'})});
  });
  await page.goto('/dashboard/spot');
  await page.locator('#spot-mint').fill(mint);
  await page.getByRole('button',{name:'Connect Solana wallet'}).click();
  await page.getByRole('button',{name:'Buy with automatic routing'}).click();
  await expect(page.getByText('This order was rejected before submission. Refresh the quote to trade again.'))
    .toBeVisible({timeout:15000});
  await expect(page.getByRole('button',{name:'Buy with automatic routing'})).toBeEnabled();
  expect(await page.evaluate(
    ()=>localStorage.getItem('standalone-jupiter-pending-v2'))).toBeNull();
  expect(posts).toBe(1);
});

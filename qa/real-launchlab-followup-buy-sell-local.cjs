'use strict';
// Genuine LaunchLab InitializeV2 + creator purchase + atomic platform fee,
// on validator cloned from authentic mainnet LaunchLab BPF and SOL config.
const path=require('node:path'),crypto=require('node:crypto'),fs=require('node:fs'),os=require('node:os'),{createRequire}=require('node:module');
const root=process.cwd(),req=createRequire(path.join(root,'src/package.json'));
const {Connection,Keypair,LAMPORTS_PER_SOL}=req('@solana/web3.js');
const {getAssociatedTokenAddressSync,TOKEN_PROGRAM_ID,getAccount}=req('@solana/spl-token');
const bs58=req('bs58');
const rpc=process.env.LOCAL_RPC_URL||'';
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(rpc)||process.env.DRY_RUN!=='false'||
process.env.JITO_ENABLED!=='false')throw Error('ONLY_LOCAL_VALIDATOR_WITH_REAL_BPF_ALLOWED');
const conn=new Connection(rpc,'confirmed');
process.env.NODE_ENV='test';
const scratch=fs.mkdtempSync(path.join(os.homedir(),'launchlab-direct-unified-'))
process.env.SESSION_DIR=path.join(scratch,'sessions')
process.env.RECOVERY_DIR=path.join(scratch,'recovery')
process.env.TRADE_JOURNAL_DIR=path.join(scratch,'trade')
process.env.CUSTODY_JOURNAL_DIR=path.join(scratch,'custody')
process.env.SPOT_TRADE_FEE_JOURNAL_DIR=path.join(scratch,'fees')
process.env.LAP_TRADE_FEE_JOURNAL_DIR=path.join(scratch,'lap')
process.env.JUPITER_SPOT_PERSISTENT_JOURNAL_DIR=path.join(scratch,'forward')
process.env.RPC_URL=rpc
process.env.TS_NODE_PROJECT=path.join(root,'src/tsconfig.json');
req('ts-node/register/transpile-only');
const {buildLaunchLabInitializeV2WithAtomicFee,VERIFIED_LAUNCHLAB_MAINNET_PROGRAM}=require(path.join(root,'src/launch/verifiedBondingCurveBuilders.ts'));
const {verifyFinalizedAtomicLaunchFee}=require(path.join(root,'lib/launch-atomic-fee-receipt.ts'));
const assert=(yes,why)=>{if(!yes)throw Error(why)};
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function finalized(signature,timeout=75000){
 const limit=Date.now()+timeout;
 while(Date.now()<limit){
  const r=await conn.getSignatureStatus(signature,{searchTransactionHistory:true});
  if(r.value?.err)throw Error('LAUNCHLAB_CHAIN_REJECTED_'+JSON.stringify(r.value.err));
  if(r.value?.confirmationStatus==='finalized')return r.value;
  await pause(500);
 }
 throw Error('LAUNCHLAB_RECEIPT_NOT_FINALIZED_'+signature);
}
async function main(){
 const owner=Keypair.generate(),payee=Keypair.generate(),mint=Keypair.generate();
 await finalized(await conn.requestAirdrop(owner.publicKey,10*LAMPORTS_PER_SOL));
 const configId='6s1xP3hpbAfFoNtUNF8mfHsjr2Bd97JxFJRWLbL6aHuX';
 const config=await conn.getAccountInfo(new (req('@solana/web3.js').PublicKey)(configId),'confirmed');
 assert(config?.owner.toBase58()===VERIFIED_LAUNCHLAB_MAINNET_PROGRAM,
  'LAUNCHLAB_REAL_SOL_CONFIG_NOT_CLONED');
 const created=await buildLaunchLabInitializeV2WithAtomicFee({
  owner,mint,connection:conn,metadata:{
   name:'Unfunded Validator LaunchLab',symbol:'UVLL',
   uri:'https://example.org/validator-token.json'
  },
  fee:{recipient:payee.publicKey,lamports:90_000_000},
  creatorBuyLamports:15_000_000,decimals:6,
 });
 assert(created.transaction.serialize().length<=1232,'LAUNCHLAB_SIGNED_PACKET_TOO_LARGE');
 const signed=bs58.encode(Buffer.from(created.transaction.signatures[0]));
 const returned=await conn.sendRawTransaction(created.transaction.serialize(),{
  skipPreflight:false,preflightCommitment:'confirmed',maxRetries:12
 });
 assert(returned===signed,'LAUNCHLAB_SIGNATURE_ACK_MISMATCH');
 const receipt=await finalized(signed);
 const poolAcc=await conn.getAccountInfo(created.poolId,'finalized');
 assert(poolAcc?.owner.toBase58()===VERIFIED_LAUNCHLAB_MAINNET_PROGRAM,
   'LAUNCHLAB_INITIALIZE_V2_NOT_ONCHAIN');
 const mintAcc=await conn.getAccountInfo(mint.publicKey,'finalized');
 assert(mintAcc?.owner.equals(TOKEN_PROGRAM_ID),'LAUNCHLAB_MINT_NOT_CREATED');
 const fee=await verifyFinalizedAtomicLaunchFee(conn,signed,owner.publicKey.toBase58(),payee.publicKey.toBase58(),90_000_000);
 assert(fee.proven,'LAUNCHLAB_ATOMIC_LAUNCH_FEE_NOT_PROVEN');
 const payeeFinal=await conn.getBalance(payee.publicKey,'finalized');
 assert(payeeFinal===90_000_000,'LAUNCHLAB_PAYEE_BALANCE_WRONG');
 const ata=getAssociatedTokenAddressSync(mint.publicKey,owner.publicKey);
 const tokens=(await getAccount(conn,ata,'finalized')).amount;
 assert(tokens>0n,'LAUNCHLAB_CREATOR_INITIAL_PURCHASE_NOT_EXECUTED');

 // The real LaunchLab bonding-curve pool now exists. Execute a SEPARATE
 // unsigned-built, locally signed and finalized SDK buy/sell pair. No
 // additional launch, no fake swap response, no public API price mocking.
 const {Raydium,TxVersion,PlatformConfig,LAUNCHPAD_PROGRAM}=req('@raydium-io/raydium-sdk-v2');
 const {NATIVE_MINT}=req('@solana/spl-token');
 const BN=req('bn.js');
 const child=Keypair.generate();
 await finalized(await conn.requestAirdrop(child.publicKey,1*LAMPORTS_PER_SOL));
 const sdk=await Raydium.load({
   owner:child,connection:conn,cluster:'mainnet',
   disableFeatureCheck:true,disableLoadToken:true,
   blockhashCommitment:'confirmed'
 });
 const poolInfo=await sdk.launchpad.getRpcPoolInfo({poolId:created.poolId});
 assert(poolInfo?.mintA?.equals?.(mint.publicKey)||
   poolInfo?.mintA?.toBase58?.()===mint.publicKey.toBase58()||
   poolInfo?.mintA?.toString?.()===mint.publicKey.toBase58(),
   'REAL_LAUNCHLAB_POOL_MINT_MISMATCH');
 const platformAcc=await conn.getAccountInfo(poolInfo.platformId,'confirmed');
 assert(platformAcc?.owner.toBase58()===VERIFIED_LAUNCHLAB_MAINNET_PROGRAM,
   'REAL_LAUNCHLAB_PLATFORM_ACCOUNT_WRONG_OWNER');
 const platform=PlatformConfig.decode(platformAcc.data);
 const buyParams={
   programId:LAUNCHPAD_PROGRAM,mintA:mint.publicKey,
   mintAProgram:TOKEN_PROGRAM_ID,poolInfo,
   mintB:NATIVE_MINT,configInfo:poolInfo.configInfo,
   platformFeeRate:platform.feeRate,
   txVersion:TxVersion.V0,slippage:new BN(100),
   buyAmount:new BN(10_000_000)
 };
 const buyBuilt=await sdk.launchpad.buyToken(buyParams);
 const btx=buyBuilt.transaction;
 assert(btx?.serialize&&btx.message.staticAccountKeys[0].equals(child.publicKey),
   'REAL_LAUNCHLAB_FOLLOWUP_BUY_WRONG_SIGNER');
 btx.sign([child]);
 const buyId=bs58.encode(Buffer.from(btx.signatures[0]));
 const back=await conn.sendRawTransaction(btx.serialize(),{
   skipPreflight:false,preflightCommitment:'confirmed',maxRetries:12
 });
 assert(back===buyId,'REAL_LAUNCHLAB_FOLLOWUP_BUY_SIGNATURE_MISMATCH');
 const bReceipt=await finalized(buyId);
 const childAta=getAssociatedTokenAddressSync(mint.publicKey,child.publicKey);
 const childBought=(await getAccount(conn,childAta,'finalized')).amount;
 assert(childBought>0n,'REAL_LAUNCHLAB_FOLLOWUP_BUY_NO_TOKENS');
 await sdk.account.fetchWalletTokenAccounts({forceUpdate:true});
 const freshPool=await sdk.launchpad.getRpcPoolInfo({poolId:created.poolId});
 const sellBuilt=await sdk.launchpad.sellToken({
   programId:LAUNCHPAD_PROGRAM,mintA:mint.publicKey,
   mintAProgram:TOKEN_PROGRAM_ID,mintB:NATIVE_MINT,
   poolInfo:freshPool,configInfo:freshPool.configInfo,
   platformFeeRate:platform.feeRate,txVersion:TxVersion.V0,
   slippage:new BN(100),sellAmount:new BN(childBought.toString())
 });
 const stx=sellBuilt.transaction;
 assert(stx?.serialize&&stx.message.staticAccountKeys[0].equals(child.publicKey),
   'REAL_LAUNCHLAB_FOLLOWUP_SELL_WRONG_SIGNER');
 stx.sign([child]);
 const sellId=bs58.encode(Buffer.from(stx.signatures[0]));
 const ack=await conn.sendRawTransaction(stx.serialize(),{
   skipPreflight:false,preflightCommitment:'confirmed',maxRetries:12
 });
 assert(ack===sellId,'REAL_LAUNCHLAB_FOLLOWUP_SELL_SIGNATURE_MISMATCH');
 const sReceipt=await finalized(sellId);
 const remaining=(await getAccount(conn,childAta,'finalized')).amount;
 assert(remaining===0n,'REAL_LAUNCHLAB_FOLLOWUP_SELL_LEFT_TOKENS');
 assert(await conn.getBalance(payee.publicKey,'finalized')===90_000_000,
   'REAL_LAUNCHLAB_UNEXPECTED_EXTRA_LAUNCH_FEE');
  // All funds, transactions and platform-fee receipts below execute on
  // the REAL cloned LaunchLab BPF, not mocks. The quote-unavailable fixture
  // represents a newly created private validator mint absent from Jupiter.
  const {swapConfig}=require(path.join(root,'src/swapConfig.ts'));
  swapConfig.RPC_URL=rpc
  swapConfig.DRY_RUN=false
  swapConfig.PLATFORM_FEE_WALLET=payee.publicKey.toBase58()
  const {executeApprovedUnifiedSpotOrder}=require(path.join(root,'src/unifiedSpotRouter.ts'));
  const routerDeps={
    prepareForward:async()=>{throw Error('FORWARD_SPOT_NO_ELIGIBLE_EXECUTABLE_ROUTE: local-only mint not indexed')},
  }
  const journalId='LaunchLabUnifiedLocalAcceptance'
  const approve={approvedFeeBps:50,sessionId:journalId,settlementMode:'immediate'}
  const directBuy=await executeApprovedUnifiedSpotOrder({
    owner:child.publicKey.toBase58(),tokenMint:mint.publicKey.toBase58(),
    direction:'buy',inputAmountBaseUnits:'20000000',tokenDecimals:6,
  },child,conn,approve,routerDeps,'standard')
  assert(directBuy.plan.kind==='direct-fallback'&&
    directBuy.plan.selectedVenue==='launchlab-curve'&&
    directBuy.platformFee.rateBps===50&&
    !!directBuy.platformFee.signature,
    'UNIFIED_LAUNCHLAB_REAL_DIRECT_BUY_NOT_SETTLED')
  await finalized(directBuy.receipt.signature)
  await finalized(directBuy.platformFee.signature)
  const afterDirectBuy=(await getAccount(conn,childAta,'finalized')).amount
  assert(afterDirectBuy>0n,'UNIFIED_LAUNCHLAB_REAL_BUY_UNDELIVERED')
  const directSell=await executeApprovedUnifiedSpotOrder({
    owner:child.publicKey.toBase58(),tokenMint:mint.publicKey.toBase58(),
    direction:'sell',inputAmountBaseUnits:afterDirectBuy.toString(),tokenDecimals:6,
  },child,conn,approve,routerDeps,'standard')
  assert(directSell.plan.kind==='direct-fallback'&&
    directSell.plan.selectedVenue==='launchlab-curve'&&
    directSell.platformFee.rateBps===50&&
    !!directSell.platformFee.signature,
    'UNIFIED_LAUNCHLAB_REAL_DIRECT_SELL_NOT_SETTLED')
  await finalized(directSell.receipt.signature)
  await finalized(directSell.platformFee.signature)
  const afterDirectSell=(await getAccount(conn,childAta,'finalized')).amount
  assert(afterDirectSell===0n,'UNIFIED_LAUNCHLAB_REAL_SELL_LEFT_TOKEN_BALANCE')
  const totalFeePaid=await conn.getBalance(payee.publicKey,'finalized')
  assert(totalFeePaid>90_000_000,'UNIFIED_LAUNCHLAB_50BPS_FEES_NOT_RECEIVED')
  // Additional REAL BPF acceptance of the EXACT signed LaunchLab packets
  // now supplied to Jito. The sender below is intentionally the local
  // validator: this proves the signed DEX instructions and finalized balances,
  // NOT a real Block Engine landing or cross-transaction atomicity.
  process.env.BOT_SESSION_POOL_TYPE='LaunchLab'
  process.env.TOKEN_ADDRESS=mint.publicKey.toBase58()
  const {prepareUnifiedSpotPlan}=require(path.join(root,'src/unifiedSpotRouter.ts'))
  const {signLaunchLabJitoTrade,finalizeLaunchLabJitoTrade}=
    require(path.join(root,'src/launch/launchLabJitoTrade.ts'))
  const originalBuy={
    owner:child.publicKey.toBase58(),tokenMint:mint.publicKey.toBase58(),
    direction:'buy',inputAmountBaseUnits:'10000000',tokenDecimals:9,
  }
  const jitoPlan=await prepareUnifiedSpotPlan(originalBuy,conn,{},'jito',owner.publicKey)
  assert(jitoPlan.kind==='jito-direct'&&
    jitoPlan.selectedVenue==='launchlab-curve',
    'LAUNCHLAB_REAL_JITO_LAUNCHPAD_QUOTE_REQUIRES_JUPITER')
  const readyBuy=await signLaunchLabJitoTrade(jitoPlan.direct,child,conn)
  assert(readyBuy.transaction.signatures[0].some(b=>b!==0),
    'LAUNCHLAB_REAL_JITO_CURVE_BUY_UNSIGNED')
  const jitoBuyAck=await conn.sendRawTransaction(readyBuy.transaction.serialize(),{
    skipPreflight:false,preflightCommitment:'confirmed',maxRetries:12,
  })
  assert(jitoBuyAck===readyBuy.signature,'LAUNCHLAB_REAL_JITO_CURVE_BUY_SIGNATURE_MISMATCH')
  await finalized(readyBuy.signature)
  const jitoBuyReceipt=await finalizeLaunchLabJitoTrade(readyBuy,conn)
  assert(jitoBuyReceipt.tokenDeltaBaseUnits!=='0',
    'LAUNCHLAB_REAL_JITO_CURVE_BUY_NOT_DELIVERED')
  const jitoTokens=(await getAccount(conn,childAta,'finalized')).amount
  assert(jitoTokens>0n,'LAUNCHLAB_REAL_JITO_CURVE_BUY_TOKENS_MISSING')
  const originalSell={
    owner:child.publicKey.toBase58(),tokenMint:mint.publicKey.toBase58(),
    direction:'sell',inputAmountBaseUnits:jitoTokens.toString(),tokenDecimals:6,
  }
  const jitoSellPlan=await prepareUnifiedSpotPlan(originalSell,conn,{},'jito',owner.publicKey)
  assert(jitoSellPlan.kind==='jito-direct'&&
    jitoSellPlan.selectedVenue==='launchlab-curve',
    'LAUNCHLAB_REAL_JITO_CURVE_SELL_ROUTE_MISSING')
  const readySell=await signLaunchLabJitoTrade(jitoSellPlan.direct,child,conn)
  const jitoSellAck=await conn.sendRawTransaction(readySell.transaction.serialize(),{
    skipPreflight:false,preflightCommitment:'confirmed',maxRetries:12,
  })
  assert(jitoSellAck===readySell.signature,'LAUNCHLAB_REAL_JITO_CURVE_SELL_SIGNATURE_MISMATCH')
  await finalized(readySell.signature)
  const jitoSellReceipt=await finalizeLaunchLabJitoTrade(readySell,conn)
  assert(BigInt(jitoSellReceipt.tokenDeltaBaseUnits)<0n&&
    (await getAccount(conn,childAta,'finalized')).amount===0n,
    'LAUNCHLAB_REAL_JITO_CURVE_SELL_NOT_RECOVERED')
  console.log('REAL_LAUNCHLAB_JITO_READY_SIGNED_BUY_SELL_LOCAL_BPF_PASS='+JSON.stringify({
    venue:jitoPlan.selectedVenue,originalSignedBuy:readyBuy.signature,
    originalSignedSell:readySell.signature,buySlot:jitoBuyReceipt.slot,
    sellSlot:jitoSellReceipt.slot,afterSellRawTokens:'0',
    directLocalDeliveryForBpf:true,realJitoBlockEngineLandingNotClaimed:true,
    mainnetSolSpent:0,
  }))

  console.log('REAL_LAUNCHLAB_UNIFIED_SPOT_BUY_SELL_AND_FEES_LOCAL_BPF_PASS='+JSON.stringify({
    venue:directBuy.plan.selectedVenue,
    buySignature:directBuy.receipt.signature,buyFeeSignature:directBuy.platformFee.signature,
    sellSignature:directSell.receipt.signature,sellFeeSignature:directSell.platformFee.signature,
    tokensRecovered:afterDirectSell.toString(),platformBalanceLamports:totalFeePaid,
    originalLaunchFeeLamports:90_000_000,mainnetSolSpent:0,
  }))
 console.log('REAL_LAUNCHLAB_FOLLOWUP_BUY_SELL_LOCAL_BPF_PASS='+JSON.stringify({
   pool:created.poolId.toBase58(),mint:mint.publicKey.toBase58(),
   child:child.publicKey.toBase58(),launchSignature:signed,
   buySignature:buyId,buySlot:bReceipt.slot,boughtBaseUnits:childBought.toString(),
   sellSignature:sellId,sellSlot:sReceipt.slot,
   tokensAfterSell:remaining.toString(),
   originalLaunchFeeLamports:payeeFinal,mainnetSolSpent:0,
   backgroundWorkerNotVerified:true
 }));

 console.log('REAL_LAUNCHLAB_CREATOR_BUY_ATOMIC_FEE_LOCAL_BPF_PASS='+JSON.stringify({
  program:VERIFIED_LAUNCHLAB_MAINNET_PROGRAM,
  pool:created.poolId.toBase58(),mint:mint.publicKey.toBase58(),
  signature:signed,slot:receipt.slot,creatorTokens:tokens.toString(),
  creatorBuyLamports:15_000_000,platformFeeLamports:payeeFinal,
  mainnetSolSpent:0,backgroundWorkerNotVerified:true,
 }));
}
main().catch(e=>{console.error('LAUNCHLAB_REAL_BPF_FAILURE='+String(e?.stack||e).slice(0,8000));process.exitCode=1});

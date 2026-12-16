'use strict';
// Full existing-session lifecycle, real local Solana RPC and mainnet Raydium
// BPF clone. Only public-market discovery for a private mint is instrumented.
// No fake trades, receipts, fee payments, or wallet balances.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),
  crypto=require('node:crypto'),childProcess=require('node:child_process');
const {createRequire}=require('node:module');
const root=process.cwd(),req=createRequire(path.join(root,'src/package.json'));
const rpc=process.env.LOCAL_RPC_URL;
if(!/^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/.test(rpc||'')||
   process.env.JITO_ENABLED!=='false'||process.env.DRY_RUN!=='false'||
   !process.env.SOURCE_RPC_URL)
  throw Error('SESSION_WORKER_QA_ONLY_REAL_LOCAL_VALIDATOR');
const {Connection,Keypair,PublicKey,VersionedTransaction,LAMPORTS_PER_SOL}=req('@solana/web3.js');
const {createMint,createAssociatedTokenAccount,mintTo}=req('@solana/spl-token');
const bs58=req('bs58');
const conn=new Connection(rpc,'confirmed');
const admin=Keypair.generate(),payee=Keypair.generate();
const assert=(x,msg)=>{if(!x)throw Error(msg)};
const base=fs.mkdtempSync(path.join(os.homedir(),'actual-amm-v4-session-'));
process.env.NODE_ENV='test'; // local test filesystem; production mount tested separately
process.env.RPC_URL=rpc;
process.env.SESSION_DIR=path.join(base,'sessions');
process.env.RECOVERY_DIR=path.join(base,'recovery');
process.env.TRADE_JOURNAL_DIR=path.join(base,'trade-journal');
process.env.CUSTODY_JOURNAL_DIR=path.join(base,'custody-journal');
process.env.SPOT_TRADE_FEE_JOURNAL_DIR=path.join(base,'spot-journal');
process.env.LAP_TRADE_FEE_JOURNAL_DIR=path.join(base,'lap-journal');
process.env.JUPITER_SPOT_PERSISTENT_JOURNAL_DIR=path.join(base,'forward-wallet-journal');
process.env.USER_SETTINGS_DIR=path.join(base,'users');
process.env.PLATFORM_FEE_WALLET=payee.publicKey.toBase58();
process.env.SESSION_ENCRYPTION_KEY=crypto.randomBytes(32).toString('hex');
process.env.SESSION_AUTH_SECRET=crypto.randomBytes(48).toString('hex');
process.env.TS_NODE_PROJECT=path.join(root,'src/tsconfig.json');
process.env.TRADE_DURATION_MAKER_MS='120000';
process.env.BUY_DURATION_MS='4500';
process.env.SELL_DURATION_MS='14000';
process.env.LOOP_INTERVAL_MS='800';
process.env.LAP_DURATION_JITTER_PERCENT='0';
process.env.DIST_JITTER_PERCENT='0';
process.env.DUST_HOLDER_PERCENT='0';
process.env.minPercentage='5';
process.env.maxPercentage='6';
process.env.minSellPercentage='50';
process.env.maxSellPercentage='75';
req('ts-node/register/transpile-only');
const Module=require('node:module'),resolveOriginal=Module._resolveFilename;
Module._resolveFilename=function(id,parent,isMain,opts){
  return resolveOriginal.call(this,
    id.startsWith('@/')?path.join(root,id.slice(2)):id,
    parent,isMain,opts);
};
const {buildVerifiedAmmV4CreateAndInitialBuys}=require(path.join(root,'src/launch/verifiedAmmV4BundleBuilder.ts'));
const {launchPlatformFeeLamports}=require(path.join(root,'src/launch/launchPricing.ts'));
const {prepareVerifiedLaunchJitoEnvelope,verifySignedVersionedTransaction}=
  require(path.join(root,'src/launch/verifiedJitoLaunchEnvelope.ts'));
const {verifyFinalizedAtomicLaunchFee}=require(path.join(root,'lib/launch-atomic-fee-receipt.ts'));
const {getSessionManager}=require(path.join(root,'lib/session-manager.ts'));
const Wallet=require(path.join(root,'src/wallet.ts')).default;
const {decrypt}=require(path.join(root,'src/sessionEncryption.ts'));
const {distributeSol}=require(path.join(root,'src/utility.ts'));
const {listTradeJournal}=require(path.join(root,'src/tradeJournal.ts'));
const {listCustodyJournal}=require(path.join(root,'src/custodyJournal.ts'));
const {readLapFeePayout,listOutstandingLapFees}=require(path.join(root,'src/lapTradeFeeLedger.ts'));
const {NextRequest}=require('next/server');
const {UID_COOKIE,signUserCookie}=require(path.join(root,'lib/user.ts'));
const userId=crypto.randomBytes(16).toString('hex'),
  cookie=UID_COOKIE+'='+signUserCookie(userId);
const sessionEvents=[];
let startedSession=null;
function pause(ms){return new Promise(r=>setTimeout(r,ms))}
async function waitSignature(sig,ms=65000){
  const deadline=Date.now()+ms;
  while(Date.now()<deadline){
    const {value}=await conn.getSignatureStatus(sig,{searchTransactionHistory:true});
    if(value?.err)throw Error('REAL_BPF_TRANSACTION_FAILED_'+sig+': '+JSON.stringify(value.err));
    if(value?.confirmationStatus==='finalized')return value;
    await pause(500);
  }
  throw Error('REAL_BPF_TRANSACTION_NOT_FINALIZED_'+sig);
}
function apiRequest(url){
  return new NextRequest(url,{method:'POST',
    headers:{'content-type':'application/json',cookie},
    body:'{}'});
}
async function until(test,ms,label){
  const end=Date.now()+ms;
  while(Date.now()<end){
    if(test())return;
    const errors=sessionEvents.filter(x=>x.kind==='error'||
      (x.kind==='status'&&x.data?.status==='error'));
    if(errors.length)throw Error('REAL_SESSION_ERROR_'+label+'_'+
      JSON.stringify(errors.slice(-5)));
    await pause(300);
  }
  throw Error('REAL_SESSION_TIMEOUT_'+label+'_'+JSON.stringify(
    sessionEvents.slice(-12)));
}
async function main(){
  const sig=await conn.requestAirdrop(admin.publicKey,18*LAMPORTS_PER_SOL);
  await waitSignature(sig);
  const mint=await createMint(conn,admin,admin.publicKey,null,6);
  const ata=await createAssociatedTokenAccount(conn,admin,mint,admin.publicKey);
  await mintTo(conn,admin,mint,ata,admin,100000000000n);
  const initialBuyers=[Keypair.generate(),Keypair.generate()];
  const launchFeeLamports=launchPlatformFeeLamports('raydium-amm-v4',initialBuyers.length);
  assert(launchFeeLamports===180_000_000,'AMM_V4_PRODUCTION_PLATFORM_FEE_POLICY_CHANGED');
  const created=await buildVerifiedAmmV4CreateAndInitialBuys({
    connection:conn,owner:admin,baseMint:mint,baseDecimals:6,
    baseLiquidityUnits:20_000_000_000n,quoteLiquidityLamports:1_000_000_000n,
    marketId:Keypair.generate().publicKey,marketProgramId:PublicKey.default,
    buyers:initialBuyers.map(payer=>({payer,solLamports:20_000_000n})),
    slippageBps:1000,
    fee:{recipient:payee.publicKey,lamports:launchFeeLamports},
    fundBuyersInsideCreate:true,
  });
  // Test actual PRODUCTION signed Jito launch bytes before local submission.
  // Local-validator RPC executes the transactions, NOT a real Jito Block Engine.
  const envelope=prepareVerifiedLaunchJitoEnvelope({
    create:created.create.transaction,buys:created.buys,
    targetProgramId:new PublicKey('675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8'),
    targetPoolId:created.poolId,
    launchFee:{recipient:payee.publicKey,lamports:launchFeeLamports},
    tipPayer:admin,tipRecipient:Keypair.generate().publicKey,tipLamports:100_000,
  });
  assert(envelope.totalSlots===4 && envelope.buyCount===2 &&
    envelope.bytesPerTransaction.every(n=>n<=1232) &&
    envelope.actualNetworkSubmission===false,
    'JITO_SIGNED_CREATE_BUYS_TIP_ENVELOPE_INVALID');
  // Tampered Ed25519 original swap signature must be rejected before transport.
  const tampered=VersionedTransaction.deserialize(Buffer.from(created.buys[0].serialize()));
  tampered.signatures[0][0]^=1;
  let tamperedRejected=false;
  try{verifySignedVersionedTransaction(tampered)}catch{tamperedRejected=true}
  assert(tamperedRejected,'JITO_TAMPERED_BUY_WAS_NOT_REJECTED');
  console.log('AMM_V4_REAL_SIGNED_JITO_BUNDLE_NO_SEND_PASS='+JSON.stringify({
    pool:created.poolId.toBase58(),signedTransactions:envelope.totalSlots,
    buyerCount:envelope.buyCount,tipLamports:envelope.tipLamports,
    packetSizes:envelope.bytesPerTransaction,hashesMatch:true,
    tamperedSignatureRejected:tamperedRejected,actualJitoBroadcast:false
  }));
  const pool=created.poolId.toBase58();
  const tx=created.create.transaction;
  assert(tx?.serialize&&created.buys.length===2,
    'REAL_AMM_V4_POOL_AND_INITIAL_BUY_TRANSACTIONS_NOT_SIGNED');
  const poolSignature=await conn.sendRawTransaction(tx.serialize(),{
    skipPreflight:false,preflightCommitment:'confirmed',maxRetries:15,
  });
  const poolReceipt=await waitSignature(poolSignature);
  const program=await conn.getAccountInfo(created.poolId,'finalized');
  assert(program?.owner.toBase58()==='675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8',
    'REAL_AMM_V4_POOL_PROGRAM_NOT_EXECUTED');
  const launchFee=await verifyFinalizedAtomicLaunchFee(
    conn,poolSignature,admin.publicKey.toBase58(),payee.publicKey.toBase58(),launchFeeLamports);
  assert(launchFee.proven,'REAL_AMM_V4_ATOMIC_FEE_MISSING');
  const initialBuyReceipts=[];
  for(let i=0;i<created.buys.length;i++){
    const buySignature=await conn.sendRawTransaction(created.buys[i].serialize(),{
      skipPreflight:false,preflightCommitment:'confirmed',maxRetries:15,
    });
    const buyReceipt=await waitSignature(buySignature);
    const {getAssociatedTokenAddressSync,getAccount}=req('@solana/spl-token');
    const ata=getAssociatedTokenAddressSync(mint,initialBuyers[i].publicKey);
    const account=await getAccount(conn,ata,'finalized');
    assert(account.amount>=created.buyerMinimumTokenUnits[i],
      'REAL_AMM_V4_INITIAL_BUY_RECEIPT_MISSING_TOKENS_'+i);
    initialBuyReceipts.push({signature:buySignature,slot:buyReceipt.slot,
      buyer:initialBuyers[i].publicKey.toBase58(),
      purchasedTokenUnits:account.amount.toString()});
  }
  assert(await conn.getBalance(payee.publicKey,'finalized')===launchFeeLamports,
    'REAL_CPMM_LAUNCH_FEE_BALANCE_UNVERIFIED');

  // TEST-ONLY: the production worker will use local RPC-pool discovery
  // instead of Jupiter/DexScreener's public indexes, which cannot know
  // the newly created private-validator mint.
  process.env.QA_LOCAL_SESSION_MINT=mint.toBase58();
  process.env.QA_LOCAL_SESSION_POOL=pool;
  const hookFile=path.join(root,'qa/real-session-amm-v4-discovery-hook.cjs');
  assert(fs.existsSync(hookFile),'LOCAL_MARKET_HOOK_MISSING');
  const rawSpawn=childProcess.spawn;
  childProcess.spawn=function(cmd,args,opts){
    if(String(cmd).endsWith('/ts-node')&&
       Array.isArray(args)&&args.some(x=>String(x).endsWith('src/sessionRunner.ts'))){
      assert(opts?.env?.RPC_URL===rpc,'SESSION_SPAWN_NOT_LOCAL_RPC');
      return rawSpawn.call(this,cmd,args,{
        ...opts,env:{...opts.env,
          NODE_OPTIONS:'--require='+hookFile,
        }
      });
    }
    return rawSpawn.apply(this,arguments);
  };
  const mgr=getSessionManager();
  const sess=await mgr.createSession({
    tokenAddress:mint.toBase58(),tokenName:'ActualWorker',
    tokenSymbol:'AW',strategy:'INCREASE_MAKERS_VOLUME',walletCount:2,
    adminKeyMode:'import',adminPrivateKey:bs58.encode(admin.secretKey),
    solToDistribute:1,userId,poolInfo:null,
  });
  startedSession=sess.sessionId;
  const record=JSON.parse(fs.readFileSync(
    path.join(process.env.SESSION_DIR,sess.sessionId+'_session.json'),'utf8'));
  const wallets=record.wallets.map(w=>
    Wallet.fromPrivateKey(decrypt(w.privateKey),w.number));
  assert(wallets.length===2,'REAL_SESSION_NOT_TWO_WALLETS');
  const dist=await distributeSol(
    Wallet.fromPrivateKey(bs58.encode(admin.secretKey),0),
    wallets,1,conn,{requireUnfunded:true,
      exactTotalLamports:1_000_000_000,minStartSpacingMs:150});
  assert(dist.successWallets.length===2,'REAL_SESSION_WALLET_FUNDING_NOT_CONFIRMED');
  for(const w of wallets)assert(
    (await conn.getBalance(new PublicKey(w.publicKey),'finalized'))>300_000_000,
    'REAL_SESSION_WALLET_NOT_FUNDED_'+w.publicKey);
  assert(await conn.getBalance(payee.publicKey,'finalized')===launchFeeLamports+15_000_000,
    'REAL_SESSION_FUNDING_INCORRECT_PLATFORM_FEE');
  const off=mgr.events.on(sess.sessionId,e=>sessionEvents.push(e));
  const startRoute=require(path.join(root,'app/api/sessions/[id]/start/route.ts')).POST;
  const stopRoute=require(path.join(root,'app/api/sessions/[id]/stop/route.ts')).POST;
  const baseUrl='http://127.0.0.1:3000/api/sessions/'+sess.sessionId;
  const start=await startRoute(apiRequest(baseUrl+'/start'),{
    params:Promise.resolve({id:sess.sessionId}),
  });
  const accepted=await start.json();
  assert(start.status===202&&accepted.ok&&accepted.data.ready===false,
    'REAL_AUTH_START_ROUTE_NOT_ACCEPTED_'+JSON.stringify(accepted));
  await until(()=>sessionEvents.some(x=>x.kind==='status'&&
    x.data?.status==='running'),44000,'WORKER_READINESS');
  const buys=()=>new Set(sessionEvents.filter(e=>e.kind==='swap'&&
    e.data?.type==='buy'&&e.data?.tx).map(e=>e.data.wallet));
  const sells=()=>new Set(sessionEvents.filter(e=>e.kind==='swap'&&
    e.data?.type==='sell'&&e.data?.tx).map(e=>e.data.wallet));
  await until(()=>buys().size===2&&sells().size===2,170000,
    'TWO_WALLETS_REAL_BUY_AND_SELL');
  const stop=await stopRoute(apiRequest(baseUrl+'/stop'),{
    params:Promise.resolve({id:sess.sessionId}),
  });
  const stopped=await stop.json();
  assert(stop.status===200&&stopped.ok,
    'REAL_AUTH_STOP_ROUTE_NOT_ACCEPTED_'+JSON.stringify(stopped));
  await until(()=>sessionEvents.some(e=>e.kind==='status'&&
    e.data?.status==='completed'),160000,'WORKER_CUSTODY_COMPLETION');
  await pause(800);off();
  const trades=listTradeJournal(sess.sessionId).filter(x=>x.kind==='swap');
  assert(trades.filter(x=>x.state==='confirmed').length>=4,
    'REAL_WORKER_SIGNED_SWAPS_NOT_FINALIZED');
  const payoutReceipts=[],walletProofs=[];
  let earned=0n;
  for(const wallet of wallets){
    const payout=readLapFeePayout(sess.sessionId,wallet.publicKey);
    assert(payout?.state==='paid'&&payout.signature,
      'REAL_WORKER_NO_FEE_PAYOUT_'+wallet.publicKey);
    assert(listOutstandingLapFees(sess.sessionId,wallet.publicKey).length===0,
      'REAL_WORKER_OUTSTANDING_TRADE_FEE_'+wallet.publicKey);
    earned+=BigInt(payout.feeLamports);
    payoutReceipts.push(payout.signature);
    const sol=await conn.getBalance(new PublicKey(wallet.publicKey),'finalized');
    const accounts=await conn.getTokenAccountsByOwner(
      new PublicKey(wallet.publicKey),{mint},'finalized');
    let tokens=0n;
    for(const a of accounts.value){
      const bal=await conn.getTokenAccountBalance(a.pubkey,'finalized');
      tokens+=BigInt(bal.value.amount);
    }
    assert(tokens===0n,'REAL_WORKER_TOKEN_RECOVERY_INCOMPLETE_'+wallet.publicKey);
    assert(sol<=1_200_000,'REAL_WORKER_SOL_COLLECTION_INCOMPLETE_'+wallet.publicKey);
    walletProofs.push({address:wallet.publicKey,solLamports:sol,
      tokenUnits:tokens.toString(),paidLamports:payout.feeLamports});
  }
  const finalPayee=await conn.getBalance(payee.publicKey,'finalized');
  assert(earned>0n&&finalPayee===launchFeeLamports+15_000_000+Number(earned),
    'REAL_WORKER_LAP_FEES_NOT_PAID_TO_PAYEE');
  const journals=listCustodyJournal(sess.sessionId);
  assert(payoutReceipts.every(sig=>journals.some(j=>
    j.signature===sig&&j.state==='confirmed')),
    'REAL_WORKER_ATOMIC_PAYOUTS_NOT_JOURNALED');
  assert(new Set(payoutReceipts).size===2,
    'REAL_WORKER_PAYOUT_SIGNATURE_DUPLICATE');
  // Final creator-pool acceptance: redeem REAL AMM V4 LP tokens with
  // the installed Raydium SDK against its actual cloned mainnet BPF.
  // This is after the signed worker buy/sell and platform fee collection.
  const {Raydium,TxVersion}=req('@raydium-io/raydium-sdk-v2');
  const {getAccount,getAssociatedTokenAddressSync,NATIVE_MINT}=req('@solana/spl-token');
  const BN=req('bn.js');
  const creatorLpAta=getAssociatedTokenAddressSync(created.lpMint,admin.publicKey);
  const creatorLpBefore=(await getAccount(conn,creatorLpAta,'finalized')).amount;
  assert(creatorLpBefore>0n,'AMM_V4_CREATOR_LP_TOKENS_NOT_CREATED');
  const ownerBaseBefore=(await getAccount(conn,ata,'finalized')).amount;
  const ownerSolBefore=await conn.getBalance(admin.publicKey,'finalized');
  const quoteAta=getAssociatedTokenAddressSync(NATIVE_MINT,admin.publicKey);
  const quoteBeforeAccount=await conn.getAccountInfo(quoteAta,'finalized');
  const quoteBefore=quoteBeforeAccount?(await getAccount(conn,quoteAta,'finalized')).amount:0n;
  const ammSdk=await Raydium.load({
    owner:admin,connection:conn,cluster:'mainnet',
    disableFeatureCheck:true,disableLoadToken:true,
    blockhashCommitment:'confirmed'
  });
  await ammSdk.account.fetchWalletTokenAccounts({forceUpdate:true});
  const fetched=await ammSdk.liquidity.getPoolInfoFromRpc({poolId:pool});
  assert(fetched.poolInfo?.id===pool,'AMM_V4_LP_OWNER_WRONG_POOL');
  const removal=await ammSdk.liquidity.removeLiquidity({
    poolInfo:fetched.poolInfo,poolKeys:fetched.poolKeys,
    lpAmount:new BN(creatorLpBefore.toString()),
    baseAmountMin:new BN(1),quoteAmountMin:new BN(1),
    txVersion:TxVersion.V0,
    computeBudgetConfig:{units:500000,microLamports:50000}
  });
  const lpTx=removal.transaction;
  assert(lpTx?.serialize,'AMM_V4_SDK_LP_REMOVE_NO_TRANSACTION');
  lpTx.sign([admin,...(removal.signers||[])]);
  verifySignedVersionedTransaction(lpTx);
  const lpSimulation=await conn.simulateTransaction(lpTx,{
    sigVerify:true,commitment:'confirmed'
  });
  assert(!lpSimulation.value.err,'AMM_V4_REAL_LP_WITHDRAW_SIGNED_SIM_FAILED_'+
    JSON.stringify({err:lpSimulation.value.err,
      logs:lpSimulation.value.logs?.slice(-16)}));
  const lpWithdrawalSignature=await conn.sendRawTransaction(lpTx.serialize(),{
    skipPreflight:false,preflightCommitment:'confirmed',maxRetries:15
  });
  const lpWithdrawalReceipt=await waitSignature(lpWithdrawalSignature);
  const ownerLpAfterInfo=await conn.getAccountInfo(creatorLpAta,'finalized');
  const ownerLpAfter=ownerLpAfterInfo
    ?(await getAccount(conn,creatorLpAta,'finalized')).amount:0n;
  const ownerBaseAfter=(await getAccount(conn,ata,'finalized')).amount;
  const ownerSolAfter=await conn.getBalance(admin.publicKey,'finalized');
  const quoteAfterAccount=await conn.getAccountInfo(quoteAta,'finalized');
  const quoteAfter=quoteAfterAccount?(await getAccount(conn,quoteAta,'finalized')).amount:0n;
  assert(ownerLpAfter===0n,'AMM_V4_LP_REMAINING_AFTER_FULL_WITHDRAWAL');
  assert(ownerBaseAfter>ownerBaseBefore,'AMM_V4_CREATOR_BASE_NOT_RECOVERED');
  assert(ownerSolAfter>ownerSolBefore||quoteAfter>quoteBefore,
    'AMM_V4_CREATOR_SOL_NOT_RECOVERED');
  const lpRecoveryProof={
    pool,lpMint:created.lpMint.toBase58(),
    signature:lpWithdrawalSignature,slot:lpWithdrawalReceipt.slot,
    lpBurnedUnits:creatorLpBefore.toString(),
    lpRemainingUnits:ownerLpAfter.toString(),
    baseRecoveredUnits:(ownerBaseAfter-ownerBaseBefore).toString(),
    nativeSolChangeLamports:ownerSolAfter-ownerSolBefore,
    wrappedSolChangeLamports:(quoteAfter-quoteBefore).toString(),
    mainnetTransactions:0
  };
  console.log('AMM_V4_REAL_BPF_CREATOR_LP_WITHDRAWAL_PASS='+JSON.stringify(lpRecoveryProof));

  console.log('EXISTING_BOT_AMM_V4_SESSION_REAL_BPF_PASS='+JSON.stringify({
    source:'src/sessionRunner.ts via original SessionManager.spawnTrading',
    sessionId:sess.sessionId,mint:mint.toBase58(),pool,
    poolSignature,poolSlot:poolReceipt.slot,launchFeeLamports,
    initialBuyerCount:2,initialBuyReceipts,
    buys:buys().size,sells:sells().size,originalSwapSignatures:trades.map(t=>t.signature),
    confirmedSwaps:trades.filter(x=>x.state==='confirmed').length,
    stopViaAuthenticatedAPI:true,completed:true,
    tradingFeesLamports:earned.toString(),payeeFinalLamports:finalPayee,
    walletProofs,payoutReceipts,
    localMarketDiscoveryInstrumented:true,
    lpWithdrawalSignature,creatorLpRecovered:true,
    jitoSignedBundleSlots:envelope.totalSlots,jitoLiveBroadcast:false,
    jitoTamperCheckPassed:tamperedRejected,mainnetTransactions:0
  }));
}
main().then(()=>process.exit(0)).catch(e=>{
  console.error('ACTUAL_SESSION_RUNNER_LOCAL_FAILURE='+
    String(e?.stack||e).slice(0,6000));
  console.error('EVENTS='+JSON.stringify(sessionEvents.slice(-20)));
  process.exit(1);
});

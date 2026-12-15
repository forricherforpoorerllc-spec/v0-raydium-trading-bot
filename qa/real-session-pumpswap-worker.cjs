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
const {Connection,Keypair,PublicKey,LAMPORTS_PER_SOL}=req('@solana/web3.js');
const {createMint,createAssociatedTokenAccount,mintTo,setAuthority,AuthorityType}=req('@solana/spl-token');
const bs58=req('bs58');
const conn=new Connection(rpc,'confirmed');
const admin=Keypair.generate(),payee=Keypair.generate();
const assert=(x,msg)=>{if(!x)throw Error(msg)};
const base=fs.mkdtempSync(path.join(os.homedir(),'actual-pumpswap-worker-'));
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
// The locally issued recovery-custody address is separate from fee revenue.
process.env.PLATFORM_RECOVERY_PAYEE_WALLET=Keypair.generate().publicKey.toBase58();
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
const {buildVerifiedPumpSwapDirectPool}=require(path.join(root,'src/launch/verifiedPumpSwapPoolBuilder.ts'));
const {verifyFinalizedAtomicLaunchFee}=require(path.join(root,'lib/launch-atomic-fee-receipt.ts'));
const {getSessionManager}=require(path.join(root,'lib/session-manager.ts'));
const Wallet=require(path.join(root,'src/wallet.ts')).default;
const {decrypt}=require(path.join(root,'src/sessionEncryption.ts'));
const {distributeSol}=require(path.join(root,'src/utility.ts'));
const {listTradeJournal}=require(path.join(root,'src/tradeJournal.ts'));
const {listCustodyJournal}=require(path.join(root,'src/custodyJournal.ts'));
const {readLapFeePayout,listOutstandingLapFees}=require(path.join(root,'src/lapTradeFeeLedger.ts'));
const {launchPlatformFeeLamports}=require(path.join(root,'src/launch/launchPricing.ts'));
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
  await setAuthority(conn,admin,mint,admin.publicKey,AuthorityType.MintTokens,null);
  const created=await buildVerifiedPumpSwapDirectPool({
    connection:conn,owner:admin,baseMint:mint,baseUnits:20_000_000_000n,
    solLamports:1_000_000_000n,poolIndex:0,
    fee:{recipient:payee.publicKey,lamports:90_000_000},
  });
  const pool=created.poolId.toBase58();
  const tx=created.transaction;
  assert(tx?.serialize,'REAL_PUMPSWAP_POOL_TRANSACTION_NOT_SIGNED');
  const poolSignature=await conn.sendRawTransaction(tx.serialize(),{
    skipPreflight:false,preflightCommitment:'confirmed',maxRetries:15,
  });
  const poolReceipt=await waitSignature(poolSignature);
  const program=await conn.getAccountInfo(created.poolId,'finalized');
  assert(program?.owner.toBase58()==='pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA',
    'REAL_PUMPSWAP_POOL_PROGRAM_NOT_EXECUTED');
  const launchFee=await verifyFinalizedAtomicLaunchFee(
    conn,poolSignature,admin.publicKey.toBase58(),payee.publicKey.toBase58(),90_000_000);
  assert(launchFee.proven,'REAL_PUMPSWAP_ATOMIC_FEE_MISSING');
  assert(await conn.getBalance(payee.publicKey,'finalized')===90_000_000,
    'REAL_PUMPSWAP_LAUNCH_FEE_BALANCE_UNVERIFIED');

  // TEST-ONLY: the production worker will use local RPC-pool discovery
  // instead of Jupiter/DexScreener's public indexes, which cannot know
  // the newly created private-validator mint.
  process.env.QA_LOCAL_SESSION_MINT=mint.toBase58();
  process.env.QA_LOCAL_SESSION_POOL=pool;
  const hookFile=path.join(root,'qa/real-session-pumpswap-discovery-hook.cjs');
  assert(fs.existsSync(hookFile),'LOCAL_MARKET_HOOK_MISSING');
  const rawSpawn=childProcess.spawn;
  childProcess.spawn=function(cmd,args,opts){
    if(String(cmd).endsWith('/ts-node')&&
       Array.isArray(args)&&args.some(x=>String(x).endsWith('src/sessionRunner.ts'))){
      assert(opts?.env?.RPC_URL===rpc,'SESSION_SPAWN_NOT_LOCAL_RPC');
      // This acceptance creates TWO independent local PumpSwap markets.
      // Source the instrumented builder's mint/pool from the particular
      // durable session being spawned, not from the first test's globals.
      const fileArg=args.indexOf('--session-file');
      assert(fileArg>=0&&typeof args[fileArg+1]==='string',
        'SESSION_SPAWN_NO_SESSION_FILE');
      const sessionFile=args[fileArg+1];
      assert(/^[a-zA-Z0-9._-]+_session\\.json$/.test(sessionFile),
        'SESSION_SPAWN_INVALID_SESSION_FILE');
      const workerSession=JSON.parse(fs.readFileSync(
        path.join(process.env.SESSION_DIR,sessionFile),'utf8'));
      const poolHint=workerSession.poolKeys?.poolType==='PumpSwap'
        ?workerSession.poolKeys.poolId:null;
      const localMint=poolHint?workerSession.tokenAddress:process.env.QA_LOCAL_SESSION_MINT;
      const localPool=poolHint||process.env.QA_LOCAL_SESSION_POOL;
      assert(typeof localMint==='string'&&typeof localPool==='string',
        'SESSION_SPAWN_NO_LOCAL_PUMPSWAP_MARKET');
      return rawSpawn.call(this,cmd,args,{
        ...opts,env:{...opts.env,
          QA_LOCAL_SESSION_MINT:localMint,
          QA_LOCAL_SESSION_POOL:localPool,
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
  assert(await conn.getBalance(payee.publicKey,'finalized')===105_000_000,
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
  assert(earned>0n&&finalPayee===105_000_000+Number(earned),
    'REAL_WORKER_LAP_FEES_NOT_PAID_TO_PAYEE');
  const journals=listCustodyJournal(sess.sessionId);
  assert(payoutReceipts.every(sig=>journals.some(j=>
    j.signature===sig&&j.state==='confirmed')),
    'REAL_WORKER_ATOMIC_PAYOUTS_NOT_JOURNALED');
  assert(new Set(payoutReceipts).size===2,
    'REAL_WORKER_PAYOUT_SIGNATURE_DUPLICATE');
  console.log('EXISTING_BOT_PUMPSWAP_SESSION_REAL_BPF_PASS='+JSON.stringify({
    source:'src/sessionRunner.ts via original SessionManager.spawnTrading',
    sessionId:sess.sessionId,mint:mint.toBase58(),pool,
    poolSignature,poolSlot:poolReceipt.slot,launchFeeLamports:90_000_000,
    buys:buys().size,sells:sells().size,originalSwapSignatures:trades.map(t=>t.signature),
    confirmedSwaps:trades.filter(x=>x.state==='confirmed').length,
    stopViaAuthenticatedAPI:true,completed:true,
    tradingFeesLamports:earned.toString(),payeeFinalLamports:finalPayee,
    walletProofs,payoutReceipts,
    localMarketDiscoveryInstrumented:true,
    localUnsignedPumpPortalBuilderReplacedByOfficialSdk:true,
    mainnetTransactions:0
  }));
  // A SECOND real local PumpSwap pool is created through the authenticated
  // Next.js dashboard API, not through a unit mock or independent builder.
  // Its session then uses the SAME original two-wallet headless worker.
  const extraMint=await createMint(conn,admin,admin.publicKey,null,6);
  const extraAta=await createAssociatedTokenAccount(
    conn,admin,extraMint,admin.publicKey);
  await mintTo(conn,admin,extraMint,extraAta,admin,100_000_000_000n);
  const launch=await require(path.join(root,'app/api/launch/route.ts')).POST(
    new NextRequest('http://127.0.0.1:3000/api/launch',{
      method:'POST',headers:{cookie,'content-type':'application/json'},
      body:JSON.stringify({
        mode:'pumpswap',requestId:crypto.randomUUID(),
        existingMintAddress:extraMint.toBase58(),tokenStandard:'spl',
        name:'Local Pump Dashboard',symbol:'LPD',description:'QA',
        snipeCount:0,createPool:true,poolIndex:0,
        initialLiquiditySol:1,liquidityTokenPct:20,
        adminPrivateKey:bs58.encode(admin.secretKey),
        temporaryRecoveryAccepted:true,startTrading:true,
        tradingWalletCount:2,tradingSolToDistribute:1,
        tradingStrategy:'INCREASE_MAKERS_VOLUME',dryRun:false,
      }),
    }));
  const out=await launch.json();
  assert(launch.status===200&&out.ok&&
    out.data?.bundleStatus==='landed'&&
    out.data?.platformFeeStatus==='confirmed'&&
    out.data?.tradingSession?.sessionId&&
    out.data?.tradingSession?.status==='starting',
    'PUMPSWAP_DASHBOARD_REAL_LAUNCH_OR_HANDOFF_FAILED_'+JSON.stringify(out));
  const newSession=out.data.tradingSession.sessionId;
  const stored=JSON.parse(fs.readFileSync(
    path.join(process.env.SESSION_DIR,newSession+'_session.json'),'utf8'));
  assert(stored.poolKeys?.poolId===out.data.poolId&&
    stored.poolKeys?.poolType==='PumpSwap'&&
    stored.tokenAddress===extraMint.toBase58()&&stored.wallets.length===2,
    'PUMPSWAP_DASHBOARD_STORED_POOL_OR_WALLET_MISMATCH');
  const more= [];
  const offNew=mgr.events.on(newSession,e=>more.push(e));
  const moreBuys=()=>new Set(more.filter(e=>e.kind==='swap'&&e.data?.type==='buy'&&
    e.data?.tx).map(e=>e.data.wallet));
  const moreSells=()=>new Set(more.filter(e=>e.kind==='swap'&&e.data?.type==='sell'&&
    e.data?.tx).map(e=>e.data.wallet));
  const timeout=Date.now()+210000;
  while(Date.now()<timeout&&!(moreBuys().size===2&&moreSells().size===2)){
    const failed=more.find(e=>e.kind==='error'||e.kind==='status'&&e.data?.status==='error');
    if(failed)throw Error('PUMPSWAP_DASHBOARD_WORKER_FAILED_'+JSON.stringify(failed));
    await pause(500);
  }
  assert(moreBuys().size===2&&moreSells().size===2,
    'PUMPSWAP_DASHBOARD_WORKER_2_WALLETS_NOT_TRADING_'+JSON.stringify(more.slice(-7)));
  const stopNew=await stopRoute(new NextRequest(
    'http://127.0.0.1:3000/api/sessions/'+newSession+'/stop',{
      method:'POST',headers:{cookie,'content-type':'application/json'},body:'{}',
    }),{params:Promise.resolve({id:newSession})});
  assert(stopNew.status===200&&(await stopNew.json()).ok,
    'PUMPSWAP_DASHBOARD_NEW_SESSION_STOP_FAILED');
  const finish=Date.now()+160000;
  while(Date.now()<finish&&!more.some(e=>e.kind==='status'&&
    e.data?.status==='completed')){
    const failed=more.find(e=>e.kind==='error'||e.kind==='status'&&e.data?.status==='error');
    if(failed)throw Error('PUMPSWAP_DASHBOARD_STOP_RECOVERY_FAILED_'+JSON.stringify(failed));
    await pause(500);
  }
  assert(more.some(e=>e.kind==='status'&&e.data?.status==='completed'),
    'PUMPSWAP_DASHBOARD_WORKER_STOP_NOT_COMPLETED');
  offNew();
  const newTrades=listTradeJournal(newSession).filter(t=>t.kind==='swap');
  assert(newTrades.filter(t=>t.state==='confirmed').length>=4,
    'PUMPSWAP_DASHBOARD_SIGNED_SWAPS_NOT_FINALIZED');
  let moreFees=0n;
  for(const wallet of stored.wallets){
    const payout=readLapFeePayout(newSession,wallet.address);
    assert(payout?.state==='paid'&&payout.signature&&
      listOutstandingLapFees(newSession,wallet.address).length===0&&
      listCustodyJournal(newSession).some(x=>x.signature===payout.signature&&x.state==='confirmed'),
      'PUMPSWAP_DASHBOARD_REAL_WORKER_FEE_UNSETTLED_'+wallet.address);
    moreFees+=BigInt(payout.feeLamports);
    const tokens=await conn.getTokenAccountsByOwner(
      new PublicKey(wallet.address),{mint:extraMint},'finalized');
    for(const a of tokens.value){
      const bal=(await conn.getTokenAccountBalance(a.pubkey,'finalized')).value.amount;
      assert(bal==='0','PUMPSWAP_DASHBOARD_REAL_WALLET_TOKENS_NOT_RETURNED');
    }
  }
  const finalBalance=await conn.getBalance(payee.publicKey,'finalized');
  assert(moreFees>0n&&finalBalance===finalPayee+launchPlatformFeeLamports('pumpswap')+15_000_000+Number(moreFees),
    'PUMPSWAP_DASHBOARD_ALL_FEES_NOT_FINALIZED_'+finalBalance);
  console.log('REAL_PUMPSWAP_DASHBOARD_TO_WORKER_FINALIZED_PASS='+JSON.stringify({
    sessionId:newSession,pool:out.data.poolId,mint:extraMint.toBase58(),
    originalPoolReceipt:out.data.platformFeeSignature,
    buys:moreBuys().size,sells:moreSells().size,
    confirmedSwaps:newTrades.filter(t=>t.state==='confirmed').length,
    originalWorker:true,launchFeeLamports:launchPlatformFeeLamports('pumpswap'),
    distributionFeeLamports:15_000_000,tradeFeesLamports:String(moreFees),
    custodyToAdmin:true,mainnetSolSpent:0,
  }));
}
main().then(()=>process.exit(0)).catch(e=>{
  console.error('ACTUAL_SESSION_RUNNER_LOCAL_FAILURE='+
    String(e?.stack||e).slice(0,6000));
  console.error('EVENTS='+JSON.stringify(sessionEvents.slice(-20)));
  process.exit(1);
});

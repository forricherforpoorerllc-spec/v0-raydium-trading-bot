'use strict';
// Interrupted existing-session lifecycle, real local Solana RPC and Raydium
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
const {createMint,createAssociatedTokenAccount,mintTo}=req('@solana/spl-token');
const bs58=req('bs58');
const conn=new Connection(rpc,'confirmed');
const admin=Keypair.generate(),payee=Keypair.generate();
const assert=(x,msg)=>{if(!x)throw Error(msg)};
const base=fs.mkdtempSync(path.join(os.homedir(),'actual-session-worker-'));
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
const {buildVerifiedCpmmPoolOnly}=require(path.join(root,'src/launch/verifiedCpmmPoolBuilder.ts'));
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
  const created=await buildVerifiedCpmmPoolOnly({
    owner:admin,connection:conn,mint,mintDecimals:6,
    tokenUnits:20_000_000_000n,solLamports:1_000_000_000n,
    fee:{recipient:payee.publicKey,lamports:90_000_000},
  });
  const pool=created.poolId.toBase58();
  const tx=created.transaction;
  assert(tx?.serialize,'REAL_POOL_TRANSACTION_NOT_SIGNED');
  const poolSignature=await conn.sendRawTransaction(tx.serialize(),{
    skipPreflight:false,preflightCommitment:'confirmed',maxRetries:15,
  });
  const poolReceipt=await waitSignature(poolSignature);
  const program=await conn.getAccountInfo(created.poolId,'finalized');
  assert(program?.owner.toBase58()==='CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C',
    'REAL_CPMM_POOL_PROGRAM_NOT_EXECUTED');
  const launchFee=await verifyFinalizedAtomicLaunchFee(
    conn,poolSignature,admin.publicKey.toBase58(),payee.publicKey.toBase58(),90_000_000);
  assert(launchFee.proven,'REAL_CPMM_ATOMIC_FEE_MISSING');
  assert(await conn.getBalance(payee.publicKey,'finalized')===90_000_000,
    'REAL_CPMM_LAUNCH_FEE_BALANCE_UNVERIFIED');

  // TEST-ONLY: the production worker will use local RPC-pool discovery
  // instead of Jupiter/DexScreener's public indexes, which cannot know
  // the newly created private-validator mint.
  process.env.QA_LOCAL_SESSION_MINT=mint.toBase58();
  process.env.QA_LOCAL_SESSION_POOL=pool;
  const hookFile=path.join(root,'qa/real-session-local-discovery-hook.cjs');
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

  // Exercise pause and resume on the ACTUAL worker (signals, no mock state).
  await until(()=>buys().size===2,120000,'REAL_BUYS_BEFORE_PAUSE');
  const pauseRoute=require(path.join(root,'app/api/sessions/[id]/pause/route.ts')).POST;
  const resumeRoute=require(path.join(root,'app/api/sessions/[id]/resume/route.ts')).POST;
  const pause1=await pauseRoute(apiRequest(baseUrl+'/pause'),{
    params:Promise.resolve({id:sess.sessionId}),
  });
  assert(pause1.status===200&&(await pause1.json()).ok,
    'REAL_PAUSE_API_REJECTED');
  await until(()=>sessionEvents.some(e=>e.kind==='status'&&
    e.data?.status==='paused'),12000,'REAL_WORKER_PAUSE_EVENT');
  const resume=await resumeRoute(apiRequest(baseUrl+'/resume'),{
    params:Promise.resolve({id:sess.sessionId}),
  });
  assert(resume.status===200&&(await resume.json()).ok,
    'REAL_RESUME_API_REJECTED');
  await until(()=>sessionEvents.filter(e=>e.kind==='status'&&
    e.data?.status==='running').length>=2,14000,'REAL_WORKER_RESUME_EVENT');
  await until(()=>sells().size>=1,95000,'REAL_SELL_BEFORE_INTERRUPT');
  const pause2=await pauseRoute(apiRequest(baseUrl+'/pause'),{
    params:Promise.resolve({id:sess.sessionId}),
  });
  assert(pause2.status===200&&(await pause2.json()).ok,
    'REAL_PRE_CRASH_PAUSE_REJECTED');
  await until(()=>sessionEvents.filter(e=>e.kind==='status'&&
    e.data?.status==='paused').length>=2,12000,'REAL_PRE_CRASH_PAUSE_EVENT');
  // Let in-flight trades finish after pause so the interruption exercise
  // targets recovery of existing on-chain positions, not unknown signatures.
  const {reconcileTradeJournal}=require(path.join(root,'src/tradeJournal.ts'));
  const {reconcileCustodyJournal}=require(path.join(root,'src/custodyJournal.ts'));
  // A paused worker may still have signed transactions being finalized;
  // reconcile the ORIGINAL receipts read-only rather than assuming 17 seconds.
  // Explicitly finalized CPMM 6005 rejections are terminal non-fills, not an
  // unknown transaction and not a reason to strand all other wallet assets.
  let preCrashTrades=[];
  for(let i=0;i<95;i++){
    await pause(1000);
    await reconcileTradeJournal(conn,sess.sessionId);
    preCrashTrades=listTradeJournal(sess.sessionId).filter(t=>t.kind==='swap');
    if(preCrashTrades.length>=3&&preCrashTrades.every(t=>
      t.state==='confirmed'||t.state==='failed'))break;
  }
  const chainBefore=preCrashTrades.filter(t=>t.state==='confirmed');
  const rejectedBefore=preCrashTrades.filter(t=>t.state==='failed');
  for(const entry of rejectedBefore){
    const status=(await conn.getSignatureStatus(entry.signature,{
      searchTransactionHistory:true,
    })).value;
    const ix=status?.err?.InstructionError;
    assert(status?.confirmationStatus==='finalized'&&
      Array.isArray(ix)&&ix.length===2&&Number.isSafeInteger(ix[0])&&
      ix[1]?.Custom===6005,
      'REAL_PRE_CRASH_FAILED_SWAP_NOT_PROVEN_CPMM_SLIPPAGE_'+entry.signature);
  }
  assert(chainBefore.length>=3&&
    chainBefore.length+rejectedBefore.length===preCrashTrades.length,
    'REAL_PRE_CRASH_SWAPS_NOT_ALL_FINALIZED');
  // A genuine operating-system crash: SIGKILL is not caught by the worker's
  // SIGTERM cleanup handler. The original session manager must detect this.
  const pidFile=path.join(process.env.SESSION_DIR,sess.sessionId+'.pid');
  const workerPid=Number(fs.readFileSync(pidFile,'utf8').trim());
  assert(Number.isSafeInteger(workerPid)&&workerPid>1,
    'REAL_SESSION_WORKER_PID_NOT_DURABLE');
  process.kill(workerPid,'SIGKILL');
  await until(()=>sessionEvents.some(e=>e.kind==='status'&&
    e.data?.status==='error'),18000,'REAL_SIGKILL_NOT_DETECTED');
  const marker=path.join(process.env.SESSION_DIR,sess.sessionId+'.interrupted');
  assert(fs.existsSync(marker),'REAL_SIGKILL_INTERRUPTION_MARKER_MISSING');
  await until(()=>!fs.existsSync(pidFile),12000,'REAL_SIGKILL_PID_NOT_CLEARED');
  // Snapshot only AFTER SIGKILL and PID removal. A signed, fsync'd swap
  // submitted by an in-flight task after the pre-crash read is still an
  // ORIGINAL transaction, not a replay. Nothing may add/remove one later.
  const signedAtCrash=listTradeJournal(sess.sessionId).filter(t=>t.kind==='swap');
  const crashSignatures=new Set(signedAtCrash.map(t=>t.signature));
  assert(signedAtCrash.length>=chainBefore.length &&
    crashSignatures.size===signedAtCrash.length &&
    preCrashTrades.every(t=>crashSignatures.has(t.signature)),
    'REAL_CRASH_SIGNED_JOURNAL_CHANGED_BEFORE_KILL_COMPLETED');
  const startAgain=await startRoute(apiRequest(baseUrl+'/start'),{
    params:Promise.resolve({id:sess.sessionId}),
  });
  const refused=await startAgain.json();
  assert(startAgain.status!==202&&!refused.ok&&
    /RECONCILIATION|INTERRUPTED/.test(refused.error||''),
    'REAL_INTERRUPTED_SESSION_UNSAFE_AUTO_RESTART');

  // Reconcile original signed transactions against real finalized chain
  // receipts, then recover through the EXISTING custody collector.
  const tradeStatus=await reconcileTradeJournal(conn,sess.sessionId);
  const custodyStatus=await reconcileCustodyJournal(conn,sess.sessionId);
  const currentTrading=listTradeJournal(sess.sessionId).filter(t=>t.kind==='swap');
  const lateRejected=currentTrading.filter(t=>t.state==='failed' &&
    !rejectedBefore.some(orig=>orig.signature===t.signature));
  for(const entry of lateRejected){
    const status=(await conn.getSignatureStatus(entry.signature,{
      searchTransactionHistory:true,
    })).value;
    const ix=status?.err?.InstructionError;
    assert(status?.confirmationStatus==='finalized'&&
      Array.isArray(ix)&&ix.length===2&&Number.isSafeInteger(ix[0])&&
      ix[1]?.Custom===6005,
      'REAL_CRASH_LATE_FAILED_SWAP_NOT_PROVEN_CPMM_SLIPPAGE_'+entry.signature);
  }
  const rejectedAtCrash=currentTrading.filter(t=>t.state==='failed');
  assert(tradeStatus.unresolved===0&&tradeStatus.failed===rejectedAtCrash.length&&
    custodyStatus.unresolved===0&&custodyStatus.failed===0,
    'REAL_CRASHED_WORKER_HAS_UNRESOLVED_CHAIN_SIGNATURE');
  assert(currentTrading.length===signedAtCrash.length&&
    currentTrading.every(t=>crashSignatures.has(t.signature)&&
      (t.state==='confirmed'||t.state==='failed')),
    'REAL_CRASHED_WORKER_TRADE_SIGNATURES_CHANGED');

  const {collectSolAndTokensFromTradingWallets}=require(path.join(root,'src/dynamicTrade.ts'));
  process.env.BOT_SESSION_ID=sess.sessionId;
  const walletInventory=wallets.map(w=>({address:w.publicKey,privateKey:w.privateKey}));
  const beforePayee=await conn.getBalance(payee.publicKey,'finalized');
  assert(beforePayee===105_000_000,'REAL_CRASH_FEE_COLLECTED_EARLY');
  const collect=await mgr.withCustodyLock(sess.sessionId,()=> 
    collectSolAndTokensFromTradingWallets(
      Wallet.fromPrivateKey(bs58.encode(admin.secretKey),0),
      wallets,mint.toBase58(),conn,new Set(),0));
  assert(collect.tokenTransfersCompleted===true&&
    collect.solTransfersCompleted===true,
    'REAL_RECOVERY_COLLECTOR_DID_NOT_FINISH_'+JSON.stringify(collect));
  const payoutReceipts=[],walletProofs=[];
  let earned=0n;
  let recoveredTokenUnits=0n;
  for(const wallet of wallets){
    const payout=readLapFeePayout(sess.sessionId,wallet.publicKey);
    // Both wallets performed buys before SIGKILL, so both owe real trade fees.
    assert(payout?.state==='paid'&&payout.signature,
      'REAL_CRASH_WALLET_TRADE_FEES_NOT_SETTLED_'+wallet.publicKey);
    assert(listOutstandingLapFees(sess.sessionId,wallet.publicKey).length===0,
      'REAL_CRASH_WALLET_TRADE_FEES_OUTSTANDING_'+wallet.publicKey);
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
    assert(tokens===0n,'REAL_CRASH_WALLET_TOKENS_NOT_RECOVERED_'+wallet.publicKey);
    assert(sol<=1_200_000,'REAL_CRASH_WALLET_SOL_NOT_RECOVERED_'+wallet.publicKey);
    walletProofs.push({address:wallet.publicKey,solLamports:sol,
      tokenUnits:tokens.toString(),paidLamports:payout.feeLamports});
  }
  const adminHolding=await conn.getTokenAccountsByOwner(
    admin.publicKey,{mint},'finalized');
  for(const a of adminHolding.value){
    recoveredTokenUnits+=BigInt(
      (await conn.getTokenAccountBalance(a.pubkey,'finalized')).value.amount);
  }
  assert(recoveredTokenUnits>0n,
    'REAL_CRASH_POSITIONS_NOT_RETURNED_TO_ADMIN_CUSTODY');
  const payeeFinal=await conn.getBalance(payee.publicKey,'finalized');
  assert(earned>0n&&payeeFinal===105_000_000+Number(earned),
    'REAL_CRASH_PAYEE_FEES_NOT_SETTLED');
  const finalTradeSignatures=listTradeJournal(sess.sessionId)
    .filter(t=>t.kind==='swap').map(t=>t.signature).sort();
  assert(JSON.stringify(finalTradeSignatures)===
    JSON.stringify([...crashSignatures].sort()),
    'REAL_CRASH_RECOVERY_REPLAYED_OR_REMOVED_TRADES');
  // Reconciliation preserves the interrupted-session marker: the stopped
  // worker is NOT silently restarted after funds are returned.
  assert(fs.existsSync(marker),
    'REAL_CRASH_MARKER_CLEARED_WITHOUT_SESSION_RESTART_REVIEW');
  const custody=listCustodyJournal(sess.sessionId);
  assert(payoutReceipts.every(sig=>custody.some(x=>
    x.signature===sig&&x.state==='confirmed')),
    'REAL_CRASH_ATOMIC_PAYOUT_RECEIPT_NOT_DURABLE');
  off();
  console.log('EXISTING_BOT_CRASH_RECOVERY_REAL_BPF_PASS='+JSON.stringify({
    source:'original SessionManager/sessionRunner with genuine SIGKILL',
    sessionId:sess.sessionId,mint:mint.toBase58(),pool,
    paused:true,resumed:true,distinctBuyWallets:buys().size,
    distinctSellWallets:sells().size,
    finalizedPreCrashSwaps:chainBefore.length,
    resumedTradingRejected:true,originalSwapSignatures:finalTradeSignatures,
    recoveredToAdminTokenUnits:recoveredTokenUnits.toString(),
    tradeFeesLamports:earned.toString(),payeeFinalLamports:payeeFinal,
    walletProofs,payoutReceipts,originalSessionMarkedInterrupted:true,
    mainnetTransactions:0,executedOnLocalRaydiumBpf:true
  }));
}
main().then(()=>process.exit(0)).catch(e=>{
  console.error('ACTUAL_SESSION_RUNNER_LOCAL_FAILURE='+
    String(e?.stack||e).slice(0,6000));
  console.error('EVENTS='+JSON.stringify(sessionEvents.slice(-20)));
  process.exit(1);
});

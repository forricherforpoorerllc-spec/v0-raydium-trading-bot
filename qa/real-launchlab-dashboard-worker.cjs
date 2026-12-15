'use strict';
// Genuine local-validator LaunchLab API → SessionManager → existing sessionRunner
// with signed SOL/token transactions, custody journals and fee settlement.
// No mainnet spending, no mocked Solana transactions, and no alternate bot.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const crypto=require('node:crypto'),childProcess=require('node:child_process');
const {createRequire}=require('node:module');
const root=process.cwd(),req=createRequire(path.join(root,'src/package.json'));
const rpc=process.env.LOCAL_RPC_URL;
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(rpc||'')||
   process.env.DRY_RUN!=='false'||process.env.JITO_ENABLED!=='false')
  throw Error('REAL_LAUNCHLAB_DASHBOARD_QA_LOCAL_VALIDATOR_ONLY');
process.env.NODE_ENV='test';
const base=fs.mkdtempSync(path.join(os.homedir(),'launchlab-dashboard-worker-'));
process.env.SESSION_DIR=path.join(base,'sessions');
process.env.RECOVERY_DIR=path.join(base,'recovery');
process.env.TRADE_JOURNAL_DIR=path.join(base,'trades');
process.env.CUSTODY_JOURNAL_DIR=path.join(base,'custody');
process.env.LAP_TRADE_FEE_JOURNAL_DIR=path.join(base,'lap-fees');
process.env.SPOT_TRADE_FEE_JOURNAL_DIR=path.join(base,'spot-fees');
process.env.USER_SETTINGS_DIR=path.join(base,'users');
process.env.JUPITER_SPOT_PERSISTENT_JOURNAL_DIR=path.join(base,'forward');
process.env.RPC_URL=rpc;
process.env.SESSION_ENCRYPTION_KEY=crypto.randomBytes(32).toString('hex');
process.env.SESSION_AUTH_SECRET=crypto.randomBytes(48).toString('hex');
process.env.TRADE_DURATION_MAKER_MS='150000';
process.env.BUY_DURATION_MS='5000';
process.env.SELL_DURATION_MS='15000';
process.env.LOOP_INTERVAL_MS='800';
process.env.LAP_DURATION_JITTER_PERCENT='0';
process.env.DIST_JITTER_PERCENT='0';
process.env.DUST_HOLDER_PERCENT='0';
process.env.minPercentage='5';
process.env.maxPercentage='6';
process.env.minSellPercentage='50';
process.env.maxSellPercentage='75';
process.env.TS_NODE_PROJECT=path.join(root,'src/tsconfig.json');
req('ts-node/register/transpile-only');
const Module=require('node:module'),orig=Module._resolveFilename;
Module._resolveFilename=function(id,parent,isMain,opts){
  return orig.call(this,id.startsWith('@/')?path.join(root,id.slice(2)):id,parent,isMain,opts);
};
const {Connection,Keypair,LAMPORTS_PER_SOL,PublicKey}=req('@solana/web3.js');
const admin=Keypair.generate(),payee=Keypair.generate();
process.env.PLATFORM_FEE_WALLET=payee.publicKey.toBase58();
// The locally issued recovery-custody address is separate from fee revenue.
process.env.PLATFORM_RECOVERY_PAYEE_WALLET=Keypair.generate().publicKey.toBase58();
const bs58=req('bs58');
const {NextRequest}=require('next/server');
const {signUserCookie,UID_COOKIE}=require(path.join(root,'lib/user.ts'));
const {getSessionManager}=require(path.join(root,'lib/session-manager.ts'));
const {listTradeJournal}=require(path.join(root,'src/tradeJournal.ts'));
const {listCustodyJournal}=require(path.join(root,'src/custodyJournal.ts'));
const {readLapFeePayout,listOutstandingLapFees}=require(path.join(root,'src/lapTradeFeeLedger.ts'));
const {launchPlatformFeeLamports}=require(path.join(root,'src/launch/launchPricing.ts'));
const conn=new Connection(rpc,'confirmed');
const assert=(condition,reason)=>{if(!condition)throw Error(reason)};
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const sessionEvents=[];
let sessionId='';
async function finalized(sig,timeout=75000){
 const deadline=Date.now()+timeout;
 while(Date.now()<deadline){
  const state=(await conn.getSignatureStatus(sig,{searchTransactionHistory:true})).value;
  if(state?.err)throw Error('LAUNCHLAB_REAL_CHAIN_REJECTION_'+JSON.stringify(state.err));
  if(state?.confirmationStatus==='finalized')return state;
  await pause(500);
 }
 throw Error('LAUNCHLAB_REAL_FINALITY_TIMEOUT_'+sig);
}
async function until(check,ms,label){
 const deadline=Date.now()+ms;
 while(Date.now()<deadline){
  if(check())return;
  const fatal=sessionEvents.find(e=>e.kind==='error'||
    e.kind==='status'&&e.data?.status==='error');
  if(fatal)throw Error('LAUNCHLAB_REAL_WORKER_ERROR_'+label+'_'+JSON.stringify(fatal));
  await pause(500);
 }
 throw Error('LAUNCHLAB_REAL_WORKER_TIMEOUT_'+label+'_'+JSON.stringify(sessionEvents.slice(-7)));
}
const uid=crypto.randomBytes(16).toString('hex'),cookie=UID_COOKIE+'='+signUserCookie(uid);
function request(url,body){
 return new NextRequest(url,{method:'POST',headers:{
   cookie,'content-type':'application/json',
 },body:JSON.stringify(body??{})});
}
async function main(){
 await finalized(await conn.requestAirdrop(admin.publicKey,10*LAMPORTS_PER_SOL));
 const launchPOST=require(path.join(root,'app/api/launch/route.ts')).POST;
 const body={
  mode:'launchlab',requestId:crypto.randomUUID(),
  name:'Local Dashboard LaunchLab',symbol:'LDLL',
  description:'Real dashboard-to-worker acceptance on local validator',
  metadataUri:'https://example.com/launchlab-qa.json',
  tokenStandard:'spl',decimals:6,devBuySol:0.015,
  createPool:true,snipeCount:0,dryRun:false,
  adminPrivateKey:bs58.encode(admin.secretKey),
  temporaryRecoveryAccepted:true,
  startTrading:true,tradingWalletCount:2,
  tradingSolToDistribute:1,tradingStrategy:'INCREASE_MAKERS_VOLUME',
 };
 const res=await launchPOST(request('http://127.0.0.1:3000/api/launch',body));
 const output=await res.json();
 assert(res.status===200&&output.ok===true,
   'LAUNCHLAB_REAL_DASHBOARD_LAUNCH_FAILED_'+JSON.stringify(output));
 const data=output.data||{};
 assert(data.bundleStatus==='landed'&&data.platformFeeStatus==='confirmed'&&
   data.tradingSession?.sessionId&&data.tradingSession?.status==='starting',
   'LAUNCHLAB_REAL_DASHBOARD_HANDOFF_INCOMPLETE_'+JSON.stringify(data));
 sessionId=data.tradingSession.sessionId;
 const savedPath=path.join(process.env.SESSION_DIR,sessionId+'_session.json');
 const saved=JSON.parse(fs.readFileSync(savedPath,'utf8'));
 assert(saved.tokenAddress===data.mintAddress&&
   saved.poolKeys?.poolId===data.poolId&&
   saved.poolKeys?.poolType==='LaunchLab'&&
   saved.wallets?.length===2,
   'LAUNCHLAB_REAL_DASHBOARD_SAVED_SESSION_POOL_MISMATCH');
 const mgr=getSessionManager();
 const off=mgr.events.on(sessionId,e=>sessionEvents.push(e));
 const buys=()=>new Set(sessionEvents.filter(e=>e.kind==='swap'&&
   e.data?.type==='buy'&&e.data.tx).map(e=>e.data.wallet));
 const sells=()=>new Set(sessionEvents.filter(e=>e.kind==='swap'&&
   e.data?.type==='sell'&&e.data.tx).map(e=>e.data.wallet));
 await until(()=>buys().size===2&&sells().size===2,210000,'BOTH_WALLETS_BUY_SELL');
 const stopRoute=require(path.join(root,'app/api/sessions/[id]/stop/route.ts')).POST;
 const stop=await stopRoute(request('http://127.0.0.1:3000/api/sessions/'+sessionId+'/stop'),
   {params:Promise.resolve({id:sessionId})});
 const stopped=await stop.json();
 assert(stop.status===200&&stopped.ok,
   'LAUNCHLAB_REAL_DASHBOARD_STOP_FAILED_'+JSON.stringify(stopped));
 await until(()=>sessionEvents.some(x=>x.kind==='status'&&
   x.data?.status==='completed'),160000,'SESSION_CUSTODY_FINALITY');
 off();
 const trades=listTradeJournal(sessionId).filter(x=>x.kind==='swap');
 assert(trades.filter(x=>x.state==='confirmed').length>=4,
   'LAUNCHLAB_REAL_WORKER_NO_CONFIRMED_SWAPS');
 let earned=0n;
 const custody=listCustodyJournal(sessionId);
 for(const w of saved.wallets){
   const payout=readLapFeePayout(sessionId,w.address);
   assert(payout?.state==='paid'&&payout.signature&&
     custody.some(x=>x.signature===payout.signature&&x.state==='confirmed')&&
     listOutstandingLapFees(sessionId,w.address).length===0,
     'LAUNCHLAB_REAL_FEE_PAYOUT_UNCONFIRMED_'+w.address);
   earned+=BigInt(payout.feeLamports);
   const tokens=await conn.getTokenAccountsByOwner(
     new PublicKey(w.address),{mint:new PublicKey(data.mintAddress)},'finalized');
   for(const account of tokens.value){
     const balance=(await conn.getTokenAccountBalance(account.pubkey,'finalized')).value.amount;
     assert(balance==='0','LAUNCHLAB_REAL_WALLET_TOKENS_NOT_RECOVERED');
   }
 }
 const afterPayee=await conn.getBalance(payee.publicKey,'finalized');
 assert(earned>0n&&afterPayee===launchPlatformFeeLamports('launchlab')+15_000_000+Number(earned),
   'LAUNCHLAB_REAL_LAUNCH_DISTRIBUTION_TRADE_FEE_MISMATCH_'+afterPayee);
 console.log('REAL_LAUNCHLAB_DASHBOARD_TO_WORKER_FINALIZED_PASS='+JSON.stringify({
   sessionId,mint:data.mintAddress,pool:data.poolId,
   launchSignature:data.platformFeeSignature,buyWallets:buys().size,
   sellWallets:sells().size,confirmedTrades:trades.filter(t=>t.state==='confirmed').length,
   originalWorker:true,stopped:true,tokenBalancesRecovered:true,
   launchFeeLamports:launchPlatformFeeLamports('launchlab'),
   distributionFeeLamports:15_000_000,tradeFeesLamports:String(earned),
   payeeLamports:afterPayee,mainnetSolSpent:0,
 }));
}
main().then(()=>process.exit(0)).catch(e=>{
 console.error('REAL_LAUNCHLAB_DASHBOARD_WORKER_FAILURE='+String(e?.stack||e).slice(0,9000));
 process.exitCode=1;
 if(sessionId){
  try{const mgr=getSessionManager();mgr.stopSession(sessionId).catch(()=>{});}catch{}
 }
});

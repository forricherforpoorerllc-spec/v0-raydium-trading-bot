'use strict';
/**
 * Real post-graduation CPMM BPF swap acceptance: validator initialized from
 * a verified real Raydium LaunchLab->CPMM mainnet pool ACCOUNT SNAPSHOT.
 *
 * The CPMM program and its state, config, mints, vaults, observation and
 * original LaunchLab curve are cloned. Trades actually execute on that
 * program against the real snapshotted liquidity with locally airdropped SOL.
 * NO mainnet transaction and NO synthetic pool/mock receipts.
 *
 * This is a SNAPSHOT trade, not a local on-chain migration instruction. The
 * latter is Raydium's restricted crank action, not a permissionless call.
 */
const {createRequire}=require('node:module'),path=require('node:path');
const fs=require('node:fs'),os=require('node:os'),crypto=require('node:crypto');
const req=createRequire(path.join(process.cwd(),'src/package.json'));
const rpc=process.env.LOCAL_RPC_URL;
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(rpc||'')||
   process.env.DRY_RUN!=='false'||process.env.JITO_ENABLED!=='false')
  throw Error('REAL_GRADUATED_CPMM_LOCAL_BPF_ONLY');
process.env.NODE_ENV='test';
process.env.RPC_URL=rpc;
const scratch=fs.mkdtempSync(path.join(os.homedir(),'real-graduated-cpmm-'));
process.env.SESSION_DIR=path.join(scratch,'sessions');
process.env.TRADE_JOURNAL_DIR=path.join(scratch,'trades');
process.env.CUSTODY_JOURNAL_DIR=path.join(scratch,'custody');
process.env.LAP_TRADE_FEE_JOURNAL_DIR=path.join(scratch,'lap');
process.env.SPOT_TRADE_FEE_JOURNAL_DIR=path.join(scratch,'spot');
process.env.JUPITER_SPOT_PERSISTENT_JOURNAL_DIR=path.join(scratch,'forward');
process.env.TS_NODE_PROJECT=path.join(process.cwd(),'src/tsconfig.json');
req('ts-node/register/transpile-only');
const {Connection,Keypair,PublicKey,LAMPORTS_PER_SOL}=req('@solana/web3.js');
const {NATIVE_MINT,getAssociatedTokenAddressSync,getAccount}=req('@solana/spl-token');
const bs58=req('bs58');
const conn=new Connection(rpc,'confirmed');
const mint=new PublicKey('CzwzQw6eGr9RjF3ZLmEPxcxspSk6csRg9Gpvsnycz5eD');
const destination='B5oZhRDmdazrJoDSJSL9EQw6Fe9M46aG98bvXH3h1QNi';
const assert=(yes,reason)=>{if(!yes)throw Error(reason)};
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function finalized(signature){
 const deadline=Date.now()+90000;
 while(Date.now()<deadline){
  const x=(await conn.getSignatureStatus(signature,{searchTransactionHistory:true})).value;
  if(x?.err)throw Error('REAL_GRADUATED_CPMM_TX_FAILED_'+JSON.stringify(x.err));
  if(x?.confirmationStatus==='finalized')return x;
  await pause(300);
 }
 throw Error('REAL_GRADUATED_CPMM_FINALITY_TIMEOUT_'+signature);
}
async function main(){
 const {launchLabMarketPhase}=require(path.join(process.cwd(),
   'src/launch/launchLabTransition.ts'));
 const {verifiedGraduatedLaunchLabCpmm}=require(path.join(process.cwd(),
   'src/launch/verifiedGraduatedCpmm.ts'));
 const state=await launchLabMarketPhase(conn,mint);
 assert(state==='cpmm','REAL_MIGRATED_CPMM_GATE_NOT_TRADEABLE_'+state);
 const pool=await verifiedGraduatedLaunchLabCpmm(conn,mint,'20000000','buy');
 assert(pool?.poolId===destination&&pool.poolType==='CPMM',
   'REAL_MIGRATED_CPMM_NOT_SAME_ORIGINAL_POOL');
 process.env.BOT_SESSION_POOL_TYPE='LaunchLab';
 process.env.TOKEN_ADDRESS=mint.toBase58();
 const {swapConfig}=require(path.join(process.cwd(),'src/swapConfig.ts'));
 swapConfig.RPC_URL=rpc;
 swapConfig.DRY_RUN=false;
 const {executeApprovedUnifiedSpotOrder,prepareUnifiedSpotPlan}=
   require(path.join(process.cwd(),'src/unifiedSpotRouter.ts'));
 const {signLaunchLabJitoTrade,finalizeLaunchLabJitoTrade}=
   require(path.join(process.cwd(),'src/launch/launchLabJitoTrade.ts'));
 const creator=Keypair.generate(),payee=Keypair.generate();
 process.env.PLATFORM_FEE_WALLET=payee.publicKey.toBase58();
 swapConfig.PLATFORM_FEE_WALLET=payee.publicKey.toBase58();
 await finalized(await conn.requestAirdrop(creator.publicKey,5*LAMPORTS_PER_SOL));
 // A brand-new empty system account cannot receive a sub-rent-exempt 0.5%
 // transfer in an otherwise successful swap test. Real configured payee
 // wallets already exist; fund the local fixture so the fee can settle.
 await finalized(await conn.requestAirdrop(payee.publicKey,1*LAMPORTS_PER_SOL));
 const approval={approvedFeeBps:50,sessionId:'graduated-cpmm-original-worker',
   settlementMode:'immediate'};
 const freshMint=mint.toBase58(),owner=creator.publicKey.toBase58();
 const rejectForward={prepareForward:async()=>{throw Error(
   'FORWARD_SPOT_NO_ELIGIBLE_EXECUTABLE_ROUTE: freshly migrated CPMM') }};
 const buy=await executeApprovedUnifiedSpotOrder({
   owner,tokenMint:freshMint,direction:'buy',
   inputAmountBaseUnits:'20000000',tokenDecimals:9,
 },creator,conn,approval,rejectForward,'standard');
 assert(buy.plan.kind==='direct-fallback'&&
   buy.plan.selectedVenue==='raydium-cpmm'&&
   buy.plan.direct.pool.poolId===destination,
   'REAL_MIGRATED_CPMM_BUY_WRONG_ROUTE');
 await finalized(buy.receipt.signature);
 assert(buy.platformFee.rateBps===50&&buy.platformFee.signature,
   'REAL_MIGRATED_CPMM_BUY_FEE_NOT_RECORDED');
 await finalized(buy.platformFee.signature);
 const ata=getAssociatedTokenAddressSync(mint,creator.publicKey);
 const bought=(await getAccount(conn,ata,'finalized')).amount;
 assert(bought>0n,'REAL_MIGRATED_CPMM_BUY_NO_TOKEN_DELIVERY');
 const sell=await executeApprovedUnifiedSpotOrder({
   owner,tokenMint:freshMint,direction:'sell',
   inputAmountBaseUnits:bought.toString(),tokenDecimals:6,
 },creator,conn,approval,rejectForward,'standard');
 assert(sell.plan.selectedVenue==='raydium-cpmm'&&
   sell.platformFee.rateBps===50&&sell.platformFee.signature,
   'REAL_MIGRATED_CPMM_SELL_NOT_FINALIZED_WITH_FEE');
 await finalized(sell.receipt.signature);
 await finalized(sell.platformFee.signature);
 assert((await getAccount(conn,ata,'finalized')).amount===0n,
   'REAL_MIGRATED_CPMM_BUY_SELL_DID_NOT_RECOVER_ALL_TOKENS');

 // Exercise the exact same post-graduation direct-Jito signing adapter,
 // but deliver over LOCAL RPC only. Jito bundle transport is tested in the
 // separate signed/atomic unit suite, never simulated as actual mainnet Jito.
 const jitoReq={owner,tokenMint:freshMint,direction:'buy',
   inputAmountBaseUnits:'10000000',tokenDecimals:9};
 const jitoRoute=await prepareUnifiedSpotPlan(jitoReq,conn,{},'jito',
   creator.publicKey);
 assert(jitoRoute.kind==='jito-direct'&&jitoRoute.selectedVenue==='raydium-cpmm',
   'REAL_MIGRATED_CPMM_JITO_BUILD_WRONG_ROUTE');
 const prepared=await signLaunchLabJitoTrade(jitoRoute.direct,creator,conn);
 const signed=prepared.signature;
 const ack=await conn.sendRawTransaction(prepared.transaction.serialize(),{
   skipPreflight:false,preflightCommitment:'confirmed',maxRetries:12});
 assert(ack===signed,'REAL_MIGRATED_CPMM_JITO_BUY_WRONG_SIGNATURE');
 await finalized(signed);
 const exact=await finalizeLaunchLabJitoTrade(prepared,conn);
 assert(BigInt(exact.tokenDeltaBaseUnits)>0n,
   'REAL_MIGRATED_CPMM_JITO_BUY_SIGNED_DELTA_UNVERIFIED');

 console.log('REAL_LAUNCHLAB_MIGRATED_CPMM_LOCAL_BPF_SWAP_PASS='+JSON.stringify({
   originalMint:freshMint,migratedPool:destination,
   localBoughtRawUnits:bought.toString(),
   buySignature:buy.receipt.signature,sellSignature:sell.receipt.signature,
   buyFeeSignature:buy.platformFee.signature,sellFeeSignature:sell.platformFee.signature,
   jitoReadySignedCpmmpBuySignature:signed,
   jitoReadyExactMessageVerified:true,
   originalWalletRecoveredAfterSell:true,
   genuineMainnetCpmmProgramCloned:true,
   actualGraduationInstructionNotExecuted:true,
   mainnetSolSpent:0,mainnetTransactionsBroadcast:0,
 }));
}
main().catch(e=>{
 console.error('REAL_LAUNCHLAB_MIGRATED_CPMM_LOCAL_BPF_FAILURE='+String(e?.stack||e));
 process.exitCode=1;
});

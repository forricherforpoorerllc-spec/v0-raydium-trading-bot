'use strict';
/**
 * Strict read-only on-chain acceptance of an ALREADY graduated real LaunchLab
 * SOL curve and its exact Raydium CPMM destination. No wallet, signer,
 * airdrop, create, Jito, or mainnet transaction is used.
 *
 * These are public Raydium launchpad token addresses surfaced as graduated;
 * our SDK must independently prove status 2, quote SOL, origin/program/config
 * binding and executable liquidity. A webpage graduation label is NOT proof.
 */
const {createRequire}=require('node:module');
const path=require('node:path');
const req=createRequire(path.join(process.cwd(),'src/package.json'));
process.env.TS_NODE_PROJECT=path.join(process.cwd(),'src/tsconfig.json');
req('ts-node/register/transpile-only');
const {Connection,PublicKey}=req('@solana/web3.js');
const {NATIVE_MINT}=req('@solana/spl-token');
const {LaunchpadPool,LAUNCHPAD_PROGRAM,getPdaLaunchpadPoolId}=
  req('@raydium-io/raydium-sdk-v2');
const {readLaunchLabGraduation}=
  require(path.join(process.cwd(),'src/launch/graduationStatus.ts'));
const {verifiedGraduatedLaunchLabCpmm}=
  require(path.join(process.cwd(),'src/launch/verifiedGraduatedCpmm.ts'));
const {launchLabMarketPhase}=
  require(path.join(process.cwd(),'src/launch/launchLabTransition.ts'));
const endpoint=process.env.SOURCE_RPC_URL;
if(typeof endpoint!=='string'||!/^https:/.test(endpoint))
  throw Error('LAUNCHLAB_MAINNET_READONLY_RPC_REQUIRED');
const connection=new Connection(endpoint,'confirmed');
const MINTS=[
  'CzwzQw6eGr9RjF3ZLmEPxcxspSk6csRg9Gpvsnycz5eD',
  '3Tg6YnNrfPdFfsY14MaNsDMWLseAyrUDS3myJtbaJN6f',
  '62nCxgQbrumcv5RnDrT7rQVv4rbAqhtseG26D3sE2EPR',
  'BGtTkNXH8kqUW6cSZzEm8XyMMzZoQDuxZTFijz7ETW9c',
  '3YhnvKtCy5w57o4THN67rdzVf7QHB5uDsXGcVCzgbonk',
  'GnYufMbTAMz1DzkSN2DmwkBzjMTLkM22WvQuN1VCbonk',
  'EyKySnUosTVm5GrGAfqA3bHNiVNytqtrRWYPSTndbonk',
  '4EW99e3YQhbZuXTgQmK1ttZseQ1EFXfjUeReCRrzudAo',
];
const a=(v,label)=>{if(!v)throw Error(label)};
(async()=>{
  let inspected=0;
  for(const raw of MINTS){
    let mint;
    try{mint=new PublicKey(raw)}catch{continue}
    const curve=getPdaLaunchpadPoolId(LAUNCHPAD_PROGRAM,mint,NATIVE_MINT).publicKey;
    try{
      const account=await connection.getAccountInfo(curve,'confirmed');
      if(!account||!account.owner.equals(LAUNCHPAD_PROGRAM)){
        console.log('MAINNET_LAUNCHLAB_CANDIDATE_NOT_SOL_CURVE '+raw);continue;
      }
      const pool=LaunchpadPool.decode(account.data);
      const status=Number(pool.status);
      const quote=pool.mintB.toBase58();
      if(!pool.mintA.equals(mint)||!pool.mintB.equals(NATIVE_MINT)||Number(pool.migrateType)!==1){
        console.log('MAINNET_LAUNCHLAB_CANDIDATE_UNSUPPORTED_PAIR '+raw+
          ' quote='+quote+' migration='+pool.migrateType);continue;
      }
      inspected++;
      console.log('MAINNET_LAUNCHLAB_CANDIDATE_CURVE '+raw+
        ' status='+status+' quote='+quote);
      if(status!==2)continue;
      const graduation=await readLaunchLabGraduation(connection,mint,curve);
      console.log('MAINNET_LAUNCHLAB_GRADUATION '+JSON.stringify({
        mint:raw,curve:curve.toBase58(),phase:graduation.phase,
        migratedPool:graduation.canonicalDestinationPool,
        destinationVerified:graduation.destinationPoolProgramVerified,
      }));
      if(graduation.phase!=='migration-confirmed')continue;
      const state=await launchLabMarketPhase(connection,mint);
      a(state==='cpmm','LAUNCHLAB_MAINNET_CPMM_READINESS_NOT_VERIFIED');
      const buy=await verifiedGraduatedLaunchLabCpmm(connection,mint,'1000000','buy');
      a(buy&&buy.poolType==='CPMM'&&
        buy.poolId===graduation.canonicalDestinationPool,
        'LAUNCHLAB_MAINNET_CPMM_ROUTE_NOT_SAME_PROVEN_DESTINATION');
      console.log('REAL_MAINNET_LAUNCHLAB_GRADUATED_CPMM_READONLY_PASS='+
        JSON.stringify({
          mint:raw,originalCurve:curve.toBase58(),originalStatus:status,
          verifiedProgram:LAUNCHPAD_PROGRAM.toBase58(),
          quotedCurrency:NATIVE_MINT.toBase58(),
          migratedCpmmPool:buy.poolId,cpmmReadiness:'executable-buy-quote',
          realOnchainGraduation:true,mainnetSolSpent:0,transactionsBroadcast:0,
        }));
      return;
    }catch(error){
      console.log('MAINNET_LAUNCHLAB_CANDIDATE_READ_FAILURE '+raw+' '+
        String(error?.message||error).slice(0,300));
    }
  }
  throw Error('REAL_MAINNET_LAUNCHLAB_GRADUATION_PROOF_NOT_AVAILABLE: '+inspected+
    ' SOL LaunchLab curves inspected, zero fully verified liquid migrations');
})().catch(e=>{
  console.error('REAL_MAINNET_LAUNCHLAB_GRADUATION_READONLY_FAILURE='+String(e?.stack||e));
  process.exitCode=1;
});

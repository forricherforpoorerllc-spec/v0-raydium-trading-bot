'use strict';
/** Lists exact authenticated mainnet accounts for copying into a LOCAL
 * validator, for real CPMM BPF swap acceptance. No mainnet writes. */
const {createRequire}=require('node:module'),path=require('node:path');
const req=createRequire(path.join(process.cwd(),'src/package.json'));
const {Connection,PublicKey}=req('@solana/web3.js');
const {NATIVE_MINT}=req('@solana/spl-token');
const {CpmmPoolInfoLayout,LaunchpadPool,LAUNCHPAD_PROGRAM,
  CREATE_CPMM_POOL_PROGRAM,getPdaLaunchpadPoolId}=req('@raydium-io/raydium-sdk-v2');
const source=process.env.SOURCE_RPC_URL;
if(!source||!/^https:/.test(source))throw Error('LOCAL_CLONE_SOURCE_MAINNET_RPC_REQUIRED');
const mint=new PublicKey('CzwzQw6eGr9RjF3ZLmEPxcxspSk6csRg9Gpvsnycz5eD');
const pool=new PublicKey('B5oZhRDmdazrJoDSJSL9EQw6Fe9M46aG98bvXH3h1QNi');
const conn=new Connection(source,'confirmed');
const addr=p=>p.toBase58();
(async()=>{
 const curve=getPdaLaunchpadPoolId(LAUNCHPAD_PROGRAM,mint,NATIVE_MINT).publicKey;
 const [original,current]=await Promise.all([
   conn.getAccountInfo(curve,'confirmed'),conn.getAccountInfo(pool,'confirmed')
 ]);
 if(!original?.owner.equals(LAUNCHPAD_PROGRAM)||
    !current?.owner.equals(CREATE_CPMM_POOL_PROGRAM))
   throw Error('GRADUATED_POOL_ONCHAIN_PROGRAM_OWNERS_MISMATCH');
 const launch=LaunchpadPool.decode(original.data);
 const state=CpmmPoolInfoLayout.decode(current.data);
 if(!launch.mintA.equals(mint)||!launch.mintB.equals(NATIVE_MINT)||
    Number(launch.status)!==2||
    ![state.mintA.toBase58(),state.mintB.toBase58()].includes(addr(mint))||
    ![state.mintA.toBase58(),state.mintB.toBase58()].includes(addr(NATIVE_MINT)) )
   throw Error('GRADUATED_POOL_STATE_VERIFICATION_FAILED');
 // Raydium LaunchLab and CPMM have distinct per-program config accounts:
 // original global curve config is NOT necessarily the CPMM fee config.
 const keys=[pool,curve,mint,NATIVE_MINT,
   state.configId,state.vaultA,state.vaultB,state.observationId,
   state.lpMint,launch.platformId,launch.configId];
 const unique=[...new Set(keys.filter(Boolean).map(addr))];
 for(const id of unique){
   const account=await conn.getAccountInfo(new PublicKey(id),'confirmed');
   if(!account)throw Error('GRADUATED_CLONE_DEPENDENCY_MISSING_'+id);
 }
 console.log('REAL_GRADUATED_CPMM_CLONE_ACCOUNT_LIST='+JSON.stringify({
   mint:addr(mint),pool:addr(pool),curve:addr(curve),accounts:unique,
   launchProgram:addr(LAUNCHPAD_PROGRAM),
   cpmmProgram:addr(CREATE_CPMM_POOL_PROGRAM),
 }));
})().catch(e=>{console.error(String(e.stack||e));process.exitCode=1});

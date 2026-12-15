'use strict';
// Private local-Solana test only. The existing trading subprocess, router,
// Raydium signer, submission, finality and fee logic stay unmodified.
// We supply local-chain discovery for a mint absent from public DEX indexes.
const Module=require('node:module'),path=require('node:path');
const {createRequire}=Module;
const req=createRequire(path.join(process.cwd(),'src/package.json'));
const rpc=process.env.RPC_URL||'',mint=process.env.QA_LOCAL_SESSION_MINT||'',pool=process.env.QA_LOCAL_SESSION_POOL||'';
if(!/^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/.test(rpc)||
   process.env.DRY_RUN!=='false'||process.env.JITO_ENABLED!=='false'||!mint||!pool)
  throw Error('LOCAL_SESSION_HOOK_MUST_USE_LOOPBACK_ONLY');
const {Connection,PublicKey,Keypair}=req('@solana/web3.js');
const {Raydium}=req('@raydium-io/raydium-sdk-v2');
const conn=new Connection(rpc,'confirmed');
async function verifiedLocalPool(token){
  if(token!==mint)throw Error('LOCAL_SESSION_WRONG_MINT');
  const a=await conn.getAccountInfo(new PublicKey(pool),'confirmed');
  if(!a||a.owner.toBase58()!=='675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8')
    throw Error('LOCAL_SESSION_NOT_REAL_RAYDIUM_POOL');
  const sdk=await Raydium.load({
    owner:Keypair.generate(),connection:conn,cluster:'mainnet',
    disableFeatureCheck:true,disableLoadToken:true,blockhashCommitment:'confirmed'
  });
  const {poolInfo}=await sdk.liquidity.getPoolInfoFromRpc({poolId:pool});
  if(poolInfo?.id!==pool)throw Error('LOCAL_SESSION_POOL_ID_MISMATCH');
  const sides=[poolInfo.mintA?.address,poolInfo.mintB?.address];
  if(!sides.includes(mint)||!sides.includes('So11111111111111111111111111111111111111112'))
    throw Error('LOCAL_SESSION_NOT_SOL_TOKEN_PAIR');
  return {poolId:pool,poolType:'AMM',poolInfo,pumpStage:null};
}
const previous=Module._load;
Module._load=function(request,parent,isMain){
  const resolved=Module._resolveFilename(request,parent,isMain);
  const exports=previous.apply(this,arguments);
  if(resolved.endsWith('/src/pool-keys.ts')&&!exports.__qaLocal){
    const saved=exports.getPoolInfoForToken;
    exports.getPoolInfoForToken=(token,...args)=>token===mint?
      verifiedLocalPool(token):saved(token,...args);
    Object.defineProperty(exports,'__qaLocal',{value:true});
  }
  if(resolved.endsWith('/src/authorizedSpotForward.ts')&&!exports.__qaLocal){
    const saved=exports.prepareForwardSpotPlan;
    exports.prepareForwardSpotPlan=(request,...args)=>{
      if(request?.tokenMint===mint)
        throw Error('FORWARD_SPOT_NO_ELIGIBLE_EXECUTABLE_ROUTE: local mint not in public Jupiter index');
      return saved(request,...args);
    };
    Object.defineProperty(exports,'__qaLocal',{value:true});
  }
  return exports;
};

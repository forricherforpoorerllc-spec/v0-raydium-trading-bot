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
const BN=req('bn.js');
const {OnlinePumpAmmSdk,PUMP_AMM_SDK}=req('@pump-fun/pump-swap-sdk');
const {TransactionMessage,VersionedTransaction,ComputeBudgetProgram}=req('@solana/web3.js');
const conn=new Connection(rpc,'confirmed');
const online=new OnlinePumpAmmSdk(conn);
let builderCalls=0;
async function verifiedLocalPool(token){
  if(token!==mint)throw Error('LOCAL_SESSION_WRONG_MINT');
  const a=await conn.getAccountInfo(new PublicKey(pool),'confirmed');
  if(!a||a.owner.toBase58()!=='pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA')
    throw Error('LOCAL_SESSION_NOT_REAL_PUMPSWAP_POOL');
  // Real on-chain identity and SOL quote validation is ALSO enforced by
  // verifySolQuotedPumpMarket before any PumpPortal payload is accepted.
  return {poolId:pool,poolType:'PumpSwap',pumpStage:'graduated',
    poolInfo:{type:'PumpSwap',mint,dexId:'pump-amm',pairAddress:pool}};

}
const previous=Module._load;
Module._load=function(request,parent,isMain){
  const resolved=Module._resolveFilename(request,parent,isMain);
  const exports=previous.apply(this,arguments);
  // Only the unsigned private-pool transaction BUILDER is local instead
  // of public PumpPortal, which cannot index validator-only mints.
  // The existing production adapter validates this exact unsigned payload,
  // signs it, stores the signature and submits it to the authentic BPF.
  if(resolved.endsWith('/node-fetch/lib/index.js') &&
     parent?.filename?.endsWith('/src/RaydiumSwap.ts')){
    const regularFetch=exports;
    return async function localPoolBuilder(url,options){
      if(url!=='https://pumpportal.fun/api/trade-local')
        return regularFetch(url,options);
      const body=JSON.parse(String(options?.body||'{}'));
      if(body.mint!==mint||body.pool!=='pump-amm'||
         !['buy','sell'].includes(body.action)||
         !body.publicKey||!Number.isFinite(Number(body.amount)))
        throw Error('LOCAL_PUMPSWAP_UNSIGNED_BUILD_WRONG_INTENT');
      const wallet=new PublicKey(body.publicKey);
      const current=await online.swapSolanaState(new PublicKey(pool),wallet);
      const fraction=Number(body.slippage);
      if(!Number.isFinite(fraction)||fraction<0||fraction>25)
        throw Error('LOCAL_PUMPSWAP_SLIPPAGE_INVALID');
      const [whole,dec='']=String(body.amount).split('.');
      if(!/^[0-9]+$/.test(whole)||!/^[0-9]*$/.test(dec))
        throw Error('LOCAL_PUMPSWAP_AMOUNT_INVALID');
      const decimals=body.action==='buy'?9:6;
      if(dec.length>decimals)throw Error('LOCAL_PUMPSWAP_AMOUNT_TOO_PRECISE');
      const n=BigInt(whole)*10n**BigInt(decimals)+
        BigInt(dec.padEnd(decimals,'0')||'0');
      const inputs=body.action==='buy'?
        await PUMP_AMM_SDK.buyQuoteInput(current,new BN(n.toString()),fraction,{v2:false}):
        await PUMP_AMM_SDK.sellBaseInput(current,new BN(n.toString()),fraction,{v2:false});
      const ix=Array.isArray(inputs)?inputs:inputs?.instructions;
      if(!Array.isArray(ix)||!ix.some(x=>
        x.programId.toBase58()==='pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA'))
        throw Error('LOCAL_PUMPSWAP_REAL_SDK_TRADE_INSTRUCTIONS_MISSING');
      const recent=await conn.getLatestBlockhash('confirmed');
      const tx=new VersionedTransaction(new TransactionMessage({
        payerKey:wallet,recentBlockhash:recent.blockhash,
        instructions:[ComputeBudgetProgram.setComputeUnitLimit({units:450000}),...ix],
      }).compileToV0Message());
      // Diagnose exactly which account this real local BPF instruction
      // expects, without changing the original signed execution path.
      const inspected=await conn.simulateTransaction(tx,{sigVerify:false,commitment:'confirmed'});
      if(inspected.value.err){
        process.stderr.write('LOCAL_PUMPSWAP_REAL_PROGRAM_SIMULATION='+JSON.stringify({
          action:body.action,pool,mint,owner:wallet.toBase58(),
          err:inspected.value.err,logs:inspected.value.logs,
        })+'\n');
        throw Error('LOCAL_PUMPSWAP_PROGRAM_REQUIRES_ACCOUNT_REVIEW');
      }
      builderCalls++;
      process.stderr.write('LOCAL_PUMPSWAP_OFFICIAL_SDK_UNSIGNED_BUILDER='+JSON.stringify({
        count:builderCalls,action:body.action,tradeVersion:'v1',ixCount:ix.length,
        pool,mint,amount:String(body.amount)})+'\n');
      return {ok:true,status:200,arrayBuffer:async()=>tx.serialize(),text:async()=>''};
    };
  }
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

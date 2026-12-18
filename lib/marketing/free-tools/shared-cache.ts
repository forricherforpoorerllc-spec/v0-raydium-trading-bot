import type {TokenReport} from "./core"
import {key,type ToolState} from "./state"
import {randomUUID} from "node:crypto"
const TTL=90,LEASE=120000
const RELEASE=`if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0`
function decode(raw:unknown,mint:string):TokenReport|null{
  if(typeof raw!=="string"||raw.length>100000)return null
  try{
    const v=JSON.parse(raw)
    const age=Date.now()-Date.parse(v?.checkedAt)
    if(v?.mint!==mint||!["SPL Token","Token-2022"].includes(v.program)||!Array.isArray(v.markets)||!v.metadata||!v.graduation||!Number.isFinite(age)||age< -5000||age>=TTL*1000)return null
    return v as TokenReport
  }catch{return null}
}
const pause=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms))
/** Shared result TTL is not extended by reading. Concurrent misses wait briefly for the same mint. */
export async function sharedTokenLookup(state:ToolState,mint:string,load:()=>Promise<TokenReport>,hit:()=>void=()=>{}):Promise<TokenReport>{
  const cacheKey=key("token:"+mint),lockKey=key("token-lock:"+mint)
  const prior=decode(await state.command(["GET",cacheKey]),mint)
  if(prior){hit();return prior}
  const lease=randomUUID()
  const claimed=await state.command(["SET",lockKey,lease,"NX","PX",LEASE])
  if(claimed!=="OK"){
    for(let i=0;i<4;i++){
      await pause(250)
      const result=decode(await state.command(["GET",cacheKey]),mint)
      if(result){hit();return result}
    }
    throw Error("LOOKUP_PENDING")
  }
  try{
    // Another instance may have published just before we acquired the lease.
    const second=decode(await state.command(["GET",cacheKey]),mint)
    if(second){hit();return second}
    const result=await load()
    try{const data=JSON.stringify(result);if(data.length<=100000)await state.command(["SET",cacheKey,data,"EX",TTL])}catch{/* preserve valid live result */}
    return result
  }finally{try{await state.command(["EVAL",RELEASE,1,lockKey,lease])}catch{/* lock expires */}}
}

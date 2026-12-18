/** Admission only for /api/free-tools/token. Never used by trading or launch APIs. */
import {createHmac,randomBytes,randomUUID} from "node:crypto"
import {isIP} from "node:net"
import {getToolState,key,type ToolState} from "./state"
export const LOOKUP_LIMITS={perClient:24,global:250,concurrency:3,windowMs:3600000,leaseMs:120000} as const
export class LookupBusy extends Error{
  constructor(public readonly retryAfter:number){super("LOOKUP_BUSY")}
}
type HeaderReader={get(name:string):string|null}
const localSalt=randomBytes(32)
/** Trust only the configured number of proxy hops from the RIGHT of XFF.
 * Default is deliberately anonymous when the production proxy boundary is not verified. */
export function clientBucket(headers:HeaderReader,configured=process.env.FREE_TOOLS_TRUSTED_PROXY_HOPS):string{
  const hops=Number(configured)
  let address="anonymous"
  if(configured&&Number.isInteger(hops)&&hops>=1&&hops<=8){
    const raw=headers.get("x-forwarded-for")||""
    if(raw.length<=1024){
      const parts=raw.split(",").map(x=>x.trim())
      const candidate=parts[parts.length-hops]
      if(candidate&&isIP(candidate))address=candidate.toLowerCase()
    }
  }
  const secret=process.env.FREE_TOOLS_RATE_LIMIT_SALT
  return address==="anonymous"?"anonymous":createHmac("sha256",secret||localSalt).update(address).digest("hex")
}
type Bucket={reset:number;count:number}
export class MemoryLookupGate{
  private clients=new Map<string,Bucket>()
  private total:Bucket={reset:0,count:0}
  private active=0
  constructor(private now=()=>Date.now()){}
  enter(client:string):()=>void{
    const now=this.now()
    if(now>=this.total.reset){this.total={reset:now+LOOKUP_LIMITS.windowMs,count:0};for(const [k,v] of this.clients)if(v.reset<=now)this.clients.delete(k)}
    const old=this.clients.get(client)
    const current=!old||now>=old.reset?{reset:now+LOOKUP_LIMITS.windowMs,count:0}:old
    if(this.total.count>=LOOKUP_LIMITS.global)throw new LookupBusy(Math.max(1,Math.ceil((this.total.reset-now)/1000)))
    if(current.count>=LOOKUP_LIMITS.perClient)throw new LookupBusy(Math.max(1,Math.ceil((current.reset-now)/1000)))
    if(this.active>=LOOKUP_LIMITS.concurrency)throw new LookupBusy(2)
    current.count++;this.clients.set(client,current);this.total.count++;this.active++
    let released=false
    return ()=>{if(!released){released=true;this.active=Math.max(0,this.active-1)}}
  }
}
/** All three checks and increments are atomic at the shared Redis server.
 * The expiring lease prevents a crashed lookup from blocking tools forever. */
export const SHARED_ADMIT_SCRIPT=`
local t=redis.call('TIME')
local now=tonumber(t[1])*1000+math.floor(tonumber(t[2])/1000)
local global=tonumber(redis.call('GET',KEYS[1]) or '0')
local client=tonumber(redis.call('GET',KEYS[2]) or '0')
redis.call('ZREMRANGEBYSCORE',KEYS[3],'-inf',now)
if global>=tonumber(ARGV[1]) then return {0,math.max(1,math.ceil(redis.call('PTTL',KEYS[1])/1000))} end
if client>=tonumber(ARGV[2]) then return {0,math.max(1,math.ceil(redis.call('PTTL',KEYS[2])/1000))} end
if redis.call('ZCARD',KEYS[3])>=tonumber(ARGV[3]) then return {0,2} end
if redis.call('INCR',KEYS[1])==1 then redis.call('PEXPIRE',KEYS[1],ARGV[4]) end
if redis.call('INCR',KEYS[2])==1 then redis.call('PEXPIRE',KEYS[2],ARGV[4]) end
redis.call('ZADD',KEYS[3],now+tonumber(ARGV[5]),ARGV[6])
redis.call('PEXPIRE',KEYS[3],tonumber(ARGV[5])*2)
return {1,0}
`
export async function enterSharedLookup(state:ToolState,client:string):Promise<()=>Promise<void>>{
  const lease=randomUUID(),l=LOOKUP_LIMITS
  const result=await state.command(["EVAL",SHARED_ADMIT_SCRIPT,3,key("quota:all"),key("quota:client:"+client),key("leases"),l.global,l.perClient,l.concurrency,l.windowMs,l.leaseMs,lease])
  if(!Array.isArray(result)||result.length!==2)throw Error("TOOL_STATE_UNAVAILABLE")
  if(Number(result[0])===0)throw new LookupBusy(Math.max(1,Math.min(3600,Number(result[1])||2)))
  if(Number(result[0])!==1)throw Error("TOOL_STATE_UNAVAILABLE")
  let released=false
  return async()=>{if(!released){released=true;try{await state.command(["ZREM",key("leases"),lease])}catch{/* lease expires */}}}
}
const memory=new MemoryLookupGate()
let localActive=0
/** Local concurrency protects the Node process even when shared storage is slow. */
export async function enterPublicLookup(client:string):Promise<()=>Promise<void>>{
  if(localActive>=LOOKUP_LIMITS.concurrency)throw new LookupBusy(2)
  localActive++
  try{
    const state=getToolState()
    const leave=state?await enterSharedLookup(state,client):memory.enter(client)
    let released=false
    return async()=>{if(!released){released=true;localActive--;await leave()}}
  }catch(e){localActive--;throw e}
}

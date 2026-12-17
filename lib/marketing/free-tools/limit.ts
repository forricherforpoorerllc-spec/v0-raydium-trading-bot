/** Independent, deliberately low public lookup budget.
 * In-memory limits apply per process. Production multi-instance deployment
 * requires an external shared budget if increasing the request allowance.
 * No trade RPC credentials are read by this feature.
 */
const hour=new Map<string,{reset:number;count:number}>()
let globalHour={reset:0,count:0}
let active=0
export function enterPublicLookup(client:string):()=>void{
  const now=Date.now()
  if(now>globalHour.reset)globalHour={reset:now+3600000,count:0}
  const old=hour.get(client)
  const current=!old||now>old.reset?{reset:now+3600000,count:0}:old
  if(current.count>=24||globalHour.count>=250||active>=3)throw Error("LOOKUP_BUSY")
  current.count++;hour.set(client,current)
  globalHour.count++;active++
  if(hour.size>600) {
    for (const [key,value] of hour) if(value.reset<now) hour.delete(key)
    if(hour.size>600)hour.clear()
  }
  let done=false
  return ()=>{if(!done){done=true;active=Math.max(0,active-1)}}
}

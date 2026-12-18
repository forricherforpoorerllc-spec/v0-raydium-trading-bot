/** Small aggregate counters only; independent from accounting/trading journals. */
import {getToolState,key,toolStateMode} from "./state"
import {scopes,sources,browserEvents,serverEvents,type Scope,type Source,type FreeToolEvent,type BrowserMetric} from "./metrics-schema"
const DAY=86400000,RETENTION=35*86400
type Counts=Record<string,number>
const memory=new Map<string,Counts>()
const field=(event:FreeToolEvent,scope:Scope,source:Source)=>[event,scope,source].join(":")
const allFields=new Set([...browserEvents,...serverEvents].flatMap(e=>scopes.flatMap(s=>sources.map(r=>field(e,s,r)))))
const date=(ts:number)=>new Date(ts).toISOString().slice(0,10)
function memoryIncrement(day:string,fields:Counts){
  const b=memory.get(day)||{}
  for(const [name,n] of Object.entries(fields))b[name]=(b[name]||0)+n
  memory.set(day,b)
  const oldest=date(Date.now()-DAY*34)
  for(const d of memory.keys())if(d<oldest)memory.delete(d)
}
function sanitize(raw:unknown):Counts{
  const out:Counts={}
  if(Array.isArray(raw))for(let i=0;i+1<raw.length;i+=2){
    const k=String(raw[i]),n=Number(raw[i+1])
    if(allFields.has(k)&&Number.isSafeInteger(n)&&n>=0)out[k]=n
  }
  return out
}
export const METRIC_INCREMENT_SCRIPT=`
for i=2,#ARGV,2 do redis.call('HINCRBY',KEYS[1],ARGV[i],ARGV[i+1]) end
redis.call('EXPIRE',KEYS[1],ARGV[1])
return 1
`
export const METRIC_READ_SCRIPT=`
local rows={}
for i=1,#KEYS do rows[i]=redis.call('HGETALL',KEYS[i]) end
return rows
`
function metricFields(items:readonly {event:FreeToolEvent;scope:Scope;source?:Source;amount?:number}[]):Counts{
  const out:Counts={}
  for(const {event,scope,source="unknown",amount=1} of items){
    const k=field(event,scope,source)
    if(allFields.has(k)&&Number.isSafeInteger(amount)&&amount>0&&amount<=120000)out[k]=(out[k]||0)+amount
  }
  return out
}
async function increment(items:readonly {event:FreeToolEvent;scope:Scope;source?:Source;amount?:number}[]){
  const fields=metricFields(items)
  if(!Object.keys(fields).length)return
  const day=date(Date.now()),state=getToolState()
  if(!state){memoryIncrement(day,fields);return}
  await state.command(["EVAL",METRIC_INCREMENT_SCRIPT,1,key("metrics:"+day),RETENTION,...Object.entries(fields).flat()])
}
/** Never await telemetry from the lookup path. Bound concurrent telemetry I/O and drop on failure. */
let pending=0
export function noteMetrics(...items:{event:FreeToolEvent;scope:Scope;source?:Source;amount?:number}[]){
  if(pending>=4)return
  pending++
  void increment(items).catch(()=>{/* analytics cannot disable a successful lookup */}).finally(()=>{pending--})
}
let eventWindow={reset:0,count:0}
let eventActive=0
const browserClients=new Map<string,{reset:number;count:number}>()
/** Browser telemetry has a distinct local budget. It never takes a lookup or trading permit. */
export async function ingestBrowserMetric(metric:BrowserMetric,client:string):Promise<boolean>{
  const now=Date.now()
  if(now>=eventWindow.reset){eventWindow={reset:now+3600000,count:0};browserClients.clear()}
  const old=browserClients.get(client)||{reset:eventWindow.reset,count:0}
  if(eventWindow.count>=1200||old.count>=60||eventActive>=2)return false
  eventWindow.count++;old.count++;browserClients.set(client,old);eventActive++
  try{await increment([metric]);return true}catch{return false}finally{eventActive--}
}
export async function readToolMetrics(now=Date.now()){
  const days=Array.from({length:30},(_,i)=>date(now-(29-i)*DAY))
  const state=getToolState()
  const shared=state?await state.command(["EVAL",METRIC_READ_SCRIPT,days.length,...days.map(d=>key("metrics:"+d))]):null
  if(state&&(!Array.isArray(shared)||shared.length!==days.length))throw Error("TOOL_STATE_UNAVAILABLE")
  const daily=days.map((day,i)=>({date:day,counts:state?sanitize((shared as unknown[])[i]):{...(memory.get(day)||{})}}))
  return {mode:toolStateMode(),daily,retentionDays:30}
}

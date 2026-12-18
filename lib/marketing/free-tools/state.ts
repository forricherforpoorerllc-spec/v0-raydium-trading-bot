/** Server-only state for public tools. No trading imports, credentials, or APIs. */
export interface ToolState { command(args:readonly (string|number)[]):Promise<unknown> }
export const TOOL_NAMESPACE="slt:free-tools:v1:"
export const key=(suffix:string)=>TOOL_NAMESPACE+suffix
export function makeRestToolState(endpoint:string,token:string,request:typeof fetch=fetch):ToolState{
  let url:URL
  try{url=new URL(endpoint)}catch{throw Error("TOOL_STATE_UNAVAILABLE")}
  if(url.protocol!=="https:"||url.username||url.password||url.search||url.hash||!token.trim())throw Error("TOOL_STATE_UNAVAILABLE")
  return {async command(args){
    try{
      const res=await request(url.href,{method:"POST",headers:{"Authorization":"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(args),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(1800)})
      if(!res.ok)throw Error("state HTTP")
      const data=await res.json()
      if(!data||typeof data!=="object"||!("result" in data)||data.error)throw Error("state response")
      return data.result
    }catch{throw Error("TOOL_STATE_UNAVAILABLE")}
  }}
}
let shared:ToolState|undefined
export function toolStateMode():"memory"|"shared"|"invalid"{
  const mode=process.env.FREE_TOOLS_STATE_MODE||"memory"
  return mode==="memory"||mode==="shared"?mode:"invalid"
}
/** Memory mode deliberately supports a single process only. Shared mode never falls back silently. */
export function getToolState():ToolState|null{
  const mode=toolStateMode()
  if(mode==="memory")return null
  if(mode!=="shared")throw Error("TOOL_STATE_UNAVAILABLE")
  const url=process.env.FREE_TOOLS_STATE_REST_URL,token=process.env.FREE_TOOLS_STATE_REST_TOKEN
  if(!url||!token||!process.env.FREE_TOOLS_RATE_LIMIT_SALT||process.env.FREE_TOOLS_RATE_LIMIT_SALT.length<32)throw Error("TOOL_STATE_UNAVAILABLE")
  return shared??(shared=makeRestToolState(url,token))
}

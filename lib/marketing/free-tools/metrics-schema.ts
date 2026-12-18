/** Shared enum-only schema: no wallet, mint, URL, IP, identifiers or user input. */
export const scopes=["home","directory","token","graduation","metadata","calculator","other","all"] as const
export type Scope=typeof scopes[number]
export const sources=["direct","search","social","referral","internal","unknown"] as const
export type Source=typeof sources[number]
export const browserEvents=["page_view","session_start","calculator_interaction","handoff"] as const
export type BrowserEvent=typeof browserEvents[number]
export const serverEvents=["lookup_ok","lookup_failed","lookup_limited","lookup_ms","cache_hit","rpc_request","rpc_failure"] as const
export type FreeToolEvent=BrowserEvent|typeof serverEvents[number]
export type BrowserMetric={event:BrowserEvent;scope:Scope;source:Source}
export function validateBrowserMetric(v:unknown):BrowserMetric|null{
  if(!v||typeof v!=="object"||Array.isArray(v))return null
  const x=v as Record<string,unknown>
  if(Object.keys(x).length!==3||!browserEvents.includes(x.event as BrowserEvent)||!scopes.includes(x.scope as Scope)||x.scope==="all"||!sources.includes(x.source as Source))return null
  if(x.event==="calculator_interaction"&&x.scope!=="calculator")return null
  if(x.event==="handoff"&&!["token","graduation","metadata","calculator"].includes(String(x.scope)))return null
  return {event:x.event as BrowserEvent,scope:x.scope as Scope,source:x.source as Source}
}
export function scopeForPath(path:string):Scope{
  switch(path){
    case "/":return "home"
    case "/tools":return "directory"
    case "/solana-token-checker":return "token"
    case "/pump-fun-graduation-checker":return "graduation"
    case "/solana-token-metadata-checker":return "metadata"
    case "/solana-token-cost-calculator":return "calculator"
    default:return "other"
  }
}
export function lookupScope(view:string|null):Scope{
  return view==="graduation"||view==="metadata"?view:"token"
}

import { NextRequest, NextResponse } from "next/server"
import { resolveMintInput } from "@/lib/marketing/free-tools/core"
import { lookupPublicToken } from "@/lib/marketing/free-tools/lookup"
import { clientBucket,enterPublicLookup,LookupBusy } from "@/lib/marketing/free-tools/limit"
import { lookupScope } from "@/lib/marketing/free-tools/metrics-schema"
import { noteMetrics } from "@/lib/marketing/free-tools/metrics"
export const runtime="nodejs"
export const dynamic="force-dynamic"
const headers={"Cache-Control":"private, no-store, max-age=0","X-Robots-Tag":"noindex, nofollow"}
function fail(message:string,status:number,retry?:number){
  return NextResponse.json({error:message},{status,headers:{...headers,...(retry?{"Retry-After":String(retry)}:{})}})
}
export async function GET(req:NextRequest){
  const raw=req.nextUrl.searchParams.get("mint")??""
  const scope=lookupScope(req.nextUrl.searchParams.get("view"))
  let mint:string
  try{mint=resolveMintInput(raw)}
  catch{return fail("Enter a valid Solana token mint or a Pump.fun coin link.",400)}
  let leave:()=>Promise<void>
  try{leave=await enterPublicLookup(clientBucket(req.headers))}
  catch(e){
    if(e instanceof LookupBusy){noteMetrics({event:"lookup_limited",scope});return fail("Free lookups are temporarily busy. Try again later.",429,e.retryAfter)}
    noteMetrics({event:"lookup_failed",scope})
    return fail("Live token information is temporarily unavailable. Try again later.",503,5)
  }
  const started=Date.now()
  try {
    const result=await lookupPublicToken(mint)
    noteMetrics({event:"lookup_ok",scope},{event:"lookup_ms",scope,amount:Math.max(1,Math.min(120000,Date.now()-started))})
    return NextResponse.json(result,{headers})
  }catch(error){
    const code=error instanceof Error?error.message:""
    noteMetrics({event:code==="LOOKUP_PENDING"?"lookup_limited":"lookup_failed",scope})
    if(code==="MINT_NOT_FOUND")return fail("No Solana mint account was found at that address.",404)
    if(code==="NOT_TOKEN_MINT")return fail("That address is not an SPL Token or Token-2022 mint.",422)
    if(code==="LOOKUP_PENDING")return fail("A lookup for this token is already running. Try again shortly.",429,2)
    return fail("Live token information is temporarily unavailable. Try again later.",503,5)
  }finally{await leave()}
}

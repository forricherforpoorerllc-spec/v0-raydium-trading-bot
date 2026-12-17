import { NextRequest, NextResponse } from "next/server"
import { resolveMintInput } from "@/lib/marketing/free-tools/core"
import { lookupPublicToken } from "@/lib/marketing/free-tools/lookup"
import { enterPublicLookup } from "@/lib/marketing/free-tools/limit"
export const runtime="nodejs"
export const dynamic="force-dynamic"
const headers={"Cache-Control":"private, no-store, max-age=0","X-Robots-Tag":"noindex, nofollow"}
function fail(message:string,status:number){
  return NextResponse.json({error:message},{status,headers})
}
export async function GET(req:NextRequest){
  const raw=req.nextUrl.searchParams.get("mint")??""
  let mint:string
  try{mint=resolveMintInput(raw)}
  catch{return fail("Enter a valid Solana token mint or a Pump.fun coin link.",400)}
  const sourceIp=req.headers.get("x-forwarded-for")?.split(",")[0]?.trim().slice(0,64)
    ||req.headers.get("x-real-ip")?.slice(0,64)||"anonymous"
  let leave:()=>void
  try{leave=enterPublicLookup(sourceIp)}
  catch{return fail("Free lookups are temporarily busy. Try again later.",429)}
  try {
    const result=await lookupPublicToken(mint)
    return NextResponse.json(result,{headers})
  }catch(error){
    const code=error instanceof Error?error.message:""
    if(code==="MINT_NOT_FOUND")return fail("No Solana mint account was found at that address.",404)
    if(code==="NOT_TOKEN_MINT")return fail("That address is not an SPL Token or Token-2022 mint.",422)
    return fail("Live token information is temporarily unavailable. Try again later.",503)
  }finally{leave()}
}

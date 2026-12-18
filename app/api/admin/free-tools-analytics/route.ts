import {NextRequest,NextResponse} from "next/server"
import {requireAdminToken} from "@/lib/admin-auth"
import {readToolMetrics} from "@/lib/marketing/free-tools/metrics"
export const runtime="nodejs"
export const dynamic="force-dynamic"
const headers={"Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow"}
export async function GET(req:NextRequest){
  const err=requireAdminToken(req)
  if(err)return err
  try{return NextResponse.json({ok:true,data:await readToolMetrics()},{headers})}
  catch{return NextResponse.json({ok:false,error:"Free-tool metrics unavailable"},{status:503,headers})}
}

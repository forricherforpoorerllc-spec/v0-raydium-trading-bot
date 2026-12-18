import {NextRequest,NextResponse} from "next/server"
import {clientBucket} from "@/lib/marketing/free-tools/limit"
import {validateBrowserMetric} from "@/lib/marketing/free-tools/metrics-schema"
import {ingestBrowserMetric} from "@/lib/marketing/free-tools/metrics"
export const runtime="nodejs"
export const dynamic="force-dynamic"
const headers={"Cache-Control":"no-store","X-Robots-Tag":"noindex, nofollow"}
function status(code:number){return new NextResponse(null,{status:code,headers})}
export async function POST(req:NextRequest){
  // Same-origin browser only, fixed tiny schema, no raw paths/referrers/addresses.
  const origin=req.headers.get("origin")
  try{if(!origin||new URL(origin).host!==req.headers.get("host")||req.headers.get("sec-fetch-site")==="cross-site")return status(403)}catch{return status(403)}
  if(req.headers.get("dnt")==="1"||req.headers.get("sec-gpc")==="1")return status(204)
  if(!req.headers.get("content-type")?.startsWith("application/json"))return status(415)
  if(Number(req.headers.get("content-length")||0)>256)return status(413)
  const reader=req.body?.getReader()
  if(!reader)return status(400)
  let size=0;const chunks:Uint8Array[]=[]
  try{
    while(true){const {value,done}=await reader.read();if(done)break;if(value){size+=value.byteLength;if(size>256){await reader.cancel();return status(413)}chunks.push(value)}}
    const metric=validateBrowserMetric(JSON.parse(Buffer.concat(chunks).toString("utf8")))
    if(!metric)return status(400)
    // Telemetry is intentionally best-effort; errors never affect a tool.
    await ingestBrowserMetric(metric,clientBucket(req.headers))
    return status(204)
  }catch{return status(400)}finally{reader.releaseLock()}
}

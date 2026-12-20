import {NextRequest,NextResponse} from 'next/server'
import {getUserId} from '@/lib/user'
import {createAutomationSession,listAutomationSessions,publicAutomationSession,
  readAutomationSession,updateAutomationSession} from '@/src/automation/sessionStore'

export const runtime='nodejs'
export const dynamic='force-dynamic'
const disabled=()=>NextResponse.json({error:'Automated trading is not enabled on this server'},
  {status:503})
function authorized(req:NextRequest){return getUserId(req)}
export async function GET(req:NextRequest){
  const userId=authorized(req)
  if(!userId)return NextResponse.json({error:'Session required'},{status:401})
  try{return NextResponse.json({enabled:process.env.AUTOMATION_LIVE_ENABLED==='true'&&
    process.env.DRY_RUN!=='true',
    sessions:listAutomationSessions().filter(s=>s.userId===userId)
      .map(publicAutomationSession)})}
  catch{return NextResponse.json({error:'Automation storage unavailable'},{status:503})}
}
export async function POST(req:NextRequest){
  const userId=authorized(req)
  if(!userId)return NextResponse.json({error:'Session required'},{status:401})
  if(process.env.AUTOMATION_LIVE_ENABLED!=='true'||process.env.DRY_RUN==='true')
    return disabled()
  if(Number(req.headers.get('content-length')||0)>4096)
    return NextResponse.json({error:'Request too large'},{status:413})
  try{
    const raw=await req.text()
    if(raw.length>4096)return NextResponse.json({error:'Request too large'},{status:413})
    const body=JSON.parse(raw)
    const created=createAutomationSession({userId,mode:body.mode,
      secretKey:body.secretKey,source:body.source,
      maxBuyLamports:body.maxBuyLamports,
      maxTotalPrincipalLamports:body.maxTotalPrincipalLamports,
      maxBuys:body.maxBuys,holdMs:body.holdMs,
      expiresAt:body.expiresAt,ownerConsent:body.ownerConsent,
      approvedFeeBps:body.approvedFeeBps})
    return NextResponse.json({session:publicAutomationSession(created)},{status:201})
  }catch(error){
    const code=error instanceof Error?error.message:'AUTOMATION_INVALID_REQUEST'
    // Never return a secret, RPC URL, filesystem path or raw parser exception.
    const safe=code.startsWith('AUTOMATION_')?code:'AUTOMATION_INVALID_REQUEST'
    return NextResponse.json({error:safe},{status:400})
  }
}
export async function DELETE(req:NextRequest){
  const userId=authorized(req)
  if(!userId)return NextResponse.json({error:'Session required'},{status:401})
  let id:string
  try{id=(await req.json()).id}catch{return NextResponse.json({error:'Invalid request'},{status:400})}
  try{
    const s=readAutomationSession(id)
    if(s.userId!==userId)return NextResponse.json({error:'Session not found'},{status:404})
    const stopped=updateAutomationSession(id,'stopping','Owner requested stop')
    return NextResponse.json({session:publicAutomationSession(stopped)})
  }catch{return NextResponse.json({error:'Session not found'},{status:404})}
}

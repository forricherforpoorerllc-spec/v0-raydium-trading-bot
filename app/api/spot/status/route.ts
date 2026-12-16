import {NextRequest,NextResponse} from 'next/server';
import {statusAuthorizedStandaloneJupiterSpot} from '@/src/jupiterSpotFlow';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store, max-age=0'};
const respond=(v:unknown,status=200)=>NextResponse.json(v,{status,headers});
export async function POST(req:NextRequest){
  if(req.headers.get('origin')!==req.nextUrl.origin||
     !req.headers.get('content-type')?.startsWith('application/json'))
    return respond({ok:false,error:'Request not authorized.'},403);
  try{
    if(Number(req.headers.get('content-length')||0)>20000)
      return respond({ok:false,error:'Request too large.'},413);
    const raw=await req.text();
    if(raw.length>20000)return respond({ok:false,error:'Request too large.'},413);
    const body=JSON.parse(raw);
    if(!body||typeof body!=='object'||Array.isArray(body)||
       typeof body.permit!=='string'||body.permit.length>2048||
       typeof body.signature!=='string'||body.signature.length>100||
       !body.order||typeof body.order!=='object')
      return respond({ok:false,error:'Invalid settlement lookup.'},400);
    const data=await statusAuthorizedStandaloneJupiterSpot({
      order:body.order,permit:body.permit,signature:body.signature,
    });
    return respond({ok:true,data});
  }catch{
    return respond({ok:false,error:'Unable to verify this settlement. No automatic retry will be made.'},400);
  }
}

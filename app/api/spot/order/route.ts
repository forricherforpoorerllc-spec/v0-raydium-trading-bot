import {NextRequest,NextResponse} from 'next/server';
import {prepareAuthorizedStandaloneJupiterSpot} from '@/src/jupiterSpotFlow';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store, max-age=0'};
const response=(data:unknown,status=200)=>NextResponse.json(data,{status,headers});
function permitted(req:NextRequest):boolean{
  return req.headers.get('origin')===req.nextUrl.origin &&
    req.headers.get('content-type')?.startsWith('application/json')===true;
}
export async function POST(req:NextRequest){
  if(!permitted(req))return response({ok:false,error:'Request not authorized.'},403);
  if(Number(req.headers.get('content-length')||0)>1024)
    return response({ok:false,error:'Request too large.'},413);
  try{
    const text=await req.text();
    if(text.length>1024)return response({ok:false,error:'Request too large.'},413);
    const body=JSON.parse(text);
    if(!body||typeof body!=='object'||Array.isArray(body)||
       typeof body.tokenMint!=='string'||body.tokenMint.length>44||
       typeof body.taker!=='string'||body.taker.length>44||
       typeof body.amount!=='string'||body.amount.length>64||
       typeof body.displayedOutputBaseUnits!=='string'||
       !/^[1-9][0-9]{0,19}$/.test(body.displayedOutputBaseUnits)||
       typeof body.displayedQuoteExpiresAt!=='string'||
       body.displayedQuoteExpiresAt.length>40||
       (body.direction!=='buy'&&body.direction!=='sell')) {
      return response({ok:false,error:'Invalid swap request.'},400);
    }
    const data=await prepareAuthorizedStandaloneJupiterSpot({
      tokenMint:body.tokenMint,taker:body.taker,
      amount:body.amount,direction:body.direction,
      displayedOutputBaseUnits:body.displayedOutputBaseUnits,
      displayedQuoteExpiresAt:body.displayedQuoteExpiresAt,
    });
    return response({ok:true,data});
  }catch(e){
    const code=e instanceof Error?e.message:'';
    if(code==='SPOT_EXECUTION_NOT_ENABLED')return response({
      ok:false,error:'Wallet trading is not enabled on this deployment.',
    },503);
    if(/NOT_CONFIGURED|REQUIRED/.test(code))return response({
      ok:false,error:'Swap service setup is incomplete.',
    },503);
    if(/INVALID|MISMATCH|EXCEEDED|UNSUPPORTED|ABOVE_CAP|BELOW_MINIMUM|PILOT_|PRICE_DRIFT|QUOTE_EXPIRED/.test(code))
      return response({ok:false,error:'That token, amount, or route is not supported. Refresh and try again.'},400);
    return response({ok:false,error:'Could not prepare a safe swap. No funds moved.'},502);
  }
}

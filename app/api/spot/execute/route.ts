import {NextRequest,NextResponse} from 'next/server';
import {executeAuthorizedStandaloneJupiterSpot} from '@/src/jupiterSpotFlow';
export const runtime='nodejs';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store, max-age=0'};
const respond=(payload:unknown,status=200)=>NextResponse.json(payload,{status,headers});
export async function POST(req:NextRequest){
  if(req.headers.get('origin')!==req.nextUrl.origin||
     !req.headers.get('content-type')?.startsWith('application/json'))
    return respond({ok:false,error:'Request not authorized.'},403);
  if(Number(req.headers.get('content-length')||0)>24000)
    return respond({ok:false,error:'Request too large.'},413);
  try {
    const text=await req.text();
    if(text.length>24000)return respond({ok:false,error:'Request too large.'},413);
    const body=JSON.parse(text);
    if(!body||typeof body!=='object'||Array.isArray(body)||
       typeof body.permit!=='string'||body.permit.length>2048||
       typeof body.signedTransactionBase64!=='string'||
       body.signedTransactionBase64.length>1648||
       !body.order||typeof body.order!=='object'||Array.isArray(body.order)) {
      return respond({ok:false,error:'Invalid transaction request.'},400);
    }
    const progress=await executeAuthorizedStandaloneJupiterSpot({
      order:body.order,permit:body.permit,
      signedTransactionBase64:body.signedTransactionBase64,
    });
    return respond({ok:true,data:progress});
  } catch(e){
    const code=e instanceof Error?e.message:'';
    if(code==='SPOT_EXECUTION_NOT_ENABLED'||/NOT_CONFIGURED|STORAGE_REQUIRED|KEY_REQUIRED/.test(code))
      return respond({ok:false,error:'Trading is not configured on this deployment.'},503);
    if(/JOURNAL_SIGNATURE_ALREADY_REGISTERED|JOURNAL_WALLET/.test(code))
      return respond({ok:false,error:'A previous swap is already registered. Check its settlement before starting another.'},409);
    if(/SIMULATION_FAILED|SIMULATION_RPC|BLOCKHEIGHT_UNAVAILABLE/.test(code))
      return respond({ok:false,error:'The signed transaction could not be safely simulated. Nothing was submitted.'},409);
    if(/PERMIT_|SIGNED_|INSTRUCTION_|BAD_ORDER|INVALID|UNSUPPORTED/.test(code))
      return respond({ok:false,error:'The order is expired, altered, or not approved for execution. Refresh your quote.'},400);
    // IMPORTANT: after a durable record is created a submission might have
    // occurred. Never tell the user a failed HTTP response proves no trade.
    return respond({ok:false,error:'Execution outcome could not be verified. Check your wallet and settlement status before retrying.'},503);
  }
}

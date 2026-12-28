import type {NextRequest} from 'next/server';

/** The browser-facing Host can differ from req.nextUrl.origin behind Render's
 * reverse proxy. Compare the origin to Host, just as the global CSRF
 * middleware already does, without weakening wallet or signed-permit checks.
 */
export function isSameOriginSpotJson(req:NextRequest):boolean{
  const origin=req.headers.get('origin');
  const host=req.headers.get('host')||req.nextUrl.host;
  const type=req.headers.get('content-type')||'';
  if(!origin||!host||!type.toLowerCase().startsWith('application/json')||
     req.headers.get('sec-fetch-site')==='cross-site')return false;
  try{
    const parsed=new URL(origin);
    return (parsed.protocol==='https:'||parsed.protocol==='http:')&&
      parsed.host.toLowerCase()===host.toLowerCase();
  }catch{return false;}
}

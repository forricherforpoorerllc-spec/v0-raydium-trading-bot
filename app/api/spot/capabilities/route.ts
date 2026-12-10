import {NextResponse} from 'next/server';
export const dynamic='force-dynamic';
export const runtime='nodejs';
export async function GET(){
  const enabled=process.env.JUPITER_SPOT_EXECUTION_ENABLED==='true' &&
    !!process.env.JUPITER_API_KEY &&
    (process.env.JUPITER_SPOT_PERMIT_SECRET?.length??0)>=32 &&
    !!process.env.RPC_URL?.startsWith('https://') &&
    !!process.env.JUPITER_SPOT_PERSISTENT_JOURNAL_DIR?.startsWith('/');
  return NextResponse.json({
    ok:true,enabled,network:'mainnet-beta',
    pilotMode:process.env.JUPITER_SPOT_LIVE_PILOT_MODE!=='false',
    pilotMaxBuySOL:'0.005',pilotMaxSellOutputSOL:'0.01',
    signing:'external-wallet-only',supportedRouters:['metis'],
    requiresExplicitWalletAuthorization:true,
  },{headers:{'Cache-Control':'private, no-store, max-age=0'}});
}

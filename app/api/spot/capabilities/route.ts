import {NextResponse} from 'next/server';
import {isStandaloneSpotConfigured} from '@/src/spotExecutionAvailability';
export const dynamic='force-dynamic';
export const runtime='nodejs';
export async function GET(){
  const enabled=isStandaloneSpotConfigured();
  const pilotMode=process.env.JUPITER_SPOT_LIVE_PILOT_MODE==='true';
  return NextResponse.json({
    ok:true,enabled,network:'mainnet-beta',
    pilotMode,
    pilotMaxBuySOL:pilotMode?'0.005':null,
    pilotMaxSellOutputSOL:pilotMode?'0.01':null,
    apiAccess:process.env.JUPITER_API_KEY?'keyed':'keyless-low-rate',
    signing:'external-wallet-only',supportedRouters:['metis'],
    requiresExplicitWalletAuthorization:true,
  },{headers:{'Cache-Control':'private, no-store, max-age=0'}});
}

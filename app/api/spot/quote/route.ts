import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { previewStandaloneSpotSwap } from '@/src/standaloneSpotPreview';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const LIMITS: Record<string, { status:number; message:string }> = {
  SPOT_INVALID_TOKEN_MINT: { status:400, message:'Enter a valid Solana token address.' },
  SPOT_INVALID_DIRECTION: { status:400, message:'Select Buy or Sell.' },
  SPOT_INVALID_AMOUNT: { status:400, message:'Enter a valid amount greater than zero.' },
  SPOT_TOO_MANY_DECIMALS: { status:400, message:'The amount has too many decimal places for this token.' },
  SPOT_AMOUNT_OUT_OF_RANGE: { status:400, message:'Enter a smaller amount.' },
  SPOT_BUY_PREVIEW_MAX_5_SOL: { status:400, message:'The preview limit is 5 SOL.' },
  SPOT_MINT_NOT_FOUND: { status:404, message:'Token not found on Solana mainnet.' },
  SPOT_ADDRESS_NOT_TOKEN_MINT: { status:400, message:'This address is not a supported Solana token mint.' },
  SPOT_MINT_UNINITIALIZED: { status:400, message:'This token is not initialized.' },
  SPOT_MINT_INVALID_DECIMALS: { status:400, message:'This token has unsupported decimals.' },
  SPOT_UNSUPPORTED_TOKEN: { status:400, message:'This token type is not supported.' },
  SPOT_RPC_NOT_CONFIGURED: { status:503, message:'Token verification is temporarily unavailable.' },
  SPOT_ALL_CONFIGURED_RPCS_UNAVAILABLE: { status:503, message:'Solana token verification is temporarily unavailable.' },
  SPOT_QUOTE_IDENTITY_MISMATCH: { status:502, message:'Unable to validate that quote. Try again.' },
};
const noStore = { 'Cache-Control': 'private, no-store, max-age=0' };

export async function GET(req: NextRequest) {
  const authErr = requireAuth(req);
  if (authErr) return authErr;

  const tokenMint=req.nextUrl.searchParams.get('tokenMint') ?? '';
  const direction=req.nextUrl.searchParams.get('direction') ?? '';
  const amount=req.nextUrl.searchParams.get('amount') ?? '';
  if (tokenMint.length>44 || amount.length>64) {
    return NextResponse.json({ok:false,error:'Invalid quote request.'},{status:400,headers:noStore});
  }
  try {
    const data=await previewStandaloneSpotSwap({
      tokenMint,
      direction:direction as 'buy'|'sell',
      amount,
    });
    return NextResponse.json({ok:true,data}, {headers:noStore});
  } catch (e:unknown) {
    const key=e instanceof Error ? e.message : '';
    const known=LIMITS[key];
    if(known) {
      return NextResponse.json({ok:false,error:known.message},{status:known.status,headers:noStore});
    }
    // Never send third-party body, URL, or API credentials back to the browser.
    return NextResponse.json({
      ok:false,
      error:'A swap estimate is not available for this token and amount right now.',
    },{status:502,headers:noStore});
  }
}

import {NextRequest,NextResponse} from 'next/server'
import {requireAuth} from '@/lib/auth'
import {getUserId} from '@/lib/user'
import {issuePlatformWallets,backupPendingPlatformWallets} from '@/lib/platform-wallet-issuance'

export const runtime='nodejs'
export async function POST(req:NextRequest){
 const auth=requireAuth(req)
 if(auth)return auth
 const uid=getUserId(req)
 if(!uid)return NextResponse.json({ok:false,error:'Customer session required'},{status:401})
 try{
   const body=await req.json()
   if(!body||typeof body!=='object'||Array.isArray(body))
     return NextResponse.json({ok:false,error:'Invalid wallet generation request'},{status:400})
   const role=body.role
   const count=body.count
   if((role!=='admin'&&role!=='trading')||
      !Number.isSafeInteger(count)||count<1||count>100||(role==='admin'&&count!==1))
     return NextResponse.json({ok:false,error:'Invalid wallet generation request'},{status:400})
   // The caller still needs to save the one-time secret. At session creation,
   // the signed proof is verified and the wallet is assigned exactly once.
   const wallets=issuePlatformWallets(uid,role,count)
   // The customer may fund this address before creating a trading session.
   // Never show an issued address unless its private key is already
   // durably recoverable by the platform's temporary-wallet vault.
   backupPendingPlatformWallets(uid,role,wallets,undefined,body.temporaryRecoveryAccepted===true)
   return NextResponse.json({ok:true,data:{wallets}},{headers:{'Cache-Control':'no-store'}})
 }catch(e:any){
   return NextResponse.json({ok:false,error:e?.message||'Wallet generation failed'},{status:500})
 }
}

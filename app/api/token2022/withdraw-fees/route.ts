import {NextRequest,NextResponse} from 'next/server'
import {Keypair,PublicKey} from '@solana/web3.js'
import {
 TOKEN_2022_PROGRAM_ID,getMint,getAccount,
 getTransferFeeConfig,getTransferFeeAmount,getAssociatedTokenAddressSync,
 unpackAccount,
} from '@solana/spl-token'
import bs58 from 'bs58'
import {requireAuth} from '@/lib/auth'
import {getConnectionWithFallback} from '@/lib/rpc'
import {buildToken2022OwnedFeeWithdrawal} from '@/src/launch/token2022TransferFee'
import {submitCustodyTransfer} from '@/src/custodySettlement'

export const runtime='nodejs'
export const dynamic='force-dynamic'

interface Body {mint:string;adminPrivateKey:string;sourceTokenAccount:string}

/** Discover authorized source accounts using public wallet identity only.
 * Does not require a private key, construct a transaction or submit a fee.
 */
export async function GET(req:NextRequest) {
 const auth=requireAuth(req)
 if(auth)return auth
 let mint:PublicKey,authority:PublicKey
 try{
  mint=new PublicKey(req.nextUrl.searchParams.get('mint')||'')
  authority=new PublicKey(req.nextUrl.searchParams.get('authority')||'')
 }catch{return NextResponse.json({ok:false,error:'Invalid mint or authority wallet address'},{status:400})}
 try{
  const conn=await getConnectionWithFallback()
  const info=await getMint(conn,mint,'confirmed',TOKEN_2022_PROGRAM_ID)
  const config=getTransferFeeConfig(info)
  if(!config)return NextResponse.json({ok:false,error:'Mint has no transfer-fee extension'},{status:400})
  if(!config.withdrawWithheldAuthority?.equals(authority))
   return NextResponse.json({ok:false,error:'Wallet is not the fee withdrawal authority for this mint'},{status:403})
  const destination=getAssociatedTokenAddressSync(mint,authority,false,TOKEN_2022_PROGRAM_ID)
  const owned=await conn.getTokenAccountsByOwner(authority,
   {programId:TOKEN_2022_PROGRAM_ID},'confirmed')
  const accounts=owned.value.flatMap(entry=>{
   const a=unpackAccount(entry.pubkey,entry.account,TOKEN_2022_PROGRAM_ID)
   if(!a.owner.equals(authority)||!a.mint.equals(mint)||entry.pubkey.equals(destination))return []
   const amount=getTransferFeeAmount(a)?.withheldAmount??0n
   if(amount<=0n)return []
   return [{address:entry.pubkey.toBase58(),withheldBaseUnits:amount.toString()}]
  })
  const destinationExists=!!(await conn.getAccountInfo(destination,'confirmed'))
  return NextResponse.json({ok:true,data:{
   mint:mint.toBase58(),authority:authority.toBase58(),
   destination:destination.toBase58(),destinationExists,accounts,
  }},{headers:{'Cache-Control':'private, no-store, max-age=0'}})
 }catch(error:any){
  return NextResponse.json({ok:false,error:String(error?.message||'Unable to inspect withheld fee accounts').slice(0,300)},{status:500})
 }
}


/** Reclaim Token-2022 withheld transfer fees using the on-chain withdrawal
 * authority. The destination is the same signer wallet's verified ATA.
 * No automatic replays. No fee withdrawal from any mint with other program.
 */
export async function POST(req:NextRequest) {
 const errAuth=requireAuth(req)
 if(errAuth)return errAuth
 let body:Body
 try{body=await req.json()}catch{return NextResponse.json({ok:false,error:'Invalid JSON'},{status:400})}
 let mint:PublicKey,source:PublicKey,admin:Keypair
 try{
  mint=new PublicKey(body.mint)
  source=new PublicKey(body.sourceTokenAccount)
  admin=Keypair.fromSecretKey(bs58.decode(body.adminPrivateKey.trim()))
 }catch{return NextResponse.json({ok:false,error:'Invalid mint, source account, or fee-withdraw authority'},{status:400})}
 try{
  const conn=await getConnectionWithFallback()
  const tokenMint=await conn.getAccountInfo(mint,'confirmed')
  if(!tokenMint?.owner.equals(TOKEN_2022_PROGRAM_ID))
   return NextResponse.json({ok:false,error:'Mint is not Token-2022'},{status:400})
  const info=await getMint(conn,mint,'confirmed',TOKEN_2022_PROGRAM_ID)
  const config=getTransferFeeConfig(info)
  if(!config)return NextResponse.json({ok:false,error:'Mint has no Token-2022 transfer-fee extension'},{status:400})
  if(!config.withdrawWithheldAuthority?.equals(admin.publicKey))
   return NextResponse.json({ok:false,error:'Signer is not the mint withdrawal authority'},{status:403})
  const destination=getAssociatedTokenAddressSync(
   mint,admin.publicKey,false,TOKEN_2022_PROGRAM_ID,
  )
  if(source.equals(destination))
   return NextResponse.json({ok:false,error:'Source must differ from destination ATA'},{status:400})
  const [src,dst]=await Promise.all([
   getAccount(conn,source,'confirmed',TOKEN_2022_PROGRAM_ID),
   getAccount(conn,destination,'confirmed',TOKEN_2022_PROGRAM_ID),
  ])
  // Restrict this customer-facing feature to the signer’s own token accounts.
  // A mint-level withdrawal authority could otherwise reach third-party
  // accounts, which this owner-custody UI has not tested or authorized.
  if(!src.mint.equals(mint)||!dst.mint.equals(mint)||
     !src.owner.equals(admin.publicKey)||!dst.owner.equals(admin.publicKey))
   return NextResponse.json({ok:false,error:'Verified mint or token-account ownership mismatch'},{status:403})
  const amount=getTransferFeeAmount(src)?.withheldAmount ?? 0n
  if(amount<=0n)return NextResponse.json({ok:false,error:'No withheld transfer fee on source account'},{status:409})
  if(process.env.DRY_RUN==='true')
   return NextResponse.json({ok:true,data:{
    dryRun:true,mint:mint.toBase58(),source:source.toBase58(),
    destination:destination.toBase58(),withheldBaseUnits:amount.toString(),
    noTransactionSubmitted:true,
   }})
  const transaction=buildToken2022OwnedFeeWithdrawal({
    mint,sourceTokenAccount:source,destinationTokenAccount:destination,owner:admin.publicKey,
  })
  const signature=await submitCustodyTransfer(
   conn,transaction,admin,[],{
    sessionId:'token2022_withheld_'+mint.toBase58().slice(0,16),
  })
  const result=await getAccount(conn,source,'confirmed',TOKEN_2022_PROGRAM_ID)
  const remaining=getTransferFeeAmount(result)?.withheldAmount ?? 0n
  if(remaining!==0n)throw Error('WITHHELD_WITHDRAW_RECEIPT_UNCERTAIN_'+signature)
  return NextResponse.json({ok:true,data:{
   mint:mint.toBase58(),source:source.toBase58(),destination:destination.toBase58(),
   recoveredBaseUnits:amount.toString(),signature,
  }})
 }catch(error:any){
  return NextResponse.json({ok:false,
   error:String(error?.message||'Withheld-fee withdrawal outcome unknown').slice(0,500),
   requiresReceiptReview:process.env.DRY_RUN!=='true',
  },{status:500})
 }
}

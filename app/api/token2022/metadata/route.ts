import {NextRequest,NextResponse} from 'next/server'
import {Keypair,PublicKey,SystemProgram} from '@solana/web3.js'
import {
 TOKEN_2022_PROGRAM_ID,getMint,getMetadataPointerState,getTokenMetadata,
} from '@solana/spl-token'
import bs58 from 'bs58'
import {requireAuth} from '@/lib/auth'
import {getConnectionWithFallback} from '@/lib/rpc'
import {
 token2022UpdateMetadataFieldTx,token2022RevokeMetadataAuthorityTx,
} from '@/src/launch/token2022Metadata'
import {submitCustodyTransfer} from '@/src/custodySettlement'

export const runtime='nodejs'
export const dynamic='force-dynamic'

interface RequestBody {
 mint:string
 adminPrivateKey:string
 action:'update'|'revoke'
 field?:'name'|'symbol'|'uri'
 value?:string
}

/** Update or permanently revoke the metadata authority for an owned Token-2022 mint. */
export async function POST(req:NextRequest) {
 const authErr=requireAuth(req)
 if(authErr)return authErr
 let input:RequestBody
 try{input=await req.json()}catch{return NextResponse.json({ok:false,error:'Invalid JSON'},{status:400})}
 if(!input || !['update','revoke'].includes(input.action))
  return NextResponse.json({ok:false,error:'Invalid metadata operation'},{status:400})
 let mint:PublicKey,admin:Keypair
 try{
  mint=new PublicKey(input.mint)
  admin=Keypair.fromSecretKey(bs58.decode(input.adminPrivateKey.trim()))
 }catch{return NextResponse.json({ok:false,error:'Invalid mint or metadata authority private key'},{status:400})}
 if(input.action==='update'&&
   (!['name','symbol','uri'].includes(input.field||'')||!input.value))
  return NextResponse.json({ok:false,error:'Provide a metadata field and value'},{status:400})
 let transaction
 try{
  transaction=input.action==='revoke'
   ?token2022RevokeMetadataAuthorityTx(mint,admin.publicKey)
   :token2022UpdateMetadataFieldTx(mint,admin.publicKey,input.field!,input.value!)
 }catch(error:any){
  return NextResponse.json({ok:false,error:String(error?.message||error)},{status:400})
 }
 if(process.env.DRY_RUN==='true')
  return NextResponse.json({ok:true,data:{
   dryRun:true,action:input.action,mint:mint.toBase58(),signer:admin.publicKey.toBase58(),
   noTransactionSubmitted:true,
  }})
 try{
  const conn=await getConnectionWithFallback()
  const account=await conn.getAccountInfo(mint,'confirmed')
  if(!account?.owner.equals(TOKEN_2022_PROGRAM_ID))
   return NextResponse.json({ok:false,error:'Mint is not owned by Token-2022 program'},{status:400})
  const mintState=await getMint(conn,mint,'confirmed',TOKEN_2022_PROGRAM_ID)
  const pointer=getMetadataPointerState(mintState)
  if(!pointer?.metadataAddress?.equals(mint))
   return NextResponse.json({ok:false,error:'On-mint metadata pointer is missing or external'},{status:409})
  const metadata=await getTokenMetadata(conn,mint,'confirmed',TOKEN_2022_PROGRAM_ID)
  if(!metadata||!metadata.mint.equals(mint))
   return NextResponse.json({ok:false,error:'No on-mint Token-2022 metadata'},{status:404})
  const authority=metadata.updateAuthority
  if(!authority || authority.equals(SystemProgram.programId))
   return NextResponse.json({ok:false,error:'Metadata update authority permanently revoked'},{status:409})
  if(!authority.equals(admin.publicKey))
   return NextResponse.json({ok:false,error:'Wrong metadata update authority wallet'},{status:403})
  // The signed custody journal is persisted before network send; never
  // automatically repeat an uncertain metadata mutation.
  const sig=await submitCustodyTransfer(conn,transaction,admin,[],{
   sessionId:'token2022_meta_'+mint.toBase58().slice(0,22),
  })
  const updated=await getTokenMetadata(conn,mint,'confirmed',TOKEN_2022_PROGRAM_ID)
  if(input.action==='revoke'){
   if(updated?.updateAuthority &&
      !updated.updateAuthority.equals(SystemProgram.programId))
    throw Error('METADATA_REVOCATION_RECEIPT_UNCERTAIN_'+sig)
  }else if(!updated ||updated[input.field!]!==input.value){
   throw Error('METADATA_UPDATE_RECEIPT_UNCERTAIN_'+sig)
  }
  return NextResponse.json({ok:true,data:{
   mint:mint.toBase58(),action:input.action,
   field:input.action==='update'?input.field:undefined,
   value:input.action==='update'?input.value:undefined,
   updateAuthority:updated?.updateAuthority?.toBase58()||null,
   signature:sig,
  }})
 }catch(error:any){
  return NextResponse.json({ok:false,
    error:String(error?.message||'Metadata operation outcome uncertain').slice(0,480),
    requiresReceiptReview:true,
  },{status:500})
 }
}

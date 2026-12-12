import {NextRequest,NextResponse} from 'next/server'
import {Keypair,PublicKey} from '@solana/web3.js'
import bs58 from 'bs58'
import {
 TOKEN_2022_PROGRAM_ID,getMint,getAccount,unpackAccount,
 getTransferFeeConfig,getExtensionTypes,ExtensionType,calculateEpochFee,
} from '@solana/spl-token'
import {requireAuth} from '@/lib/auth'
import {getConnectionWithFallback} from '@/lib/rpc'
import {buildToken2022OwnedFeeTransfer} from '@/src/launch/token2022TransferFee'
import {submitCustodyTransfer} from '@/src/custodySettlement'

export const runtime='nodejs'
export const dynamic='force-dynamic'
const U64MAX=18446744073709551615n

// Exact decimal-to-base-unit conversion: no floats or scientific notation.
function rawAmount(text:string,decimals:number):bigint {
 if(typeof text!=='string'||text.length>80||
    !Number.isSafeInteger(decimals)||decimals<0||decimals>18)
  throw Error('INVALID_TRANSFER_AMOUNT')
 const match=/^(0|[1-9][0-9]*)(?:\.([0-9]+))?$/.exec(text)
 if(!match||((match[2]||'').length>decimals))
  throw Error('INVALID_TRANSFER_DECIMAL_PRECISION')
 const raw=BigInt(match[1])*10n**BigInt(decimals)+
   BigInt((match[2]||'').padEnd(decimals,'0')||'0')
 if(raw<=0n||raw>U64MAX)throw Error('TOKEN2022_TRANSFER_OUT_OF_RANGE')
 return raw
}

function supportedMintExtensions(tlv:Buffer):void {
 const valid=new Set<ExtensionType>([
  ExtensionType.TransferFeeConfig,ExtensionType.MetadataPointer,
  ExtensionType.TokenMetadata,ExtensionType.MintCloseAuthority,
 ])
 for(const ext of getExtensionTypes(tlv))
  if(!valid.has(ext))throw Error('UNSUPPORTED_TOKEN2022_MINT_EXTENSION')
}
function supportedAccountExtensions(tlv:Buffer):void {
 const valid=new Set<ExtensionType>([
  ExtensionType.TransferFeeAmount,ExtensionType.ImmutableOwner,
 ])
 for(const ext of getExtensionTypes(tlv))
  if(!valid.has(ext))throw Error('UNSUPPORTED_TOKEN2022_ACCOUNT_EXTENSION')
}
async function state(mint:PublicKey){
 const conn=await getConnectionWithFallback()
 const owner=await conn.getAccountInfo(mint,'confirmed')
 if(!owner?.owner.equals(TOKEN_2022_PROGRAM_ID))
  throw Error('TOKEN2022_MINT_PROGRAM_REQUIRED')
 const info=await getMint(conn,mint,'confirmed',TOKEN_2022_PROGRAM_ID)
 supportedMintExtensions(info.tlvData)
 const config=getTransferFeeConfig(info)
 if(!config)throw Error('TOKEN2022_TRANSFER_FEE_EXTENSION_REQUIRED')
 const epoch=await conn.getEpochInfo('confirmed')
 return {conn,info,config,epoch:BigInt(epoch.epoch)}
}

/** Enumerate only an owner's existing accounts and preview the active epoch fee.
 * Public identity lookup, no private key or transaction required.
 */
export async function GET(req:NextRequest){
 const auth=requireAuth(req)
 if(auth)return auth
 let mint:PublicKey,owner:PublicKey
 try{
  mint=new PublicKey(req.nextUrl.searchParams.get('mint')||'')
  owner=new PublicKey(req.nextUrl.searchParams.get('authority')||'')
 }catch{return NextResponse.json({ok:false,error:'Invalid mint or owner address'},{status:400})}
 try{
  const {conn,info,config,epoch}=await state(mint)
  const records=await conn.getTokenAccountsByOwner(owner,
   {programId:TOKEN_2022_PROGRAM_ID},'confirmed')
  const accounts=records.value.flatMap(item=>{
   const account=unpackAccount(item.pubkey,item.account,TOKEN_2022_PROGRAM_ID)
   if(!account.mint.equals(mint))return []
   supportedAccountExtensions(account.tlvData)
   if(!account.owner.equals(owner))throw Error('ACCOUNT_OWNER_MISMATCH')
   return [{
    address:item.pubkey.toBase58(),amountBaseUnits:account.amount.toString(),
    isFrozen:account.isFrozen,
   }]
  })
  const text=req.nextUrl.searchParams.get('amount')
  let quote:undefined|{amountBaseUnits:string;feeBaseUnits:string;netBaseUnits:string}
  if(text){
   const amount=rawAmount(text,info.decimals)
   const fee=calculateEpochFee(config,epoch,amount)
   if(fee>=amount)throw Error('TRANSFER_FEE_EXCEEDS_NET_RECEIPT')
   quote={amountBaseUnits:amount.toString(),feeBaseUnits:fee.toString(),
    netBaseUnits:(amount-fee).toString()}
  }
  return NextResponse.json({ok:true,data:{
   mint:mint.toBase58(),authority:owner.toBase58(),
   decimals:info.decimals,epoch:epoch.toString(),
   accounts,quote,
  }},{headers:{'Cache-Control':'private, no-store'}})
 }catch(e:any){
  return NextResponse.json({ok:false,
   error:String(e?.message||'Fee preview unavailable').slice(0,190),
  },{status:400})
 }
}

/** Explicit same-owner transfer, with active-epoch fee and original custody receipt.
 * Never sends to a third-party account or replays an unknown signature.
 */
export async function POST(req:NextRequest){
 const auth=requireAuth(req)
 if(auth)return auth
 let body:any
 try{body=await req.json()}catch{
  return NextResponse.json({ok:false,error:'Invalid JSON'},{status:400})
 }
 let mint:PublicKey,srcAddress:PublicKey,dstAddress:PublicKey,signer:Keypair
 try{
  mint=new PublicKey(body.mint)
  srcAddress=new PublicKey(body.sourceTokenAccount)
  dstAddress=new PublicKey(body.destinationTokenAccount)
  signer=Keypair.fromSecretKey(bs58.decode(body.adminPrivateKey.trim()))
  if(srcAddress.equals(dstAddress))throw Error('Same account')
 }catch{return NextResponse.json({ok:false,error:'Invalid signer or token accounts'},{status:400})}
 try{
  const {conn,info,config,epoch}=await state(mint)
  const amount=rawAmount(body.amount,info.decimals)
  const fee=calculateEpochFee(config,epoch,amount)
  if(fee>=amount)throw Error('TRANSFER_FEE_EXCEEDS_NET_RECEIPT')
  if(typeof body.expectedFeeBaseUnits!=='string'||
     body.expectedFeeBaseUnits!==fee.toString())
   return NextResponse.json({ok:false,error:'Fee changed since preview. Refresh the fee quote before signing.'},{status:409})
  const [src,dst]=await Promise.all([
   getAccount(conn,srcAddress,'confirmed',TOKEN_2022_PROGRAM_ID),
   getAccount(conn,dstAddress,'confirmed',TOKEN_2022_PROGRAM_ID),
  ])
  for(const account of [src,dst]){
   if(!account.owner.equals(signer.publicKey)||!account.mint.equals(mint))
    throw Error('OWNED_ACCOUNT_VERIFICATION_FAILED')
   if(account.isFrozen)throw Error('TOKEN_ACCOUNT_FROZEN')
   supportedAccountExtensions(account.tlvData)
  }
  if(src.amount<amount)throw Error('INSUFFICIENT_SOURCE_TOKENS')
  const tx=buildToken2022OwnedFeeTransfer({
   mint,from:srcAddress,to:dstAddress,owner:signer.publicKey,
   amount,decimals:info.decimals,expectedFee:fee,
  })
  const preview={
   mint:mint.toBase58(),source:srcAddress.toBase58(),destination:dstAddress.toBase58(),
   amountBaseUnits:amount.toString(),expectedFeeBaseUnits:fee.toString(),
   netBaseUnits:(amount-fee).toString(),epoch:epoch.toString(),
  }
  if(process.env.DRY_RUN==='true')
   return NextResponse.json({ok:true,data:{...preview,dryRun:true,noTransactionSubmitted:true}})
  const sessionId='token2022_transfer_'+mint.toBase58().slice(0,16)+'_'+signer.publicKey.toBase58().slice(0,16)
  const signature=await submitCustodyTransfer(conn,tx,signer,[],{sessionId})
  const [afterSrc,afterDst]=await Promise.all([
   getAccount(conn,srcAddress,'confirmed',TOKEN_2022_PROGRAM_ID),
   getAccount(conn,dstAddress,'confirmed',TOKEN_2022_PROGRAM_ID),
  ])
  if(afterSrc.amount!==src.amount-amount||
     afterDst.amount!==dst.amount+(amount-fee))
   return NextResponse.json({ok:false,error:
    'Original transaction confirmed, but account balances need readback reconciliation',
    signature,requiresReceiptReview:true},{status:409})
  return NextResponse.json({ok:true,data:{...preview,signature}})
 }catch(e:any){
  return NextResponse.json({ok:false,error:String(e?.message||'Transfer outcome uncertain')
    .replace(/https?:\/\/[^\s"'<>]+/gi,'[RPC URL hidden]').slice(0,260),
   requiresReceiptReview:process.env.DRY_RUN!=='true',
  },{status:409})
 }
}

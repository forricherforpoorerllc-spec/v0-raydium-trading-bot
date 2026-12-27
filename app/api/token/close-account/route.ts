import {NextRequest,NextResponse} from 'next/server'
import {Keypair,PublicKey,Transaction} from '@solana/web3.js'
import {
 TOKEN_PROGRAM_ID,TOKEN_2022_PROGRAM_ID,
 getAssociatedTokenAddressSync,getAccount,getTransferFeeAmount,
 createCloseAccountInstruction,
} from '@solana/spl-token'
import bs58 from 'bs58'
import {requireAuth} from '@/lib/auth'
import {getConnectionWithFallback} from '@/lib/rpc'
import {submitCustodyTransfer} from '@/src/custodySettlement'
import {prepareVerifiedEmptyAtaClose} from '@/src/tokenAccountCloseSafety'

export const runtime='nodejs'
export const dynamic='force-dynamic'

/** Reclaim rent from an EMPTY token ATA owned by the supplied signer.
 * Never burn tokens or move third-party funds. Protocol-withheld
 * Token-2022 transfer fees are harvested to the mint in the SAME signed
 * transaction before releasing the owner's rent.
 */
export async function POST(req:NextRequest){
 const authErr=requireAuth(req)
 if(authErr)return authErr
 let body:{mint:string;adminPrivateKey:string}
 try{body=await req.json()}catch{return NextResponse.json({ok:false,error:'Invalid JSON'},{status:400})}
 let mint:PublicKey,admin:Keypair
 try{
  mint=new PublicKey(body.mint)
  admin=Keypair.fromSecretKey(bs58.decode(body.adminPrivateKey.trim()))
 }catch{return NextResponse.json({ok:false,error:'Invalid mint or wallet private key'},{status:400})}
 try{
  const connection=await getConnectionWithFallback()
  const mintAccount=await connection.getAccountInfo(mint,'confirmed')
  if(!mintAccount||(!mintAccount.owner.equals(TOKEN_PROGRAM_ID)&&
                    !mintAccount.owner.equals(TOKEN_2022_PROGRAM_ID)))
   return NextResponse.json({ok:false,error:'Mint program is not supported'},{status:400})
  const program=mintAccount.owner
  const ata=getAssociatedTokenAddressSync(mint,admin.publicKey,false,program)
  const info=await getAccount(connection,ata,'confirmed',program).catch(()=>null)
  if(!info)
   return NextResponse.json({ok:false,error:'Owner associated token account not found'},{status:404})
  const withheld=program.equals(TOKEN_2022_PROGRAM_ID)
    ?(getTransferFeeAmount(info)?.withheldAmount||0n):0n
  let transaction:Transaction
  try{
    transaction=prepareVerifiedEmptyAtaClose({
      mint,mintOwnerProgram:program,ata,signer:admin.publicKey,
      accountOwner:info.owner,accountMint:info.mint,balance:info.amount,
      closeAuthority:info.closeAuthority,isFrozen:info.isFrozen,
      withheldFeeAmount:withheld,
    }).transaction
  }catch(error:any){
    return NextResponse.json({ok:false,error:String(error?.message||error)},{
      status:409,
    })
  }
  if(process.env.DRY_RUN==='true')
   return NextResponse.json({ok:true,data:{
    dryRun:true,mint:mint.toBase58(),ata:ata.toBase58(),programId:program.toBase58(),
    noTransactionSubmitted:true,protocolWithheldFeesToHarvest:withheld.toString(),
   }})
  // Existing custody sender journals the signature BEFORE a single RPC send.
  const signature=await submitCustodyTransfer(
   connection,transaction,admin,[],{
    sessionId:'token_ata_close_'+ata.toBase58().slice(0,22),
   },
  )
  const remaining=await connection.getAccountInfo(ata,'confirmed')
  if(remaining)throw Error('ATA_CLOSE_RECEIPT_UNCERTAIN_'+signature)
  return NextResponse.json({ok:true,data:{
   mint:mint.toBase58(),closedAta:ata.toBase58(),
   programId:program.toBase58(),signature,returnedRentTo:admin.publicKey.toBase58(),
   protocolWithheldFeesHarvested:withheld.toString(),
  }})
 }catch(error:any){
  return NextResponse.json({ok:false,error:String(error?.message||'Unknown close outcome').slice(0,450),
    requiresReceiptReview:process.env.DRY_RUN!=='true',
  },{status:500})
 }
}

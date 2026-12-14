/** Unattended residual token custody. Handles standard transferable SPL and
 * Token-2022 balances. Extensions requiring extra signatures/hooks fail closed.
 * No token is burned, and no nonempty token account is closed.
 */
import { Connection, Keypair, PublicKey, Transaction } from '@solana/web3.js'
import {
  TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID,
  getAssociatedTokenAddressSync, createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
} from '@solana/spl-token'
import { submitCustodyTransfer } from '@/src/custodySettlement'
import { findCustodyAtomicOperation, listCustodyJournal } from '@/src/custodyJournal'
import { tokenOperationId, readTokenCustodyIntent, prepareTokenCustodyIntent, confirmTokenCustodyIntent } from '@/lib/residual-token-ledger'

export async function transferResidualTokenAccounts(
  connection: Connection,
  source: Keypair,
  custodyPayee: PublicKey,
  sessionId: string,
  feeFunder: Keypair | null,
): Promise<{ transferred: number, signatures: string[] }> {
  const signatures:string[]=[]
  let transferred=0
  for(const programId of [TOKEN_PROGRAM_ID,TOKEN_2022_PROGRAM_ID]){
    const accounts=await connection.getParsedTokenAccountsByOwner(
      source.publicKey,{programId},'confirmed')
    for(const account of accounts.value){
      const parsed=(account.account.data as any)?.parsed
      const info=parsed?.info
      if(parsed?.type!=='account' || !info?.tokenAmount?.amount || !info?.mint ||
         !Number.isInteger(info.tokenAmount.decimals))throw Error('TOKEN_CUSTODY_UNVERIFIED_ACCOUNT')
      const amount=BigInt(info.tokenAmount.amount)
      if(amount===0n)continue
      if(amount<0n || amount>(2n**64n-1n))throw Error('TOKEN_CUSTODY_AMOUNT_OUT_OF_RANGE')
      const mint=new PublicKey(info.mint)
      const dest=getAssociatedTokenAddressSync(mint,custodyPayee,false,programId)
      const operation=tokenOperationId(sessionId,account.pubkey.toBase58())
      const saved=readTokenCustodyIntent(sessionId,account.pubkey.toBase58())
      if(saved?.state==='confirmed')throw Error('TOKEN_CUSTODY_NEW_BALANCE_AFTER_SETTLEMENT')
      if(saved && (saved.rawAmount!==amount.toString() ||
         saved.destinationTokenAccount!==dest.toBase58()))throw Error('TOKEN_CUSTODY_RECONCILIATION_REQUIRED')
      const original=findCustodyAtomicOperation(sessionId,operation)
      if(original){
        const receipt=listCustodyJournal(sessionId).find(r=>r.signature===original.signature)
        if(receipt?.state==='confirmed' && saved){
          confirmTokenCustodyIntent(sessionId,account.pubkey.toBase58(),original.signature)
          continue
        }
        throw Error('TOKEN_CUSTODY_PREVIOUS_SIGNATURE_UNRESOLVED')
      }
      const payer=feeFunder||source
      const tx=new Transaction().add(
        createAssociatedTokenAccountIdempotentInstruction(
          payer.publicKey,dest,custodyPayee,mint,programId),
        createTransferCheckedInstruction(
          account.pubkey,mint,dest,source.publicKey,amount,
          info.tokenAmount.decimals,[],programId),
      )
      prepareTokenCustodyIntent({
        sessionId,sourceWallet:source.publicKey.toBase58(),
        sourceTokenAccount:account.pubkey.toBase58(),
        destinationTokenAccount:dest.toBase58(),custodyPayee:custodyPayee.toBase58(),
        mint:mint.toBase58(),programId:programId.toBase58(),rawAmount:amount.toString(),
      })
      const sig=await submitCustodyTransfer(connection,tx,payer,
        payer.publicKey.equals(source.publicKey)?[]:[source],{
          sessionId,purpose:operation,
        })
      confirmTokenCustodyIntent(sessionId,account.pubkey.toBase58(),sig)
      signatures.push(sig)
      transferred++
    }
  }
  return {transferred,signatures}
}

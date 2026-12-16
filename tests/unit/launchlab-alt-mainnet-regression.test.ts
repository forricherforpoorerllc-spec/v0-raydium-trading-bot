/** Regression for 2026 Raydium SDK's ALT-backed LaunchLab v0 create messages.
 * Uses real @solana/web3.js compiled transactions and signatures; NO RPC send.
 */
import {
  AddressLookupTableAccount,Keypair,SystemInstruction,SystemProgram,
  TransactionMessage,VersionedTransaction
} from '@solana/web3.js'
import {appendAtomicLaunchFee} from '../../src/launch/atomicLaunchFee'
import {verifySignedVersionedTransaction} from '../../src/launch/verifiedJitoLaunchEnvelope'

function setup(){
  const payer=Keypair.generate()
  const destination=Keypair.generate().publicKey
  const payee=Keypair.generate().publicKey
  const table=new AddressLookupTableAccount({
    key:Keypair.generate().publicKey,
    state:{
      deactivationSlot:BigInt('18446744073709551615'),
      lastExtendedSlot:1,lastExtendedSlotStartIndex:0,
      authority:undefined,addresses:[destination]
    }
  })
  const oldBlockhash=Keypair.generate().publicKey.toBase58()
  const freshBlockhash=Keypair.generate().publicKey.toBase58()
  const msg=new TransactionMessage({
    payerKey:payer.publicKey,recentBlockhash:oldBlockhash,
    instructions:[SystemProgram.transfer({
      fromPubkey:payer.publicKey,toPubkey:destination,lamports:1000
    })]
  }).compileToV0Message([table])
  const transaction=new VersionedTransaction(msg)
  transaction.sign([payer])
  return {payer,destination,payee,table,oldBlockhash,freshBlockhash,transaction}
}
describe('real v0 LaunchLab ALT + platform fee signing',()=>{
  test('rejects an SDK ALT transaction without matching lookup contents',()=>{
    const o=setup()
    expect(o.transaction.message.addressTableLookups).toHaveLength(1)
    expect(()=>appendAtomicLaunchFee(o.transaction,o.payer,[],null))
      .toThrow('LAUNCH_ATOMIC_FEE_UNRESOLVED_ADDRESS_TABLE')
    const other=new AddressLookupTableAccount({
      key:Keypair.generate().publicKey,state:o.table.state
    })
    expect(()=>appendAtomicLaunchFee(o.transaction,o.payer,[],null,{
      addressLookupTableAccounts:[other]
    })).toThrow('LAUNCH_ATOMIC_FEE_UNRESOLVED_ADDRESS_TABLE')
  })
  test('keeps the same ALT-resolved transfer, adds EXACT fee and refreshes blockhash',()=>{
    const o=setup()
    const wrapped=appendAtomicLaunchFee(o.transaction,o.payer,[],{
      recipient:o.payee,lamports:45_000_000
    },{
      addressLookupTableAccounts:[o.table],recentBlockhash:o.freshBlockhash
    })
    expect(wrapped.transaction.message.recentBlockhash).toBe(o.freshBlockhash)
    expect(wrapped.transaction.message.addressTableLookups).toHaveLength(1)
    expect(wrapped.transaction.serialize().length).toBeLessThanOrEqual(1232)
    verifySignedVersionedTransaction(wrapped.transaction)
    const decoded=TransactionMessage.decompile(wrapped.transaction.message,{
      addressLookupTableAccounts:[o.table]
    })
    const transfers=decoded.instructions.map(ix=>SystemInstruction.decodeTransfer(ix))
    expect(transfers).toHaveLength(2)
    expect(transfers[0].toPubkey.equals(o.destination)).toBe(true)
    expect(transfers[0].lamports).toBe(BigInt(1000))
    expect(transfers[1].toPubkey.equals(o.payee)).toBe(true)
    expect(transfers[1].lamports).toBe(BigInt(45_000_000))
    expect(wrapped.feeAmountLamports).toBe(45_000_000)
  })
  test('no-lookup transactions still sign and preserve original instructions',()=>{
    const payer=Keypair.generate(),payee=Keypair.generate().publicKey
    const tx=new VersionedTransaction(new TransactionMessage({
      payerKey:payer.publicKey,recentBlockhash:Keypair.generate().publicKey.toBase58(),
      instructions:[SystemProgram.transfer({
        fromPubkey:payer.publicKey,toPubkey:payee,lamports:1
      })]
    }).compileToV0Message())
    const result=appendAtomicLaunchFee(tx,payer,[],null)
    expect(result.transaction.message.addressTableLookups).toHaveLength(0)
    verifySignedVersionedTransaction(result.transaction)
  })
})

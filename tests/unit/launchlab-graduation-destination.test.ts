/** Official LaunchLab MigrateToCpswap IDL-backed account identification.
 * Uses encoded instruction data; never broadcasts and never relies on a DEX
 * quote as proof of a migrated pool.
 */
import {Keypair,PublicKey} from '@solana/web3.js'
import bs58 from 'bs58'
import {migratedCpmmAccountFromInstruction} from '../../src/launch/graduationStatus'
import {LAUNCHPAD_PROGRAM,CREATE_CPMM_POOL_PROGRAM} from '@raydium-io/raydium-sdk-v2'
import {NATIVE_MINT} from '@solana/spl-token'

const mint=Keypair.generate().publicKey
const curve=Keypair.generate().publicKey
const platform=Keypair.generate().publicKey
const dest=Keypair.generate().publicKey
const discr=Buffer.from([136,92,200,103,28,218,144,140])

function migration(){
  const accounts:Array<PublicKey>=Array.from({length:28},()=>Keypair.generate().publicKey)
  // Official Raydium MigrateToCpswap IDL order.
  accounts[1]=mint
  accounts[2]=NATIVE_MINT
  accounts[3]=platform
  accounts[4]=CREATE_CPMM_POOL_PROGRAM
  accounts[5]=dest
  accounts[17]=curve
  return {programId:LAUNCHPAD_PROGRAM,data:bs58.encode(discr),accounts}
}

describe('LaunchLab migrated pool address identification',()=>{
  test('extracts exact destination from the official migration instruction',()=>{
    expect(migratedCpmmAccountFromInstruction(migration(),curve,mint,platform))
      .toEqual(dest)
  })
  test('rejects wrong pool/curve and unrelated mint',()=>{
    const ix=migration()
    ix.accounts[17]=Keypair.generate().publicKey
    expect(migratedCpmmAccountFromInstruction(ix,curve,mint,platform)).toBeNull()
    ix.accounts[17]=curve
    ix.accounts[1]=Keypair.generate().publicKey
    expect(migratedCpmmAccountFromInstruction(ix,curve,mint,platform)).toBeNull()
  })
  test('rejects unsupported quote, program and wrong discriminator',()=>{
    const ix=migration()
    ix.accounts[2]=Keypair.generate().publicKey
    expect(migratedCpmmAccountFromInstruction(ix,curve,mint,platform)).toBeNull()
    ix.accounts[2]=NATIVE_MINT
    ix.programId=Keypair.generate().publicKey
    expect(migratedCpmmAccountFromInstruction(ix,curve,mint,platform)).toBeNull()
    ix.programId=LAUNCHPAD_PROGRAM
    ix.data=bs58.encode(Buffer.from([1,2,3,4,5,6,7,8]))
    expect(migratedCpmmAccountFromInstruction(ix,curve,mint,platform)).toBeNull()
  })
  test('rejects truncated/invalid migration envelopes',()=>{
    const ix=migration()
    ix.accounts.length=4
    expect(migratedCpmmAccountFromInstruction(ix,curve,mint,platform)).toBeNull()
    expect(migratedCpmmAccountFromInstruction(null,curve,mint,platform)).toBeNull()
  })
})

/** On-chain LaunchLab -> CPMM trading handoff. No guessed address,
 * no migration crank, and no first order until the exact destination is
 * verified for program, SOL pair and executable reserve quote.
 */
import {Connection,PublicKey,Keypair} from '@solana/web3.js'
import {NATIVE_MINT} from '@solana/spl-token'
import {
  Raydium,LAUNCHPAD_PROGRAM,getPdaLaunchpadPoolId,
  CREATE_CPMM_POOL_PROGRAM,
} from '@raydium-io/raydium-sdk-v2'
import BN from 'bn.js'
import {quoteCpmmExactInput} from '../RaydiumSwap'
import {readLaunchLabGraduation} from './graduationStatus'
import type {PoolState} from '../pool-keys'

export interface GraduatedCpmmReadDeps {
  // Inject only read-only RPC and SDK quote operations during offline acceptance.
  loadPool?:(conn:Connection,destination:string)=>Promise<{poolInfo:any;rpcData:any}>
  quote?:typeof quoteCpmmExactInput
}
export async function verifiedGraduatedLaunchLabCpmm(
  conn:Connection,mint:PublicKey,inputUnits:string,direction:'buy'|'sell',
  deps:GraduatedCpmmReadDeps={},
):Promise<PoolState|null>{
  const curve=getPdaLaunchpadPoolId(LAUNCHPAD_PROGRAM,mint,NATIVE_MINT).publicKey
  const original=await conn.getAccountInfo(curve,'confirmed')
  if(!original)return null
  if(!original.owner.equals(LAUNCHPAD_PROGRAM))
    throw Error('LAUNCHLAB_MIGRATION_UNVERIFIED_SOURCE_OWNER')
  const graduation=await readLaunchLabGraduation(conn,mint,curve)
  if(graduation.phase==='curve-active')return null
  if(graduation.phase!=='migration-confirmed' ||
     !graduation.destinationPoolProgramVerified ||
     !graduation.canonicalDestinationPool)
    throw Error('LAUNCHLAB_MIGRATION_DESTINATION_UNRESOLVED_NO_TRADE')
  const destination=graduation.canonicalDestinationPool
  let loaded:{poolInfo:any;rpcData:any}
  try{
    loaded=deps.loadPool
      ?await deps.loadPool(conn,destination)
      :await (async()=>{
        const sdk=await Raydium.load({
          owner:Keypair.generate(),connection:conn,cluster:'mainnet',
          disableFeatureCheck:true,disableLoadToken:true,
          blockhashCommitment:'confirmed',
        })
        return sdk.cpmm.getPoolInfoFromRpc(destination)
      })()
  }catch(error){
    // The destination has already been verified against the original curve
    // and CPMM program. RPC/SDK visibility can still lag migration by a few
    // slots. Wait for this exact pool rather than failing the entire session.
    const msg=error instanceof Error?error.message:''
    if(/(?:not found|not initialized|account does not exist|pool info|rpc.*(?:429|503|timeout)|fetch failed|ECONNRESET|ETIMEDOUT)/i.test(msg))
      throw Error('LAUNCHLAB_MIGRATION_CPMM_NOT_LIQUID_NO_TRADE')
    throw error
  }
  const {poolInfo,rpcData}=loaded
  const mints=[poolInfo.mintA?.address,poolInfo.mintB?.address]
  if(poolInfo.programId!==CREATE_CPMM_POOL_PROGRAM.toBase58() ||
     poolInfo.id!==destination ||
     !(mints.includes(mint.toBase58()) && mints.includes(NATIVE_MINT.toBase58())))
    throw Error('LAUNCHLAB_MIGRATION_CPMM_SWAP_PAIR_MISMATCH')
  if(!/^[1-9][0-9]*$/.test(inputUnits))
    throw Error('LAUNCHLAB_MIGRATION_INVALID_INPUT_UNITS')
  const inputMint=direction==='buy'?NATIVE_MINT.toBase58():mint.toBase58()
  // Do not rely only on account existence. Verify the current reserves and
  // real fee configuration can quote this specific input before route approval.
  const quote=(deps.quote??quoteCpmmExactInput)(rpcData,new BN(inputUnits),
    inputMint===poolInfo.mintA.address)
  if(!quote?.outputAmount || quote.outputAmount.lte(new BN(0)))
    throw Error('LAUNCHLAB_MIGRATION_CPMM_NOT_LIQUID_NO_TRADE')
  return {poolType:'CPMM',poolId:destination,poolInfo}
}

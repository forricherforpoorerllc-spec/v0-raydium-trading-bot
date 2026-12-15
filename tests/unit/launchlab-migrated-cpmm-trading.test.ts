import {Keypair,PublicKey,Connection} from '@solana/web3.js'
import {NATIVE_MINT} from '@solana/spl-token'
import {Raydium,LAUNCHPAD_PROGRAM,CREATE_CPMM_POOL_PROGRAM} from '@raydium-io/raydium-sdk-v2'
import BN from 'bn.js'
import {readLaunchLabGraduation} from '../../src/launch/graduationStatus'
import * as swaps from '../../src/RaydiumSwap'
import {verifiedGraduatedLaunchLabCpmm} from '../../src/launch/verifiedGraduatedCpmm'
jest.mock('../../src/launch/graduationStatus',()=>({
  ...jest.requireActual('../../src/launch/graduationStatus'),
  readLaunchLabGraduation:jest.fn(),
}))
const migrated=readLaunchLabGraduation as jest.Mock
const mint=Keypair.generate().publicKey
const pool=Keypair.generate().publicKey.toBase58()
function conn(owner:PublicKey=LAUNCHPAD_PROGRAM):Connection{
  return {getAccountInfo:jest.fn(async()=>({owner}))} as unknown as Connection
}
const verified=()=>({
  venue:'launchlab',mintAddress:mint.toBase58(),curveAddress:Keypair.generate().publicKey.toBase58(),
  phase:'migration-confirmed',curveComplete:true,canonicalDestinationPool:pool,
  destinationPoolProgramVerified:true,safeToAssumeTradableDestination:false,note:'verified',
})
function sdkOutput(args?:{id?:string,programId?:string,mintB?:string}){
  return {
    cpmm:{getPoolInfoFromRpc:jest.fn(async()=>({
      poolInfo:{
        id:args?.id??pool,
        programId:args?.programId??CREATE_CPMM_POOL_PROGRAM.toBase58(),
        mintA:{address:mint.toBase58()},
        mintB:{address:args?.mintB??NATIVE_MINT.toBase58()},
      },
      rpcData:{baseReserve:new BN(1000000),quoteReserve:new BN(1000000)},
    }))},
  }
}
describe('LaunchLab graduation trading route verifies actual source, CPMM and quote',()=>{
  beforeEach(()=>{jest.restoreAllMocks();migrated.mockReset()})
  afterEach(()=>jest.restoreAllMocks())
  test('only migrated and liquid on-chain CPMM becomes a direct tradable pool',async()=>{
    migrated.mockResolvedValue(verified())
    jest.spyOn(Raydium,'load').mockResolvedValue(sdkOutput() as any)
    jest.spyOn(swaps,'quoteCpmmExactInput').mockReturnValue({outputAmount:new BN(50)} as any)
    const result=await verifiedGraduatedLaunchLabCpmm(conn(),mint,'2000','buy')
    expect(result).toMatchObject({poolType:'CPMM',poolId:pool})
    expect(swaps.quoteCpmmExactInput).toHaveBeenCalledWith(
      expect.anything(),new BN(2000),true)
  })
  test('original bonding curve not yet initialized stays unresolved, no SDK quote',async()=>{
    const missing={getAccountInfo:jest.fn(async()=>null)} as unknown as Connection
    const load=jest.spyOn(Raydium,'load').mockImplementation(async()=>{throw Error('NO_ACCESS')} as any)
    await expect(verifiedGraduatedLaunchLabCpmm(missing,mint,'2000','buy'))
      .resolves.toBeNull()
    expect(load).not.toHaveBeenCalled()
  })
  test('migration waiting for crank never claims a tradable pool',async()=>{
    migrated.mockResolvedValue({...verified(),phase:'curve-complete-awaiting-migration'})
    const load=jest.spyOn(Raydium,'load').mockImplementation(async()=>{throw Error('NO_ACCESS')} as any)
    await expect(verifiedGraduatedLaunchLabCpmm(conn(),mint,'2000','buy'))
      .rejects.toThrow('LAUNCHLAB_MIGRATION_DESTINATION_UNRESOLVED_NO_TRADE')
    expect(load).not.toHaveBeenCalled()
  })
  test('misidentified CPMM quote mint refuses pool without swap',async()=>{
    migrated.mockResolvedValue(verified())
    jest.spyOn(Raydium,'load').mockResolvedValue(sdkOutput({mintB:Keypair.generate().publicKey.toBase58()}) as any)
    await expect(verifiedGraduatedLaunchLabCpmm(conn(),mint,'2000','buy'))
      .rejects.toThrow('LAUNCHLAB_MIGRATION_CPMM_SWAP_PAIR_MISMATCH')
  })
  test('dry/untradable CPMM reserves cannot pass the readiness quote',async()=>{
    migrated.mockResolvedValue(verified())
    jest.spyOn(Raydium,'load').mockResolvedValue(sdkOutput() as any)
    jest.spyOn(swaps,'quoteCpmmExactInput').mockReturnValue({outputAmount:new BN(0)} as any)
    await expect(verifiedGraduatedLaunchLabCpmm(conn(),mint,'2000','sell'))
      .rejects.toThrow('LAUNCHLAB_MIGRATION_CPMM_NOT_LIQUID_NO_TRADE')
  })
  test('mismatched source program refuses read before destination',async()=>{
    const fake=Keypair.generate().publicKey
    await expect(verifiedGraduatedLaunchLabCpmm(conn(fake),mint,'2000','buy'))
      .rejects.toThrow('LAUNCHLAB_MIGRATION_UNVERIFIED_SOURCE_OWNER')
    expect(migrated).not.toHaveBeenCalled()
  })
})

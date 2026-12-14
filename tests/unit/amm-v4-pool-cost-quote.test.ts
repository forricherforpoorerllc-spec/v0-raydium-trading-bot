import {PublicKey} from '@solana/web3.js'
import {quoteAmmV4FreshPoolCosts} from '../../src/launch/ammV4PoolCostQuote'

const program=new PublicKey('675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8')
function rpc(fee=150_000_000n){
  const data=Buffer.alloc(544)
  data.writeBigUInt64LE(fee,536)
  return {
    getAccountInfo:jest.fn().mockResolvedValue({owner:program,data,executable:false}),
    getMinimumBalanceForRentExemption:jest.fn(async(size:number)=>size*10+100),
  }
}
describe('read-only AMM v4 pool cost quote',()=>{
  test('reads configured fee and all six fresh account rent costs',async()=>{
    const connection=rpc()
    const result=await quoteAmmV4FreshPoolCosts(connection)
    const [config]=PublicKey.findProgramAddressSync([Buffer.from('amm_config_account_seed')],program)
    expect(connection.getAccountInfo).toHaveBeenCalledWith(config,'confirmed')
    expect(result).toEqual({
      protocolFeeLamports:150_000_000n,
      poolAccountRentLamports:BigInt((752+2208+82+3*165)*10+600),
      tokenAccountRentLamports:1750n,
      freshPoolSubtotalLamports:150_000_000n+BigInt((752+2208+82+3*165)*10+600),
    })
  })
  test('uses actual configured fee rather than a hardcoded fee',async()=>{
    expect((await quoteAmmV4FreshPoolCosts(rpc(200_000_000n))).protocolFeeLamports).toBe(200_000_000n)
    expect((await quoteAmmV4FreshPoolCosts(rpc(0n))).protocolFeeLamports).toBe(0n)
  })
  test.each([null,{owner:PublicKey.default,data:Buffer.alloc(544),executable:false},
    {owner:program,data:Buffer.alloc(543),executable:false}])('rejects unverified fee config',async(account)=>{
    const connection=rpc()
    connection.getAccountInfo.mockResolvedValue(account)
    await expect(quoteAmmV4FreshPoolCosts(connection)).rejects.toThrow('AMMV4_POOL_FEE_CONFIG_UNVERIFIED')
  })
  test('rejects invalid rent response rather than understating costs',async()=>{
    const connection=rpc()
    connection.getMinimumBalanceForRentExemption.mockResolvedValueOnce(-1)
    await expect(quoteAmmV4FreshPoolCosts(connection)).rejects.toThrow('AMMV4_INVALID_RENT_QUOTE')
  })
})

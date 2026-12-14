import {Keypair,PublicKey,type Connection} from '@solana/web3.js'
import {NATIVE_MINT,TOKEN_PROGRAM_ID} from '@solana/spl-token'
import {quoteAmmV4FreshPoolCosts,quoteAmmV4MessageFee,requireAmmV4NativeBudget,AmmV4NativeBudgetError,quoteAmmV4WalletBudget} from '../../src/launch/ammV4PoolCostQuote'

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

describe('AMM v4 native funding boundary and actual network fee quote',()=>{
  test('exact calculated budget passes and one lamport less fails',()=>{
    const expenses=[150_000_000n,20_000_000n,500_000_000n,5000n,5000n,100_000n,890_880n]
    const required=expenses.reduce((sum,n)=>sum+n,0n)
    expect(requireAmmV4NativeBudget(required,expenses)).toBe(required)
    expect(()=>requireAmmV4NativeBudget(required-1n,expenses)).toThrow(AmmV4NativeBudgetError)
  })
  test('invalid negative budget cannot reduce the amount required',()=>{
    expect(()=>requireAmmV4NativeBudget(100n,[200n,-100n])).toThrow('AMMV4_INVALID_NATIVE_BUDGET')
  })
  test('reads the message fee and rejects an expired or invalid fee quote',async()=>{
    const connection={getFeeForMessage:jest.fn().mockResolvedValue({value:5000})}
    const message={} as Parameters<typeof quoteAmmV4MessageFee>[1]
    expect(await quoteAmmV4MessageFee(connection,message)).toBe(5000n)
    expect(connection.getFeeForMessage).toHaveBeenCalledWith(message,'confirmed')
    connection.getFeeForMessage.mockResolvedValueOnce({value:null})
    await expect(quoteAmmV4MessageFee(connection,message)).rejects.toThrow('AMMV4_NETWORK_FEE_QUOTE_UNAVAILABLE')
  })
})

describe('read-only AMM v4 wallet funding preflight',()=>{
  const owner=Keypair.generate().publicKey
  const input={liquiditySol:3,buyerCount:2,buyerSol:0.01,separateTransferLamports:10_000}
  function budgetRpc(wrapped?:bigint){
    const connection=rpc()
    const config=PublicKey.findProgramAddressSync([Buffer.from('amm_config_account_seed')],program)[0]
    const data=Buffer.alloc(544);data.writeBigUInt64LE(150_000_000n,536)
    // Supply an actual classic SPL token-account layout so the nested SDK's
    // real getAccount decoder is exercised, rather than mocking a different installation.
    const tokenData=Buffer.alloc(165)
    NATIVE_MINT.toBuffer().copy(tokenData,0)
    owner.toBuffer().copy(tokenData,32)
    tokenData.writeBigUInt64LE(wrapped??0n,64)
    tokenData.writeUInt8(1,108) // initialized
    tokenData.writeUInt32LE(1,109) // native account
    tokenData.writeBigUInt64LE(1750n,113)
    connection.getAccountInfo.mockImplementation(async(key:PublicKey)=>key.equals(config)?
      {owner:program,data,executable:false}:wrapped===undefined?null:{
        owner:TOKEN_PROGRAM_ID,data:tokenData,executable:false,lamports:Number(wrapped)+1750,rentEpoch:0})
    return {...connection,getLatestBlockhash:jest.fn().mockResolvedValue({
      blockhash:Keypair.generate().publicKey.toBase58(),lastValidBlockHeight:100}),
      getBalance:jest.fn().mockResolvedValue(10_000_000_000),
      getFeeForMessage:jest.fn().mockResolvedValue({value:5000})}
  }
  test('fresh native-SOL quote matches all reserves, protocol fees and network fees',async()=>{
    const result=await quoteAmmV4WalletBudget(budgetRpc() as unknown as Connection,owner,input)
    expect(result.buyerFundingPerWallet).toBe(10_053_600n)
    expect(result.networkFeesLamports).toBe(10_000n)
    expect(result.platformFeeLamports).toBe(180_000_000n)
    expect(result.requiredLamports).toBe(3_000_000_000n+150_000_000n+
      35_970n+1750n+20_107_200n+180_000_000n+100n+10_000n+10_000n)
  })
  test('existing WSOL offsets native liquidity and avoids another ATA rent',async()=>{
    const fresh=await quoteAmmV4WalletBudget(budgetRpc() as unknown as Connection,owner,input)
    const existing=await quoteAmmV4WalletBudget(budgetRpc(1_000_000_000n) as unknown as Connection,owner,input)
    expect(existing.existingWsolUsedLamports).toBe(1_000_000_000n)
    expect(existing.requiredLamports).toBe(fresh.requiredLamports-1_000_000_000n-1750n)
  })
  test('invalid input is rejected without reading RPC',async()=>{
    const connection=budgetRpc()
    await expect(quoteAmmV4WalletBudget(connection as unknown as Connection,owner,{...input,buyerCount:0}))
      .rejects.toThrow('AMMV4_INVALID_WALLET_BUDGET_REQUEST')
    expect(connection.getAccountInfo).not.toHaveBeenCalled()
  })
})

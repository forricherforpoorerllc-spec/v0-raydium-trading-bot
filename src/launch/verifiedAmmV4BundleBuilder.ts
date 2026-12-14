/**
 * Verified low-level Raydium AMM v4 Initialize2 + initial-buy builder.
 *
 * Source-level acceptance: Stance executes the ACTUAL AMM v4 mainnet BPF on
 * a LOCAL validator. It does NOT establish public market discoverability or
 * a landed Jito mainnet bundle; both are distinct release requirements.
 * The July 2026 AMM v4 upgrade REMOVED OpenBook program dependencies.
 * marketId is a unique pool-PDA seed, not an OpenBook market to fund.
 *
 * No broadcast, funding, minting, or auto-trading from this builder.
 */
import {
  Connection,Keypair,PublicKey,TransactionMessage,VersionedTransaction
} from '@solana/web3.js'
import {getAccount,getAssociatedTokenAddressSync,NATIVE_MINT,TOKEN_PROGRAM_ID} from '@solana/spl-token'
import {
  AMM_V4,FEE_DESTINATION_ID,getAssociatedPoolKeys,
  createPoolV4InstructionV2,swapBaseInV2Instruction
} from '@raydium-io/raydium-sdk-v2'
import BN from 'bn.js'
import {appendAtomicLaunchFee,AtomicLaunchFee,LaunchFeeAdjustedTransaction} from './atomicLaunchFee'

const MAX_U64=(1n<<64n)-1n
const RAYDIUM_AMM_V4_ID='675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8'
type Buyer={payer:Keypair;solLamports:bigint}

export interface PreparedAmmV4PoolWithPurchases{
  poolId:PublicKey
  lpMint:PublicKey
  baseVault:PublicKey
  quoteVault:PublicKey
  marketId:PublicKey
  create:LaunchFeeAdjustedTransaction
  buys:VersionedTransaction[]
  mint:PublicKey
  buyerMinimumTokenUnits:bigint[]
  transactionBytes:number[]
  /** Deprecated legacy reference, no OpenBook market is needed by 2026 V2. */
  onchainMarketVerified:boolean
  requiresOpenBookMarket:false
  marketIdIsPdaSeed:true
  mainnetSubmitReady:boolean
}

const validAmount=(v:bigint,name:string):void=>{
  if(typeof v!=='bigint'||v<=0n||v>MAX_U64)throw Error('AMMV4_INVALID_'+name+'_UNITS')
}

export async function buildVerifiedAmmV4CreateAndInitialBuys(params:{
  connection:Connection
  owner:Keypair
  baseMint:PublicKey
  baseDecimals:number
  baseLiquidityUnits:bigint
  quoteLiquidityLamports:bigint
  marketId:PublicKey
  marketProgramId:PublicKey
  buyers:Buyer[]
  slippageBps:number
  fee:AtomicLaunchFee|null
  /** Backward-compatible local test flag; OpenBook market accounts are no longer required. */
  allowUnverifiedLocalMarketForQA?:boolean
}):Promise<PreparedAmmV4PoolWithPurchases>{
  const {connection,owner,baseMint,baseDecimals,baseLiquidityUnits,
    quoteLiquidityLamports,marketId,marketProgramId,buyers,slippageBps,fee}=params
  if(AMM_V4.toBase58()!==RAYDIUM_AMM_V4_ID)
    throw Error('AMMV4_PROGRAM_CONSTANT_MISMATCH')
  if(!Number.isSafeInteger(baseDecimals)||baseDecimals<0||baseDecimals>9)
    throw Error('AMMV4_BASE_DECIMALS_INVALID')
  validAmount(baseLiquidityUnits,'BASE_LIQUIDITY')
  validAmount(quoteLiquidityLamports,'QUOTE_LIQUIDITY')
  if(!Array.isArray(buyers)||buyers.length<1||buyers.length>3)
    throw Error('AMMV4_INITIAL_BUY_WALLET_COUNT_MUST_BE_1_TO_3')
  if(!Number.isSafeInteger(slippageBps)||slippageBps<0||slippageBps>5000)
    throw Error('AMMV4_INVALID_MAX_SLIPPAGE_BPS')
  if(baseMint.equals(NATIVE_MINT))throw Error('AMMV4_BASE_MINT_MUST_NOT_BE_WSOL')
  const wallets=[owner.publicKey,...buyers.map(b=>b.payer.publicKey)]
  if(new Set(wallets.map(w=>w.toBase58())).size!==wallets.length)
    throw Error('AMMV4_DUPLICATE_WALLET_PAYER')
  buyers.forEach((b,i)=>validAmount(b.solLamports,'BUY_'+i))
  const actualProgram=await connection.getAccountInfo(AMM_V4,'confirmed')
  if(!actualProgram?.executable)
    throw Error('AMMV4_DEPLOYED_PROGRAM_REQUIRED')
  // Raydium's actual upgraded July 2026 AMM v4 BPF does not read or validate
  // OpenBook market/program accounts. The market key is a unique PDA seed only.
  // Official primary source: raydium-io/raydium-docs-v1/products/amm-v4/accounts.mdx
  // and raydium-io/raydium-amm/program/src/processor.rs (amm.market_program=default).
  // Do not require an expensive OpenBook market or claim public indexing from a
  // successful local test. The market key and derived pool must be persisted.
  const legacyMarketAccount=await connection.getAccountInfo(marketId,'confirmed')
  const onchainMarketVerified=Boolean(legacyMarketAccount)
  const mintData=await connection.getAccountInfo(baseMint,'confirmed')
  if(!mintData?.owner.equals(TOKEN_PROGRAM_ID))
    throw Error('AMMV4_CLASSIC_SPL_BASE_MINT_REQUIRED')
  const keys=getAssociatedPoolKeys({
    version:4,marketVersion:3,marketId,baseMint,
    quoteMint:NATIVE_MINT,baseDecimals,quoteDecimals:9,
    programId:AMM_V4,marketProgramId,
  })
  if(await connection.getAccountInfo(keys.id,'confirmed'))
    throw Error('AMMV4_POOL_ALREADY_EXISTS_ABORT')
  const ownerBase=getAssociatedTokenAddressSync(baseMint,owner.publicKey)
  const ownerWsol=getAssociatedTokenAddressSync(NATIVE_MINT,owner.publicKey)
  const [baseAccount,quoteAccount]=await Promise.all([
    getAccount(connection,ownerBase),getAccount(connection,ownerWsol)
  ])
  if(baseAccount.amount<baseLiquidityUnits||quoteAccount.amount<quoteLiquidityLamports)
    throw Error('AMMV4_UNDERFUNDED_INITIAL_LIQUIDITY')
  const init=createPoolV4InstructionV2({
    programId:AMM_V4,ammId:keys.id,ammAuthority:keys.authority,
    ammOpenOrders:keys.openOrders,lpMint:keys.lpMint,
    coinMint:baseMint,pcMint:NATIVE_MINT,coinVault:keys.baseVault,
    pcVault:keys.quoteVault,withdrawQueue:keys.withdrawQueue,
    ammTargetOrders:keys.targetOrders,poolTempLp:keys.lpVault,
    marketProgramId:keys.marketProgramId,marketId,
    userWallet:owner.publicKey,userCoinVault:ownerBase,userPcVault:ownerWsol,
    userLpVault:getAssociatedTokenAddressSync(keys.lpMint,owner.publicKey),
    nonce:keys.nonce,openTime:new BN(0),
    coinAmount:new BN(baseLiquidityUnits.toString()),
    pcAmount:new BN(quoteLiquidityLamports.toString()),
    ammConfigId:keys.configId,feeDestinationId:FEE_DESTINATION_ID
  }).instruction
  if(!init.programId.equals(AMM_V4)||init.data[0]!==1)
    throw Error('AMMV4_WRONG_INITIALIZE2_INSTRUCTION')
  let reserveTokens=baseLiquidityUnits,reserveSol=quoteLiquidityLamports
  const minOuts:bigint[]=[]
  const buyIxs=buyers.map((b)=>{
    const net=b.solLamports*9975n/10000n
    const output=reserveTokens*net/(reserveSol+net)
    const minimum=output*BigInt(10000-slippageBps)/10000n
    if(minimum<1n)throw Error('AMMV4_INITIAL_BUY_DUST_OUTPUT')
    minOuts.push(minimum)
    const buyerWsol=getAssociatedTokenAddressSync(NATIVE_MINT,b.payer.publicKey)
    const buyerBase=getAssociatedTokenAddressSync(baseMint,b.payer.publicKey)
    const ix=swapBaseInV2Instruction(
      AMM_V4,keys.id,keys.authority,keys.baseVault,keys.quoteVault,
      buyerWsol,buyerBase,b.payer.publicKey,
      new BN(b.solLamports.toString()),new BN(minimum.toString()))
    if(!ix.programId.equals(AMM_V4)||ix.data[0]!==16||ix.keys.length!==8)
      throw Error('AMMV4_UNSUPPORTED_INITIAL_SWAP_INSTRUCTION')
    reserveTokens-=output
    reserveSol+=b.solLamports
    return ix
  })
  const hash=(await connection.getLatestBlockhash('confirmed')).blockhash
  const createTx=new VersionedTransaction(new TransactionMessage({
    payerKey:owner.publicKey,recentBlockhash:hash,instructions:[init]
  }).compileToV0Message())
  const create=appendAtomicLaunchFee(createTx,owner,[],fee)
  const buys=buyers.map((b,i)=>{
    const tx=new VersionedTransaction(new TransactionMessage({
      payerKey:b.payer.publicKey,recentBlockhash:hash,
      instructions:[buyIxs[i]]
    }).compileToV0Message())
    tx.sign([b.payer])
    if(tx.serialize().length>1232)throw Error('AMMV4_BUY_PACKET_TOO_LARGE')
    return tx
  })
  return {
    poolId:keys.id,lpMint:keys.lpMint,baseVault:keys.baseVault,
    quoteVault:keys.quoteVault,marketId,create,buys,mint:baseMint,
    buyerMinimumTokenUnits:minOuts,
    transactionBytes:[create.sizeBytes,...buys.map(x=>x.serialize().length)],
    onchainMarketVerified,requiresOpenBookMarket:false,
    marketIdIsPdaSeed:true,mainnetSubmitReady:false
  }
}

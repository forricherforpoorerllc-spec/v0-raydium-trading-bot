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
 * Native SOL is wrapped only as instructions within the signed pool or buy
 * transactions; no user pre-wrapping or separate on-chain wrap is required.
 */
import {
  Connection,Keypair,PublicKey,TransactionMessage,VersionedTransaction,
  SystemProgram,TransactionInstruction
} from '@solana/web3.js'
import {
  getAccount,getAssociatedTokenAddressSync,NATIVE_MINT,TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,createSyncNativeInstruction
} from '@solana/spl-token'
import {
  AMM_V4,FEE_DESTINATION_ID,getAssociatedPoolKeys,
  createPoolV4InstructionV2,swapBaseInV2Instruction
} from '@raydium-io/raydium-sdk-v2'
import BN from 'bn.js'
import {appendAtomicLaunchFee,AtomicLaunchFee,LaunchFeeAdjustedTransaction} from './atomicLaunchFee'
import {quoteAmmV4FreshPoolCosts,quoteAmmV4MessageFee,requireAmmV4NativeBudget,quoteAmmV4FreshBuyerFunding} from './ammV4PoolCostQuote'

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
  /** Native SOL allocated to each new buyer inside pool create (zero on legacy pre-funded path). */
  buyerFundingLamports:bigint[]
  buyersFundedInsideCreate:boolean
  /** Deprecated legacy reference, no OpenBook market is needed by 2026 V2. */
  onchainMarketVerified:boolean
  requiresOpenBookMarket:false
  marketIdIsPdaSeed:true
  mainnetSubmitReady:boolean
  /** Conservative fresh-pool owner budget, based on current RPC fee/rent quotes. */
  ownerNativeRequiredLamports:bigint
  protocolFeeLamports:bigint
  poolAccountRentLamports:bigint
  ownerCreateNetworkFeeLamports:bigint
  ownerSeparateTransferNetworkFeeLamports:bigint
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
  /** Fund fresh native-SOL-only buyer wallets atomically in create, not a separate transaction. */
  fundBuyersInsideCreate?:boolean
  /** Budget only: reserve a separately submitted owner transfer and its fee. */
  ownerSeparateTransferLamports?:number
  /** Backward-compatible local test flag; OpenBook market accounts are no longer required. */
  allowUnverifiedLocalMarketForQA?:boolean
}):Promise<PreparedAmmV4PoolWithPurchases>{
  const {connection,owner,baseMint,baseDecimals,baseLiquidityUnits,
    quoteLiquidityLamports,marketId,marketProgramId,buyers,slippageBps,fee}=params
  const fundBuyersInsideCreate=params.fundBuyersInsideCreate===true
  const separateTransfer=params.ownerSeparateTransferLamports??0
  if(!Number.isSafeInteger(separateTransfer)||separateTransfer<0)
    throw Error('AMMV4_INVALID_RESERVED_TRANSFER')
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
  const baseAccount=await getAccount(connection,ownerBase,'confirmed',TOKEN_PROGRAM_ID)
  if(!baseAccount.owner.equals(owner.publicKey)||
     !baseAccount.mint.equals(baseMint)||baseAccount.isFrozen)
    throw Error('AMMV4_INVALID_OWNER_BASE_TOKEN_ACCOUNT')
  if(baseAccount.amount<baseLiquidityUnits)
    throw Error('AMMV4_UNDERFUNDED_INITIAL_BASE_LIQUIDITY')
  // The pool's SOL quote and EACH buyer's SOL are wrapped INSIDE their
  // respective signed transactions. No manual WSOL ATA or advance wrap is
  // required. This uses the same native-SOL wrapping pattern as PumpSwap.
  // Preserve existing WSOL balances and add only the exact difference.
  async function quotePreparation(
    payer:Keypair,quoteAta:PublicKey,amount:bigint,
    extraBudget:bigint,role:string,atomicFundingCredit:bigint=0n
  ):Promise<{instructions:TransactionInstruction[];requiredLamports:bigint;availableLamports:bigint}>{
    const raw=await connection.getAccountInfo(quoteAta,'confirmed')
    if(raw&&!raw.owner.equals(TOKEN_PROGRAM_ID))
      throw Error('AMMV4_'+role+'_WSOL_ACCOUNT_WRONG_PROGRAM')
    let held=0n
    if(raw){
      const current=await getAccount(connection,quoteAta,'confirmed',TOKEN_PROGRAM_ID)
      if(!current.owner.equals(payer.publicKey)||
         !current.mint.equals(NATIVE_MINT)||current.isFrozen)
        throw Error('AMMV4_'+role+'_INVALID_WSOL_ACCOUNT')
      held=current.amount
    }
    const topUp=amount>held?amount-held:0n
    if(topUp>BigInt(Number.MAX_SAFE_INTEGER))
      throw Error('AMMV4_'+role+'_WSOL_TOPUP_EXCEEDS_SAFE_LAMPORTS')
    const rent=raw?0:await connection.getMinimumBalanceForRentExemption(165,'confirmed')
    const balance=await connection.getBalance(payer.publicKey,'confirmed')
    const requiredLamports=topUp+BigInt(rent)+extraBudget
    const availableLamports=BigInt(balance)+atomicFundingCredit
    // Owner's complete balance check occurs after the actual message fee is quoted.
    // This builder never submits any transaction.
    if(role!=='OWNER'&&availableLamports<requiredLamports)
      throw Error('AMMV4_'+role+'_INSUFFICIENT_NATIVE_SOL_FOR_WRAP_AND_FEES')
    const ixs:TransactionInstruction[]=[]
    if(!raw)ixs.push(createAssociatedTokenAccountIdempotentInstruction(
      payer.publicKey,quoteAta,payer.publicKey,NATIVE_MINT,TOKEN_PROGRAM_ID))
    if(topUp>0n){
      ixs.push(SystemProgram.transfer({
        fromPubkey:payer.publicKey,toPubkey:quoteAta,lamports:Number(topUp)
      }))
      ixs.push(createSyncNativeInstruction(quoteAta,TOKEN_PROGRAM_ID))
    }
    return {instructions:ixs,requiredLamports,availableLamports}
  }
  // Atomic new-buyer funding: the only source funds are native SOL held by
  // the creator. Fresh buyer wallets need no separate airdrop, wrapping
  // transaction, or on-chain funding phase before the ordered Jito bundle.
  // The create transaction transfers each buyer's exact spend plus two
  // token-account rents, the payer's rent-exempt SOL reserve and gas. Both ATAs are subsequently
  // created and WSOL wrapped inside the buyer's own signed buy transaction.
  const ataRent=await connection.getMinimumBalanceForRentExemption(165,'confirmed')
  // A fresh SYSTEM payer cannot be left with a positive balance below its
  // rent-exempt minimum after wrapping SOL and creating both token accounts.
  // The earlier 50k-only reserve failed real BPF execution with
  // "account (0) with insufficient funds for rent" on the first buyer.
  const buyerSystemRent=await connection.getMinimumBalanceForRentExemption(0,'confirmed')
  const buyerFundingLamports:bigint[]=[]
  for(const [i,buyer] of buyers.entries()){
    if(!fundBuyersInsideCreate){buyerFundingLamports.push(0n);continue}
    const buyerSol=await connection.getBalance(buyer.payer.publicKey,'confirmed')
    const wsolKey=getAssociatedTokenAddressSync(NATIVE_MINT,buyer.payer.publicKey)
    const tokenKey=getAssociatedTokenAddressSync(baseMint,buyer.payer.publicKey)
    const [wsolAccount,tokenAccount]=await Promise.all([
      connection.getAccountInfo(wsolKey,'confirmed'),
      connection.getAccountInfo(tokenKey,'confirmed')
    ])
    if(buyerSol!==0||wsolAccount||tokenAccount)
      throw Error('AMMV4_ATOMIC_BUYER_'+i+'_MUST_BE_NEW_UNFUNDED_WALLET')
    const amount=quoteAmmV4FreshBuyerFunding(buyer.solLamports,BigInt(ataRent),BigInt(buyerSystemRent))
    if(amount>BigInt(Number.MAX_SAFE_INTEGER))
      throw Error('AMMV4_ATOMIC_BUYER_'+i+'_FUNDING_EXCEEDS_SAFE_LAMPORTS')
    buyerFundingLamports.push(amount)
  }
  const fundingTotal=buyerFundingLamports.reduce((n,v)=>n+v,0n)
  const poolCosts=await quoteAmmV4FreshPoolCosts(connection)
  const ownerWsolPrep=await quotePreparation(
    owner,ownerWsol,quoteLiquidityLamports,
    BigInt(fee?.lamports||0)+fundingTotal+poolCosts.freshPoolSubtotalLamports,'OWNER')
  const buyerPreps=await Promise.all(buyers.map(async (buyer,i)=>{
    const buyerBase=getAssociatedTokenAddressSync(baseMint,buyer.payer.publicKey)
    const buyerWsol=getAssociatedTokenAddressSync(NATIVE_MINT,buyer.payer.publicKey)
    const existingDestination=await connection.getAccountInfo(buyerBase,'confirmed')
    if(existingDestination){
      if(!existingDestination.owner.equals(TOKEN_PROGRAM_ID))
        throw Error('AMMV4_BUYER_'+i+'_DESTINATION_WRONG_PROGRAM')
      const account=await getAccount(connection,buyerBase,'confirmed',TOKEN_PROGRAM_ID)
      if(!account.owner.equals(buyer.payer.publicKey)||
         !account.mint.equals(baseMint)||account.isFrozen)
        throw Error('AMMV4_BUYER_'+i+'_INVALID_DESTINATION_TOKEN_ACCOUNT')
    }
    const destinationRent=existingDestination?0:
      await connection.getMinimumBalanceForRentExemption(165,'confirmed')
    const prepared=await quotePreparation(
      buyer.payer,buyerWsol,buyer.solLamports,
      BigInt(destinationRent)+15_000n,'BUYER_'+i,buyerFundingLamports[i])
    if(!existingDestination)prepared.instructions.push(
      createAssociatedTokenAccountIdempotentInstruction(
        buyer.payer.publicKey,buyerBase,buyer.payer.publicKey,
        baseMint,TOKEN_PROGRAM_ID))
    return prepared
  }))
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
  const atomicBuyerTransfers=fundBuyersInsideCreate
    ?buyers.map((b,i)=>SystemProgram.transfer({
        fromPubkey:owner.publicKey,toPubkey:b.payer.publicKey,
        lamports:Number(buyerFundingLamports[i])
      }))
    :[]
  const hash=(await connection.getLatestBlockhash('confirmed')).blockhash
  const createTx=new VersionedTransaction(new TransactionMessage({
    payerKey:owner.publicKey,recentBlockhash:hash,
    instructions:[...ownerWsolPrep.instructions,init,...atomicBuyerTransfers]
  }).compileToV0Message())
  const create=appendAtomicLaunchFee(createTx,owner,[],fee)
  const buys=buyers.map((b,i)=>{
    const tx=new VersionedTransaction(new TransactionMessage({
      payerKey:b.payer.publicKey,recentBlockhash:hash,
      instructions:[...buyerPreps[i].instructions,buyIxs[i]]
    }).compileToV0Message())
    tx.sign([b.payer])
    if(tx.serialize().length>1232)throw Error('AMMV4_BUY_PACKET_TOO_LARGE')
    return tx
  })
  // Use the actual compiled creation message for the fee. A separate plain
  // one-signer transfer is quoted without signing or submitting it.
  const ownerCreateNetworkFeeLamports=await quoteAmmV4MessageFee(connection,create.transaction.message)
  const ownerSeparateTransferNetworkFeeLamports=separateTransfer>0
    ?await quoteAmmV4MessageFee(connection,new TransactionMessage({
      payerKey:owner.publicKey,recentBlockhash:hash,
      instructions:[SystemProgram.transfer({fromPubkey:owner.publicKey,
        toPubkey:FEE_DESTINATION_ID,lamports:separateTransfer})],
    }).compileToV0Message()):0n
  // Existing WSOL is already accounted for by quotePreparation. Retain the
  // owner system-account rent minimum and the existing buyer reserve policy.
  const ownerNativeRequiredLamports=requireAmmV4NativeBudget(
    BigInt(await connection.getBalance(owner.publicKey,'confirmed')),[
      ownerWsolPrep.requiredLamports,BigInt(buyerSystemRent),
      ownerCreateNetworkFeeLamports,BigInt(separateTransfer),
      ownerSeparateTransferNetworkFeeLamports,
    ])
  for(const [i,tx] of buys.entries()){
    const actualFee=await quoteAmmV4MessageFee(connection,tx.message)
    const required=buyerPreps[i].requiredLamports-15_000n+actualFee+
      (fundBuyersInsideCreate?BigInt(buyerSystemRent):0n)
    if(buyerPreps[i].availableLamports<required)
      throw Error('AMMV4_BUYER_'+i+'_INSUFFICIENT_NATIVE_SOL_FOR_QUOTED_NETWORK_FEE')
  }
  return {
    ownerNativeRequiredLamports,protocolFeeLamports:poolCosts.protocolFeeLamports,
    poolAccountRentLamports:poolCosts.poolAccountRentLamports,
    ownerCreateNetworkFeeLamports,ownerSeparateTransferNetworkFeeLamports,
    poolId:keys.id,lpMint:keys.lpMint,baseVault:keys.baseVault,
    quoteVault:keys.quoteVault,marketId,create,buys,mint:baseMint,
    buyerMinimumTokenUnits:minOuts,
    transactionBytes:[create.sizeBytes,...buys.map(x=>x.serialize().length)],
    buyerFundingLamports,buyersFundedInsideCreate:fundBuyersInsideCreate,
    onchainMarketVerified,requiresOpenBookMarket:false,
    marketIdIsPdaSeed:true,mainnetSubmitReady:false
  }
}

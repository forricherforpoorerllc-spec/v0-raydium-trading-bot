/**
 * PumpPortal unsigned transaction boundary, checked BEFORE using a wallet key.
 * Only SOL-quoted, single-leg Pump.fun or PumpSwap buys/sells are supported.
 * The current official Pump IDLs define all accepted trade discriminators.
 */
import {
  Connection, PublicKey, VersionedTransaction,
  SystemProgram, SystemInstruction, ComputeBudgetProgram,
  TransactionInstruction,
} from '@solana/web3.js'
import { TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } from '@solana/spl-token'
import { PumpMarketVenue } from './pumpMarketValidation'

const PUMP = new PublicKey('6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P')
const PUMP_AMM = new PublicKey('pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA')
const WSOL = new PublicKey('So11111111111111111111111111111111111111112')
// PumpSwap IDL extend_account, discriminator sha256('global:extend_account')[0:8].
// A legacy direct-created pool may need this account extension before Buy.
// This is a pool-maintenance instruction, never a second trade.
const PUMP_AMM_EXTEND_ACCOUNT = 'ea66c2cb96483ee5'
const PUMP_AMM_EVENT_AUTHORITY = PublicKey.findProgramAddressSync(
  [Buffer.from('__event_authority')], PUMP_AMM,
)[0]
const discriminators: Record<PumpMarketVenue, Record<'buy'|'sell', string[]>> = {
  'bonding-curve': {
    buy: [
      '66063d1201daebea', // buy
      'b817ee6167c5d33d', // buy_v2
      '07051dc4f5176550', // buy_v3
      '38fc74089edfc95f', // buy_exact_sol_in
      'c2ab1c46684d5b2f', // buy_exact_quote_in_v2
      'e1f7501ed5b38488', // buy_exact_quote_in_v3
    ],
    sell: [
      '33e685a4017f83ad', // sell
      '5df6823ce7e940b2', // sell_v2
      '1c92de7726c469d5', // sell_v3
    ],
  },
  'pump-amm': {
    buy: [
      '66063d1201daebea', // buy
      'c62e1552b4d9e870', // buy_exact_quote_in
      'b817ee6167c5d33d', // buy_v2
      'c2ab1c46684d5b2f', // buy_exact_quote_in_v2
    ],
    sell: [
      '33e685a4017f83ad', // sell
      '5df6823ce7e940b2', // sell_v2
    ],
  },
}
const ALLOWED_SYSTEM = new Set(['Transfer','Create','CreateWithSeed'])
const TOKEN_ALLOWED_OPCODES = new Set([1,9,16,17,18]) // init account, close, sync native
const ALLOWED_TOP_LEVEL = new Set([
  PUMP.toBase58(), PUMP_AMM.toBase58(),
  SystemProgram.programId.toBase58(),
  ComputeBudgetProgram.programId.toBase58(),
  TOKEN_PROGRAM_ID.toBase58(),
  TOKEN_2022_PROGRAM_ID.toBase58(),
  ASSOCIATED_TOKEN_PROGRAM_ID.toBase58(),
])

export interface PumpPortalTradeIntent {
  direction: 'buy' | 'sell'
  venue: PumpMarketVenue
  mint: string
  pairAddress?: string
  signer: PublicKey
  buySol?: number
  sellTokenBaseUnits?: bigint
  slippageFraction: number
  priorityFeeSol?: number
}
function problem(message: string): never {
  throw new Error('PUMPPORTAL_TX_UNSAFE: ' + message)
}
function readU64(bytes: Buffer, start: number): bigint {
  if (bytes.length < start + 8) problem('truncated Pump trade amount')
  return bytes.readBigUInt64LE(start)
}

/**
 * Transaction-level guard. This reduces the attack surface of an untrusted
 * third-party builder, but it is NOT a substitute for independently building
 * the instructions from the official SDK, nor for verifying every fee account.
 */
export async function assertPumpPortalTradeIntent(
  tx: VersionedTransaction,
  connection: Pick<Connection, 'getAddressLookupTable'>,
  intent: PumpPortalTradeIntent,
): Promise<void> {
  if (tx.message.header.numRequiredSignatures !== 1 ||
      !tx.message.staticAccountKeys[0]?.equals(intent.signer)) {
    problem('unexpected signer or fee payer')
  }
  if (!Number.isFinite(intent.slippageFraction) ||
      intent.slippageFraction < 0 || intent.slippageFraction > 1) problem('invalid slippage')
  if (intent.venue !== 'bonding-curve' && intent.venue !== 'pump-amm') {
    problem('unsupported venue')
  }
  const mint = new PublicKey(intent.mint)
  const expectedProgram = intent.venue === 'bonding-curve' ? PUMP : PUMP_AMM
  const expectedPool = intent.venue === 'bonding-curve'
    ? PublicKey.findProgramAddressSync([Buffer.from('bonding-curve'), mint.toBuffer()], PUMP)[0]
    : new PublicKey(intent.pairAddress ?? (() => problem('missing verified PumpSwap pool'))())
  const lookups = await Promise.all(tx.message.addressTableLookups.map(async lookup => {
    const response = await connection.getAddressLookupTable(lookup.accountKey)
    if (!response.value) problem('address lookup table could not be verified')
    return response.value
  }))
  const messageKeys = tx.message.getAccountKeys({addressLookupTableAccounts: lookups})
  let tradeCount = 0
  let poolExtended = false
  let extraLamports = 0n
  let principalLamports = 0n
  let computeUnitLimit = 200_000n
  let computeUnitPriceMicroLamports = 0n
  let computeLimitSet = false
  let computePriceSet = false
  const userWsolAta = getAssociatedTokenAddressSync(WSOL, intent.signer)
  for (const compiled of tx.message.compiledInstructions) {
    const program = messageKeys.get(compiled.programIdIndex)
    if (!program) problem('invalid compiled program index')
    const programId = program.toBase58()
    if (!ALLOWED_TOP_LEVEL.has(programId)) problem('unapproved executable program ' + programId)
    const accounts = Array.from(compiled.accountKeyIndexes, index => {
      const key = messageKeys.get(index)
      if (!key) problem('invalid instruction account index')
      return key
    })
    const data = Buffer.from(compiled.data)
    if (program.equals(PUMP) || program.equals(PUMP_AMM)) {
      if (!program.equals(expectedProgram)) problem('unexpected Pump program for verified venue')
      const tag = data.subarray(0,8).toString('hex')
      if (intent.venue === 'pump-amm' && tag === PUMP_AMM_EXTEND_ACCOUNT) {
        // Official IDL: extend_account(account: pool, user: signer,
        // system_program, event_authority, program). No args. Restrict the
        // extension to the already verified pool and one occurrence; never
        // allow it to name an arbitrary account, owner or executable.
        if (poolExtended || data.length !== 8 || accounts.length !== 5 ||
            !accounts[0].equals(expectedPool) ||
            !accounts[1].equals(intent.signer) ||
            !accounts[2].equals(SystemProgram.programId) ||
            !accounts[3].equals(PUMP_AMM_EVENT_AUTHORITY) ||
            !accounts[4].equals(PUMP_AMM)) {
          problem('invalid PumpSwap pool extension instruction')
        }
        poolExtended = true
        continue
      }
      if (!discriminators[intent.venue][intent.direction].includes(tag)) {
        problem('unrecognized or wrong-direction Pump trade discriminator '+tag)
      }
      if (!accounts.some(k => k.equals(mint)) ||
          !accounts.some(k => k.equals(expectedPool)) ||
          !accounts.some(k => k.equals(intent.signer))) {
        problem('trade instruction does not reference requested mint, verified pool and signer')
      }
      if (data.length < 24) problem('trade arguments truncated')
      // Buy instructions impose an upper bound on a SOL quote amount. The
      // maximum cost field is either the first or second u64 depending on
      // exact-input versus exact-output, per the official deployed IDLs.
      if (intent.direction === 'buy') {
        if (!Number.isFinite(intent.buySol) || !intent.buySol || intent.buySol <= 0) problem('buy SOL amount missing')
        const inputIsFirst = ['38fc74089edfc95f','c2ab1c46684d5b2f','e1f7501ed5b38488','c62e1552b4d9e870'].includes(tag)
        const spend = readU64(data, inputIsFirst ? 8 : 16)
        const budget = BigInt(Math.ceil(intent.buySol * 1e9 * (1 + intent.slippageFraction + .04)))
        if (spend === 0n || spend > budget) problem('quote spend exceeds authorized SOL buy budget')
      } else {
        if (!intent.sellTokenBaseUnits || intent.sellTokenBaseUnits <= 0n) problem('requested sell amount missing')
        const sold = readU64(data,8)
        if (sold <= 0n || sold > intent.sellTokenBaseUnits) problem('Pump token sell quantity exceeds authorization')
      }
      tradeCount++
      continue
    }
    if (program.equals(SystemProgram.programId)) {
      const ix=new TransactionInstruction({
        keys:accounts.map((pubkey,i)=>({
          pubkey, isSigner: i===0 && pubkey.equals(intent.signer),
          isWritable:true
        })),
        data,programId:program,
      })
      let name:string
      try { name=SystemInstruction.decodeInstructionType(ix) } catch { problem('unrecognized System instruction') }
      if (!ALLOWED_SYSTEM.has(name)) problem('unsafe System instruction '+name)
      if (!accounts[0]?.equals(intent.signer)) problem('System instruction not funded by expected signer')
      if (name==='Transfer') {
        const value = BigInt(SystemInstruction.decodeTransfer(ix).lamports.toString())
        // PumpSwap can fund the user's WSOL ATA with the entire authorized
        // swap principal. That is NOT an external platform fee or hidden drain.
        if (intent.direction === 'buy' && accounts[1]?.equals(userWsolAta)) principalLamports += value
        else extraLamports += value
      }
      if (name==='Create') extraLamports+=BigInt(SystemInstruction.decodeCreateAccount(ix).lamports.toString())
      if (name==='CreateWithSeed') extraLamports+=BigInt(SystemInstruction.decodeCreateWithSeed(ix).lamports.toString())
      continue
    }
    if (program.equals(TOKEN_PROGRAM_ID) || program.equals(TOKEN_2022_PROGRAM_ID)) {
      if (!TOKEN_ALLOWED_OPCODES.has(data[0])) problem('unapproved direct SPL token instruction')
    }
    if (program.equals(ASSOCIATED_TOKEN_PROGRAM_ID)) {
      if (!accounts[0]?.equals(intent.signer) || (data.length > 0 && data[0] !== 0 && data[0] !== 1)) {
        problem('unapproved associated-token-account creation')
      }
    }
    if (program.equals(ComputeBudgetProgram.programId)) {
      if (![1,2,3,4].includes(data[0])) problem('unapproved compute budget change')
      if (data[0] === 2) {
        if (computeLimitSet || data.length !== 5) problem('invalid or duplicate CU limit')
        computeUnitLimit = BigInt(data.readUInt32LE(1))
        computeLimitSet = true
        if (computeUnitLimit <= 0n || computeUnitLimit > 1_400_000n) problem('unsafe CU limit')
      }
      if (data[0] === 3) {
        if (computePriceSet || data.length !== 9) problem('invalid or duplicate CU price')
        computeUnitPriceMicroLamports = data.readBigUInt64LE(1)
        computePriceSet = true
      }
    }
  }
  if (tradeCount !== 1) problem('expected exactly one Pump buy/sell instruction')
  // A third-party builder must not hide a large extra SOL payment next to
  // the trade. Allow small ATA/rent/provider fees, bounded independently.
  const maxExtra = BigInt(Math.ceil((intent.buySol ?? 0) * .025 * 1e9 + 7_000_000))
  if (intent.direction === 'buy' && principalLamports > BigInt(Math.ceil((intent.buySol ?? 0) * 1e9 * (1+intent.slippageFraction+.04)))) {
    problem('WSOL principal exceeds authorized SOL buy budget')
  }
  if (extraLamports > maxExtra) problem('unexpected extra SOL debits outside the trade')
  const expectedPrioritySol = intent.priorityFeeSol ?? 0.00005
  if (!Number.isFinite(expectedPrioritySol) || expectedPrioritySol < 0 || expectedPrioritySol > 0.01) {
    problem('invalid configured priority fee')
  }
  // Priority fee in lamports is ceil(CU_limit * microLamports / 1e6).
  // A third-party transaction must not silently turn 0.00005 SOL into 1 SOL.
  const priorityLamports = (computeUnitLimit * computeUnitPriceMicroLamports + 999_999n) / 1_000_000n
  const priorityCeiling = BigInt(Math.ceil(expectedPrioritySol * 1e9 * 4 + 50_000))
  if (priorityLamports > priorityCeiling) problem('compute priority fee exceeds authorized budget')
}

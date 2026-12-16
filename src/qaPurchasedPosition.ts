/**
 * One-shot acceptance-test accounting: compare finalized raw token balances,
 * sell exactly the newly purchased units, and preserve any previous position.
 * Pure math, no wallet access, transactions, RPC, or background behavior.
 */
import Decimal from 'decimal.js'

function validUnits(value: bigint) {
  if (value < 0n) throw new Error('NEGATIVE_TOKEN_BALANCE')
}

export function exactPurchasedAmount(
  before: bigint, afterBuy: bigint, finalizedBuyDelta: bigint, decimals: number,
): { purchasedBaseUnits: bigint; adapterAmount: number } {
  validUnits(before)
  validUnits(afterBuy)
  if (finalizedBuyDelta <= 0n || afterBuy - before !== finalizedBuyDelta)
    throw new Error('PURCHASED_POSITION_DOES_NOT_MATCH_FINALIZED_RECEIPT')
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18)
    throw new Error('UNVERIFIED_TOKEN_DECIMALS')
  const scale = new Decimal(10).pow(decimals)
  const expected = new Decimal(finalizedBuyDelta.toString())
  const amount = expected.div(scale).toNumber()
  if (!Number.isFinite(amount) || amount <= 0 ||
      !new Decimal(amount.toString()).mul(scale).floor().eq(expected)) {
    throw new Error('ADAPTER_CANNOT_REPRESENT_EXACT_PURCHASED_UNITS')
  }
  return { purchasedBaseUnits: finalizedBuyDelta, adapterAmount: amount }
}

export function assertSoldOnlyNewPurchase(
  before: bigint, afterSell: bigint, purchasedBaseUnits: bigint, finalizedSellDelta: bigint,
): void {
  validUnits(before)
  validUnits(afterSell)
  if (purchasedBaseUnits <= 0n || finalizedSellDelta !== -purchasedBaseUnits ||
      afterSell !== before) {
    throw new Error('SELL_DID_NOT_CLOSE_EXACT_NEW_POSITION')
  }
}

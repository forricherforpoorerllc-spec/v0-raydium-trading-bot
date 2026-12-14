/**
 * Read-only readiness before a dashboard worker says "running".
 *
 * Jupiter's public no-taker quote establishes discovery, NOT that an approved
 * wallet transaction is preparable. The existing unified router checks
 * approved router identity, instructions and (for Build) unsigned simulation.
 * This function never accepts a private key, signs, or sends transactions.
 * A route is re-quoted by the actual execution engine at trade time.
 */
import { Connection, PublicKey } from '@solana/web3.js';
import { getLapBuyBudgetSol } from './lapFeeBalance';
import { prepareUnifiedSpotPlan, UnifiedSpotDelivery } from './unifiedSpotRouter';

const LAMPORTS_PER_SOL = 1_000_000_000;
const MIN_BUY_LAMPORTS = 10_000;
const PREFLIGHT_MAX_AGE_MS = 15_000;

export interface StartupRouteRequest {
  connection: Connection;
  owner: PublicKey;
  tokenMint: string;
  sessionId: string;
  delivery: UnifiedSpotDelivery;
}
export interface StartupRouteDeps {
  readBuyBudget?: typeof getLapBuyBudgetSol;
  prepare?: typeof prepareUnifiedSpotPlan;
  now?: () => number;
}
export interface StartupRouteResult {
  venue: string;
  inspectedAt: number;
  kind: 'jito-build' | 'executable-quote' | 'direct-fallback';
  noTransactionSubmitted: true;
}

/** Failure means the existing funded wallets need inspection, not a blind retry. */
export async function verifyStartupPreparedRoute(
  req: StartupRouteRequest,
  deps: StartupRouteDeps = {},
): Promise<StartupRouteResult> {
  // The Next.js app and trading subprocess can resolve separate copies of
  // @solana/web3.js. instanceof PublicKey is therefore not a safe identity
  // gate. Verify the canonical public address instead, without a signer.
  let owner: string;
  try {
    owner = req?.owner?.toBase58();
    if(!owner || new PublicKey(owner).toBase58() !== owner ||
       !req?.connection || typeof req.sessionId !== 'string' ||
       !req.sessionId || typeof req.tokenMint !== 'string' ||
       new PublicKey(req.tokenMint).toBase58() !== req.tokenMint ||
       !['standard','jito'].includes(req.delivery)) {
      throw Error('INVALID_INTENT');
    }
  } catch {
    throw Error('SESSION_START_ROUTE_INTENT_INVALID_NO_SEND');
  }
  const budgetSol = await (deps.readBuyBudget ?? getLapBuyBudgetSol)(
    req.connection,req.owner,req.sessionId,
  );
  if(!Number.isFinite(budgetSol) || budgetSol <= 0 ||
     budgetSol > Number.MAX_SAFE_INTEGER / LAMPORTS_PER_SOL) {
    throw Error('SESSION_START_NO_VERIFIED_BUY_BUDGET_NO_SEND');
  }
  const budgetLamports = Math.floor(budgetSol * LAMPORTS_PER_SOL);
  const plannedLamports = Math.max(
    MIN_BUY_LAMPORTS, Math.floor(budgetLamports * 0.05),
  );
  if(plannedLamports > budgetLamports || plannedLamports < MIN_BUY_LAMPORTS) {
    throw Error('SESSION_START_NO_VERIFIED_BUY_BUDGET_NO_SEND');
  }
  // owner is already canonical and signer-free.
  const plan = await (deps.prepare ?? prepareUnifiedSpotPlan)({
    owner,
    tokenMint:req.tokenMint,
    direction:'buy',
    inputAmountBaseUnits:String(plannedLamports),
    tokenDecimals:9,
  },req.connection,{},req.delivery);
  const inspectedAt=(deps.now ?? Date.now)();
  if(!plan || plan.request?.owner!==owner ||
     plan.request?.tokenMint!==req.tokenMint ||
     plan.request?.direction!=='buy' ||
     plan.request?.inputAmountBaseUnits!==String(plannedLamports) ||
     !['jito-build','executable-quote','direct-fallback'].includes(plan.kind) ||
     typeof plan.selectedVenue!=='string' || !plan.selectedVenue ||
     !Number.isSafeInteger(plan.checkedAt) ||
     plan.checkedAt>inspectedAt+500 ||
     inspectedAt-plan.checkedAt>PREFLIGHT_MAX_AGE_MS) {
    throw Error('SESSION_START_ROUTE_PREFLIGHT_INVALID_NO_SEND');
  }
  return {
    venue:plan.selectedVenue,
    kind:plan.kind,
    inspectedAt,
    noTransactionSubmitted:true,
  };
}

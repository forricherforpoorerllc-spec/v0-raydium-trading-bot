/**
 * One shared, budget-aware gate for Jupiter general API GET requests.
 *
 * Jupiter's keyless tier is 0.5 RPS; the free keyed tier is 1 RPS.
 * A displayed quote, server-side re-quote, and signed /order can otherwise
 * arrive in the same second and fail on 429 before any user can trade.
 *
 * The gate is deliberately process-local, not a production distributed quota.
 * It never handles /execute (a separate rate-limit bucket) and never retries
 * trade submissions, signs, or broadcasts any transaction.
 */
export const JUPITER_GENERAL_API_MIN_INTERVAL_MS=1100;
export const JUPITER_KEYLESS_API_MIN_INTERVAL_MS=2100;
const MAX_QUEUED_REQUESTS=8;
const SHARED_KEY=Symbol.for('solana.jupiter.v2.generalApiBudgetGate');
type Gate={tail:Promise<void>;nextAt:number;waiting:number};
const root=globalThis as unknown as Record<symbol,Gate|undefined>;
function gate():Gate {
  let value=root[SHARED_KEY];
  if(!value){
    value={tail:Promise.resolve(),nextAt:0,waiting:0};
    root[SHARED_KEY]=value;
  }
  return value;
}
export async function waitForJupiterGeneralApiBudget(
  hasApiKey:boolean=Boolean(process.env.JUPITER_API_KEY)
):Promise<void>{
  const state=gate();
  if(state.waiting>=MAX_QUEUED_REQUESTS)
    throw Error('JUPITER_GENERAL_API_BUDGET_QUEUE_FULL');
  state.waiting++;
  let release!:()=>void;
  const turn=new Promise<void>(resolve=>{release=resolve;});
  const earlier=state.tail;
  state.tail=turn;
  await earlier;
  try{
    const delay=Math.max(0,state.nextAt-Date.now());
    if(delay>0)await new Promise<void>(resolve=>setTimeout(resolve,delay));
    state.nextAt=Date.now()+(hasApiKey?
      JUPITER_GENERAL_API_MIN_INTERVAL_MS:JUPITER_KEYLESS_API_MIN_INTERVAL_MS);
  }finally{
    state.waiting--;
    release();
  }
}

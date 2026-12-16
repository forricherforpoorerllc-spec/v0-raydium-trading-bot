/** LaunchLab funding-curve -> Raydium CPMM handoff.
 *
 * Only Raydium's configured crank can migrate. This read-only gate suspends
 * new swap signing while migration is pending; it resumes when the verified
 * destination CPMM can actually quote a SOL purchase. Stopping a session
 * interrupts the polling immediately. No wallet, fee ledger or strategy is
 * reinitialized during the handoff.
 */
import {Connection,PublicKey} from '@solana/web3.js';
import {NATIVE_MINT} from '@solana/spl-token';
import {getPdaLaunchpadPoolId,LAUNCHPAD_PROGRAM} from '@raydium-io/raydium-sdk-v2';
import {readLaunchLabGraduation,GraduationPhase} from './graduationStatus';
import {verifiedGraduatedLaunchLabCpmm} from './verifiedGraduatedCpmm';

export function isLaunchLabTradingSession(mint:string,env=process.env):boolean{
  return env.BOT_SESSION_POOL_TYPE==='LaunchLab'&&env.TOKEN_ADDRESS===mint;
}

/** Only errors proven to occur in pre-sign route discovery qualify.
 * Never reinterpret an ambiguous signed transaction as a migration pause.
 */
export function isLaunchLabMigrationPending(error:unknown):boolean{
  const code=error instanceof Error?error.message:'';
  return [
    'LAUNCHLAB_MIGRATION_DESTINATION_UNRESOLVED_NO_TRADE',
    'LAUNCHLAB_MIGRATION_CPMM_NOT_LIQUID_NO_TRADE',
    'LAUNCHLAB_CURVE_NOT_ACTIVE_NEEDS_MIGRATION_VERIFICATION',
    'LAUNCHLAB_MIGRATION_NOT_TRADABLE_NO_SEND',
  ].some(x=>code===x||code.startsWith(x+':'));
}
/** An RPC read can fail while the protocol migration is taking place. These
 * are transient transport/indexing errors, not evidence of a failed trade.
 * Program/mint/fee identity failures must still stop the session.
 */
export function isTransientLaunchLabReadFailure(error:unknown):boolean{
  if(!(error instanceof Error))return false;
  return /(?:\\b429\\b|\\b408\\b|\\b500\\b|\\b502\\b|\\b503\\b|\\b504\\b|ECONNRESET|ETIMEDOUT|ECONNREFUSED|EAI_AGAIN|fetch failed|failed to fetch|socket hang up|network (?:timeout|error)|request timed out|aborterror|service unavailable)/i.test(error.message);
}
export type LaunchLabMarketPhase='curve'|'cpmm'|'pending';
export interface LaunchLabTransitionDeps{
  read?:(conn:Connection,mint:PublicKey,curve:PublicKey)=>Promise<{
    phase:GraduationPhase;
  }>;
  proveCpmm?:(conn:Connection,mint:PublicKey)=>Promise<boolean>;
  sleep?:(ms:number)=>Promise<void>;
  onChange?:(phase:LaunchLabMarketPhase)=>void;
  pollMs?:number;
}
/** Independently usable read-only state probe, suitable for validator tests. */
export async function launchLabMarketPhase(
  conn:Connection,mint:PublicKey,deps:LaunchLabTransitionDeps={},
):Promise<LaunchLabMarketPhase>{
  const curve=getPdaLaunchpadPoolId(LAUNCHPAD_PROGRAM,mint,NATIVE_MINT).publicKey;
  let status:Awaited<ReturnType<typeof readLaunchLabGraduation>>;
  try{
    status=await (deps.read??readLaunchLabGraduation)(conn,mint,curve) as
      Awaited<ReturnType<typeof readLaunchLabGraduation>>;
  }catch(error){
    if(isTransientLaunchLabReadFailure(error))return 'pending';
    throw error;
  }
  if(status.phase==='curve-active')return 'curve';
  if(status.phase!=='migration-confirmed')return 'pending';
  let ready:boolean;
  try{
    ready=await (deps.proveCpmm??(async()=>Boolean(
      await verifiedGraduatedLaunchLabCpmm(conn,mint,'1000000','buy')
    )))(conn,mint);
  }catch(error){
    if(!isLaunchLabMigrationPending(error)&&
       !isTransientLaunchLabReadFailure(error))throw error;
    return 'pending';
  }
  return ready?'cpmm':'pending';
}
/** Returns without signing anything, or reports that the session was stopped.
 * Persistent sender locks still control ALL swaps after readiness.
 */
export async function waitForLaunchLabMarket(
  conn:Connection,mint:PublicKey,isActive:()=>boolean,
  deps:LaunchLabTransitionDeps={},
):Promise<{state:'curve'|'cpmm'|'stopped';pausedMs:number}>{
  const pollMs=deps.pollMs??1800;
  if(!Number.isSafeInteger(pollMs)||pollMs<1||pollMs>60000)
    throw Error('LAUNCHLAB_TRANSITION_INVALID_POLL_INTERVAL');
  const sleep=deps.sleep??((ms:number)=>new Promise<void>(r=>setTimeout(r,ms)));
  let started=0,previous:LaunchLabMarketPhase|null=null;
  while(isActive()){
    const phase=await launchLabMarketPhase(conn,mint,deps);
    if(phase!==previous){deps.onChange?.(phase);previous=phase;}
    if(phase!=='pending')
      return {state:phase,pausedMs:started?Date.now()-started:0};
    if(!started)started=Date.now();
    // Wait in short abortable intervals so owner stop/recovery is not blocked
    // on a full multi-second polling sleep.
    let remaining=pollMs;
    while(remaining>0&&isActive()){
      const delay=Math.min(250,remaining);
      await sleep(delay);
      remaining-=delay;
    }
  }
  return {state:'stopped',pausedMs:started?Date.now()-started:0};
}

import {Keypair} from '@solana/web3.js';
import {
  isLaunchLabMigrationPending,isLaunchLabTradingSession,
  launchLabMarketPhase,waitForLaunchLabMarket,
} from '../../src/launch/launchLabTransition';

const mint=Keypair.generate().publicKey;
const conn={} as any;
const phase=(value:'curve-active'|'curve-complete-awaiting-migration'|
  'migration-reported-awaiting-pool-verification'|'migration-confirmed')=>
  ({phase:value});
describe('real LaunchLab session graduation handoff, read-only and stoppable',()=>{
  test('only tagged current LaunchLab session uses this special route',()=>{
    expect(isLaunchLabTradingSession(mint.toBase58(),{
      BOT_SESSION_POOL_TYPE:'LaunchLab',TOKEN_ADDRESS:mint.toBase58(),
    } as NodeJS.ProcessEnv)).toBe(true);
    expect(isLaunchLabTradingSession(mint.toBase58(),{
      BOT_SESSION_POOL_TYPE:'CPMM',TOKEN_ADDRESS:mint.toBase58(),
    } as NodeJS.ProcessEnv)).toBe(false);
    expect(isLaunchLabTradingSession(mint.toBase58(),{
      BOT_SESSION_POOL_TYPE:'LaunchLab',TOKEN_ADDRESS:Keypair.generate().publicKey.toBase58(),
    } as NodeJS.ProcessEnv)).toBe(false);
  });
  test('active fresh curve is immediately tradeable without a migration quote',async()=>{
    const read=jest.fn(async()=>phase('curve-active'));
    const proveCpmm=jest.fn();
    const result=await waitForLaunchLabMarket(conn,mint,()=>true,{read,proveCpmm});
    expect(result.state).toBe('curve');
    expect(result.pausedMs).toBe(0);
    expect(proveCpmm).not.toHaveBeenCalled();
  });
  test('real migration status transitions PAUSE -> CPMM check -> RESUME',async()=>{
    const sequence=[
      'curve-complete-awaiting-migration',
      'migration-reported-awaiting-pool-verification',
      'migration-confirmed','migration-confirmed',
    ] as const;
    const read=jest.fn(async()=>phase(sequence.shift()??'migration-confirmed'));
    const proveCpmm=jest.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
    const changes:string[]=[];
    const result=await waitForLaunchLabMarket(conn,mint,()=>true,{
      read,proveCpmm,pollMs:1,sleep:async()=>{},
      onChange:s=>changes.push(s),
    });
    expect(result.state).toBe('cpmm');
    expect(read).toHaveBeenCalledTimes(4);
    expect(proveCpmm).toHaveBeenCalledTimes(2);
    expect(changes).toEqual(['pending','cpmm']);
  });
  test('curve complete but no migrated pool cannot report executable readiness',async()=>{
    const status=await launchLabMarketPhase(conn,mint,{
      read:async()=>phase('migration-confirmed'),
      proveCpmm:async()=>false,
    });
    expect(status).toBe('pending');
  });
  test('a stopped session immediately interrupts the graduation poll',async()=>{
    let active=true;
    const result=await waitForLaunchLabMarket(conn,mint,()=>active,{
      read:async()=>phase('curve-complete-awaiting-migration'),
      sleep:async()=>{active=false;},pollMs:5,
    });
    expect(result.state).toBe('stopped');
  });
  test('only PROVEN pre-sign migration state errors are retryable',()=>{
    expect(isLaunchLabMigrationPending(Error(
      'LAUNCHLAB_MIGRATION_DESTINATION_UNRESOLVED_NO_TRADE'))).toBe(true);
    expect(isLaunchLabMigrationPending(Error(
      'LAUNCHLAB_MIGRATION_CPMM_NOT_LIQUID_NO_TRADE'))).toBe(true);
    expect(isLaunchLabMigrationPending(Error(
      'LAUNCHLAB_CURVE_NOT_ACTIVE_NEEDS_MIGRATION_VERIFICATION'))).toBe(true);
    expect(isLaunchLabMigrationPending(Error(
      'JITO_SUBMISSION_OUTCOME_UNKNOWN'))).toBe(false);
    expect(isLaunchLabMigrationPending(Error(
      'DIRECT_SPOT_FINALIZED_RECEIPT_UNRESOLVED'))).toBe(false);
    expect(isLaunchLabMigrationPending(Error(
      'LAUNCHLAB_JITO_MIGRATED_CPMM_IDENTITY_CHANGED'))).toBe(false);
  });
  test('invalid readiness poll interval rejected before any RPC activity',async()=>{
    const read=jest.fn();
    await expect(waitForLaunchLabMarket(conn,mint,()=>true,{
      read,pollMs:0,
    })).rejects.toThrow('LAUNCHLAB_TRANSITION_INVALID_POLL_INTERVAL');
    expect(read).not.toHaveBeenCalled();
  });
});

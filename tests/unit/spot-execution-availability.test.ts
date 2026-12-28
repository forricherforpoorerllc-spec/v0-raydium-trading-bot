/** No-broadcast deployment readiness covers keyless Jupiter, signed permits
 * and durable recovery journals without making users provision extra keys.
 */
import {
  isStandaloneSpotConfigured,resolveStandaloneSpotPermitKey,
} from '../../src/spotExecutionAvailability';

const valid={
  JUPITER_SPOT_EXECUTION_ENABLED:'true',
  JUPITER_API_KEY:'sandbox-key-no-network',
  JUPITER_SPOT_PERMIT_SECRET:'secure-test-secret-ABCDEFGHIJKLMNOPQRSTUVWXYZ-0123456789',
  RPC_URL:'https://solana-rpc.example.invalid',
  JUPITER_SPOT_PERSISTENT_JOURNAL_DIR:'/data/jupiter-spot',
};
describe('Standalone spot actual deployment readiness',()=>{
  test('dedicated-key fully configured deployment is enabled',()=>{
    expect(isStandaloneSpotConfigured(valid)).toBe(true);
  });
  test('existing production session key and persistent journal enable free keyless Jupiter',()=>{
    const {JUPITER_API_KEY,JUPITER_SPOT_PERMIT_SECRET,JUPITER_SPOT_EXECUTION_ENABLED,...base}=valid;
    const keyEnv={...base,SESSION_AUTH_SECRET:'safe-session-auth-secret-ABCDEFGHIJKLMNOPQRSTUVWXYZ-123456789'};
    expect(isStandaloneSpotConfigured(keyEnv)).toBe(true);
    const permitKey=resolveStandaloneSpotPermitKey(keyEnv);
    expect(permitKey).toMatch(/^[0-9a-f]{64}$/);
    expect(permitKey).not.toBe(keyEnv.SESSION_AUTH_SECRET);
    expect(permitKey).toBe(resolveStandaloneSpotPermitKey(keyEnv));
    expect(resolveStandaloneSpotPermitKey({...keyEnv,SESSION_AUTH_SECRET:'another-strong-session-key-0123456789abcdefghij'}))
      .not.toBe(permitKey);
    expect(JUPITER_API_KEY).toBeTruthy();
    expect(JUPITER_SPOT_PERMIT_SECRET).toBeTruthy();
    expect(JUPITER_SPOT_EXECUTION_ENABLED).toBe('true');
  });
  test('even an expressly keyless deployment with dedicated strong permit key works',()=>{
    const {JUPITER_API_KEY,...rest}=valid;
    expect(isStandaloneSpotConfigured({...rest,JUPITER_API_KEY:''})).toBe(true);
    expect(JUPITER_API_KEY).toBeTruthy();
  });
  test.each([
    ['disabled operator kill switch',{JUPITER_SPOT_EXECUTION_ENABLED:'false'}],
    ['unknown operator flag',{JUPITER_SPOT_EXECUTION_ENABLED:'disabled'}],
    ['weak dedicated permit secret',{JUPITER_SPOT_PERMIT_SECRET:'x'.repeat(40)}],
    ['short dedicated permit secret',{JUPITER_SPOT_PERMIT_SECRET:'short'}],
    ['non-HTTPS RPC',{RPC_URL:'http://solana-rpc.example.invalid'}],
    ['missing persistent journal',{JUPITER_SPOT_PERSISTENT_JOURNAL_DIR:''}],
    ['temporary journal',{JUPITER_SPOT_PERSISTENT_JOURNAL_DIR:'/tmp/spot'}],
    ['temporary var journal',{JUPITER_SPOT_PERSISTENT_JOURNAL_DIR:'/var/tmp/spot'}],
    ['relative journal',{JUPITER_SPOT_PERSISTENT_JOURNAL_DIR:'data/spot'}],
    ['path traversal',{JUPITER_SPOT_PERSISTENT_JOURNAL_DIR:'/data/../spot'}],
  ] as const)('rejects %s',(_name,change)=>{
    expect(isStandaloneSpotConfigured({...valid,...change})).toBe(false);
  });
  test('keyless mode does not silently accept missing or weak session identity',()=>{
    const {JUPITER_SPOT_PERMIT_SECRET,...withoutDedicated}=valid;
    expect(isStandaloneSpotConfigured(withoutDedicated)).toBe(false);
    expect(isStandaloneSpotConfigured({...withoutDedicated,SESSION_AUTH_SECRET:'a'.repeat(64)})).toBe(false);
    expect(isStandaloneSpotConfigured({...withoutDedicated,SESSION_AUTH_SECRET:'short'})).toBe(false);
    expect(JUPITER_SPOT_PERMIT_SECRET).toBeTruthy();
  });
  test('spot capabilities reflect one central readiness predicate',()=>{
    const fs=require('fs') as typeof import('fs');
    const path=require('path') as typeof import('path');
    const source=fs.readFileSync(path.join(process.cwd(),'app/api/spot/capabilities/route.ts'),'utf8');
    expect(source).toContain('const enabled=isStandaloneSpotConfigured();');
  });
});

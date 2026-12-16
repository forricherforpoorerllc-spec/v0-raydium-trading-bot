/** No-send checks: spot UI must not advertise trading as enabled for an
 * execution configuration that fails permit or persistent journal guards.
 */
import {isStandaloneSpotConfigured} from '../../src/spotExecutionAvailability';

const valid={
  JUPITER_SPOT_EXECUTION_ENABLED:'true',
  JUPITER_API_KEY:'sandbox-key-no-network',
  JUPITER_SPOT_PERMIT_SECRET:'secure-test-secret-ABCDEFGHIJKLMNOPQRSTUVWXYZ-0123456789',
  RPC_URL:'https://solana-rpc.example.invalid',
  JUPITER_SPOT_PERSISTENT_JOURNAL_DIR:'/data/jupiter-spot',
};
describe('Jupiter execution capability reflects actual server prerequisites',()=>{
  test('complete persistent and signed configuration can be advertised',()=>{
    expect(isStandaloneSpotConfigured(valid)).toBe(true);
  });
  test.each([
    ['disabled feature',{JUPITER_SPOT_EXECUTION_ENABLED:'false'}],
    ['missing API key',{JUPITER_API_KEY:''}],
    ['short API key',{JUPITER_API_KEY:'tiny'}],
    ['weak permit secret',{JUPITER_SPOT_PERMIT_SECRET:'x'.repeat(40)}],
    ['short permit secret',{JUPITER_SPOT_PERMIT_SECRET:'short'}],
    ['non-HTTPS RPC',{RPC_URL:'http://solana-rpc.example.invalid'}],
    ['missing persistent journal',{JUPITER_SPOT_PERSISTENT_JOURNAL_DIR:''}],
    ['temporary journal',{JUPITER_SPOT_PERSISTENT_JOURNAL_DIR:'/tmp/spot'}],
    ['temporary var journal',{JUPITER_SPOT_PERSISTENT_JOURNAL_DIR:'/var/tmp/spot'}],
    ['relative journal',{JUPITER_SPOT_PERSISTENT_JOURNAL_DIR:'data/spot'}],
    ['path traversal',{JUPITER_SPOT_PERSISTENT_JOURNAL_DIR:'/data/../spot'}],
  ] as const)('rejects %s rather than advertising executable UI',(_name,change)=>{
    expect(isStandaloneSpotConfigured({...valid,...change})).toBe(false);
  });
  test('capabilities endpoint uses same central readiness predicate',()=>{
    const fs=require('fs') as typeof import('fs');
    const path=require('path') as typeof import('path');
    const source=fs.readFileSync(path.join(process.cwd(),'app/api/spot/capabilities/route.ts'),'utf8');
    expect(source).toContain('const enabled=isStandaloneSpotConfigured();');
  });
});

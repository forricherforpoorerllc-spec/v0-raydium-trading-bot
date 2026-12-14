import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';

const read=(p:string)=>readFileSync(resolve(__dirname,'../../',p),'utf8');

describe('strict Raydium pool action and LP burn defaults',()=>{
  test('both dashboard entry points have explicit pool-only vs pool-and-snipe choices',()=>{
    for(const file of ['app/dashboard/create-pool/page.tsx','app/dashboard/launch/page.tsx']){
      const s=read(file);
      expect(s).toContain('Create Pool');
      expect(s).toContain('Create Pool &');
      expect(s).toContain('Jito bundle');
    }
  });
  test('LP burning is opt-in on both dashboards and CLI',()=>{
    expect(read('app/dashboard/create-pool/page.tsx')).toContain(
      'const [burnLp, setBurnLp] = useState(false)',
    );
    expect(read('app/dashboard/launch/page.tsx')).toContain(
      'const [burnLp, setBurnLp] = useState(false)',
    );
    expect(read('src/launch/launchConfig.ts')).toContain(
      "BURN_LP: process.env.LAUNCH_BURN_LP === 'true'",
    );
  });
  test('backend rejects unavailable ordered Jito bundle purchase flow before any other side effects',()=>{
    const s=read('app/api/launch/route.ts');
    const guard=s.indexOf("const poolRoute=selectPoolLaunchRoute(body.snipeCount ?? 0)");
    const dryRun=s.indexOf('// ─── DRY RUN');
    const mint=s.indexOf('// ── Raydium CPMM launch');
    expect(guard).toBeGreaterThan(0);
    expect(dryRun).toBeGreaterThan(guard);
    expect(mint).toBeGreaterThan(guard);
    expect(s).toContain("candidatePoolTypes:poolRoute.candidateFamilies");
  });
  test('CLI direct launch and configuration refuse sequential pool+buy execution',()=>{
    const src=read('src/launch/raydiumLaunch.ts');
    expect(src.indexOf("const poolRoute=selectPoolLaunchRoute(snipeWallets.length)")).toBeLessThan(
      src.indexOf("const adminKeypair = Keypair.fromSecretKey"));
    expect(read('src/launch/launchConfig.ts')).toContain(
      "RAYDIUM_ATOMIC_POOL_SNIPE_UNAVAILABLE_NO_SUBMISSION",
    );
  });
});

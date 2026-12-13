/** No-network release-readiness contract tests. */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as crypto from 'crypto';
import {spawnSync} from 'child_process';
import {Keypair} from '@solana/web3.js';

describe('no-broadcast deployment readiness',()=>{
  const file=path.join(process.cwd(),'scripts','check-release-readiness.cjs');
  let root:string;
  beforeEach(()=>{
    // Use an absolute non-temporary-looking path for the probe contract.
    root=fs.mkdtempSync(path.join(process.cwd(),'.release-readiness-test-'));
  });
  afterEach(()=>fs.rmSync(root,{recursive:true,force:true}));
  function defaults(){
    return {
      ...process.env,
      NODE_ENV:'production',
      DRY_RUN:'true',
      JITO_ENABLED:'false',
      JUPITER_SPOT_EXECUTION_ENABLED:'false',
      SESSION_ENCRYPTION_KEY:crypto.randomBytes(32).toString('hex'),
      SESSION_AUTH_SECRET:crypto.randomBytes(32).toString('hex'),
      OWNER_TOKEN:crypto.randomBytes(32).toString('hex'),
      OWNER_CONSOLE_PATH:'console_'+crypto.randomBytes(12).toString('hex'),
      USER_SETTINGS_DIR:path.join(root,'users'),
      SESSION_DIR:path.join(root,'sessions'),
      // All journal fixtures must be inside this isolated synthetic root.
      // Inherited GitHub Actions /tmp paths are intentionally rejected by the
      // production checker and must not contaminate this positive fixture.
      JUPITER_SPOT_PERSISTENT_JOURNAL_DIR:path.join(root,'sessions','.authorized-spot-journal'),
      SPOT_TRADE_FEE_JOURNAL_DIR:path.join(root,'sessions','.spot-trade-fees'),
      LAP_TRADE_FEE_JOURNAL_DIR:path.join(root,'sessions','.lap-trade-fees'),
      CUSTODY_JOURNAL_DIR:path.join(root,'sessions','.custody-journal'),
      TRADE_JOURNAL_DIR:path.join(root,'sessions','.trade-journal'),
      RECOVERY_DIR:path.join(root,'recovery'),
      RPC_URL:'https://rpc.solana.example.net'.replace('example.net','valid-provider.invalid'),
      PLATFORM_FEE_WALLET:Keypair.generate().publicKey.toBase58(),
    };
  }
  function run(overrides:Record<string,string|undefined>={}){
    const env:Record<string,string>={...defaults()} as Record<string,string>;
    for(const [key,value] of Object.entries(overrides)){
      if(value===undefined)delete env[key];
      else env[key]=value;
    }
    const proc=spawnSync(process.execPath,[file],{
      cwd:process.cwd(),env,encoding:'utf8',
    });
    if(proc.error)throw proc.error;
    return {exit:proc.status,raw:proc.stdout,
      report:JSON.parse(proc.stdout) as {
        ok:boolean,
        persistentMountIndependentlyVerified:boolean,
        checks:Array<{name:string,ok:boolean,reason?:string}>,
      }};
  }
  test('valid config probes all journal directories but does not claim mounted disk',()=>{
    const result=run();
    expect(result.exit).toBe(0);
    expect(result.report.ok).toBe(true);
    expect(result.report.persistentMountIndependentlyVerified).toBe(false);
    expect(result.report.checks.filter(c=>/JOURNAL_DIR$/.test(c.name)))
      .toHaveLength(5);
    expect(fs.existsSync(path.join(root,'sessions','.custody-journal')))
      .toBe(true);
    expect(fs.existsSync(path.join(root,'users'))).toBe(true);
    expect(result.raw).not.toContain('write-fsync-probe');
  });
  test.each([
    ['missing auth secret',{SESSION_AUTH_SECRET:undefined},'SESSION_AUTH_SECRET'],
    ['missing owner token',{OWNER_TOKEN:undefined},'OWNER_TOKEN'],
    ['missing owner console path',{OWNER_CONSOLE_PATH:undefined},'OWNER_CONSOLE_PATH'],
    ['missing settings storage',{USER_SETTINGS_DIR:undefined},'USER_SETTINGS_DIR'],
    ['ephemeral settings path',{USER_SETTINGS_DIR:'/tmp/unsafe-settings'},'USER_SETTINGS_DIR'],
    ['missing encryption',{SESSION_ENCRYPTION_KEY:undefined},'SESSION_ENCRYPTION_KEY'],
    ['missing recovery directory',{RECOVERY_DIR:undefined},'RECOVERY_DIR'],
    ['relative session path',{SESSION_DIR:'./sessions'},'SESSION_DIR'],
    ['temporary journal path',{CUSTODY_JOURNAL_DIR:'/tmp/custody-unsafe'},'CUSTODY_JOURNAL_DIR'],
    ['missing fee recipient',{PLATFORM_FEE_WALLET:undefined},'PLATFORM_FEE_WALLET'],
    ['insecure rpc',{RPC_URL:'http://localhost:8899'},'RPC_URL'],
    ['missing Jito endpoint',{JITO_ENABLED:'true',JITO_BLOCK_ENGINE_URL:undefined},'JITO_BLOCK_ENGINE_URL'],
    ['missing Jupiter key',{JUPITER_SPOT_EXECUTION_ENABLED:'true',JUPITER_API_KEY:undefined},'JUPITER_API_KEY'],
  ] as const)('%s rejects unsafe release configuration',(_name,values,field)=>{
    const r=run(values as Record<string,string|undefined>);
    expect(r.exit).toBe(1);
    expect(r.report.ok).toBe(false);
    expect(r.report.checks.find(c=>c.name===field)?.ok).toBe(false);
  });
  test('no configured secrets are ever echoed to terminal or error output',()=>{
    const secret=crypto.randomBytes(32).toString('hex');
    const r=run({SESSION_AUTH_SECRET:secret,SESSION_ENCRYPTION_KEY:secret});
    expect(r.exit).toBe(1);
    expect(r.raw).not.toContain(secret);
    expect(r.report.checks.find(c=>
      c.name==='AUTH_AND_ENCRYPTION_KEY_SEPARATION')?.ok).toBe(false);
  });
});

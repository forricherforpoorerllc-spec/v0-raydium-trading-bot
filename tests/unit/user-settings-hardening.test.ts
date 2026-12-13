/** Safe persistence and non-strategy environment isolation. */
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import {
  loadUserSettings,saveUserSettings,buildSubprocessEnv,
} from '../../lib/user-settings';

describe('durable per-user settings and environment isolation',()=>{
  let root:string;
  const old={
    USER_SETTINGS_DIR:process.env.USER_SETTINGS_DIR,
    SESSION_AUTH_SECRET:process.env.SESSION_AUTH_SECRET,
    SESSION_ENCRYPTION_KEY:process.env.SESSION_ENCRYPTION_KEY,
    RPC_URL:process.env.RPC_URL,
    PLATFORM_FEE_WALLET:process.env.PLATFORM_FEE_WALLET,
    DRY_RUN:process.env.DRY_RUN,
    NODE_ENV:process.env.NODE_ENV,
  };
  const user='0123456789abcdef0123456789abcdef';
  beforeEach(()=>{
    jest.restoreAllMocks();
    root=fs.mkdtempSync(path.join(os.tmpdir(),'settings-safe-'));
    process.env.USER_SETTINGS_DIR=root;
  });
  afterEach(()=>{
    jest.restoreAllMocks();
    fs.rmSync(root,{force:true,recursive:true});
    for(const [key,val] of Object.entries(old)){
      if(val===undefined)delete process.env[key];
      else process.env[key]=val;
    }
  });
  test('saved user settings retain values and fsync data + directory',()=>{
    const fsync=fs.fsyncSync;
    let files=0,dirs=0;
    jest.spyOn(require('fs'),'fsyncSync').mockImplementation(fd=>{
      if(fs.fstatSync(fd).isDirectory())dirs++;else files++;
      return fsync(fd);
    });
    saveUserSettings(user,{buyDuration:'61000',maxRetries:'7'});
    expect(loadUserSettings(user)).toEqual({buyDuration:'61000',maxRetries:'7'});
    expect(files).toBeGreaterThan(0);
    expect(dirs).toBeGreaterThan(0);
    const stat=fs.statSync(path.join(root,user+'.json'));
    expect(stat.mode&0o777).toBe(0o600);
  });
  test('fsync error does not overwrite last valid settings record',()=>{
    saveUserSettings(user,{loopInterval:'8000'});
    const fsync=fs.fsyncSync;
    jest.spyOn(require('fs'),'fsyncSync').mockImplementation(fd=>{
      if(!fs.fstatSync(fd).isDirectory())
        throw Error('INJECTED_SETTINGS_FSYNC_FAILURE');
      return fsync(fd);
    });
    expect(()=>saveUserSettings(user,{loopInterval:'9000'}))
      .toThrow('INJECTED_SETTINGS_FSYNC_FAILURE');
    expect(loadUserSettings(user).loopInterval).toBe('8000');
    expect(fs.readdirSync(root)).toEqual([user+'.json']);
  });
  test('truncated JSON fails closed rather than silently restoring strategy defaults',()=>{
    fs.writeFileSync(path.join(root,user+'.json'),'{broken-json');
    expect(()=>loadUserSettings(user)).toThrow();
    expect(()=>buildSubprocessEnv(user)).toThrow();
  });
  test('saved config cannot override auth, RPC, fee wallet or dry run in process',()=>{
    process.env.RPC_URL='https://operator.rpc.example';
    process.env.SESSION_AUTH_SECRET='operator-only-auth-secret';
    process.env.SESSION_ENCRYPTION_KEY='b'.repeat(64);
    process.env.PLATFORM_FEE_WALLET='operator-fee-wallet';
    process.env.DRY_RUN='true';
    process.env.NODE_ENV='test';
    fs.writeFileSync(path.join(root,user+'.json'),JSON.stringify({
      buyDuration:'61000',
      RPC_URL:'https://attacker.invalid',
      SESSION_AUTH_SECRET:'overridden-secret',
      SESSION_ENCRYPTION_KEY:'c'.repeat(64),
      PLATFORM_FEE_WALLET:'unauthorized-payee',
      PLATFORM_FEE_BPS:'9999',
      ADMIN_WALLET_PRIVATE_KEY:'unsafe-key',
      JUPITER_API_KEY:'unsafe-jupiter-key',
      DRY_RUN:'false',
      NODE_ENV:'production',
    }));
    const env=buildSubprocessEnv(user);
    expect(env.buyDuration).toBe('61000');
    expect(env.RPC_URL).toBe('https://operator.rpc.example');
    expect(env.SESSION_AUTH_SECRET).toBe('operator-only-auth-secret');
    expect(env.SESSION_ENCRYPTION_KEY).toBe('b'.repeat(64));
    expect(env.PLATFORM_FEE_WALLET).toBe('operator-fee-wallet');
    expect(env.DRY_RUN).toBe('true');
    expect(env.NODE_ENV).toBe('test');
    expect(env.ADMIN_WALLET_PRIVATE_KEY).not.toBe('unsafe-key');
    expect(env.JUPITER_API_KEY).not.toBe('unsafe-jupiter-key');
  });
  test('invalid settings and invalid user IDs fail before storage',()=>{
    expect(()=>saveUserSettings(user,{buyDuration:'NaN'})).toThrow();
    expect(()=>saveUserSettings('../invalid',{buyDuration:'61000'})).toThrow();
    expect(fs.readdirSync(root)).toEqual([]);
  });
});

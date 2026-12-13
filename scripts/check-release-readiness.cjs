#!/usr/bin/env node
/**
 * NO-BROADCAST deployment readiness check. Validates configuration and
 * write/fsync capability without displaying any secrets, contacting RPC,
 * creating a session, or modifying any trading strategy.
 *
 * A successful run does NOT prove the filesystem is mounted persistently,
 * that credentials work, or that live funded execution is safe. Verify those
 * independently against the actual deployment.
 */
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {PublicKey}=require('@solana/web3.js');

const env=process.env;
const findings=[];
function check(name,pass,reason){
  findings.push({name,ok:!!pass,...(pass?{}:{reason})});
}
function isSecureUrl(value){
  if(!value || typeof value!=='string')return false;
  try{
    const parsed=new URL(value);
    return parsed.protocol==='https:' && !!parsed.hostname &&
      !/example|your-|placeholder|localhost|127\.0\.0\.1/i.test(parsed.hostname);
  }catch{return false}
}
function validateDestination(value){
  if(!value)return false;
  try{return new PublicKey(value).toBase58()===value}catch{return false}
}
function validateSecret(value){
  if(!value||Buffer.byteLength(value,'utf8')<32)return false;
  // This is a sanity check, not an entropy measurement.
  return new Set(value).size>=8 && !/^(change|replace|test|example)/i.test(value);
}
const sessionDir=env.SESSION_DIR||'';
const recoveryDir=env.RECOVERY_DIR||'';
const userSettingsDir=env.USER_SETTINGS_DIR||'';
check('SESSION_ENCRYPTION_KEY',
  /^[0-9a-fA-F]{64}$/.test(env.SESSION_ENCRYPTION_KEY||''),
  'Must be an explicitly configured 32-byte (64 hex) encryption key');
check('SESSION_AUTH_SECRET',validateSecret(env.SESSION_AUTH_SECRET),
  'Must be a stable, randomly generated secret with at least 32 bytes');
check('OWNER_TOKEN',validateSecret(env.OWNER_TOKEN),
  'Owner console requires an explicit, stable random secret of at least 32 bytes');
check('OWNER_CONSOLE_PATH',
  typeof env.OWNER_CONSOLE_PATH==='string' &&
  /^[A-Za-z0-9_-]{12,64}$/.test(env.OWNER_CONSOLE_PATH) &&
  env.OWNER_CONSOLE_PATH!=='admin-console',
  'Owner console requires a unique path segment of 12–64 URL-safe characters');
check('AUTH_AND_ENCRYPTION_KEY_SEPARATION',
  !!env.SESSION_AUTH_SECRET && !!env.SESSION_ENCRYPTION_KEY &&
  env.SESSION_AUTH_SECRET!==env.SESSION_ENCRYPTION_KEY,
  'Authentication and encryption must use distinct secrets');
check('RPC_URL',isSecureUrl(env.RPC_URL),
  'Explicit non-placeholder HTTPS RPC endpoint required');
check('PLATFORM_FEE_WALLET',validateDestination(env.PLATFORM_FEE_WALLET),
  'Explicit valid Solana platform destination required; do not rely on a fallback');
if(env.JITO_ENABLED==='true'){
  check('JITO_BLOCK_ENGINE_URL',isSecureUrl(env.JITO_BLOCK_ENGINE_URL),
    'Explicit HTTPS Jito block-engine endpoint required when enabled');
  const tip=Number(env.JITO_TIP_LAMPORTS);
  check('JITO_TIP_LAMPORTS',
    Number.isSafeInteger(tip)&&tip>=1000&&tip<=100000000,
    'Jito tip must be an explicit bounded integer when Jito is enabled');
}
if(env.JUPITER_SPOT_EXECUTION_ENABLED==='true'){
  check('JUPITER_API_KEY',!!env.JUPITER_API_KEY &&
    env.JUPITER_API_KEY.trim().length>8,
    'Jupiter execution is enabled but its API key is absent or invalid');
}

function inspectDirectory(name,dir){
  const raw=String(dir||'');
  if(!raw||!path.isAbsolute(raw)||
      raw==='/tmp'||raw.startsWith('/tmp/')||
      raw==='/var/tmp'||raw.startsWith('/var/tmp/')||
      raw.split(path.sep).includes('..')){
    check(name,false,'Explicit non-temporary absolute path required');
    return;
  }
  const resolved=path.resolve(raw);
  try{
    fs.mkdirSync(resolved,{recursive:true,mode:0o700});
    const real=fs.realpathSync(resolved);
    if(real==='/tmp'||real.startsWith('/tmp/')||
       real==='/var/tmp'||real.startsWith('/var/tmp/')){
      check(name,false,'Directory resolves to a temporary filesystem path');
      return;
    }
    if(!fs.statSync(real).isDirectory())throw Error('NOT_DIRECTORY');
    const probe=path.join(real,'.release-readiness-'+
      process.pid+'-'+crypto.randomBytes(6).toString('hex'));
    let fd=null;
    try{
      fd=fs.openSync(probe,'wx',0o600);
      fs.writeSync(fd,'write-fsync-probe');
      fs.fsyncSync(fd);
      fs.closeSync(fd);fd=null;
    }finally{
      if(fd!==null)fs.closeSync(fd);
      try{fs.unlinkSync(probe)}catch{}
    }
    const dirfd=fs.openSync(real,'r');
    try{fs.fsyncSync(dirfd)}finally{fs.closeSync(dirfd)}
    check(name,true);
  }catch{
    check(name,false,'Directory is not writable and fsync-capable');
  }
}
inspectDirectory('SESSION_DIR',sessionDir);
inspectDirectory('RECOVERY_DIR',recoveryDir);
inspectDirectory('USER_SETTINGS_DIR',userSettingsDir);
if(sessionDir&&path.isAbsolute(sessionDir)){
  const dirs={
    JUPITER_SPOT_PERSISTENT_JOURNAL_DIR:'.authorized-spot-journal',
    SPOT_TRADE_FEE_JOURNAL_DIR:'.spot-trade-fees',
    LAP_TRADE_FEE_JOURNAL_DIR:'.lap-trade-fees',
    CUSTODY_JOURNAL_DIR:'.custody-journal',
    TRADE_JOURNAL_DIR:'.trade-journal',
  };
  for(const [name,sub] of Object.entries(dirs)){
    inspectDirectory(name,env[name]||path.join(sessionDir,sub));
  }
}
// Render's filesystem may be writable even without a persistent disk.
const mountRoot=env.PERSISTENT_DATA_MOUNT || (env.RENDER==='true'?'/data':'');
let mountVisible=false;
if(mountRoot){
  try{
    const root=fs.realpathSync(mountRoot);
    const mounts=fs.readFileSync('/proc/self/mountinfo','utf8').split('\n');
    mountVisible=path.isAbsolute(mountRoot) && root!=='/' &&
      mounts.some(line=>line.split(' ')[4]===root);
    check('PERSISTENT_MOUNT_VISIBLE',mountVisible,'Configured data path is not a distinct runtime mount');
    const dirs=[sessionDir,recoveryDir,userSettingsDir,
      ...['JUPITER_SPOT_PERSISTENT_JOURNAL_DIR','SPOT_TRADE_FEE_JOURNAL_DIR','LAP_TRADE_FEE_JOURNAL_DIR','CUSTODY_JOURNAL_DIR','TRADE_JOURNAL_DIR'].map((k,i)=>env[k]||path.join(sessionDir,['.authorized-spot-journal','.spot-trade-fees','.lap-trade-fees','.custody-journal','.trade-journal'][i]))];
    const inside=dirs.every(dir=>{
      try{return fs.realpathSync(dir).startsWith(root+path.sep)}catch{return false}
    });
    check('DATA_DIRECTORIES_ON_MOUNT',inside,'One or more data directories resolve outside the configured mount');
  }catch{check('PERSISTENT_MOUNT_VISIBLE',false,'Cannot verify configured runtime mount')}
}
const report={
  runtimeMountVisible:mountRoot?mountVisible:null,
  ok:findings.every(f=>f.ok),
  checks:findings,
  // Runtime write/fsync never establishes that the deployment has a mounted,
  // restart-persistent disk. That must be verified separately on Render.
  persistentMountIndependentlyVerified:false,
  notes:[
    'No transactions broadcast; no secrets printed.',
    'A visible mount is not proof of restart durability; verify actual Render disk configuration and restart survival separately.',
    'No production merge/deploy is authorized by this check.',
  ],
};
process.stdout.write(JSON.stringify(report,null,2)+'\n');
if(!report.ok)process.exitCode=1;

/**
 * Actual persisted Jupiter wallet locks must survive a worker restart.
 * These checks touch only disposable local files, never a wallet or RPC.
 */
import * as fs from 'fs';
import * as path from 'path';
import {Keypair} from '@solana/web3.js';
import {requireResolvedForwardWallets} from '../../src/authorizedSpotForward';
describe('forwarded spot wallet lock blocks ordinary session restart',()=>{
  let dir:string,previous:string|undefined;
  const owner=Keypair.generate().publicKey.toBase58();
  const unrelated=Keypair.generate().publicKey.toBase58();
  beforeEach(()=>{
    previous=process.env.JUPITER_SPOT_PERSISTENT_JOURNAL_DIR;
    dir=fs.mkdtempSync(path.join(process.cwd(),'forward-spot-recovery-'));
    process.env.JUPITER_SPOT_PERSISTENT_JOURNAL_DIR=dir;
  });
  afterEach(()=>{
    if(previous===undefined)delete process.env.JUPITER_SPOT_PERSISTENT_JOURNAL_DIR;
    else process.env.JUPITER_SPOT_PERSISTENT_JOURNAL_DIR=previous;
    fs.rmSync(dir,{recursive:true,force:true});
  });
  test('unlocked wallet can start; unrelated wallet remains isolated',()=>{
    fs.writeFileSync(path.join(dir,'forward-wallet-'+unrelated+'.lock'),'pending');
    expect(()=>requireResolvedForwardWallets([owner],process.cwd())).not.toThrow();
  });
  test.each(['forward-wallet-','wallet-'])(
    'persisted %s lock blocks bot restart before any new order',prefix=>{
      const file=path.join(dir,prefix+owner+'.lock');
      fs.writeFileSync(file,'signed outcome unknown');
      expect(()=>requireResolvedForwardWallets([owner],process.cwd()))
        .toThrow('FORWARD_WALLET_SETTLEMENT_UNRESOLVED');
      expect(fs.existsSync(file)).toBe(true); // NEVER auto-delete.
    });
  test('also checks session journal when an independent CLI journal is configured',()=>{
    const session=fs.mkdtempSync(path.join(process.cwd(),'session-forward-recovery-'));
    const sessionRoot=path.join(session,'.authorized-spot-journal');
    try{
      fs.mkdirSync(sessionRoot,{recursive:true,mode:0o700});
      fs.writeFileSync(path.join(sessionRoot,'forward-wallet-'+owner+'.lock'),
        'unknown submitted signature');
      expect(()=>requireResolvedForwardWallets([owner],session))
        .toThrow('FORWARD_WALLET_SETTLEMENT_UNRESOLVED');
      expect(fs.existsSync(path.join(sessionRoot,'forward-wallet-'+owner+'.lock')))
        .toBe(true);
    }finally{fs.rmSync(session,{recursive:true,force:true});}
  });
  test('invalid /tmp journal path is rejected even if it does not exist',()=>{
    process.env.JUPITER_SPOT_PERSISTENT_JOURNAL_DIR='/tmp/untrusted-forward-spots';
    expect(()=>requireResolvedForwardWallets([owner],process.cwd()))
      .toThrow('FORWARD_PERSISTENT_JOURNAL_REQUIRED');
  });
  test('unknown wallet cannot bypass validation with a malformed address',()=>{
    expect(()=>requireResolvedForwardWallets(['not a Solana address'],process.cwd()))
      .toThrow();
  });
});

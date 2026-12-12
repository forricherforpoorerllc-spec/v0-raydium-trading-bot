/** Offline-only recovery-key inventory. No RPC or transactions. */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import bs58 from 'bs58';
import {Keypair} from '@solana/web3.js';
import WalletWithNumber from '../../src/wallet';
import {loadSessionForRecovery} from '../../src/utility';

const wallet=(n:number)=>WalletWithNumber.fromPrivateKey(bs58.encode(Keypair.generate().secretKey),n);
const saved=(w:WalletWithNumber)=>({address:w.publicKey,privateKey:w.privateKey,number:w.number});
describe('interrupted session recovery inventory',()=>{
  let dir:string,admin:WalletWithNumber,a:WalletWithNumber,b:WalletWithNumber,h:WalletWithNumber;
  const name='interrupted_session.json';
  const write=(d:any)=>fs.writeFileSync(path.join(dir,name),JSON.stringify(d));
  beforeEach(()=>{
    dir=fs.mkdtempSync(path.join(os.tmpdir(),'recovery-inventory-'));
    admin=wallet(0);a=wallet(1);b=wallet(2);h=wallet(3);
  });
  afterEach(()=>fs.rmSync(dir,{recursive:true,force:true}));

  test('sol-funded interruption returns active, archived and holder keys without duplicates',async()=>{
    write({admin:saved(admin),wallets:[saved(a)],archivedWallets:[saved(b),saved(h)],
      holderWallets:[saved(h)],rotation:{stage:'sol-funded'}});
    const restored=await loadSessionForRecovery(name,dir);
    expect(restored.rotationStage).toBe('sol-funded');
    expect(restored.admin.publicKey).toBe(admin.publicKey);
    expect(restored.wallets.map(w=>w.publicKey).sort()).toEqual(
      [a.publicKey,b.publicKey,h.publicKey].sort());
  });
  test('wrong address and key pair fails the entire recovery read',async()=>{
    write({admin:saved(admin),wallets:[{...saved(a),address:b.publicKey}]});
    await expect(loadSessionForRecovery(name,dir)).rejects.toThrow('CUSTODY_RECOVERY_WALLET_KEY_MISMATCH');
  });
  test('missing archived secret is never silently skipped',async()=>{
    write({admin:saved(admin),wallets:[saved(a)],archivedWallets:[{address:b.publicKey}]});
    await expect(loadSessionForRecovery(name,dir)).rejects.toThrow('CUSTODY_RECOVERY_MISSING_WALLET_KEY');
  });
  test('checkpoint referencing missing funded wallet key is refused',async()=>{
    write({admin:saved(admin),wallets:[saved(a)],
      rotation:{stage:'prepared',addresses:[a.publicKey,b.publicKey]}});
    await expect(loadSessionForRecovery(name,dir))
      .rejects.toThrow('CUSTODY_RECOVERY_ROTATION_WALLET_MISSING_KEY');
  });
  test('path traversal and no-wallet recovery are refused',async()=>{
    await expect(loadSessionForRecovery('../bad_session.json',dir))
      .rejects.toThrow('CUSTODY_RECOVERY_INVALID_SESSION_FILENAME');
    write({admin:saved(admin),wallets:[]});
    await expect(loadSessionForRecovery(name,dir)).rejects.toThrow('CUSTODY_RECOVERY_NO_TRADING_WALLETS');
  });
});

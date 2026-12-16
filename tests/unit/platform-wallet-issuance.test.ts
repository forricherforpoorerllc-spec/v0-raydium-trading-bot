import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import {Keypair} from '@solana/web3.js'
import bs58 from 'bs58'
import {
 issuePlatformWallets,verifyPlatformWalletProof,claimPlatformWalletProof,
 backupPendingPlatformWallets,readPendingPlatformWallets,readPendingPlatformWalletKey,
} from '../../lib/platform-wallet-issuance'

describe('wallet generation is provably platform-issued and never includes external imported keys',()=>{
 const original=process.env.SESSION_AUTH_SECRET
 const originalEncryption=process.env.SESSION_ENCRYPTION_KEY
 const userId='1234567890abcdef1234567890abcdef'
 const otherId='abcdef1234567890abcdef1234567890'
 const time=Date.now() // Proofs expire after 24h; avoid a fixed historical test timestamp
 let dir:string
 beforeEach(()=>{
  process.env.SESSION_AUTH_SECRET='temporary-session-wallet-issuance-test-secret-long-enough-2026'
  process.env.SESSION_ENCRYPTION_KEY='c'.repeat(64)
  dir=fs.mkdtempSync(path.join(os.tmpdir(),'wallet-issue-'))
 })
 afterEach(()=>{
  if(original===undefined)delete process.env.SESSION_AUTH_SECRET
  else process.env.SESSION_AUTH_SECRET=original
  if(originalEncryption===undefined)delete process.env.SESSION_ENCRYPTION_KEY
  else process.env.SESSION_ENCRYPTION_KEY=originalEncryption
  fs.rmSync(dir,{recursive:true,force:true})
 })
 it('generates one signed customer funding wallet, never classifying arbitrary imported keys',()=>{
  const [wallet]=issuePlatformWallets(userId,'admin',1,time)
  const key=Keypair.fromSecretKey(bs58.decode(wallet.privateKey))
  expect(key.publicKey.toBase58()).toBe(wallet.address)
  expect(verifyPlatformWalletProof(userId,'admin',wallet.address,wallet.platformProof,time)).toBe(true)
  expect(verifyPlatformWalletProof(otherId,'admin',wallet.address,wallet.platformProof,time)).toBe(false)
  expect(verifyPlatformWalletProof(userId,'trading',wallet.address,wallet.platformProof,time)).toBe(false)
  expect(verifyPlatformWalletProof(userId,'admin',Keypair.generate().publicKey.toBase58(),wallet.platformProof,time)).toBe(false)
  expect(verifyPlatformWalletProof(userId,'admin',wallet.address,wallet.platformProof,time+25*3600_000)).toBe(false)
  expect(verifyPlatformWalletProof(userId,'admin',wallet.address,'fake',time)).toBe(false)
  expect(issuePlatformWallets(userId,'admin',1,time+1)[0].address).not.toBe(wallet.address)
 })
 it('issues and uniquely claims 100 trading wallets without allowing reuse in another expiring session',()=>{
  const wallets=issuePlatformWallets(userId,'trading',100,time)
  expect(new Set(wallets.map(w=>w.address)).size).toBe(100)
  expect(wallets.every((w,i)=>w.number===i+1 && verifyPlatformWalletProof(
    userId,'trading',w.address,w.platformProof,time))).toBe(true)
  const one=wallets[0]
  backupPendingPlatformWallets(userId,'trading',[one],dir)
  claimPlatformWalletProof(userId,'trading',one.address,one.platformProof,'OriginalSession',dir,time)
  const claim=JSON.parse(fs.readFileSync(path.join(dir,'.platform-issued-wallet-claims',one.address+'.claimed'),'utf8'))
  expect(claim.sessionId).toBe('OriginalSession')
  expect(()=>claimPlatformWalletProof(userId,'trading',one.address,one.platformProof,'SecondSession',dir,time))
   .toThrow('PLATFORM_WALLET_ALREADY_ASSIGNED_TO_A_SESSION')
 })
 it('persists generated funding secrets encrypted before issuance and keeps unclaimed keys in owner inventory',()=>{
  const [wallet]=issuePlatformWallets(userId,'admin',1,time)
  backupPendingPlatformWallets(userId,'admin',[wallet],dir)
  const filename=path.join(dir,'.pending-platform-wallets',wallet.address+'.json')
  const disk=fs.readFileSync(filename,'utf8')
  expect(disk).not.toContain(wallet.privateKey)
  expect(JSON.parse(disk).encryptedPrivateKey).toMatch(/^[0-9a-f]{32}:[0-9a-f]{32}:/)
  expect(readPendingPlatformWalletKey(userId,wallet.address,dir).publicKey.toBase58())
   .toBe(wallet.address)
  expect(readPendingPlatformWallets(userId,time+1,dir)).toEqual([expect.objectContaining({
    publicKey:wallet.address,role:'admin',assigned:false,expired:false
  })])
  expect(readPendingPlatformWallets(userId,time+12*3600_000,dir)[0]).toMatchObject({
    expired:true,assigned:false
  })
  claimPlatformWalletProof(userId,'admin',wallet.address,wallet.platformProof,'RealSession',dir,time)
  // A claim alone is not enough: the funded session must also be persisted.
  expect(readPendingPlatformWallets(userId,time+1,dir)[0].assigned).toBe(false)
  fs.writeFileSync(path.join(dir,'RealSession_session.json'),JSON.stringify({userId}))
  expect(readPendingPlatformWallets(userId,time+1,dir)[0].assigned).toBe(true)
 })
 it('rejects a late session claim after 12h even while the legacy HMAC signature remains valid',()=>{
  const [wallet]=issuePlatformWallets(userId,'admin',1,time)
  expect(verifyPlatformWalletProof(userId,'admin',wallet.address,wallet.platformProof,
    time+12*3600_000)).toBe(true)
  expect(()=>claimPlatformWalletProof(
    userId,'admin',wallet.address,wallet.platformProof,
    'ExpiredUnassignedClaim',dir,time+12*3600_000))
    .toThrow('PLATFORM_WALLET_TEMPORARY_CLAIM_EXPIRED')
  expect(fs.existsSync(path.join(dir,'.platform-issued-wallet-claims'))).toBe(false)
 })
 it('rejects attempts to read a generated customer wallet using another identity',()=>{
  const [wallet]=issuePlatformWallets(userId,'admin',1,time)
  backupPendingPlatformWallets(userId,'admin',[wallet],dir)
  expect(()=>readPendingPlatformWalletKey(otherId,wallet.address,dir))
   .toThrow('PENDING_WALLET_OWNER_MISMATCH')
 })
 it('refuses claims with missing or invalid signatures before creating durable assignments',()=>{
  const key=Keypair.generate().publicKey.toBase58()
  expect(()=>claimPlatformWalletProof(userId,'admin',key,undefined,'CustomerSession',dir,time))
   .toThrow('UNVERIFIED_PLATFORM_WALLET_PROOF')
  expect(fs.existsSync(path.join(dir,'.platform-issued-wallet-claims'))).toBe(false)
 })
})

import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import {
 recordTemporaryLaunchWallet,readTemporaryLaunchWallet,assessStandaloneMintWallet,
} from '../../lib/temporary-launch-wallet'
import {readTemporaryLease,markTemporaryLeaseExpired,TEMPORARY_SESSION_IDLE_MS} from '../../lib/temporary-session-lease'
import {assessTemporaryWalletScope} from '../../lib/temporary-wallet-inventory'
describe('standalone token creation platform wallet after 12-hour temporary use',()=>{
 let dir:string
 const now=Date.UTC(2026,11,15,10,0,0)
 const uid='1234567890abcdef1234567890abcdef'
 const id='mint-creation-qa-stable-identifier'
 const admin='StandalonePlatformAdmin'
 beforeEach(()=>{dir=fs.mkdtempSync(path.join(os.tmpdir(),'temporary-mint-qa-'))})
 afterEach(()=>fs.rmSync(dir,{force:true,recursive:true}))
 it('records a generated mint funding wallet and expires on the same session-wide 12-hour inactivity timer',()=>{
  recordTemporaryLaunchWallet(id,uid,admin,'verified_generated',dir,now)
  const lease=readTemporaryLease(id,dir)
  expect(lease?.expiresAt).toBe(new Date(now+TEMPORARY_SESSION_IDLE_MS).toISOString())
  expect(readTemporaryLaunchWallet(id,dir)?.adminOrigin).toBe('verified_generated')
  expect(assessTemporaryWalletScope({sessionId:id,userId:uid,role:'admin',publicKey:admin},now,dir))
   .toMatchObject({temporarySession:true,recoveryCandidate:false,transferAuthorized:false})
  expect(assessTemporaryWalletScope({sessionId:id,userId:uid,role:'admin',publicKey:admin},
    now+TEMPORARY_SESSION_IDLE_MS,dir))
   .toMatchObject({temporarySession:true,expired:true,recoveryCandidate:true,transferAuthorized:false})
  markTemporaryLeaseExpired(id,dir,now+TEMPORARY_SESSION_IDLE_MS)
  expect(assessStandaloneMintWallet(id,uid,admin,now+TEMPORARY_SESSION_IDLE_MS,dir)?.expired).toBe(true)
 })
 it('does not classify an imported token mint funding wallet as a generated recovery candidate',()=>{
  recordTemporaryLaunchWallet(id,uid,admin,'external_imported',dir,now)
  expect(assessTemporaryWalletScope({sessionId:id,userId:uid,role:'admin',publicKey:admin},
    now+TEMPORARY_SESSION_IDLE_MS+1,dir))
   .toMatchObject({origin:'external_imported',recoveryCandidate:false,transferAuthorized:false})
 })
 it('never confuses another wallet or user with original standalone launch',()=>{
  recordTemporaryLaunchWallet(id,uid,admin,'verified_generated',dir,now)
  for(const [userId,publicKey] of [['unknown',admin],[uid,'AnotherWallet']]){
   expect(assessTemporaryWalletScope({sessionId:id,userId,role:'admin',publicKey},
     now+TEMPORARY_SESSION_IDLE_MS,dir)).toMatchObject({
      origin:'not_in_session',recoveryCandidate:false,transferAuthorized:false
   })
  }
  expect(()=>recordTemporaryLaunchWallet(id,uid,admin,'verified_generated',dir,now+1)).toThrow()
 })
})

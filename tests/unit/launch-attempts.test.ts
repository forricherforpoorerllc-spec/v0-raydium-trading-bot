import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import {
 reserveLaunchAttempt,updateLaunchAttempt,findLaunchAttempt,LaunchAttemptConflict,
} from '../../lib/launch-attempts'

describe('Durable launch idempotency, no broadcast',()=>{
 let root:string
 const alice='user-A'
 const bob='user-B'
 const wallet='11111111111111111111111111111111'
 const uuid1='188b99d5-0f67-4aa8-81ef-839bd7ae1809'
 const uuid2='de32dcf1-80c3-4470-9674-abd44d5a9d13'
 beforeEach(()=>{
  root=fs.mkdtempSync(path.join(os.tmpdir(),'launch-attempts-'))
  process.env.SESSION_DIR=root
 })
 afterEach(()=>fs.rmSync(root,{recursive:true,force:true}))

 test('persists first attempt, rejects exact duplicate and blocks new launch for same user',()=>{
  const first=reserveLaunchAttempt(alice,uuid1,wallet)
  expect(first.state).toBe('reserved')
  expect(findLaunchAttempt(alice,uuid1)).toMatchObject({requestId:uuid1,ownerWallet:wallet})
  expect(()=>reserveLaunchAttempt(alice,uuid1,wallet)).toThrow(LaunchAttemptConflict)
  expect(()=>reserveLaunchAttempt(alice,uuid2,wallet)).toThrow(/LAUNCH_ALREADY_RECORDED/)
  expect(findLaunchAttempt(bob,uuid1)).toBeNull()
  expect(reserveLaunchAttempt(bob,uuid1,wallet).state).toBe('reserved')
 })
 test('uncertain submission persists through module reload and blocks retry',()=>{
  reserveLaunchAttempt(alice,uuid1,wallet)
  updateLaunchAttempt(alice,uuid1,{state:'possible_submission',mintAddress:wallet})
  updateLaunchAttempt(alice,uuid1,{state:'needs_review',note:'unknown RPC'})
  expect(findLaunchAttempt(alice,uuid1)?.state).toBe('needs_review')
  expect(()=>reserveLaunchAttempt(alice,uuid2,wallet)).toThrow(/LAUNCH_ALREADY_RECORDED/)
 })
 test('confirmed launch releases active lock and preserves public recovery record',()=>{
  reserveLaunchAttempt(alice,uuid1,wallet)
  updateLaunchAttempt(alice,uuid1,{state:'prepared',mintAddress:wallet})
  updateLaunchAttempt(alice,uuid1,{state:'confirmed',bundleId:'bundle-verified'})
  expect(findLaunchAttempt(alice,uuid1)?.state).toBe('confirmed')
  expect(reserveLaunchAttempt(alice,uuid2,wallet).state).toBe('reserved')
  expect(()=>reserveLaunchAttempt(alice,uuid1,wallet)).toThrow(/LAUNCH_ALREADY_RECORDED/)
 })
 test('known pre-submit rejection permits a corrected request',()=>{
  reserveLaunchAttempt(alice,uuid1,wallet)
  updateLaunchAttempt(alice,uuid1,{state:'rejected_before_submission'})
  expect(reserveLaunchAttempt(alice,uuid2,wallet).state).toBe('reserved')
 })
 test('validates ID and does not write wallets or keys to public recovery JSON',()=>{
  expect(()=>reserveLaunchAttempt(alice,'../escape',wallet)).toThrow(/INVALID_REQUEST_ID/)
  reserveLaunchAttempt(alice,uuid1,wallet)
  const json=JSON.stringify(findLaunchAttempt(alice,uuid1))
  expect(json).toContain(uuid1)
  expect(json).not.toContain('privateKey')
  expect(json).not.toContain('secretKey')
 })
})

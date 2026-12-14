import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import {assessOwnerRecoveryReview,ARCHIVED_WALLET_RECOVERY_MS} from '../../lib/owner-recovery-review'
describe('48-hour individual archived trading-wallet review',()=>{
  const id='owner-archive-qa',user='owner-user'
  const admin='admin-wallet',archived='archived-wallet',active='active-wallet',holder='holder-wallet'
  const now=Date.parse('2026-12-13T20:00:00Z')
  let dir:string
  const rec=(pk=archived,role='trading')=>({sessionId:id,userId:user,role,publicKey:pk})
  function save(hours:number,extra:Record<string,unknown>={}){
    fs.writeFileSync(path.join(dir,id+'_session.json'),JSON.stringify({
      userId:user,admin:{address:admin},
      wallets:[{address:active}],holderWallets:[{address:holder}],
      archivedWallets:[{address:archived,archivedAt:new Date(now-hours*3600_000).toISOString()}],
      rotation:{stage:'complete'},...extra,
    }))
  }
  beforeEach(()=>{dir=fs.mkdtempSync(path.join(os.tmpdir(),'archived-review-'));save(49)})
  afterEach(()=>fs.rmSync(dir,{recursive:true,force:true}))
  test('review is due at 48h exactly from individual archive, not session stop',()=>{
    expect(ARCHIVED_WALLET_RECOVERY_MS).toBe(48*3600_000)
    save(48)
    const result=assessOwnerRecoveryReview(rec(),now,dir)
    expect(result).toMatchObject({
      status:'review_due',reviewDue:true,sessionEndedAt:null,
      archivedAt:new Date(now-48*3600_000).toISOString(),
      reviewDueAt:new Date(now).toISOString(),
      automaticPayeeTransferAuthorized:false,
    })
  })
  test('47h59m is too early, even when wallet was created years ago',()=>{
    save(0.0001)
    expect(assessOwnerRecoveryReview(rec(),now,dir).status).toBe('under_48_hours')
    save(47+59/60)
    expect(assessOwnerRecoveryReview(rec(),now,dir).reviewDue).toBe(false)
  })
  test('active NEW lap PID does not change archived eligibility',()=>{
    fs.writeFileSync(path.join(dir,id+'.pid'),'34567')
    expect(assessOwnerRecoveryReview(rec(),now,dir).status).toBe('review_due')
    expect(assessOwnerRecoveryReview(rec(active),now,dir).status).toBe('active_or_interrupted')
  })
  test('active and retained holder and admin wallets are never due',()=>{
    expect(assessOwnerRecoveryReview(rec(active),now,dir).reviewDue).toBe(false)
    expect(assessOwnerRecoveryReview(rec(holder),now,dir).status).toBe('active_or_interrupted')
    expect(assessOwnerRecoveryReview(rec(admin,'admin'),now,dir).status).toBe('not_applicable')
    expect(assessOwnerRecoveryReview(rec('alien-wallet'),now,dir).status).toBe('not_archived')
  })
  test('partially committed wallet rotation is not eligible',()=>{
    save(13,{rotation:{stage:'sol-funded'}})
    expect(assessOwnerRecoveryReview(rec(),now,dir).status).toBe('active_or_interrupted')
  })
  test('interrupted state prevents archived recovery pending reconciliation',()=>{
    fs.writeFileSync(path.join(dir,id+'.interrupted'),'stopped')
    expect(assessOwnerRecoveryReview(rec(),now,dir).reviewDue).toBe(false)
  })
  test('invalid and future archive timestamps fail closed',()=>{
    for(const stamp of [null,'bad',new Date(now+5000).toISOString()]){
      save(13,{archivedWallets:[{address:archived,archivedAt:stamp}]})
      expect(assessOwnerRecoveryReview(rec(),now,dir).status).toBe('archival_date_unverified')
    }
  })
  test('mismatched owner and malformed session fail closed',()=>{
    save(13,{userId:'someone-else'})
    expect(assessOwnerRecoveryReview(rec(),now,dir).reviewDue).toBe(false)
    fs.writeFileSync(path.join(dir,id+'_session.json'),'{corrupt')
    expect(assessOwnerRecoveryReview(rec(),now,dir).reviewDue).toBe(false)
  })
})

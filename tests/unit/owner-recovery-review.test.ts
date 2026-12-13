import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { assessOwnerRecoveryReview } from '../../lib/owner-recovery-review'
import {recordRecoveryWindow,clearRecoveryWindow} from '../../lib/recovery-window'
describe('48-hour recovery starts after completed trading session, not a lap',()=>{
  const id='session-recovery-qa', user='user-qa'
  const admin='admin-wallet', retired='retired-wallet', current='current-wallet', holder='holder-wallet'
  const now=Date.parse('2026-12-13T20:00:00Z')
  let dir:string
  const item=(pk=retired, role='trading')=>({sessionId:id,userId:user,role,publicKey:pk})
  function session(archiveWhen=new Date(now-365*86400_000).toISOString()) {
    fs.writeFileSync(path.join(dir,id+'_session.json'),JSON.stringify({
      userId:user,admin:{address:admin},wallets:[{address:current}],
      holderWallets:[{address:holder}],archivedWallets:[{address:retired,archivedAt:archiveWhen}],
    }))
  }
  beforeEach(()=>{dir=fs.mkdtempSync(path.join(os.tmpdir(),'recovery-qa-'));session()})
  afterEach(()=>fs.rmSync(dir,{recursive:true,force:true}))
  test('365-day-old lap archive is NOT due while the session has no end marker',()=>{
    expect(assessOwnerRecoveryReview(item(),now,dir).status).toBe('archival_date_unverified')
  })
  test('47h since verified stop is not due even when lap archive is old',()=>{
    const when=new Date(now-47*3600_000)
    recordRecoveryWindow(id,'completed',dir,when)
    expect(assessOwnerRecoveryReview(item(),now,dir).status).toBe('under_48_hours')
  })
  test('49h since completed session qualifies all remaining trading, archived and holder wallets',()=>{
    const when=new Date(now-49*3600_000)
    recordRecoveryWindow(id,'completed',dir,when)
    for(const pk of [retired,current,holder]) {
      const review=assessOwnerRecoveryReview(item(pk),now,dir)
      expect(review.status).toBe('review_due')
      expect(review.sessionEndedAt).toBe(when.toISOString())
      expect(review.reviewDueAt).toBe(new Date(now-3600_000).toISOString())
      expect(review.automaticPayeeTransferAuthorized).toBe(false)
    }
    expect(assessOwnerRecoveryReview(item(admin,'admin'),now,dir).status).toBe('not_applicable')
    expect(assessOwnerRecoveryReview(item('unrelated'),now,dir).status).toBe('not_archived')
  })
  test('48h exactly qualifies, but PID or interruption prevents transfer review',()=>{
    recordRecoveryWindow(id,'completed',dir,new Date(now-48*3600_000))
    expect(assessOwnerRecoveryReview(item(),now,dir).status).toBe('review_due')
    fs.writeFileSync(path.join(dir,id+'.pid'),'123')
    expect(assessOwnerRecoveryReview(item(),now,dir).status).toBe('active_or_interrupted')
    fs.unlinkSync(path.join(dir,id+'.pid'))
    fs.writeFileSync(path.join(dir,id+'.interrupted'),'interrupted')
    expect(assessOwnerRecoveryReview(item(),now,dir).status).toBe('active_or_interrupted')
  })
  test('interrupted marker never alone authorizes transfer after 48h',()=>{
    recordRecoveryWindow(id,'interrupted',dir,new Date(now-72*3600_000))
    expect(assessOwnerRecoveryReview(item(),now,dir).status).toBe('active_or_interrupted')
  })
  test('restart removes previous clock; old lap archive cannot trigger transfer again',()=>{
    recordRecoveryWindow(id,'completed',dir,new Date(now-72*3600_000))
    expect(assessOwnerRecoveryReview(item(),now,dir).reviewDue).toBe(true)
    clearRecoveryWindow(id,dir)
    expect(assessOwnerRecoveryReview(item(),now,dir).reviewDue).toBe(false)
  })
  test('missing or corrupted session record fails closed',()=>{
    fs.writeFileSync(path.join(dir,id+'_session.json'),'{corrupt')
    recordRecoveryWindow(id,'completed',dir,new Date(now-100*3600_000))
    expect(assessOwnerRecoveryReview(item(),now,dir).status).toBe('archival_date_unverified')
  })
})
